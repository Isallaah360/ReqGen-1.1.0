"use client";

import { logPrint } from "@/lib/v4/reports";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import SignatureInk from "@/app/components/ui/SignatureInk";
import QRCode from "qrcode";
import { printA4Sheet, useA4Fit } from "@/lib/printA4";
import RequestAccessGate from "@/app/components/requests/RequestAccessGate";
import { supabase } from "@/lib/supabaseClient";
import { signedAsLabel } from "@/lib/roles";
import DirectPrint from "./DirectPrint";
import { isReviewCopy, tellViewerPaperShown } from "@/lib/v4/paperReview";
import type { DirectPerson } from "@/lib/directLetter";

type Req = {
  id: string;
  request_no: string;
  title: string;
  details: string;
  amount: number | null;

  created_by: string;
  dept_id: string;
  dept_name: string | null;

  subhead_id: string | null;
  subhead_code: string | null;
  subhead_name: string | null;
  approved_allocation: number | null;
  reserved_amount: number | null;
  expenditure: number | null;
  balance: number | null;

  current_stage: string;
  status: string;
  created_at: string;

  request_type: "Official" | "Personal" | string;
  personal_category:
  | "Fund"
  | "Leave"
  | "Contract Renewal"
  | "Resignation"
  | "Others"
  | "NonFund"
  | string
  | null;

  requester_name: string | null;
  requester_comment: string | null;
  requester_signature_snapshot: string | null;

  checked_by_name: string | null;
  checked_comment: string | null;
  checked_signature_snapshot: string | null;

  hr_name: string | null;
  hr_comment: string | null;
  hr_signature_snapshot: string | null;

  dg_name: string | null;
  dg_comment: string | null;
  dg_signature_snapshot: string | null;

  account_name: string | null;
  account_comment: string | null;
  account_signature_snapshot: string | null;

  assigned_account_officer_name: string | null;
};

type Hist = {
  id: string;
  action_type: string | null;
  comment: string | null;
  to_stage: string | null;
  from_stage: string | null;
  created_at: string;
  actor_name: string | null;
  signature_url: string | null;
  actor_role_key: string | null;
  actor_role_name: string | null;
  actor_signature_url: string | null;
};

type ProfileMini = {
  id: string;
  role: string | null;
};

type ProfileRole = {
  id: string;
  profile_id: string;
  role_key: string;
  role_name: string;
  is_primary: boolean;
  is_active: boolean;
};

function roleKey(role: string | null | undefined) {
  return (role || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/_/g, "");
}

function normalize(v: string | null | undefined) {
  return (v || "").toLowerCase().replace(/[^a-z]/g, "");
}

function stageKey(stage: string | null | undefined) {
  const key = (stage || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/_/g, "");
  // v4: the PO stage is now PD (Program Director). Old records still say PO.
  return key === "PO" || key === "PROGRAMOFFICER" || key === "PROGRAMMEOFFICER" ? "PD" : key;
}

function naira(n: number | null | undefined) {
  return `₦${Number(n || 0).toLocaleString()}`;
}

function formatDate(d: string | null | undefined) {
  if (!d) return "";
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function getPublicSignatureUrl(value: string | null | undefined) {
  const raw = (value || "").trim();
  if (!raw) return null;

  if (
    raw.startsWith("http://") ||
    raw.startsWith("https://") ||
    raw.startsWith("data:image/") ||
    raw.startsWith("blob:")
  ) {
    return raw;
  }

  const cleaned = raw.replace(/^signatures\//, "").replace(/^\/+/, "");
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;

  if (!base) return null;

  return `${base}/storage/v1/object/public/signatures/${cleaned}`;
}

function isCompletedOrPaid(status: string | null | undefined, stage?: string | null) {
  const s = (status || "").trim().toLowerCase();
  const stg = stageKey(stage);

  return (
    stg === "COMPLETED" ||
    s === "paid" ||
    s === "completed" ||
    s.includes("paid") ||
    s.includes("completed") ||
    s.includes("closed")
  );
}

function hasAnyRole(roleSet: Set<string>, keys: string[]) {
  return keys.some((k) => roleSet.has(roleKey(k)));
}

function isAccountRole(rk: string) {
  return ["account", "accounts", "accountofficer", "pvsigner", "pvcountersigner"].includes(rk);
}

function canRolePrintRequest(roleSet: Set<string>, req: Req | null) {
  if (!req) return false;

  const isOfficial = normalize(req.request_type) === "official";
  const isPersonalFund =
    normalize(req.request_type) === "personal" && normalize(req.personal_category) === "fund";
  const isPersonalOther = normalize(req.request_type) === "personal" && !isPersonalFund;

  if (hasAnyRole(roleSet, ["admin", "auditor"])) return true;
  if (roleSet.has("ownrequest")) return true;

  const hasAccount = Array.from(roleSet).some(isAccountRole);
  const hasHR = hasAnyRole(roleSet, ["hr", "hrofficer1", "hrofficer2", "hrofficer3"]);

  if (isOfficial) return hasAccount;
  if (isPersonalFund) return hasAccount || hasHR;
  if (isPersonalOther) return hasHR;

  return false;
}

function roleCapacity(h: Hist | null | undefined, fallback: string) {
  return signedAsLabel(h?.actor_role_name || h?.actor_role_key) || fallback;
}

function histSignatureUrl(h: Hist | null | undefined, fallback: string | null | undefined) {
  return getPublicSignatureUrl(h?.actor_signature_url || h?.signature_url || fallback);
}

/**
 * v3.1.6: an approval step is any forward decision — "Approve", "Approved",
 * "Recommend", "Forward", "Endorse", "Checked", "Treat" — never a rejection,
 * a return, a comment or an attachment check.
 */
function isApproveHistory(h: Hist) {
  const action = normalize(h.action_type);
  if (!action) return false;
  if (/reject|return|declin|cancel|withdraw|comment|attachment|submit|create|view/.test(action)) return false;
  return /approv|recommend|forward|endors|check|treat|confirm|verif|authori/.test(action);
}

function isRoleOneOf(h: Hist, keys: string[]) {
  const rk = roleKey(h.actor_role_key || h.actor_role_name || "");
  return keys.map(roleKey).includes(rk);
}

function isStageOneOf(value: string | null | undefined, stages: string[]) {
  const s = stageKey(value);
  return stages.map(stageKey).includes(s);
}

function findLatestHistory(history: Hist[], predicate: (h: Hist) => boolean): Hist | null {
  return history.find(predicate) || null;
}

function requestCategoryLabel(req: Req | null) {
  if (!req) return "—";

  if (normalize(req.request_type) === "official") return "Official";

  if (normalize(req.personal_category) === "fund") return "Personal Fund";

  const cat = (req.personal_category || "").trim();
  if (cat && normalize(cat) !== "nonfund") return `Personal ${cat}`;

  return "Personal Other";
}

function PrintRequestPageContent() {
  const router = useRouter();
  const params = useParams();
  const id = typeof params?.id === "string" ? params.id : "";

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const [me, setMe] = useState<ProfileMini | null>(null);
  const [myRoles, setMyRoles] = useState<ProfileRole[]>([]);
  const [req, setReq] = useState<Req | null>(null);
  // v4.1.2: B/D, expenditure and C/D as the approving officer confirmed them.
  const [budgetLine, setBudgetLine] = useState<{ allocation_bd: number; expenditure: number; balance_cd: number } | null>(null);
  const [history, setHistory] = useState<Hist[]>([]);
  const sheetRef = useRef<HTMLElement>(null);
  // v4.7.0: page 2, every comment made on the request on its way (page 1 is unchanged)
  const trailRef = useRef<HTMLElement>(null);
  const [isOwner, setIsOwner] = useState(false);
  // v4.1: QR check code — opens the public check page for this letter.
  const [qr, setQr] = useState("");
  useEffect(() => {
    if (!id) return;
    let alive = true;
    void QRCode.toDataURL(`${window.location.origin}/check/r/${id}`, { errorCorrectionLevel: "M", margin: 2, width: 240, color: { dark: "#000000", light: "#ffffff" } })
      .then((url) => { if (alive) setQr(url); }).catch(() => undefined);
    return () => { alive = false; };
  }, [id]);

  const roleSet = useMemo(() => {
    const set = new Set<string>();

    if (me?.role) set.add(roleKey(me.role));

    myRoles.forEach((r) => {
      if (r.is_active) set.add(roleKey(r.role_key));
    });

    if (isOwner) set.add("ownrequest");

    return set;
  }, [me, myRoles, isOwner]);

  const isOfficial = useMemo(() => {
    return normalize(req?.request_type) === "official";
  }, [req?.request_type]);

  const isPersonalFund = useMemo(() => {
    return normalize(req?.request_type) === "personal" && normalize(req?.personal_category) === "fund";
  }, [req?.request_type, req?.personal_category]);

  const isPersonalOther = useMemo(() => {
    return normalize(req?.request_type) === "personal" && !isPersonalFund;
  }, [req?.request_type, isPersonalFund]);

  const isPersonal = useMemo(() => {
    return normalize(req?.request_type) === "personal";
  }, [req?.request_type]);

  const requiresAccountLine = useMemo(() => {
    return isOfficial || isPersonalFund;
  }, [isOfficial, isPersonalFund]);


  const requestIsCompletedForPrint = useMemo(() => {
    return isCompletedOrPaid(req?.status, req?.current_stage);
  }, [req?.status, req?.current_stage]);

  const checkedHistory = useMemo(() => {
    return findLatestHistory(history, (h) => {
      if (!isApproveHistory(h)) return false;

      if (
        isRoleOneOf(h, [
          "po",
          "pd",
          "dod",
          "director",
          "dinadmin",
          "dinadmin1",
          "dinadmin2",
          "dinadmin3",
          "registrar",
          "hod",
        ])
      ) {
        return true;
      }

      return isStageOneOf(h.from_stage, ["PD", "DOD", "Director", "DIN Admin", "Registrar", "HOD"]);
    });
  }, [history]);

  const hrHistory = useMemo(() => {
    return findLatestHistory(history, (h) => {
      if (!isApproveHistory(h)) return false;

      return (
        isRoleOneOf(h, ["hr", "hrofficer1", "hrofficer2", "hrofficer3"]) &&
        isStageOneOf(h.from_stage, ["HR"])
      );
    });
  }, [history]);

  const dgHistory = useMemo(() => {
    return findLatestHistory(history, (h) => {
      if (!isApproveHistory(h)) return false;

      return isRoleOneOf(h, ["dg"]) || isStageOneOf(h.from_stage, ["DG"]);
    });
  }, [history]);

  const accountHistory = useMemo(() => {
    return findLatestHistory(history, (h) => {
      if (!isApproveHistory(h)) return false;

      return (
        isRoleOneOf(h, ["account", "accounts", "accountofficer"]) ||
        isStageOneOf(h.from_stage, ["Account"])
      );
    });
  }, [history]);

  const hrFilingHistory = useMemo(() => {
    return findLatestHistory(history, (h) => {
      if (!isApproveHistory(h)) return false;

      return isStageOneOf(h.from_stage, ["HR Filing"]) || isStageOneOf(h.to_stage, ["Completed"]);
    });
  }, [history]);

  const sigRequester = useMemo(() => {
    return getPublicSignatureUrl(req?.requester_signature_snapshot);
  }, [req?.requester_signature_snapshot]);

  const sigHR = useMemo(() => {
    return histSignatureUrl(hrHistory, req?.hr_signature_snapshot);
  }, [hrHistory, req?.hr_signature_snapshot]);

  const sigDG = useMemo(() => {
    return histSignatureUrl(dgHistory, req?.dg_signature_snapshot);
  }, [dgHistory, req?.dg_signature_snapshot]);

  const sigAccount = useMemo(() => {
    return histSignatureUrl(accountHistory, req?.account_signature_snapshot);
  }, [accountHistory, req?.account_signature_snapshot]);

  // v3.1.6: ONE source for the "Checked by" line — the reviewing officer
  // (PD/DOD/HOD/Director/DIN Admin/Registrar), or HR on personal requests.
  // v3.1.10: "Checked by" is the officer who reviewed the request before the
  // DG (PD / DOD / HOD / Director / DIN Admin / Registrar), HR on personal
  // requests, and — when the route has no reviewing step (e.g. the HOD post is
  // vacant and the step was skipped) — the Account Officer who checked and
  // treated it against the budget. The line is never left blank once treated.
  const checkedLine = useMemo(() => {
    const step = checkedHistory || (isPersonal ? hrHistory : null) || hrHistory || accountHistory;
    const fallback = step === accountHistory ? "Account Officer" : step === hrHistory ? "HR" : "Reviewer";
    return {
      name: step?.actor_name || req?.checked_by_name || (isPersonal ? req?.hr_name : null) || "",
      capacity: step ? roleCapacity(step, fallback) : "",
      sigUrl: step ? histSignatureUrl(step, step === checkedHistory ? req?.checked_signature_snapshot : step === hrHistory ? req?.hr_signature_snapshot : null) : null,
      date: step?.created_at ? formatDate(step.created_at) : "",
    };
  }, [accountHistory, checkedHistory, hrHistory, isPersonal, req?.checked_by_name, req?.checked_signature_snapshot, req?.hr_name, req?.hr_signature_snapshot]);

  useA4Fit(sheetRef, [req, history, loading]);
  // 6.4.0 (A3): opened inside the paper viewer: no menu, no Print button, and the viewer is told
  // once the whole paper (names, signatures, comments) is on the screen.
  const [reviewCopy, setReviewCopy] = useState(false);
  useEffect(() => {
    if (!isReviewCopy()) return;
    document.documentElement.classList.add("rg-review");
    queueMicrotask(() => setReviewCopy(true));
  }, []);
  // 6.4.6: inside the paper viewer ("Full paper"), whoever the access gate let in may READ the paper:
  // the officer holding it (the DG, or the officer acting for him), anyone who acted on it, its Account
  // Officer and the requester. Printing a finished request keeps the position rule below.
  const canOpenPrintPage = useMemo(() => {
    return reviewCopy || canRolePrintRequest(roleSet, req);
  }, [roleSet, req, reviewCopy]);
  useEffect(() => {
    if (!reviewCopy || loading || !req || !canOpenPrintPage) return;
    const t = window.setTimeout(() => tellViewerPaperShown("request", req.id), 700);
    return () => window.clearTimeout(t);
  }, [reviewCopy, loading, req, history, canOpenPrintPage]);
  useA4Fit(trailRef, [req, history, loading]);
  const trail = useMemo(() => [...history].reverse().filter((h) => {
    const a = String(h.action_type || "").toLowerCase();
    return !/attachment|print|viewed|opened/.test(a) && (a.startsWith("submit") || !!String(h.comment || "").trim());
  }), [history]);

  const sigHRFiling = useMemo(() => {
    return histSignatureUrl(hrFilingHistory, null);
  }, [hrFilingHistory]);

  const load = useCallback(
    async (options?: { silent?: boolean }) => {
      if (options?.silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      setMsg(null);

      if (!id) {
        setMsg("Invalid request ID.");
        setLoading(false);
        setRefreshing(false);
        return null;
      }

      const { data: auth } = await supabase.auth.getUser();

      if (!auth.user) {
        router.push("/login");
        return null;
      }

      const [profRes, rolesRes] = await Promise.all([
        supabase.from("profiles").select("id,role").eq("id", auth.user.id).maybeSingle(),

        supabase
          .from("profile_roles")
          .select("id,profile_id,role_key,role_name,is_primary,is_active")
          .eq("profile_id", auth.user.id)
          .eq("is_active", true),
      ]);

      if (profRes.error || !profRes.data) {
        setMsg("Failed to load your profile: " + (profRes.error?.message || "Profile not found."));
        setLoading(false);
        setRefreshing(false);
        return null;
      }

      const myProfile = profRes.data as ProfileMini;
      const activeRoles = (rolesRes.data || []) as ProfileRole[];

      setMe(myProfile);
      setMyRoles(activeRoles);

      const nextRoleSet = new Set<string>();

      if (myProfile.role) nextRoleSet.add(roleKey(myProfile.role));

      activeRoles.forEach((r) => {
        if (r.is_active) nextRoleSet.add(roleKey(r.role_key));
      });

      const { data: printRows, error: rErr } = await supabase.rpc("get_print_request_detail", {
        p_request_id: id,
      });

      if (rErr) {
        setMsg("Failed to load request: " + rErr.message);
        setReq(null);
        setHistory([]);
        setLoading(false);
        setRefreshing(false);
        return null;
      }

      const reqRow = Array.isArray(printRows)
        ? (printRows[0] as Req | undefined)
        : (printRows as Req | undefined);

      if (!reqRow) {
        setMsg("Request not found or you do not have access.");
        setReq(null);
        setHistory([]);
        setLoading(false);
        setRefreshing(false);
        return null;
      }

      // v3.1.6: the requester may print and save their own completed request.
      const ownerRes = await supabase.from("requests").select("created_by").eq("id", id).maybeSingle();
      const ownsRequest = !!ownerRes.data?.created_by && ownerRes.data.created_by === myProfile.id;
      setIsOwner(ownsRequest);
      if (ownsRequest) nextRoleSet.add("ownrequest");

      setReq(reqRow);
      const line = await supabase.from("reqgen_request_budget_lines").select("allocation_bd,expenditure,balance_cd").eq("request_id", id).maybeSingle();
      setBudgetLine(line.error || !line.data ? null : (line.data as { allocation_bd: number; expenditure: number; balance_cd: number }));

      if (!isReviewCopy() && !canRolePrintRequest(nextRoleSet, reqRow)) {
        setMsg("Access denied. You do not have permission to print this request type.");
        setLoading(false);
        setRefreshing(false);
        return {
          req: reqRow,
          history: [] as Hist[],
          roleSet: nextRoleSet,
        };
      }

      // 6.4.0 (A3): the read-only review copy opens at any stage; printing still needs a completed request.
      if (!isCompletedOrPaid(reqRow.status, reqRow.current_stage) && !isReviewCopy()) {
        setMsg("Printing is allowed only after the request has been completed or paid.");
        setLoading(false);
        setRefreshing(false);
        return {
          req: reqRow,
          history: [] as Hist[],
          roleSet: nextRoleSet,
        };
      }

      const { data: histRows, error: histErr } = await supabase
        .from("request_history")
        .select(
          "id,action_type,comment,to_stage,from_stage,created_at,actor_name,signature_url,actor_role_key,actor_role_name,actor_signature_url"
        )
        .eq("request_id", id)
        .order("created_at", { ascending: false });

      if (histErr) {
        setMsg("Failed to load request history: " + histErr.message);
        setHistory([]);
        setLoading(false);
        setRefreshing(false);
        return {
          req: reqRow,
          history: [] as Hist[],
          roleSet: nextRoleSet,
        };
      }

      const historyRows = (histRows || []) as Hist[];
      setHistory(historyRows);

      setLoading(false);
      setRefreshing(false);

      return {
        req: reqRow,
        history: historyRows,
        roleSet: nextRoleSet,
      };
    },
    [id, router]
  );

  useEffect(() => {
    queueMicrotask(() => { void load(); });

    const refreshOnFocus = () => {
      load({ silent: true });
    };

    const refreshOnVisible = () => {
      if (document.visibilityState === "visible") {
        load({ silent: true });
      }
    };

    window.addEventListener("focus", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshOnVisible);

    return () => {
      window.removeEventListener("focus", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshOnVisible);
    };
  }, [load]);

  useEffect(() => {
    document.title = req?.request_no || "request-print";
  }, [req?.request_no]);

  const printTitle = useMemo(() => {
    if (isPersonalFund) return "Personal Fund Request";
    if (isPersonalOther) return "Personal Request";
    return "Request for Fund";
  }, [isPersonalFund, isPersonalOther]);

  const amountText = useMemo(() => {
    if (isPersonalOther) return "Not Applicable";
    return naira(req?.amount);
  }, [isPersonalOther, req?.amount]);

  const backPath = "/requests/mine";
  const backLabel = "Back to My Requests";

  const ready = useMemo(() => {
    if (!req) return false;

    const requesterReady = !!req.requester_name && !!sigRequester;
    // The Recommended-by signature belongs to the Official workflow only.
    // Personal Leave, Personal Fund and Personal Other requests are reviewed by HR and DG,
    // therefore an intentionally unused department-review line must not block printing.
    const checkedReady = isOfficial ? !!checkedLine.name && !!checkedLine.sigUrl : true;
    const dgReady = !!(dgHistory?.actor_name || req.dg_name) && !!sigDG;

    const hrReady = isPersonal ? !!(hrHistory?.actor_name || req.hr_name) && !!sigHR : true;

    const accountReady = requiresAccountLine
      ? !!(accountHistory?.actor_name || req.account_name) && !!sigAccount
      : true;

    const hrFilingReady = isPersonal
      ? !!hrFilingHistory?.actor_name && !!sigHRFiling
      : true;

    return (
      canOpenPrintPage &&
      requestIsCompletedForPrint &&
      requesterReady &&
      checkedReady &&
      hrReady &&
      dgReady &&
      accountReady &&
      hrFilingReady
    );
  }, [
    req,
    checkedLine,
    sigRequester,
    sigHR,
    sigDG,
    sigAccount,
    sigHRFiling,
    hrHistory?.actor_name,
    dgHistory?.actor_name,
    accountHistory?.actor_name,
    hrFilingHistory?.actor_name,
    requiresAccountLine,
    canOpenPrintPage,
    requestIsCompletedForPrint,
    isPersonal,
    isOfficial,
  ]);

  async function handlePrint() {
    setPrinting(true);
    setMsg(null);

    const latest = await load({ silent: true });
    const latestReq = latest?.req || req;
    const latestRoleSet = latest?.roleSet || roleSet;

    const latestCanPrint = canRolePrintRequest(latestRoleSet, latestReq);
    const latestCompleted = isCompletedOrPaid(latestReq?.status, latestReq?.current_stage);

    if (!latestCanPrint) {
      setMsg("Access denied. You do not have permission to print this request type.");
      setPrinting(false);
      return;
    }

    if (!latestCompleted) {
      setMsg("Printing is allowed only after the request has been completed or paid.");
      setPrinting(false);
      return;
    }

    setTimeout(() => {
      void logPrint("request", latestReq?.id || null, latestReq?.request_no || "Request");
      void printA4Sheet(trailRef.current ? [sheetRef.current, trailRef.current] : sheetRef.current, `${latestReq?.request_no || "Request"} | ReqGen`).finally(() => setPrinting(false));
    }, 250);
  }

  function goBack() {
    router.push(`${backPath}?updated=${Date.now()}`);
    router.refresh();
  }

  function goDashboard() {
    router.push(`/dashboard?updated=${Date.now()}`);
    router.refresh();
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-slate-100 px-4 py-8">
        <div className="mx-auto max-w-3xl rounded-2xl border bg-white p-6 text-slate-700 shadow-sm">
          Preparing final print preview...
        </div>
      </main>
    );
  }

  if (msg && (!req || !canOpenPrintPage || (!requestIsCompletedForPrint && !reviewCopy))) {
    return (
      <main className="min-h-screen bg-slate-100 px-4 py-8">
        <div className="mx-auto max-w-3xl rounded-2xl border bg-white p-6 shadow-sm">
          <div className="text-lg font-bold text-slate-900">Print Access</div>

          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {msg}
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            <button
              onClick={goBack}
              className="reqgen-btn reqgen-btn-blue rounded-xl px-4 py-2 text-sm font-black text-white shadow-md transition hover:-translate-y-0.5 hover:shadow-lg"
            >
              {backLabel}
            </button>

            <button
              onClick={goDashboard}
              className="reqgen-btn reqgen-btn-slate rounded-xl px-4 py-2 text-sm font-black text-white shadow-md transition hover:-translate-y-0.5 hover:shadow-lg"
            >
              Dashboard
            </button>
          </div>
        </div>
      </main>
    );
  }

  if (!req) {
    return (
      <main className="min-h-screen bg-slate-100 px-4 py-8">
        <div className="mx-auto max-w-5xl text-slate-700">Request not found.</div>
      </main>
    );
  }

  return (
    <main className="req-family-page req-print-preview">
      <style>{`
        @page {
          size: A4;
          margin: 6mm;
        }

        @media print {
          body {
            background: white !important;
          }
          .no-print {
            display: none !important;
          }
          .sheet {
            box-shadow: none !important;
            border: none !important;
            margin: 0 !important;
            width: 100% !important;
            min-height: auto !important;
            page-break-inside: avoid !important;
          }
        }
      `}</style>

      <div className="req-family-inner req-print-inner">
        <header className="no-print req-family-head">
          <div>
            <span className="req-family-eyebrow">Print Preview</span>
            <h1>Request Print</h1>
            <p>Preview the approved ReqGen request document before printing.</p>
            <div className="req-family-meta">{req.request_no}: {req.title}</div>
          </div>
        </header>
        <nav className="no-print req-family-subnav" aria-label="Request workspace navigation">
          <button type="button" onClick={() => router.push("/requests/mine")}>Requests Overview</button>
          <button type="button" onClick={() => router.push(`/requests/${req.id}`)}>Request Details</button>
          <button type="button" onClick={() => router.push(`/requests/${req.id}/edit`)}>Edit Request</button>
          <button type="button" className="is-active">Print Request</button>
        </nav>
        <section className="no-print req-family-summary-grid req-print-summary" aria-label="Print summary">
          <div><small>Request No.</small><strong>{req.request_no}</strong></div>
          <div><small>Stage</small><strong>{req.current_stage || "—"}</strong></div>
          <div><small>Status</small><strong>{req.status || "—"}</strong></div>
          <div><small>Document</small><strong>A4 Request Print</strong></div>
        </section>
        <div className="no-print req-print-actions">
          <button
            onClick={goBack}
            disabled={refreshing || printing}
            className="req-secondary-button"
          >
            {backLabel}
          </button>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => load({ silent: true })}
              disabled={refreshing || printing}
              className="req-secondary-button"
            >
              {refreshing ? "Refreshing..." : "Refresh"}
            </button>

            <button
              onClick={handlePrint}
              disabled={!ready || refreshing || printing}
              className="req-primary-button"
            >
              {printing ? "Preparing Print..." : "Print"}
            </button>
          </div>
        </div>

        {msg && (
          <div className="no-print mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {msg}
          </div>
        )}

        {!ready && (
          <div className="no-print mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Printing is blocked until the required request signatures are fully available.
          </div>
        )}

        <div className="no-print mb-3 rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-900">
          This print page refreshes before printing so the latest approval signatures, exact actor
          roles and status are used.
        </div>

        {/* v3.1.6: one exact A4 page, fitted by lib/printA4.ts and printed in an isolated frame. */}
        <div className="rg-a4-stage">
          <article ref={sheetRef} className="rg-a4-page rg-reqdoc-page" aria-label={`Request ${req.request_no}`}>
            <div className="rg-a4-content rg-reqdoc">
              <header className="rg-reqdoc-head">
                <Image src="/iet-logo.png" alt="Islamic Education Trust logo" width={72} height={72} priority />
                <div className="rg-reqdoc-org">Islamic Education Trust</div>
                <div className="rg-reqdoc-addr">IW2, Ilmi Avenue Intermediate Housing Estate</div>
                <div className="rg-reqdoc-addr">PMB 229, Minna, Niger State - Nigeria</div>
              </header>

              <div className="rg-reqdoc-subhead">
                <span>SUB-HEAD:</span>
                <div>{isOfficial ? `${req.subhead_code || ""}${req.subhead_name ? ` — ${req.subhead_name}` : ""}`.trim() : requestCategoryLabel(req)}</div>
              </div>

              <div className="rg-reqdoc-to"><div>The Director General,</div><div>Islamic Education Trust,</div><div>Minna.</div></div>
              <div className="rg-reqdoc-salute">Assalamu` Alaikum Sir,</div>
              <div className="rg-reqdoc-title">{printTitle}</div>
              {!isPersonalOther ? (
                <p className="rg-reqdoc-intro">I write to request for the release of the total sum of <span className="rg-reqdoc-amount">{amountText}</span> for the expense below/attached:</p>
              ) : (
                <p className="rg-reqdoc-intro">I write to request consideration and approval for the personal matter stated below/attached:</p>
              )}
              <div className="rg-reqdoc-body rg-a4-grow"><strong>{req.title}</strong>{req.details}</div>
              <div className="rg-reqdoc-close">Wassalamu` Alaikum.</div>

              {isOfficial ? (
                <div className="rg-reqdoc-balances">
                  <div><span>ALLOCATION B/D:</span><span>{naira(budgetLine ? budgetLine.allocation_bd : req.approved_allocation)}</span></div>
                  <div><span>EXPENDITURE:</span><span>{naira(budgetLine ? budgetLine.expenditure : req.expenditure)}</span></div>
                  <div><span>BALANCE C/D:</span><span>{naira(budgetLine ? budgetLine.balance_cd : req.balance)}</span></div>
                </div>
              ) : null}

              <div className="rg-print-signatures">
                <SignatureLine label="Requested by:" name={req.requester_name || ""} capacity="Requester" sigUrl={sigRequester} date={formatDate(req.created_at)} />
                <SignatureLine label="Checked by:" name={checkedLine.name} capacity={checkedLine.capacity} sigUrl={checkedLine.sigUrl} date={checkedLine.date} />
                <SignatureLine label="Approved by Director General, IET:" name={dgHistory?.actor_name || req.dg_name || ""} capacity={roleCapacity(dgHistory, "Director General")} sigUrl={sigDG} date={dgHistory?.created_at ? formatDate(dgHistory.created_at) : ""} stamp />
              </div>

              <footer className="rg-reqdoc-foot">
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- generated QR data URL */}
                  {qr ? <img src={qr} alt="QR check code" width={58} height={58} style={{ width: 58, height: 58 }} /> : null}
                  <span style={{ display: "flex", flexDirection: "column", lineHeight: 1.2 }}><span>{req.request_no}</span><small style={{ fontSize: 9 }}>Scan to check this letter</small></span>
                </span>
                <em>Building Bridges</em>
              </footer>
            </div>
          </article>
        </div>
          {trail.length ? (
          <div className="rg-a4-stage rg-trail-stage">
            <article ref={trailRef} className="rg-a4-page rg-reqdoc-page rg-trail-page" aria-label={`Comments on ${req.request_no}`}>
              <div className="rg-a4-content rg-reqdoc">
                <header className="rg-trail-head">
                  <Image src="/iet-logo.png" alt="Islamic Education Trust logo" width={44} height={44} />
                  <div><div className="rg-reqdoc-org" style={{ fontSize: 15 }}>Islamic Education Trust</div><div className="rg-trail-title">Comments and approvals on {req.request_no}</div></div>
                </header>
                <p className="rg-trail-intro">Every remark made on this request on its way, in order, as recorded in ReqGen.</p>
                <ol className="rg-trail rg-a4-grow">
                  {trail.map((h) => (
                    <li key={h.id}>
                      <div className="rg-trail-who"><b><strong>{h.actor_name || "Officer"}</strong>{h.actor_role_name ? `, ${h.actor_role_name}` : ""}</b><span>{formatDate(h.created_at)}</span></div>
                      <div className="rg-trail-act">{h.action_type || "Action"}{h.to_stage && h.to_stage !== h.from_stage ? `, sent to ${h.to_stage}` : ""}</div>
                      {h.comment ? <div className="rg-trail-text">{h.comment}</div> : null}
                    </li>
                  ))}
                </ol>
                <footer className="rg-reqdoc-foot"><span>{req.request_no}, page 2: comments</span><em>Building Bridges</em></footer>
              </div>
            </article>
          </div>
          ) : null}
      </div>
    </main>
  );
}

function SignatureLine({
  label,
  name,
  capacity,
  sigUrl,
  date,
  stamp = false,
}: {
  label: string;
  name: string;
  capacity: string;
  sigUrl: string | null;
  date: string;
  stamp?: boolean;
}) {
  // v3.1.5: the signature has its own fixed slot (.rg-sig-slot) and is drawn
  // by the Signature Ink Engine — background removed, trimmed, always inside
  // its box and large enough to read without strain.
  return (
    <div className="rg-print-signline">
      <div className="rg-print-signline-row">
        <div className="rg-print-signline-label">{label}</div>
        <div className="rg-print-signline-cell">{name}</div>
        <div className="rg-print-signline-cell">{capacity}</div>
        <div className="rg-print-signline-cell rg-sig-slot" style={stamp ? { position: "relative", overflow: "visible" } : undefined}>
          {sigUrl ? <SignatureInk src={sigUrl} alt={name ? `${name} signature` : "Signature"} /> : null}
          {/* v4.1: the IET stamp sits beside the DG signature, overlapping slightly; it never moves the text. */}
          {/* eslint-disable-next-line @next/next/no-img-element -- stamp image printed in an isolated frame */}
          {stamp && sigUrl ? <img src="/v4/iet-stamp.png" alt="IET stamp" style={{ position: "absolute", right: -6, top: "50%", transform: "translateY(-50%) rotate(-8deg)", height: 62, width: "auto", opacity: 0.85, pointerEvents: "none", mixBlendMode: "multiply" }} /> : null}
        </div>
        <div className="rg-print-signline-cell is-centre">{date}</div>
      </div>

      <div className="rg-print-signline-row rg-print-signline-captions">
        <div />
        <div>Name</div>
        <div>Capacity</div>
        <div>Signature</div>
        <div>Date</div>
      </div>
    </div>
  );
}

/** v3.0.3: full request content is shown only to people entitled to it. */
export default function PrintRequestPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id || "";
  // 6.3.2: a Direct message has its own one-page paper (sender, the people it went to, their answers).
  const [direct, setDirect] = useState<null | { people: DirectPerson[]; senderId: string } | false>(null);
  useEffect(() => {
    let alive = true;
    if (!id) return;
    void Promise.all([
      supabase.from("requests").select("direct_to,created_by").eq("id", id).maybeSingle(),
      supabase.rpc("reqgen_direct_people_of", { p_request_id: id }),
    ]).then(([k, p]) => {
      if (!alive) return;
      const people = (Array.isArray(p.data) ? p.data : []) as DirectPerson[];
      setDirect(k.data?.direct_to || people.length ? { people, senderId: String(k.data?.created_by || "") } : false);
    }).catch(() => { if (alive) setDirect(false); });
    return () => { alive = false; };
  }, [id]);
  return (
    <RequestAccessGate requestId={params?.id}>
      {direct === null ? <main className="min-h-screen px-4 py-8"><div className="mx-auto max-w-3xl">Preparing the print preview…</div></main> : direct ? <DirectPrint id={id} people={direct.people} senderId={direct.senderId} /> : <PrintRequestPageContent />}
    </RequestAccessGate>
  );
}
