import { NextResponse } from "next/server";
import { z } from "zod";
import { isJsonRequest, sameOrigin } from "@/lib/request-origin";
import { SESSION_COOKIE } from "@/lib/auth";
import { getFirebaseAdmin, isAllowedAdmin } from "@/lib/firebase/admin";

const bodySchema = z.object({ idToken: z.string().min(100).max(10000) }).strict();
const expiresIn = 60 * 60 * 24 * 5 * 1000;

const invalidTokenCodes = new Set([
  "auth/argument-error", "auth/invalid-id-token", "auth/id-token-expired",
  "auth/id-token-revoked", "auth/user-disabled", "auth/user-not-found",
]);

const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: "Invalid sign-in origin." }, 403);
  if (!isJsonRequest(request)) return json({ error: "Invalid sign-in content type." }, 415);
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return json({ error: "Invalid sign-in request." }, 400);

  try {
    const { idToken } = body.data;
    const { auth } = getFirebaseAdmin();
    const decoded = await auth.verifyIdToken(idToken);
    const now = Math.floor(Date.now() / 1000);
    if (now - decoded.auth_time > 5 * 60) return json({ error: "Please sign in again." }, 401);
    if (!isAllowedAdmin(decoded.email_verified === true ? decoded.email : undefined, decoded.admin)) {
      return json({ error: "This Google account is not an authorized administrator." }, 403);
    }

    // The account must still pass Firebase's revocation and disabled-user check before receiving a session.
    await auth.verifyIdToken(idToken, true);
    const sessionCookie = await auth.createSessionCookie(idToken, { expiresIn });
    const response = json({ ok: true });
    response.cookies.set(SESSION_COOKIE, sessionCookie, { maxAge: expiresIn / 1000, httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/" });
    return response;
  } catch (reason) {
    const code = typeof reason === "object" && reason !== null && "code" in reason ? reason.code : undefined;
    if (typeof code === "string" && invalidTokenCodes.has(code)) {
      return json({ error: "Please sign in again." }, 401);
    }
    console.error("Admin session service unavailable");
    return json({ error: "Admin sign-in is temporarily unavailable." }, 503);
  }
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return json({ error: "Invalid sign-out origin." }, 403);
  const response = json({ ok: true });
  response.cookies.set(SESSION_COOKIE, "", { maxAge: 0, httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/" });
  return response;
}
