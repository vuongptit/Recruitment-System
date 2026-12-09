import { requestApi } from "./apiClient";

export type EmailNotificationPreference = { userId: string; emailEnabled: 0 | 1 };
export async function getEmailNotificationPreference(signal?: AbortSignal) {
  return requestApi<EmailNotificationPreference>("/api/notifications/settings", { privateData: true, signal });
}
export async function setEmailNotificationPreference(emailEnabled: 0 | 1) {
  return requestApi<EmailNotificationPreference>("/api/notifications/settings", { method: "PATCH", privateData: true, body: { emailEnabled }, maxRetries: 0 });
}
