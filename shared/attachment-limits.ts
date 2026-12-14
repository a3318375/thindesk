// Limits on a single workbench message (not on individual files).
export const maxMessageFiles = 32;
export const maxMessageFileBytes = 8 * 1024 * 1024;
export function attachmentLimitError(count: number, bytes: number) {
  return count > maxMessageFiles || bytes > maxMessageFileBytes ? '单条消息最多 32 个附件、合计 8 MiB' : undefined;
}
