export interface OfferLinkSignal {
  offerId: string;
  applicationId: string;
}

export interface ParsedOfferLinkMessage {
  text: string;
  offerLink: OfferLinkSignal | null;
}

const OFFER_LINK_TAG_REGEX =
  /\s*\[OFFER_LINK:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]\s*$/i;

export function formatOfferNegotiateMessage(input: {
  offerId: string;
  applicationId: string;
  jobTitle: string;
  formattedSalary: string;
}): string {
  const title = input.jobTitle.trim() || "vị trí đã ứng tuyển";
  const salary = input.formattedSalary.trim();
  const intro = salary
    ? `Xin chào, mình muốn trao đổi và thương lượng lại thư mời nhận việc cho vị trí "${title}" (mức lương hiện tại: ${salary}).`
    : `Xin chào, mình muốn trao đổi và thương lượng lại thư mời nhận việc cho vị trí "${title}".`;
  return `${intro}\n[OFFER_LINK:${input.offerId}:${input.applicationId}]`;
}

export function parseOfferLinkMessage(content: string): ParsedOfferLinkMessage {
  const match = OFFER_LINK_TAG_REGEX.exec(content);
  if (!match) {
    return { text: content, offerLink: null };
  }
  const text = content.slice(0, match.index).trimEnd();
  return {
    text,
    offerLink: {
      offerId: match[1].toLowerCase(),
      applicationId: match[2].toLowerCase(),
    },
  };
}

export function stripOfferLinkTag(content: string): string {
  return parseOfferLinkMessage(content).text;
}

export function offerMessageHref(
  role: "CANDIDATE" | "RECRUITER" | "ADMIN",
  offerId: string,
  applicationId: string,
): string {
  if (role === "RECRUITER") {
    return `/recruiter/applications/${encodeURIComponent(applicationId)}/offer?edit=1`;
  }
  return `/candidate/offers/${encodeURIComponent(offerId)}`;
}
