import { useState } from "react";
import { ApprovalCard, ToolApproval } from "@thindesk/ui";
import { deskRequest } from "../../api/desk";
import type { Message } from "../../../../shared/workspace";
import type {
  AgentRequest,
  AgentResponse,
} from "../../../../shared/interactions";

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
    if (busy) return;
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
  if (
    !pending &&
    (request.kind === "question" || request.status !== "answered")
  )
    return (
      <div className="agentReceipt" role="status">
        {request.status === "answered"
          ? "已回答"
          : request.status === "expired"
            ? "请求已结束"
            : "请求已取消"}
        {request.status === "answered" &&
          request.questions.map(
            (q) =>
              !q.secret &&
              request.answers?.[q.id] && (
                <span key={q.id}> · {request.answers[q.id]}</span>
              ),
          )}
      </div>
    );
  return (
    <fieldset
      className="agentRequest"
      aria-label={request.title}
      disabled={busy || !pending}
      aria-busy={busy && pending}
    >
      {request.kind === "approval" ? (
        <ToolApproval
          tool={request.title}
          title={request.detail || request.title}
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
            denied: "已拒绝操作",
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
          status={
            pending
              ? busy
                ? "submitting"
                : "pending"
              : request.approved
                ? "approved"
                : "rejected"
          }
          questions={request.questions.map((q) => ({
            id: q.id,
            title: q.question,
            description: request.detail,
            multiline: !q.options?.length,
            options: q.options?.map((o) => ({ ...o, value: o.label })),
            allowCustom: q.allowCustom !== false || !q.options?.length,
            secret: q.secret,
            autoAdvance: false,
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
            rejected: "已拒绝操作",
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
