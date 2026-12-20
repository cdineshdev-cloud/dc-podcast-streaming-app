import { cookies } from "next/headers";
import { getFirebaseAdmin, isAllowedAdmin } from "@/lib/firebase/admin";

export const SESSION_COOKIE = "dc_podcast_admin";

export interface AdminSession {
  uid: string;
  email: string;
}

export async function getAdminSession(): Promise<AdminSession | null> {
  try {
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    if (!token) return null;
    const decoded = await getFirebaseAdmin().auth.verifySessionCookie(token, true);
    if (!isAllowedAdmin(decoded.email_verified === true ? decoded.email : undefined, decoded.admin)) return null;
    return { uid: decoded.uid, email: decoded.email ?? "Administrator" };
  } catch {
    return null;
  }
}

export async function requireAdmin(): Promise<AdminSession> {
  const session = await getAdminSession();
  if (!session) throw new Error("UNAUTHORIZED");
  return session;
}
