"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { normalizeRole } from "@/lib/roles";

/**
 * ReqGen 6.4.0: who may DOWNLOAD attachments. Everyone else who can see a request may only
 * view its attachments inside ReqGen.
 *   - the Super Admin account
 *   - anyone holding an Auditor or Account Officer position (active)
 *   - the person who uploaded that file (checked per file by the caller)
 */
export const DOWNLOAD_POSITIONS = ["auditor", "account", "accounts", "accountofficer"];

export function holdsDownloadPosition(keys: Array<string | null | undefined>): boolean {
  return keys.some((k) => DOWNLOAD_POSITIONS.includes(normalizeRole(k || "").replace(/\d+$/, "")));
}

/** true when the signed-in person may download every attachment. */
export function useDownloadPower(userId: string | null | undefined): boolean {
  const [can, setCan] = useState(false);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    queueMicrotask(async () => {
      const [p, r] = await Promise.all([
        supabase.from("profiles").select("role,system_account").eq("id", userId).maybeSingle(),
        supabase.from("profile_roles").select("role_key").eq("profile_id", userId).eq("is_active", true),
      ]);
      if (!live) return;
      const prof = (p.data || {}) as { role?: string | null; system_account?: string | null };
      const keys = ((r.data || []) as Array<{ role_key: string | null }>).map((x) => x.role_key);
      setCan(prof.system_account === "superadmin" || holdsDownloadPosition([prof.role, ...keys]));
    });
    return () => { live = false; };
  }, [userId]);
  return can;
}
