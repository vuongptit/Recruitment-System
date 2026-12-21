export type CallAction = "STARTED" | "ACCEPTED" | "REJECTED" | "ENDED";
export interface CallSignal { action: CallAction; callId: string }

export function parseCallMessage(content: string): CallSignal | null {
  const match = /^\[CALL_(STARTED|ACCEPTED|REJECTED|ENDED)\] ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(content.trim());
  return match ? { action: match[1].toUpperCase() as CallAction, callId: match[2].toLowerCase() } : null;
}
