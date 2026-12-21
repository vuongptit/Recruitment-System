import { API_PATHS, type ApiEnvelope, requestApi } from "./apiClient";

export interface ChatConversation {
	state_version?: number;
	read_last?: boolean;
	read_states?: ChatReadState[];
  id: string;
  title: string;
  is_group: boolean;
  can_video_call?: boolean;
  created_at: string;
  updated_at: string;
  last_message_at?: string;
  last_message_content?: string;
  members?: string[];
  company_id?: string;
  candidate_id?: string;
  active_company_members?: string[];
  unread_count?: number;
  avatar_url?: string;
  counterpart?: {
    user_id?: string;
    kind: "COMPANY" | "CANDIDATE";
    display_name: string;
    avatar_url?: string;
    company_id?: string;
  };
}

// Identity comes from each fresh authorized response, while read state must
// never roll back when an older HTTP snapshot follows a newer SSE event.
export function mergeChatConversationSnapshot(current: ChatConversation | undefined, snapshot: ChatConversation): ChatConversation {
  const merged = { ...current, ...snapshot };
  return current && (current.state_version ?? 0) > (snapshot.state_version ?? 0)
    ? { ...merged, read_last: current.read_last, unread_count: current.unread_count, state_version: current.state_version }
    : merged;
}

export async function createConversation(
  title: string,
  memberIds: string[],
  isGroup: boolean,
  signal?: AbortSignal,
  companyId?: string,
): Promise<ApiEnvelope<ChatConversation>> {
  const response = await requestApi<ChatConversation>(API_PATHS.chats, {
    method: "POST",
    privateData: true,
    signal,
    body: {
      title,
      member_ids: memberIds,
      is_group: isGroup,
      ...(companyId ? { company_id: companyId } : {}),
    },
    maxRetries: 0,
  });
  return response;
}

export interface ChatAttachment { file_id: string; filename: string; mime_type: string; bytes: number }

export interface ChatMessage {
  attachment?: ChatAttachment;
	state_version?: number;
  id: string;
  conversation_id: string;
  sender_id: string;
  sender_name?: string;
  content: string;
  created_at: string;
  client_message_id?: string;
  status?: "sending" | "sent" | "delivered" | "failed";
  error?: string;
}

export interface ChatReadState {
  conversation_id: string;
  user_id?: string;
  company_id?: string;
  read_last: boolean;
  last_message_id: string | null;
  state_version: number;
  read_at?: string;
  display_name?: string;
  avatar_url?: string;
  read_side_user_ids?: string[];
  legacy_ids?: string[];
}

export function mergeChatReadStates(current: ChatReadState[], incoming: ChatReadState[]): ChatReadState[] {
  const states = new Map(current.map(state => [state.company_id ?? state.user_id, state]));
  for (const state of incoming) {
    const key = state.company_id ?? state.user_id;
    if (!key) continue;
    const previous = states.get(key);
    if (!previous || state.state_version >= previous.state_version) {
      states.set(key, { ...previous, ...state,
        display_name: state.display_name || previous?.display_name,
        avatar_url: state.avatar_url || previous?.avatar_url,
      });
    }
  }
  return [...states.values()];
}

export function markChatConversationRead(conversationId: string) {
  return requestApi<ChatReadState>(`${API_PATHS.chats}/${encodeURIComponent(conversationId)}/read`, {
    method: "PATCH", privateData: true, maxRetries: 0,
  });
}

export function chatMessageCursor(message: ChatMessage) { return `${message.created_at}|${message.id}`; }

export function mergeConversationMessages(conversationId: string, current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const merged: ChatMessage[] = [];
  for (const message of [...current, ...incoming]) {
    if (message.conversation_id !== conversationId) continue;
    const matches = (existing: ChatMessage) => existing.id === message.id ||
      (!!message.client_message_id && existing.client_message_id === message.client_message_id);
    const index = merged.findIndex(matches);
    if (index === -1) merged.push(message);
    else {
      const matching = merged.filter(matches);
      const existing = matching.reduce((result, item) => ({ ...result, ...item }), merged[index]);
      // A late HTTP acknowledgement must not downgrade a socket-delivered message.
      const status = matching.some(item => item.status === "delivered") ? "delivered" : message.status ?? existing.status;
      merged[index] = { ...existing, ...message, status };
      // The HTTP ack can connect a temporary client ID to an earlier socket ID.
      for (let duplicate = merged.length - 1; duplicate > index; duplicate--) {
        if (matches(merged[duplicate])) merged.splice(duplicate, 1);
      }
    }
  }
  return merged.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id));
}

export function listChatMessages(conversationId: string, cursor?: string, signal?: AbortSignal) {
  return requestApi<ChatMessage[]>(`${API_PATHS.chats}/${encodeURIComponent(conversationId)}/messages`, {
    privateData: true, signal, query: { limit: 20, cursor },
  });
}

export function sendChatMessage(conversationId: string, content: string, clientMessageId: string, fileId?: string) {
  return requestApi<ChatMessage>(`${API_PATHS.chats}/${encodeURIComponent(conversationId)}/messages`, {
    method: "POST", privateData: true, maxRetries: 0,
    body: { content, client_message_id: clientMessageId, ...(fileId ? { file_id: fileId } : {}) },
  });
}

export { parseCallMessage } from "./callMessage";
