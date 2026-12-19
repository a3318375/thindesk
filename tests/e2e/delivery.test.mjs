import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { launchBrowser } from '../browser.mjs';

let root, url, server, browser;
async function start() {
  server = spawn(process.execPath, ['--import', './tests/fixtures/go-fetch.mjs', 'server/index.ts'], { env: {
    ...process.env, PORT: '0', HOST: '127.0.0.1', TMPDIR: root, YOYODESK_DATA: root, YOYODESK_PERSONAL_DIR: join(root,'assistant'),
    YOYODESK_RUN_LAUNCHER: 'process', CODEX_HOME: join(root,'codex'), PI_CODING_AGENT_DIR: join(root,'pi'),
    YOYODESK_CODEX: resolve('tests/fixtures/codex.mjs'), YOYODESK_PI: resolve('tests/fixtures/pi.mjs'),
  }, stdio: ['ignore','pipe','inherit'] });
  url = String((await once(server.stdout,'data'))[0]).trim();
}
async function stop() { const closed = once(server,'exit'); server.kill(); await closed; }
before(async () => {
  root = await mkdtemp(join(tmpdir(),'yoyodesk-delivery-')); await writeFile(join(root,'codex-idle-minutes'),'0');
  await start(); browser = await launchBrowser();
});
after(async () => { await browser?.close(); if (server) await stop(); await rm(root,{recursive:true,force:true}); });
async function post(body) {
  const r = await fetch(url+'/api/desk',{method:'POST',headers:{Origin:url,'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.equal(r.status,200); return r.json();
}
async function project(name) { const path=join(root,name); await post({action:'workspace',path,name}); return path; }
const message = (workspace,text,opts={}) => ({action:'message',agent:'codex',workspace,text,attachments:[],...opts});
const session = async id => (await fetch(url+'/api/sessions/'+id+'?view=full')).json();
async function until(check) { for(let i=0;i<100;i++) {const v=await check();if(v)return v;await delay(50);}assert.fail('等待回执超时'); }

test('取消的消息在 Web 重启并重放同一请求后不会恢复',async () => {
  const w=await project('cancel'); const sid='1'.repeat(32), id='2'.repeat(32);
  await post(message(w,'等待停止测试',{newSessionId:sid,clientMessageId:'3'.repeat(32)}));
  const follow=message(w,'不再执行',{session:sid,clientMessageId:id});
  try {
    await post(follow); await post({action:'queue-remove',session:sid,id});
    await stop(); await start(); await post(follow);
    const s=await session(sid); assert.equal(s.queue.length,0); assert.ok(!s.messages.some(m=>m.id===id));
  } finally { await post({action:'stop',session:sid}); await until(async()=>!(await session(sid)).running); }
});

test('项目排序和归档期间，已排队的消息在原会话继续执行，恢复后顺序不变', async () => {
  const path = await project('sidebar-archive');
  const first = (await post(message(path, '先前话题'))).sessions.find(s => s.workspace === path);
  await until(async () => !(await session(first.id)).running);
  const previous = await session(first.id);
  const active = (await post(message(path, '自动压缩测试'))).sessions.find(s => s.workspace === path && s.id !== first.id);
  await post(message(path, '原会话的第二条', {session: active.id}));
  await post({action: 'reorder-session', path, session: active.id, move: 'bottom'});
  const hidden = await post({action: 'archive-workspace', path, archived: true});
  assert.ok(hidden.archivedWorkspaces.includes(path));
  const final = await until(async () => {
    const value = await session(active.id);
    return !value.running && value.messages.length === 4 && value;
  });
  assert.equal(final.workspace, path);
  assert.equal(final.messages[2].text, '原会话的第二条');
  assert.equal(final.messages[3].runStatus, 'complete');
  assert.ok(!final.archived);
  const restored = await post({action: 'archive-workspace', path, archived: false});
  assert.deepEqual(restored.workspaceSessionOrder[path], [first.id, active.id]);
  assert.deepEqual(await session(first.id), previous);
});

test('归档时已排队的后续轮次仍执行，但不能再次驻留',async () => {
  const w=await project('archive'); await writeFile(join(root,'codex-idle-minutes'),'-1');
  try {
    const s=(await post(message(w,'自动压缩测试'))).sessions.find(s=>s.workspace===w);
    await post(message(w,'核对驻留进程',{session:s.id})); await post({action:'archive',session:s.id});
    const final=await until(async()=>{const v=await session(s.id);return !v.running&&v.messages.length===4&&v});
    assert.equal(final.archived,true);const reply=final.messages.at(-1); assert.equal(reply.runStatus,'complete'); assert.match(reply.text,/^\d+$/);
    await until(()=>{try{process.kill(Number(reply.text),0);return false;}catch(e){return e.code==='ESRCH';}});
  } finally { await writeFile(join(root,'codex-idle-minutes'),'0'); }
});

for (const action of ['重试','丢弃']) test(`首条失败后暂停后续消息，刷新后${action}解除暂停`,async () => {
  const page=await browser.newPage();const gate=Promise.withResolvers(); let posts=[];
  try {
    const w=await project('ordering-'+action); await page.goto(url); await page.getByRole('button',{name:'选择项目',exact:true}).click();
    await page.getByRole('menuitem',{name:'ordering-'+action,exact:true}).click();
    let fail=true;await page.route(/\/api\/desk\?/,async route=>{
      const req=route.request();if(req.method()==='POST'&&req.postDataJSON().action==='message') {
        const text=req.postDataJSON().text; posts.push(text);if(text==='第一条'&&fail){await gate.promise;return route.fulfill({status:503,json:{error:'暂时离线'}});}
      } return route.continue();
    });
    const input=page.getByRole('textbox',{name:'消息',exact:true}); await input.fill('第一条');await input.press('Enter');
    await page.locator('.userMessage .bubble').filter({hasText:'第一条'}).waitFor(); await input.fill('第二条');await input.press('Enter');
    await page.locator('[data-queue-id]').filter({hasText:'第二条'}).waitFor(); gate.resolve();
    const retry=page.getByRole('button',{name:'发送失败，点击重试'});await retry.waitFor();await page.reload();await retry.waitFor();
    await page.getByText('等待前一条消息处理',{exact:true}).waitFor();assert.deepEqual(posts,['第一条']);fail=false;
    await (action==='重试'?retry:page.getByRole('button',{name:'丢弃这条消息'})).click();
    const sid=new URL(page.url()).hash.slice(1);const expected=action==='重试'?['第一条','第二条']:['第二条'];
    await until(async()=>{const s=await session(sid);return s.workspace===w&&!s.running&&s.messages?.at(-2)?.text==='第二条';});
    assert.deepEqual((await session(sid)).messages.filter(m=>m.role==='user').map(m=>m.text),expected);
  } finally {gate.resolve();await page.close();}
});

test('丢弃临时会话的首条失败消息不清空下一条草稿和附件', async () => {
  const w = await project('discard-draft');
  const page = await browser.newPage();
  try {
    await page.addInitScript(path => sessionStorage.setItem('workspace',path), w);
    await page.goto(url);
    await page.route(/\/api\/desk\?/, route => route.request().method() === 'POST'
      ? route.fulfill({status:503,json:{error:'暂时离线'}}) : route.continue());
    const input = page.getByRole('textbox',{name:'消息',exact:true});
    await page.getByRole('button',{name:/^选择运行器和模型/}).waitFor();
    await input.fill('第一条'); await input.press('Enter');
    const discard = page.getByRole('button',{name:'丢弃这条消息'}); await discard.waitFor();
    await input.fill('尚未发送的新文字');
    await page.locator('input[type=file]').setInputFiles({name:'next.txt',mimeType:'text/plain',buffer:Buffer.from('next')});
    await page.getByRole('button',{name:'移除 next.txt'}).waitFor();
    await discard.click(); await page.waitForURL(url+'/');
    assert.equal(await input.inputValue(),'尚未发送的新文字');
    assert.ok(await page.getByRole('button',{name:'移除 next.txt'}).isVisible());
  } finally { await page.close(); }
});

test('超限附件保留在草稿中，移除后可发送',async () => {
  const w=await project('large-file');const page=await browser.newPage();try {
    const id=(await post(message(w,'已有会话'))).sessions.find(s=>s.workspace===w).id;
    await page.goto(url+'/#'+id); const input=page.getByRole('textbox',{name:'消息',exact:true});await input.fill('保留文字');
    await page.locator('input[type=file]').setInputFiles({name:'big.bin',mimeType:'application/octet-stream',buffer:Buffer.alloc(8*1024*1024+1)});
    await page.getByRole('alert').filter({hasText:'8 MiB'}).waitFor();await input.press('Enter');assert.equal(await input.inputValue(),'保留文字');
    await page.getByRole('button',{name:'移除 big.bin'}).click();await input.press('Enter');await until(async()=>(await session(id)).messages.at(-2)?.text==='保留文字');
  }finally{await page.close();}
});

test('插队前进度图片按分段归档，删除源文件后刷新仍可看',async()=>{
  const w=await project('steer-image');const file=join(root,'progress.png');const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
  await writeFile(file,png);const s=(await post(message(w,'进度截图：'+file))).sessions.find(s=>s.workspace===w);
  await until(async()=>(await session(s.id)).messages.at(-1).activity?.some(a=>a.kind==='commentary'));
  await post(message(w,'继续',{session:s.id,immediate:true}));const final=await until(async()=>{const v=await session(s.id);return !v.running&&v;});
  const progress=final.messages.find(m=>m.progressBeforeSteer);assert.ok(progress);await rm(file);
  const page=await browser.newPage();try{
    await page.goto(url+'/#'+s.id);await page.reload();const img=page.locator('[data-slot=saved-commentary] img').first(); await img.waitFor();
    const src=new URL(await img.getAttribute('src'),url);assert.equal(src.searchParams.get('message'),progress.id);
    const res=await fetch(src);assert.equal(res.status,200);assert.deepEqual(Buffer.from(await res.arrayBuffer()),png);
    src.searchParams.set('message',final.messages.at(-1).id);assert.equal((await fetch(src)).status,404);
  }finally{await page.close();}
});

test('空白助手会话重启后保留，同一目录的助手队列和 IM 入口互不影响', async () => {
  const create = async (name, agent) =>
    (await post({ action: 'create-personal', name, agent })).sessions.find(s => s.title === name);
  const web = await create('网页助手', 'codex');
  const other = await create('独立助手', 'pi');
  assert.equal(web.workspace, other.workspace);
  await stop();
  await start();
  assert.equal((await session(web.id)).title, '网页助手');
  assert.equal((await session(other.id)).agent, 'pi');
  const im = await session('personal-assistant');
  await post(message(web.workspace, '等待停止测试', { session: web.id }));
  try {
    await post(message(web.workspace, '网页队列消息', { session: web.id }));
    await post(message(other.workspace, '第二个会话', { session: other.id, agent: 'pi' }));
    const finished = await until(async () => {
      const data = await session(other.id);
      return !data.running && data.messages.length === 2 && data;
    });
    assert.equal(finished.messages[0].text, '第二个会话');
    assert.match(finished.messages[1].text, /Pi 测试回复/);
    assert.equal(finished.title, '独立助手');
    const busy = await session(web.id);
    assert.equal(busy.queue[0].text, '网页队列消息');
    assert.deepEqual(await session(im.id), im);
    for (const [id, status] of [[web.id, 409], [im.id, 400]]) {
      const res = await fetch(url + '/api/desk', {
        method: 'POST', headers: { Origin: url, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete-session', session: id }),
      });
      assert.equal(res.status, status);
    }
  } finally {
    const [queued] = (await session(web.id)).queue;
    if (queued) await post({ action: 'queue-remove', session: web.id, id: queued.id });
    await post({ action: 'stop', session: web.id });
    await until(async () => !(await session(web.id)).running);
  }
  const deleted = await post({ action: 'delete-session', session: other.id });
  assert.ok(!deleted.sessions.some(s => s.id === other.id));
  assert.ok(deleted.sessions.some(s => s.id === web.id));
});
