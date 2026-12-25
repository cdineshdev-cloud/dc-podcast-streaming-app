// Check the exact actual origin before processing browser-authenticated writes.
// request.json() also parses text/plain, which an origin can submit without
// a CORS preflight; SameSite alone cannot distinguish same-site siblings.
export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  if (!origin || (fetchSite && fetchSite !== "same-origin")) return false;
  try {
    const requestUrl = new URL(request.url);
    const browserOrigin = new URL(origin);
    // Next may normalize the internal request URL hostname (for example,
    // 127.0.0.1 to localhost). Compare the actual HTTP Host and transport
    // scheme from Next's request URL rather than reading raw forwarded headers.
    const host = request.headers.get("host") ?? requestUrl.host;
    return origin === browserOrigin.origin && browserOrigin.host === host
      && browserOrigin.protocol === requestUrl.protocol
      && ["http:", "https:"].includes(browserOrigin.protocol);
  } catch { return false; }
}

export function isJsonRequest(request: Request) {
  return request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() === "application/json";
}
