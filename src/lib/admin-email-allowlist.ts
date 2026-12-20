import "server-only";

export const ADMIN_EMAIL_GATE_COOKIE = "dc_pod_email_gate";

export function hasAdminEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  return Boolean(normalized && (process.env.ADMIN_EMAILS ?? "").split(",")
    .some((allowed) => allowed.trim().toLowerCase() === normalized));
}
