import { NextResponse } from "next/server";
import { z } from "zod";
import { SESSION_COOKIE } from "@/lib/auth";
import { getFirebaseAdmin, isAllowedAdmin } from "@/lib/firebase/admin";

const bodySchema = z.object({ idToken: z.string().min(100).max(10000) });
const expiresIn = 60 * 60 * 24 * 5 * 1000;

export async function POST(request: Request) {
  try {
    const { idToken } = bodySchema.parse(await request.json());
    const admin = getFirebaseAdmin();
    const decoded = await admin.auth.verifyIdToken(idToken, true);
    const now = Math.floor(Date.now() / 1000);
    if (now - decoded.auth_time > 5 * 60) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
    if (!isAllowedAdmin(decoded.email_verified === true ? decoded.email : undefined, decoded.admin)) return NextResponse.json({ error: "This Google account is not an authorized administrator." }, { status: 403 });
    const sessionCookie = await admin.auth.createSessionCookie(idToken, { expiresIn });
    const response = NextResponse.json({ ok: true });
    response.cookies.set(SESSION_COOKIE, sessionCookie, { maxAge: expiresIn / 1000, httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/" });
    return response;
  } catch {
    return NextResponse.json({ error: "Unable to create an admin session." }, { status: 401 });
  }
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, "", { maxAge: 0, httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/" });
  return response;
}
