export function projectImagePath(url: string) {
  if (!url || /^(?:[a-z][\w+.-]*:|\/\/|\/(?:assets|api)\/|#)/i.test(url)) return;
  try {
    const path = decodeURIComponent(url.split(/[?#]/, 1)[0]);
    if (/\.(png|jpe?g|webp|gif)$/i.test(path)) return path;
  } catch { /* Incomplete Markdown link during streaming. */ }
}
