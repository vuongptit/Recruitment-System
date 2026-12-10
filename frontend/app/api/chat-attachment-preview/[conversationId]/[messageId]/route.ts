import { NextRequest } from "next/server";
import { serveChatAttachmentPreview } from "@/lib/chatAttachmentPreview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: NextRequest, { params }: { params: { conversationId: string; messageId: string } }) {
  return serveChatAttachmentPreview(params.conversationId, params.messageId, request.cookies.get("careerhub_token")?.value);
}
