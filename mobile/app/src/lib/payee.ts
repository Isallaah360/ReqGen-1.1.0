/**
 * 6.4.4: who receives the money on a voucher made from requests. Account chooses it before the voucher
 * is created: the requesting officer (default), another staff member on ReqGen, or someone outside IET
 * typed by hand with their bank details. The same file is copied to mobile/app/src/lib/payee.ts.
 */
export type PayeeKind = "requester" | "staff" | "outside";
export type PayeeChoice = { kind: PayeeKind; profileId: string | null; name: string };
export type StaffPerson = { id: string; full_name: string | null; dept_id: string | null };

export const REQUESTER: PayeeChoice = { kind: "requester", profileId: null, name: "" };
export const upperName = (s: string | null | undefined) => String(s || "").trim().replace(/\s+/g, " ").toUpperCase();
/** Same rule as public.normalize_person_name: one saved account per person, however the name is typed. */
export const payeeKey = (n: string | null | undefined) => String(n || "").toLowerCase().trim().replace(/[^a-z0-9]/g, "");

/** The name that goes on the voucher for this choice. */
export function payeeName(c: PayeeChoice | undefined, requester: string): string {
  if (!c || c.kind === "requester") return upperName(requester);
  return upperName(c.name);
}

/** The choice is complete (an outside name needs at least two letters). */
export function payeeOk(c: PayeeChoice | undefined): boolean {
  if (!c || c.kind === "requester") return true;
  if (c.kind === "staff") return !!c.profileId && upperName(c.name).length > 1;
  return upperName(c.name).replace(/[^A-Z]/g, "").length > 1;
}

/** Sent to the database with each payee line (p_schedule). */
export function payeeWire(c: PayeeChoice | undefined, requester: string) {
  return { payee_name: payeeName(c, requester), payee_kind: c?.kind || "requester", payee_profile_id: c?.kind === "staff" ? c.profileId : null };
}
