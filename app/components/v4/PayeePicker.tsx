"use client";

import { Select } from "@/app/components/v4/Select";
import { upperName, type PayeeChoice, type StaffPerson } from "@/lib/v4/payee";

/**
 * 6.4.4: the Payee dropdown on Generate from Requests. The requesting officer by default; another staff
 * member (that department's staff listed first); or someone outside IET, typed by hand.
 */
export default function PayeePicker({ requester, deptId, deptName, staff, value, onChange, label }: {
  requester: string; deptId: string | null; deptName: string | null; staff: StaffPerson[];
  value: PayeeChoice | undefined; onChange: (c: PayeeChoice) => void; label?: string;
}) {
  const v = value || { kind: "requester" as const, profileId: null, name: "" };
  const sel = v.kind === "requester" ? "req" : v.kind === "outside" ? "out" : `p:${v.profileId}`;
  const sameOffice = staff.filter((p) => deptId && p.dept_id === deptId);
  const others = staff.filter((p) => !deptId || p.dept_id !== deptId);
  const options = [
    { value: "req", label: `${upperName(requester)} (the requesting officer)`, group: "Requesting officer" },
    ...sameOffice.map((p) => ({ value: `p:${p.id}`, label: upperName(p.full_name), group: `Staff of ${deptName || "the same office"}` })),
    ...others.map((p) => ({ value: `p:${p.id}`, label: upperName(p.full_name), group: "Other staff on ReqGen" })),
    { value: "out", label: "Someone outside IET (type the name)", group: "Not on ReqGen" },
  ];
  return (
    <div className="v4-field v4-span-2">
      <span className="v4-flabel">{label || "Payee (who receives the money)"} <span className="v4-req">*</span></span>
      <Select ariaLabel={label || "Payee (who receives the money)"} searchable value={sel} options={options}
        onChange={(x) => {
          if (x === "req") onChange({ kind: "requester", profileId: null, name: "" });
          else if (x === "out") onChange({ kind: "outside", profileId: null, name: "" });
          else { const p = staff.find((s) => `p:${s.id}` === x); onChange({ kind: "staff", profileId: p?.id || null, name: upperName(p?.full_name) }); }
        }} />
      {v.kind === "outside" ? (
        <input className="v4-input" style={{ marginTop: 8 }} aria-label="Name of the payee outside IET" placeholder="Full name of the vendor or person, as on their bank account" maxLength={120}
          value={v.name} onChange={(e) => onChange({ kind: "outside", profileId: null, name: e.target.value.toUpperCase() })} />
      ) : null}
      <span className="v4-help">{v.kind === "requester" ? "The money goes to the officer who made the request." : v.kind === "staff" ? `The money goes to ${upperName(v.name)}; ${upperName(requester)} stays on the voucher as the requester.` : `For a vendor or person not on ReqGen. Type the name and the bank details below; they are saved for next time. ${upperName(requester)} stays on the voucher as the requester.`}</span>
    </div>
  );
}
