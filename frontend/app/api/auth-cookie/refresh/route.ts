import { proxyAuthCookie } from "../../../../lib/authCookieProxy";

export async function POST(req: Request) {
  return proxyAuthCookie(req, "refresh");
}
