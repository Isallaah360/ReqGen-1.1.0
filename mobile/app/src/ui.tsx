import { linkParts } from "./lib/directLetter";
import { Fragment, createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Camera, ChevronLeft, ChevronRight, CloudOff, RefreshCw, CircleCheck, CircleAlert, FolderOpen, Info } from "lucide-react";
import { buzz, exitApp, onBack } from "./lib/native";
import { initials, clock } from "./lib/text";

// ---- the Android back button: the newest open sheet closes first, then the top screen ----------------
const backers: Array<{ id: number; fn: () => void }> = [];
let backId = 0;
export function useBack(active: boolean, fn: () => void) {
  const ref = useRef(fn);
  useEffect(() => { ref.current = fn; });
  useEffect(() => {
    if (!active) return;
    const id = ++backId;
    backers.push({ id, fn: () => ref.current() });
    return () => { const i = backers.findIndex((b) => b.id === id); if (i >= 0) backers.splice(i, 1); };
  }, [active]);
}
function hardwareBack() {
  const top = backers[backers.length - 1];
  if (top) top.fn(); else exitApp();
}

// ---- navigation: screens slide in from the right ------------------------------------------------------
type Entry = { id: number; node: ReactNode };
type Nav = { push: (node: ReactNode) => void; pop: () => void; popAll: () => void; replace: (node: ReactNode) => void; depth: number };
const NavCtx = createContext<Nav>({ push: () => undefined, pop: () => undefined, popAll: () => undefined, replace: () => undefined, depth: 0 });
export const useNav = () => useContext(NavCtx);
let entryId = 0;

// 4.3.0 (BAS-1218): each page knows how deep it is, so its header can show "where you are".
const DepthCtx = createContext(0);
const CrumbCtx = createContext<{ titles: { current: string[] }; rootLabel: string }>({ titles: { current: [] }, rootLabel: "" });

export function Stack({ root, chrome, rootLabel = "" }: { root: ReactNode; chrome?: ReactNode; rootLabel?: string }) {
  const [stack, setStack] = useState<Entry[]>([]);
  const titles = useRef<string[]>([]);
  const nav: Nav = {
    push: useCallback((node: ReactNode) => { buzz.tap(); setStack((s) => [...s, { id: ++entryId, node }]); }, []),
    pop: useCallback(() => setStack((s) => s.slice(0, -1)), []),
    popAll: useCallback(() => setStack([]), []),
    replace: useCallback((node: ReactNode) => setStack((s) => [...s.slice(0, -1), { id: ++entryId, node }]), []),
    depth: stack.length,
  };
  useEffect(() => onBack(hardwareBack), []);
  useBack(stack.length > 0, nav.pop);
  return (
    <NavCtx.Provider value={nav}>
      <CrumbCtx.Provider value={{ titles, rootLabel }}>
        <div className="stack">
          <div className={`scr${stack.length ? " under" : ""}`} aria-hidden={stack.length > 0 || undefined}>{root}</div>
          {stack.map((e, i) => (
            <div key={e.id} className={`scr in${i < stack.length - 1 ? " under" : ""}`} aria-hidden={i < stack.length - 1 || undefined}>
              <DepthCtx.Provider value={i + 1}><SwipeBack onBack={nav.pop}>{e.node}</SwipeBack></DepthCtx.Provider>
            </div>
          ))}
        </div>
        {chrome}
      </CrumbCtx.Provider>
    </NavCtx.Provider>
  );
}

/** Swipe from the left edge to go back, like a native app. */
function SwipeBack({ children, onBack: back }: { children: ReactNode; onBack: () => void }) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const [dx, setDx] = useState(0);
  return (
    <div style={{ display: "contents" }}
      onTouchStart={(e) => { const t = e.touches[0]; start.current = t.clientX < 24 ? { x: t.clientX, y: t.clientY } : null; }}
      onTouchMove={(e) => { if (!start.current) return; const t = e.touches[0]; const d = t.clientX - start.current.x; if (Math.abs(t.clientY - start.current.y) > 40 && d < 30) { start.current = null; setDx(0); return; } setDx(Math.max(0, d)); }}
      onTouchEnd={() => { if (start.current && dx > 90) back(); start.current = null; setDx(0); }}>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, transform: dx ? `translateX(${dx}px)` : undefined }}>{children}</div>
    </div>
  );
}

// ---- headers and body --------------------------------------------------------------------------------
export function Head({ title }: { title: string }) {
  const { pop } = useNav();
  const depth = useContext(DepthCtx);
  const { titles, rootLabel } = useContext(CrumbCtx);
  titles.current[depth] = title;
  // "where you are": the tab, then the pages under this one (the last two)
  const trail = [rootLabel, ...titles.current.slice(1, depth)].filter(Boolean);
  const where = trail.length > 2 ? trail.slice(-2) : trail;
  return (
    <div className="ah">
      {depth > 0 && where.length ? <span className="where">{where.join(" › ")}</span> : null}
      <button className="back" type="button" aria-label="Back" onClick={pop}><ChevronLeft size={22} strokeWidth={2.2} /></button>
      <span className="ttl">{title}</span>
    </div>
  );
}
export const Big = ({ children }: { children: ReactNode }) => <h1 className="big">{children}</h1>;

/** A scrolling body. Pull down from the top to refresh. */
export function Body({ children, onRefresh, bar, tabs, className = "" }: { children: ReactNode; onRefresh?: () => Promise<unknown>; bar?: boolean; tabs?: boolean; className?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const y0 = useRef<number | null>(null);
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  async function run() { if (!onRefresh) return; setBusy(true); buzz.tap(); try { await onRefresh(); } finally { setBusy(false); } }
  return (
    <>
      {onRefresh && (pull > 0 || busy) ? (
        <div className="ptr-spin" aria-hidden="true"><span style={{ ["--pull" as string]: `${busy ? 40 : Math.min(pull, 80) - 30}px` }}><RefreshCw size={18} className={busy ? "spin" : ""} style={{ transform: busy ? undefined : `rotate(${pull * 3}deg)` }} /></span></div>
      ) : null}
      <div ref={el} className={`body ${tabs ? "" : bar ? "withbar" : "nobar"} ${className}`}
        onTouchStart={(e) => { y0.current = onRefresh && el.current && el.current.scrollTop <= 0 ? e.touches[0].clientY : null; }}
        onTouchMove={(e) => { if (y0.current === null) return; const d = e.touches[0].clientY - y0.current; setPull(d > 0 ? d * 0.5 : 0); }}
        onTouchEnd={() => { if (pull > 70 && !busy) void run(); y0.current = null; setPull(0); }}>
        {children}
      </div>
    </>
  );
}

// ---- cells, chips and small parts --------------------------------------------------------------------
export function Avatar({ name, url, size = "" }: { name?: string | null; url?: string | null; size?: "" | "lg" | "xl" }) {
  return <span className={`av ${size}`} aria-hidden="true">{url ? <img src={url} alt="" /> : initials(name)}</span>;
}
export function Cell({ icon, iconTone, title, sub, right, onClick, wrap }: { icon: ReactNode; iconTone?: string; title: ReactNode; sub?: ReactNode; right?: ReactNode; onClick?: () => void; wrap?: boolean }) {
  const inner = (
    <>
      <span className={`av ${iconTone ? `ic-${iconTone}` : ""}`} aria-hidden="true">{icon}</span>
      <span className="t"><b>{title}</b>{sub ? <small className={wrap ? "wrap" : ""}>{sub}</small> : null}</span>
      {right}
      {onClick && !right ? <span className="chev"><ChevronRight size={18} /></span> : null}
    </>
  );
  return onClick ? <button type="button" className="cell" onClick={onClick}>{inner}</button> : <div className="cell">{inner}</div>;
}
export const Chip = ({ tone, children }: { tone: string; children: ReactNode }) => <span className={`chip c-${tone}`}>{children}</span>;
export const Chev = () => <span className="chev"><ChevronRight size={18} /></span>;
export function Note({ tone = "in", icon, children }: { tone?: string; icon?: ReactNode; children: ReactNode }) {
  return <div className={`note n-${tone}`} role={tone === "er" ? "alert" : undefined}>{icon || <Info size={16} />}<span>{children}</span></div>;
}
/** 5.0.1: a list that could not load says so (never an empty list that hides the problem). */
export function LoadError({ error }: { error: string | null | undefined }) {
  if (!error) return null;
  return <Note tone="er">Could not load the latest list: {error}. Pull down to try again. If it keeps happening, tell the Super Admin.</Note>;
}
export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" className="toggle" role="switch" aria-checked={on} aria-label={label} onClick={() => { buzz.tap(); onChange(!on); }}><i /></button>;
}
export function Seg<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: Array<{ k: T; label: string }> }) {
  return (
    <div className="seg" role="tablist">
      {items.map((i) => <button key={i.k} type="button" role="tab" aria-selected={value === i.k} onClick={() => { buzz.tap(); onChange(i.k); }}>{i.label}</button>)}
    </div>
  );
}
export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="grp" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div className="cell" key={i}><span className="av sk" /><span className="t"><span className="sk" style={{ display: "block", height: 14, width: "70%" }} /><span className="sk" style={{ display: "block", height: 11, width: "45%", marginTop: 8 }} /></span></div>
      ))}
    </div>
  );
}
export function Empty({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return <div className="empty"><span>{icon}</span><b>{title}</b><p className="mu">{text}</p></div>;
}
export function Updated({ at, offline }: { at: number | null; offline: boolean }) {
  if (offline) return <Note tone="wa" icon={<CloudOff size={16} />}>You are offline. Showing what was saved{at ? ` at ${clock(at)}` : ""}. Sending waits until the network returns.</Note>;
  return at ? <p className="ptr"><RefreshCw size={14} />Pull down to refresh. Updated {clock(at)}</p> : null;
}

// ---- sheets from the bottom --------------------------------------------------------------------------
export function Sheet({ open, onClose, title, children, label }: { open: boolean; onClose: () => void; title?: string; children: ReactNode; label?: string }) {
  useBack(open, onClose);
  const y0 = useRef<number | null>(null);
  const [dy, setDy] = useState(0);
  if (!open) return null;
  // 4.3.0: drawn at the top of the page (not inside the screen), so it covers the bottom tabs too
  return createPortal(
    <>
      <div className="dim" onClick={onClose} aria-hidden="true" />
      <div className="sheet" role="dialog" aria-modal="true" aria-label={label || title} style={dy ? { transform: `translateY(${dy}px)` } : undefined}>
        <span className="grab" aria-hidden="true"
          onTouchStart={(e) => { y0.current = e.touches[0].clientY; }}
          onTouchMove={(e) => { if (y0.current !== null) setDy(Math.max(0, e.touches[0].clientY - y0.current)); }}
          onTouchEnd={() => { if (dy > 90) onClose(); y0.current = null; setDy(0); }} />
        {title ? <h3>{title}</h3> : null}
        {children}
      </div>
    </>,
    document.body,
  );
}

// ---- toast -------------------------------------------------------------------------------------------
type T = { id: number; text: string; tone: "ok" | "er" | "in" };
let showToast: ((t: T) => void) | null = null;
let toastId = 0;
export function toast(text: string, tone: "ok" | "er" | "in" = "ok") {
  if (tone === "ok") buzz.ok(); else if (tone === "er") buzz.bad();
  showToast?.({ id: ++toastId, text, tone });
}
export function ToastHost() {
  const [t, setT] = useState<T | null>(null);
  useEffect(() => { showToast = setT; return () => { showToast = null; }; }, []);
  useEffect(() => { if (!t) return; const h = window.setTimeout(() => setT(null), t.tone === "er" ? 5200 : 3200); return () => window.clearTimeout(h); }, [t]);
  if (!t) return null;
  return (
    <div key={t.id} className={`toast t-${t.tone}`} role={t.tone === "er" ? "alert" : "status"} onClick={() => setT(null)}>
      {t.tone === "er" ? <CircleAlert size={20} /> : t.tone === "ok" ? <CircleCheck size={20} /> : <Info size={20} />}<span>{t.text}</span>
    </div>
  );
}

// ---- 2.1.0: building blocks for the office screens (forms, filters, lists) ------------------------------
export function Field({ label, req, help, children }: { label: string; req?: boolean; help?: ReactNode; children: ReactNode }) {
  return (
    <label style={{ display: "block" }}>
      <span className="lbl">{label}{req ? <span style={{ color: "var(--er)" }}> *</span> : null}</span>
      {children}
      {help ? <span className="foot" style={{ display: "block", textAlign: "left", marginTop: 6 }}>{help}</span> : null}
    </label>
  );
}
export function Choose({ value, onChange, options, placeholder, label }: { value: string; onChange: (v: string) => void; options: Array<{ value: string; label: string }>; placeholder?: string; label: string }) {
  return (
    <select className="inp" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return <label className="pill"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg><input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} /></label>;
}
export function Chips<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: Array<{ k: T; label: string; n?: number }>; label: string }) {
  return (
    <div className="filters" role="group" aria-label={label}>
      {items.map((i) => <button key={i.k} type="button" aria-pressed={value === i.k} onClick={() => { buzz.tap(); onChange(i.k); }}>{i.label}{i.n !== undefined ? ` ${i.n}` : ""}</button>)}
    </div>
  );
}
/** Shows 30 at a time with "Show more", like a phone list. */
export function useMore<T>(rows: T[], step = 30) {
  const [n, setN] = useState(step);
  return { shown: rows.slice(0, n), more: rows.length > n ? () => setN((x) => x + step) : null, left: Math.max(0, rows.length - n) };
}
export function More({ more, left }: { more: (() => void) | null; left: number }) {
  return more ? <button type="button" className="btn bs block" onClick={more}>Show {Math.min(30, left)} more</button> : null;
}
export function KV({ rows }: { rows: Array<[string, ReactNode] | null | false> }) {
  return <dl className="kv">{rows.filter(Boolean).map((r) => { const [k, v] = r as [string, ReactNode]; return <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>; })}</dl>;
}
/** A record card in a list: title, a line under it, a chip, facts and its buttons. */
export function Item({ title, sub, chip, facts, children, onClick, pick }: { title: ReactNode; sub?: ReactNode; chip?: ReactNode; facts?: Array<[string, ReactNode] | null | false>; children?: ReactNode; onClick?: () => void; pick?: { on: boolean; toggle: () => void; label: string } }) {
  return (
    <div className="card" onClick={onClick} role={onClick ? "button" : undefined} tabIndex={onClick ? 0 : undefined} style={onClick ? { cursor: "pointer" } : undefined}>
      <div className="row" style={{ alignItems: "flex-start" }}>
        {pick ? <button type="button" className={`box${pick.on ? " on" : ""}`} role="checkbox" aria-checked={pick.on} aria-label={pick.label} onClick={(e) => { e.stopPropagation(); pick.toggle(); }} style={{ width: 40, height: 40, borderRadius: 12 }}>{pick.on ? "✓" : ""}</button> : null}
        <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 15.5 }}>{title}</b>{sub ? <span className="mu" style={{ display: "block" }}>{sub}</span> : null}</span>
        {chip}
      </div>
      {facts ? <KV rows={facts} /> : null}
      {children ? <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }} onClick={(e) => e.stopPropagation()}>{children}</div> : null}
    </div>
  );
}
/** A form in a sheet with Cancel and the main button. */
export function FormSheet({ open, title, sub, onClose, onSave, saveLabel, busy, error, children }: { open: boolean; title: string; sub?: string; onClose: () => void; onSave: () => void; saveLabel: string; busy?: boolean; error?: string | null; children: ReactNode }) {
  return (
    <Sheet open={open} onClose={() => { if (!busy) onClose(); }} title={title}>
      {sub ? <p className="mu" style={{ fontSize: 14 }}>{sub}</p> : null}
      {children}
      {error ? <Note tone="er">{error}</Note> : null}
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="btn bs" style={{ flex: 1 }} disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className="btn bp" style={{ flex: 1 }} disabled={busy} onClick={onSave}>{busy ? "Saving…" : saveLabel}</button>
      </div>
    </Sheet>
  );
}

/** 4.2.2: message text with its web links made tappable (they open in the phone's browser). */
export function LinkText({ text }: { text: string | null | undefined }) {
  return <>{linkParts(String(text || "")).map((p, i) => (p.href ? <a key={i} className="lnk" href={p.href} target="_blank" rel="noopener noreferrer">{p.text}</a> : <span key={i}>{p.text}</span>))}</>;
}

/**
 * 4.2.2: attach from the camera or from the phone. "Take a photo" opens the camera (Android asks once to allow the
 * camera); "Choose a file" opens the phone's own file and photo picker, which needs no storage permission.
 */
export function AttachButtons({ onFiles, accept }: { onFiles: (files: FileList | null) => void; accept?: string }) {
  const cam = useRef<HTMLInputElement>(null);
  const pick = useRef<HTMLInputElement>(null);
  return (
    <div className="attach2">
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
      <input ref={pick} type="file" multiple accept={accept} hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
      <button type="button" className="btn bs" onClick={() => cam.current?.click()}><Camera size={18} />Take a photo</button>
      <button type="button" className="btn bs" onClick={() => pick.current?.click()}><FolderOpen size={18} />Choose a file</button>
    </div>
  );
}
