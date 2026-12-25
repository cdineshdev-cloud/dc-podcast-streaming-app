import { isJsonRequest, sameOrigin } from "@/lib/request-origin";
import { NextResponse } from "next/server";

/** Administrative content, upload signatures and errors must not be retained
 * by browser/shared caches. Keep this explicit even on failed auth requests. */
export function adminJson(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
}

// Browser session cookies authenticate a request, not its intent. Every
// mutation must originate in this app; reject even same-site sibling origins.
export function adminMutationError(request: Request, requireJson = true): Response | null {
  if (!sameOrigin(request)) return adminJson({ error: "Invalid request origin." }, 403);
  if (requireJson && !isJsonRequest(request)) return adminJson({ error: "Invalid request content type." }, 415);
  return null;
}
