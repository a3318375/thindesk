export type AgentQuestion = {
  id: string;
  question: string;
  options?: { label: string; description?: string }[];
  secret?: boolean;
  allowCustom?: boolean;
  prefill?: string;
};
export type ApprovalDetails = {
  tool: "commandExecution" | "fileChange" | "permissions" | "confirm";
  command?: string;
  cwd?: string;
  grantRoot?: string;
  permissions?: string;
  network?: string;
};
export type AgentRequest = {
  id: string;
  kind: "question" | "approval";
  title: string;
  detail?: string;
  approvalDetails?: ApprovalDetails;
  questions: AgentQuestion[];
  status: "pending" | "answered" | "cancelled" | "expired";
  observedAt?: number;
  expiresAt?: number;
  answers?: Record<string, string>;
  approved?: boolean;
};
export type AgentResponse = {
  answers?: Record<string, string>;
  approved?: boolean;
  cancelled?: boolean;
};
