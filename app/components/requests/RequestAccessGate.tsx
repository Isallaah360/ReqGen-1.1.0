"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { ShieldAlert } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { getActiveRole } from "@/lib/activeRole";
import { openAsStaff } from "@/lib/v4/requestLinks";
import { evaluateRequestAccess, type RequestAccessFacts, type RequestAccessReason } from "@/lib/requestAccess";
import { tellViewerPaperDenied } from "@/lib/v4/paperReview";

type GateState =
  | { phase: "checking" }
  | { phase: "allowed" }
  | { phase: "denied"; reason: RequestAccessReason | "not-found" };

const DENIAL_TEXT: Record<string, string> = {
  "registry-movement-only":
    "The Registry role tracks request movement only. Use Registry → Request Tracking to see where this request is, who acted on it and when. To open your own requests, switch your working role to Staff.",
  "not-involved":
    "You can open a request's full details only if you created it, it has been routed to you for approval or processing, or you have already acted on it.",
  "not-found": "This request does not exist, or you do not have permission to see it.",
};

/**
 * Wrap any page or panel that shows a request's full content. The children are
 * not rendered (and so fetch nothing) until the access rule in
 * lib/requestAccess.ts has passed for the signed-in user in their active role.
 */
export default function RequestAccessGate({ requestId, children }: { requestId: string | null | undefined; children: ReactNode }) {
  const [state, setState] = useState<GateState>({ phase: "checking" });

  useEffect(() => {
    let alive = true;
    async function check() {
      if (!requestId) { setState({ phase: "denied", reason: "not-found" }); return; }
      setState({ phase: "checking" });
      const { data: auth } = await supabase.auth.getUser();
      const user = auth.user;
      if (!user) { if (alive) setState({ phase: "denied", reason: "not-involved" }); return; }

      const [requestRes, historyRes, active, profile, directRes] = await Promise.all([
        supabase
          .from("requests")
          .select("created_by,current_owner,current_stage,status,assigned_account_officer_id,assigned_account_officer_user_id")
          .eq("id", requestId)
          .maybeSingle(),
        supabase.from("request_history").select("action_by").eq("request_id", requestId).limit(1000),
        getActiveRole(user.id),
        supabase.from("profiles").select("role").eq("id", user.id).maybeSingle(),
        // v4.7.0: the people a Direct request was sent to may open it (read only), like the person holding it.
        supabase.from("reqgen_direct_recipients").select("user_id").eq("request_id", requestId).eq("user_id", user.id).limit(1),
      ]);
      if (!alive) return;
      if (requestRes.error || !requestRes.data) { setState({ phase: "denied", reason: "not-found" }); tellViewerPaperDenied(requestId); return; }

      const decision = evaluateRequestAccess({
        request: requestRes.data as RequestAccessFacts,
        userId: user.id,
        activeRole: active?.active_role_key || String(profile.data?.role || "staff"),
        actorIds: ((historyRes.data || []) as Array<{ action_by?: string | null }>).map((row) => row.action_by),
        directReceiver: !directRes.error && (directRes.data || []).length > 0,
      });
      setState(decision.allowed ? { phase: "allowed" } : { phase: "denied", reason: decision.reason });
      // 6.4.0 (A3): inside the paper viewer, say plainly that this paper cannot be opened by this person
      if (!decision.allowed) tellViewerPaperDenied(requestId);
    }
    queueMicrotask(() => { void check(); });
    const recheck = () => { void check(); };
    window.addEventListener("reqgen-active-role-changed", recheck);
    return () => { alive = false; window.removeEventListener("reqgen-active-role-changed", recheck); };
  }, [requestId]);

  if (state.phase === "checking") {
    return <div className="rg-gate rg-gate-checking" role="status">Checking your access to this request…</div>;
  }
  if (state.phase === "denied") {
    return (
      <section className="rg-gate" role="alert">
        <ShieldAlert size={28} aria-hidden="true" />
        <div>
          <h2>Request details are restricted</h2>
          <p>{DENIAL_TEXT[state.reason] || DENIAL_TEXT["not-involved"]}</p>
          <div className="rg-page-actions">
            {state.reason === "registry-movement-only" ? <button type="button" className="rg-btn rg-btn-primary" onClick={() => { void openAsStaff(window.location.pathname + window.location.search).catch(() => undefined); }}>Open as Staff</button> : null}
            <Link href="/requests/mine" className={`rg-btn ${state.reason === "registry-movement-only" ? "rg-btn-secondary" : "rg-btn-primary"}`}>My Requests</Link>
            <Link href="/approvals/inbox" className="rg-btn rg-btn-secondary">My Approvals</Link>
          </div>
        </div>
      </section>
    );
  }
  return <>{children}</>;
}
