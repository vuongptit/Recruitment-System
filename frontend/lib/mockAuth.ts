import { NextRequest, NextResponse } from "next/server";

const mockUsers = {
  CANDIDATE: { id: "demo-candidate", email: "ungvien@careerhub.test", role: "CANDIDATE" },
  RECRUITER: { id: "demo-recruiter", email: "nhatuyendung@careerhub.test", role: "RECRUITER" },
  ADMIN: { id: "demo-admin", email: "quantri@careerhub.test", role: "ADMIN" },
} as const;

export async function mockAuthResponse(request: Request, action: "login" | "refresh" | "verify" | "logout") {
  if (process.env.MOCK_API !== "true") return null;
  const nextRequest = request as NextRequest;
  const current = nextRequest.cookies?.get("careerhub_mock_role")?.value;
  const body = action === "login" || action === "verify" ? await request.clone().json().catch(() => ({})) as Record<string, unknown> : {};
  const email = String(body.email || "").toLocaleLowerCase("vi");
  const role = action === "login"
    ? email.includes("admin") || email.includes("quantri") ? "ADMIN" : email.includes("recruit") || email.includes("tuyendung") ? "RECRUITER" : "CANDIDATE"
    : current && current in mockUsers ? current as keyof typeof mockUsers : "CANDIDATE";
  const user = mockUsers[role];
  const response = NextResponse.json({ data: action === "logout" ? { success: true } : { user }, meta: null });
  if (action === "login" || action === "verify") response.cookies.set("careerhub_mock_role", role, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 12 });
  return response;
}
