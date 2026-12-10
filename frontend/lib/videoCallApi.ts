import { requestApi } from "./apiClientCore";

export interface VideoCallSnapshot {
  id: string;
  call_id?: string;
  conversation_id: string;
  status: "waiting" | "active" | "ended" | "WAITING" | "ACTIVE" | "ENDED";
  version: number;
  creator_id?: string;
  host_id?: string;
  creator_name?: string;
  avatar_url?: string;
  caller?: { display_name: string; avatar_url?: string };
  participants?: { user_id?: string; display_name?: string; avatar_url?: string; side?: string; joined?: boolean; rejected?: boolean; status?: string }[];
  participant_count?: number;
  can_join?: boolean;
  can_reject?: boolean;
  can_end?: boolean;
  ring_expires_at?: string;
}
export function isOpenCall(call: VideoCallSnapshot | null | undefined) {
  return !!call && ["waiting", "active"].includes(call.status.toLowerCase());
}
export function getConversationCall(id: string, signal?: AbortSignal) {
  return requestApi<VideoCallSnapshot | null>(`/api/calls/conversations/${encodeURIComponent(id)}/current`, { privateData: true, signal, maxRetries: 0 });
}
export function createConversationCall(id: string) {
  return requestApi<VideoCallSnapshot>(`/api/calls/conversations/${encodeURIComponent(id)}`, { method: "POST", body: {}, privateData: true, maxRetries: 0 });
}
export function respondVideoCall(id: string, action: "reject" | "leave" | "end") {
  return requestApi(`/api/calls/${encodeURIComponent(id)}/${action}`, { method: "POST", privateData: true, maxRetries: 0 });
}
