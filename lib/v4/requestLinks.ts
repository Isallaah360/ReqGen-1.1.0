/**
 * 6.4.1: Registry and the PA to the DG track movement only and never open a request's contents
 * (lib/permissions.ts ROUTE_DENIALS). After they send or correct their OWN request, ReqGen takes
 * them to My Requests instead of the request page, which their position cannot open.
 */
export function tracksOnly(role: string | null | undefined): boolean {
  const r = String(role || "").toLowerCase();
  return r === "registry" || r === "padg";
}

export function afterSendHref(requestId: string, role: string | null | undefined, requestNo?: string | null): string {
  if (tracksOnly(role)) return `/requests/mine?sent=${encodeURIComponent(requestNo || requestId)}`;
  return `/requests/${requestId}?updated=${Date.now()}`;
}

/** A request page (not new, mine or direct) */
export function requestIdFromPath(path: string): string | null {
  const m = /^\/requests\/([0-9a-f-]{36})(?:\/|\?|$)/i.exec(path || "");
  return m ? m[1] : null;
}

/**
 * Switches "Acting as" to Staff (as the top bar does) and opens the page. The database still decides
 * what Staff may open: only the person's own requests, or requests they handle.
 */
export async function openAsStaff(path: string): Promise<void> {
  const { switchActiveRole } = await import("@/lib/activeRole");
  await switchActiveRole("staff");
  try { window.dispatchEvent(new Event("reqgen-active-role-changed")); } catch { /* ignore */ }
  window.location.assign(path);
}
