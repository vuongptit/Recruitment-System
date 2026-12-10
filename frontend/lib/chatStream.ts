// One identity per browser tab, shared by SSE and typing requests.
let connectionId: string | undefined;
let connected = false;
let sequence = 0;
export function nextTypingSequence() { return ++sequence; }
export function chatConnectionId() { return connectionId ??= crypto.randomUUID(); }
export function chatStreamConnected() { return connected; }
export function setChatStreamConnected(value: boolean) {
  connected = value;
  window.dispatchEvent(new CustomEvent("chat_stream_status", { detail: { connected: value } }));
}
