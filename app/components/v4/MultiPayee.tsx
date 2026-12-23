"use client";

import { useRef } from "react";
import Icon from "./Icon";
import { LIST_ACCEPT, listKind } from "@/lib/v4/multiList";

/**
 * ReqGen 6.4.7 (approved mockup, 23 Dec): "Paid to one person or many?" on Generate from Requests and the
 * Manual voucher. Multiple: no bank details are typed; the list is chosen from the request's attachments
 * or uploaded, and the Account Officer types how many people it holds.
 */
export type PayeeCount = "single" | "multiple";
export type RequestFile = { id: string; request_id: string; request_no: string | null; requester: string | null; file_name: string; file_path: string; file_size: number | null };
export type ListSource = { kind: "request"; file: RequestFile } | { kind: "upload"; file: File } | null;

export const MAX_LIST = 10 * 1024 * 1024;

export function PayeeCountChoice({ value, onChange, disabled }: { value: PayeeCount; onChange: (v: PayeeCount) => void; disabled?: boolean }) {
  const opts: Array<[PayeeCount, string, string]> = [
    ["single", "Single payee", "One person or vendor. Type or confirm the bank details, as today."],
    ["multiple", "Multiple payees", "Many people on one list. No bank details are typed; the voucher says MULTIPLE, AS PER ATTACHED."],
  ];
  return (
    <div className="v4-field v4-span-2">
      <span className="v4-flabel" id="mp-q">Paid to one person or many? <span className="v4-req">*</span></span>
      <div className="mp-choice" role="radiogroup" aria-labelledby="mp-q">
        {opts.map(([k, t, d]) => (
          <label key={k} className={`mp-opt${value === k ? " on" : ""}`}>
            <input type="radio" name="mp-count" value={k} checked={value === k} disabled={disabled} onChange={() => onChange(k)} />
            <span><b>{t}</b><span>{d}</span></span>
          </label>
        ))}
      </div>
    </div>
  );
}

export function MultiListBox({ files, source, onSource, people, onPeople, refText, onError }: {
  files: RequestFile[]; source: ListSource; onSource: (s: ListSource) => void;
  people: string; onPeople: (v: string) => void; refText: string; onError: (m: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const tag = (n: string) => ({ excel: "XLS", csv: "CSV", pdf: "PDF", image: "IMG", other: "FILE" })[listKind(n)];
  const pickUpload = (list: FileList | null) => {
    const f = list?.[0];
    if (!f) return;
    if (f.size > MAX_LIST) { onError(`${f.name}: use a file under 10 MB.`); return; }
    if (listKind(f.name) === "other") { onError(`${f.name}: use an Excel (.xlsx), CSV, PDF or a photo.`); return; }
    onSource({ kind: "upload", file: f });
  };
  return (
    <div className="v4-field v4-span-2">
      <div className="mp-box">
        <span className="v4-flabel">The list of names, accounts and amounts <span className="v4-req">*</span></span>
        {files.length ? (
          <ul className="v4-files mp-files" role="listbox" aria-label="Files attached to the request">
            {files.map((f) => {
              const on = source?.kind === "request" && source.file.id === f.id;
              return (
                <li key={f.id} role="option" aria-selected={on} className={on ? "on" : undefined} tabIndex={0}
                  onClick={() => onSource({ kind: "request", file: f })} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSource({ kind: "request", file: f }); } }}>
                  <span className="v4-fi">{tag(f.file_name)}</span>
                  <span className="v4-ft"><strong>{f.file_name}</strong><span>Attached to {f.request_no || "the request"}{f.requester ? ` by ${f.requester.toUpperCase()}` : ""}</span></span>
                  {on ? <span className="v4-chip v4-chip-green">Chosen</span> : null}
                </li>
              );
            })}
          </ul>
        ) : <p className="v4-help" style={{ margin: "0 0 4px" }}>No file is attached to the request. Upload the list.</p>}
        {files.length ? <div className="mp-or">or</div> : null}
        <input ref={input} type="file" accept={LIST_ACCEPT} hidden aria-label="Upload the list" onChange={(e) => { pickUpload(e.target.files); e.target.value = ""; }} />
        <button type="button" className={`v4-dropzone v4-dropzone-btn${source?.kind === "upload" ? " mp-up-on" : ""}`} onClick={() => input.current?.click()}>
          <Icon name="upload" />
          <span>{source?.kind === "upload" ? <>Chosen: <b>{source.file.name}</b> (uploads when you generate). Click to change.</> : "Upload the list here (Excel, CSV, PDF or a photo)"}</span>
        </button>
        <div className="v4-form-grid" style={{ marginTop: 14 }}>
          <label className="v4-field">
            <span className="v4-flabel">Number of people on the list <span className="v4-req">*</span></span>
            <input className="v4-input v4-num" inputMode="numeric" maxLength={4} value={people} onChange={(e) => onPeople(e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="24" />
          </label>
          <div className="v4-field">
            <span className="v4-flabel">Reference (ReqGen makes it)</span>
            <span className="v4-locked">{refText}</span>
            <span className="v4-help">Printed as the voucher number with /ATT and the file&apos;s number, once the voucher is numbered.</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Uploads a list to the voucher's own files and marks it as the list. The file from a request is copied. */
export async function attachList(
  sb: typeof import("@/lib/supabaseClient").supabase,
  voucherId: string,
  source: Exclude<ListSource, null>,
): Promise<{ ref?: string; error?: string }> {
  let blob: Blob; let name: string; let size: number;
  if (source.kind === "upload") { blob = source.file; name = source.file.name; size = source.file.size; }
  else {
    const dl = await sb.storage.from("request-attachments").download(source.file.file_path);
    if (dl.error || !dl.data) return { error: `The list on ${source.file.request_no || "the request"} could not be fetched: ${dl.error?.message || "no file"}.` };
    blob = dl.data; name = source.file.file_name; size = dl.data.size;
  }
  const path = `${voucherId}/${Date.now()}-${name.replace(/[^\w.-]+/g, "_")}`;
  const up = await sb.storage.from("voucher-attachments").upload(path, blob, { upsert: false, contentType: blob.type || "application/octet-stream" });
  if (up.error) return { error: `The list was not uploaded: ${up.error.message}` };
  const add = await sb.rpc("reqgen_pv_add_attachment", { p_voucher_id: voucherId, p_file_name: name, p_file_path: path, p_file_size: size });
  if (add.error) return { error: add.error.message };
  const id = (typeof add.data === "string" ? JSON.parse(add.data) : add.data as { id?: string } | null)?.id;
  if (!id) return { error: "The list was uploaded but not recorded. Attach it again on the voucher." };
  const set = await sb.rpc("reqgen_pv_set_list", { p_voucher_id: voucherId, p_attachment_id: id });
  if (set.error) return { error: set.error.message };
  return { ref: (typeof set.data === "string" ? JSON.parse(set.data) : set.data as { ref?: string } | null)?.ref };
}
