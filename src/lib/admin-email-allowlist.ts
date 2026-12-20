import "server-only";

export function hasAdminEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  return Boolean(normalized && (process.env.ADMIN_EMAILS ?? "").split(",")
    .some((allowed) => allowed.trim().toLowerCase() === normalized));
}
