import { proxyAuthCookie } from "../../../../lib/authCookieProxy";
import { mockAuthResponse } from "../../../../lib/mockAuth";

export async function POST(req: Request) {
  return (await mockAuthResponse(req, "refresh")) ?? proxyAuthCookie(req, "refresh");
}
