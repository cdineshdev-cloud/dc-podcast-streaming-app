import { z } from "zod";
import { NextResponse } from "next/server";
import { ADMIN_EMAIL_GATE_COOKIE, hasAdminEmail } from "@/lib/admin-email-allowlist";

const emailBody = z.object({ email: z.string().trim().max(254).email() }).strict();
const response = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  if (!origin || (fetchSite && fetchSite !== "same-origin")) return response(400);
  let browserOrigin: URL;
  try { browserOrigin = new URL(origin); } catch { return response(400); }
  const host = request.headers.get("host") ?? new URL(request.url).host;
  if (browserOrigin.host !== host || !["http:", "https:"].includes(browserOrigin.protocol)) return response(400);
  if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") return response(415);
  const input = emailBody.safeParse(await request.json().catch(() => null));
  if (!input.success) return response(400);

  // This is only a UI precheck. It does not initialize Firebase, reveal the list,
  // or grant a session. The existing Google/Firebase session route stays authoritative.
  const email = input.data.email.toLowerCase();
  if (!hasAdminEmail(email)) return response(403);
  const accepted = new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  accepted.cookies.set(ADMIN_EMAIL_GATE_COOKIE, email, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/admin",
    maxAge: 5 * 60,
  });
  return accepted;
}
