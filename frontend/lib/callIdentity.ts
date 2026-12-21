export function callParticipantName(identity: string, livekitName: string | undefined, local: boolean, names: Record<string, string>): string {
  const resolved = names[identity]?.trim();
  if (resolved) return resolved;
  if (names["*"] === "scoped") return local ? "Bạn" : "Người tham gia";
  const fallback = livekitName?.trim() || "";
  if (fallback && fallback !== identity && !/^[0-9a-f]{8}(?:-[0-9a-f-]+)?$/i.test(fallback)) return fallback;
  return local ? "Bạn" : "Người tham gia";
}
