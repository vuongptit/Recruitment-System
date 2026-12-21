let count = 0;
let requests = 0;
const listeners = new Set<() => void>();
export function subscribeLoading(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function loadingCount() { return count; }
export function requestCount() { return requests; }
export function beginLoading(source: "navigation" | "request" = "navigation") {
  if (source === "request") requests++; else count++; listeners.forEach(listener => listener());
  let ended = false;
  return () => { if (ended) return; ended = true; if (source === "request") requests = Math.max(0, requests - 1); else count = Math.max(0, count - 1); listeners.forEach(listener => listener()); };
}
