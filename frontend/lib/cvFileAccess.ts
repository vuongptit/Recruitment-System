import { assertCanonicalUuidV4, requestApi } from "./apiClientCore";
import { resolveFreshCvDownload } from "./recruiterCvAccess";

export type CvAccessScope = "candidate" | "recruiter";

export async function getCvFileUrl(scope: CvAccessScope, id: string, inline = true): Promise<string> {
  assertCanonicalUuidV4(id, scope === "candidate" ? "cvId" : "applicationId");
  const path = scope === "candidate" ? `/api/profile/cvs/${id}/download-url` : `/api/applications/${id}/cv/download-url`;
  const result = await resolveFreshCvDownload(async () => {
    const { data } = await requestApi<{ url: string; expiresAt: string }>(`${path}${inline ? "?inline=true" : ""}`, {
      method: "POST", privateData: true, maxRetries: 0,
    });
    return { ...data, cvId: id };
  });
  return result.url;
}

export async function openCvFileTab(scope: CvAccessScope, id: string): Promise<void> {
  const popup = window.open("about:blank", "_blank");
  if (!popup) throw new Error("Trình duyệt đã chặn cửa sổ xem CV. Hãy cho phép popup rồi thử lại.");
  popup.opener = null;
  try {
    popup.location.replace(await getCvFileUrl(scope, id));
  } catch (reason) {
    popup.close();
    throw reason;
  }
}
