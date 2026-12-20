import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminDashboard } from "@/components/admin/admin-dashboard";
import { AdminLogin } from "@/components/admin/admin-login";
import { getAdminSession } from "@/lib/auth";

export const metadata: Metadata = { title: "Admin", robots: { index: false, follow: false } };

async function AdminGate() {
  const session = await getAdminSession();
  return session ? <AdminDashboard email={session.email} /> : <AdminLogin />;
}

export default function AdminPage() {
  return <Suspense fallback={<main className="admin-loading">Checking secure session…</main>}><AdminGate /></Suspense>;
}
