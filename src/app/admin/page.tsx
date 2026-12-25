import { Suspense } from "react";
import { cookies } from "next/headers";
import { ADMIN_EMAIL_GATE_COOKIE, hasAdminEmail } from "@/lib/admin-email-allowlist";
import type { Metadata } from "next";
import { AdminDashboard } from "@/components/admin/admin-dashboard";
import { AdminEmailDialog } from "@/components/admin/admin-email-dialog";
import { AdminLogin } from "@/components/admin/admin-login";
import { getAdminSession } from "@/lib/auth";

export const metadata: Metadata = { title: "Admin", robots: { index: false, follow: false } };

async function AdminGate() {
  const session = await getAdminSession();
  if (session) return <AdminDashboard email={session.email} />;
  const configured = Boolean(process.env.NEXT_PUBLIC_FIREBASE_API_KEY && process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN && process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID && process.env.NEXT_PUBLIC_FIREBASE_APP_ID);
  if (!configured) return <AdminLogin chosenEmail="" />;
  const email = (await cookies()).get(ADMIN_EMAIL_GATE_COOKIE)?.value ?? "";
  if (!hasAdminEmail(email)) return <main className="admin-login"><AdminEmailDialog /></main>;
  return <AdminLogin chosenEmail={email} />;
}

export default function AdminPage() {
  return <Suspense fallback={<main className="admin-loading">Checking secure session…</main>}><AdminGate /></Suspense>;
}
