/** Authenticated owner-only channel exposed by the assistant home plugin. */
export const ASSISTANT_CHANNEL = '/assistant-home'

/** One identity on the Host shared by every desktop connected to this Workspace.
 * @param workspaceId - Host-generated Workspace id.
 * @returns stable primary Session id, distinct from ids minted by ordinary Session creation.
 */
export function assistantId(workspaceId: string): string {
  return `assistant-${workspaceId}`
}
