import { useState } from "react";
import { ApprovalCard, ToolApproval, ToolApprovalCode } from "@thindesk/ui";
import { deskRequest } from "../../api/desk";
import type { Message } from "../../../../shared/workspace";
import type {
  ApprovalDetails,
  AgentRequest,
  AgentResponse,
} from "../../../../shared/interactions";

// Earlier Codex workers stored reason, shell invocation and cwd in one string.
function approvalContent(request: AgentRequest) {
  let details = request.approvalDetails;
  let description = request.detail;
  if (!details && request.title === "操作授权" && description) {
    const match =
      /^(?:([^\n]+)\n)?((?:\/[^\s]+\/)?(?:bash|zsh|sh|dash) -[a-z]*c [^\n]+)(?:\n(\/[^\n]*))?$/.exec(
        description,
      );
    if (match) {
      details = { tool: "commandExecution", command: match[2], cwd: match[3] };
      description = match[1];
    }
  }
  const titles: Record<ApprovalDetails["tool"], string> = {
    commandExecution: "允许运行这条命令吗？",
    fileChange: "允许修改文件吗？",
    permissions: "允许申请的权限吗？",
    confirm: request.title,
  };
  const parameters = [];
  if (details?.command)
    parameters.push({
      id: "command",
      label: "命令",
      value: <ToolApprovalCode code={details.command} language="bash" />,
    });
  if (details?.cwd)
    parameters.push({ id: "cwd", label: "工作目录", value: details.cwd });
  if (details?.grantRoot)
    parameters.push({
      id: "root",
      label: "授权目录",
      value: details.grantRoot,
    });
  if (details?.permissions)
    parameters.push({
      id: "permissions",
      label: "申请权限",
      value: <ToolApprovalCode code={details.permissions} language="json" />,
    });
  if (details?.network)
    parameters.push({
      id: "network",
      label: "网络访问",
      value: <ToolApprovalCode code={details.network} language="json" />,
    });
  return {
    tool: details?.tool ?? request.title,
    title: details ? titles[details.tool] : request.title,
    description: description && (
      <span className="whitespace-pre-wrap">{description}</span>
    ),
    parameters,
    defaultOpen: parameters.length > 0,
  };
}

function Request({
  request,
  message,
  asyncQuestion = false,
}: {
  request: AgentRequest;
  message: Message;
  asyncQuestion?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function answer(response: AgentResponse) {
    if (busy || request.status !== "pending") return;
    setBusy(true);
    setError("");
    try {
      await deskRequest({
        action: asyncQuestion ? "answer-question" : "respond",
        session: location.hash.slice(1),
        message: message.id,
        request: request.id,
        ...response,
      });
    } catch (error) {
      setBusy(false);
      setError(error instanceof Error ? error.message : "提交失败");
    }
  }
  const pending = request.status === "pending";
  const closed = request.status === "cancelled" || request.status === "expired";
  const status = closed
    ? "rejected"
    : pending
      ? busy
        ? "submitting"
        : "pending"
      : "answered";
  const receipt = closed
    ? request.status === "expired"
      ? "请求已结束"
      : "请求已取消"
    : [
        "已回答",
        ...request.questions.flatMap((q) =>
          !q.secret && request.answers?.[q.id] ? [request.answers[q.id]] : [],
        ),
      ].join(" · ");
  return (
    <fieldset
      className="agentRequest"
      aria-label={request.title}
      disabled={request.kind === "question" && (busy || !pending)}
      aria-busy={busy && pending}
    >
      {request.kind === "approval" ? (
        <ToolApproval
          {...approvalContent(request)}
          status={
            pending
              ? busy
                ? "approving"
                : "pending"
              : request.approved
                ? "approved"
                : "denied"
          }
          labels={{
            allowOnce: "允许本次",
            deny: "拒绝",
            pending: "等待授权",
            approving: "正在提交",
            approved: "已允许操作",
            denied: closed ? receipt : "已拒绝操作",
            viewDetails: "查看详情",
          }}
          onApprove={() => void answer({ approved: true })}
          onDeny={() => void answer({ approved: false })}
        />
      ) : (
        <ApprovalCard
          title={request.title}
          description={
            request.detail && (
              <span className="whitespace-pre-wrap break-words">
                {request.detail}
              </span>
            )
          }
          status={status}
          result={pending ? undefined : receipt}
          questions={request.questions.map((q) => ({
            id: q.id,
            title: q.question,
            description: request.detail,
            multiline: !q.options?.length,
            options: q.options?.map((o) => ({ ...o, value: o.label })),
            allowCustom: q.allowCustom !== false || !q.options?.length,
            secret: q.secret,
            customPlaceholder: "补充回答",
          }))}
          defaultAnswers={Object.fromEntries(
            request.questions
              .filter((q) => q.prefill)
              .map((q) => [q.id, { selected: [], custom: q.prefill }]),
          )}
          labels={{
            title: "操作授权",
            submit: "提交回答",
            approve: "允许本次",
            reject: "拒绝",
            dismiss: "取消提问",
            inputRequired: "等待回答",
            submitting: "正在提交",
            approved: "已允许操作",
            rejected: closed ? receipt : "已拒绝操作",
            answered: "已回答",
            previousQuestion: "上一题",
            nextQuestion: "下一题",
            questionProgress: "第 {current} 题，共 {total} 题",
            customPlaceholder: "补充回答",
          }}
          onSubmit={(values) =>
            void answer({
              answers: Object.fromEntries(
                Object.entries(values).map(([id, v]) => [
                  id,
                  v.custom || v.selected[0] || "",
                ]),
              ),
            })
          }
          onDismiss={
            request.kind === "question" && pending
              ? () => void answer({ cancelled: true })
              : undefined
          }
        />
      )}
      {error && pending && <p role="alert">{error}</p>}
    </fieldset>
  );
}
export function AgentRequests({ message }: { message: Message }) {
  return (
    <>
      {message.requests?.map((request) => (
        <Request key={request.id} request={request} message={message} />
      ))}
      {message.activity
        ?.filter(
          (entry) => entry.kind === "question" && entry.questions?.length,
        )
        .map((entry) => {
          const reply = message.questionReplies?.[entry.id];
          return (
            <Request
              key={"async:" + entry.id}
              message={message}
              asyncQuestion
              request={{
                id: entry.id,
                kind: "question",
                title: "需要你的回答",
                questions: entry.questions!,
                status: reply?.cancelled
                  ? "cancelled"
                  : reply
                    ? "answered"
                    : "pending",
                answers: reply?.answers,
              }}
            />
          );
        })}
    </>
  );
}
