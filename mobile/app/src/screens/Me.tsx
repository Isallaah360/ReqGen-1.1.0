import { setSoundOn, sound, soundOn } from "../lib/sound";
import { useEffect, useState } from "react";
import { Bell, Download, Fingerprint, Info, KeyRound, LogOut, PenLine, ShieldCheck, UserRound } from "lucide-react";
import { FROM_PLAY, PLAY_URL, appVersion, downloadAndInstall, finger, newerRelease, onResume, pin, type Release } from "../lib/native";
import { applyBundle, latestBundle, screensVersion, type Bundle } from "../lib/ota";
import { useApp } from "../App";
import { Avatar, Big, Body, Cell, Chev, Head, Note, Sheet, Toggle, toast, useNav } from "../ui";
import { AppGrid } from "./Offices";
import Notices from "./Notices";
import { MyAccess, MyActivity, SetupGuide } from "./office/Mine";
import { History, ListChecks } from "lucide-react";
import { Credits, Profile, Security, SignaturePhoto } from "./Account";
import { PinPad } from "./Unlock";

/** 4.2.1: the Settings tab (it was "Me"): this phone and how ReqGen looks. The person's own things are in ProfileScreen, opened from their photo. */
export default function SettingsScreen() {
  const { theme, setTheme } = useApp();
  const { push } = useNav();
  const [ver, setVer] = useState({ version: "2.0.0", build: 0 });
  const [rel, setRel] = useState<Release | null>(null);
  const [checked, setChecked] = useState(false);
  const [fing, setFing] = useState(false);
  const [canFing, setCanFing] = useState(false);
  const [sheet, setSheet] = useState<null | "pin" | "update" | "quick" | "out">(null);
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [screens, setScreens] = useState("");
  useEffect(() => {
    // 4.3.0 (BAS-1218): a newer APK first; if none, a quick screens update (no reinstall). Checked again on resume.
    const check = async () => {
      const v = await appVersion(); setVer(v);
      setScreens(await screensVersion(v.version));
      const r = await newerRelease(); setRel(r);
      setBundle(r ? null : await latestBundle(v.build, v.version));
      setChecked(true);
    };
    void check();
    void finger.on().then(setFing); void finger.ready().then(setCanFing);
    return onResume((active) => { if (active) void check(); });
  }, []);
  return (
    <>
      <Big>Settings</Big>
      <Body tabs>
        <div className="grp">
          <Cell icon={<Fingerprint size={18} />} iconTone="ok" title="Fingerprint" sub={canFing ? (fing ? "On" : "Off") : "Not set up on this phone"}
            right={canFing ? <Toggle on={fing} label="Fingerprint" onChange={async (v) => {
              if (v) { try { await finger.check("Turn on fingerprint"); } catch { return; } }
              await finger.set(v); setFing(v); toast(v ? "Fingerprint on." : "Fingerprint off.");
            }} /> : undefined} />
          <Cell icon={<KeyRound size={18} />} iconTone="wa" title="App PIN" sub="Change the 6 numbers" right={<Chev />} onClick={() => setSheet("pin")} />
        </div>
        <div className="sect"><b>Light or dark</b></div>
        <div className="seg" role="radiogroup" aria-label="Light or dark">
          {(["light", "dark", "system"] as const).map((t) => (
            <button key={t} type="button" role="radio" aria-selected={theme === t} aria-checked={theme === t} onClick={() => setTheme(t)}>{t === "system" ? "Match phone" : t === "light" ? "Light" : "Dark"}</button>
          ))}
        </div>
        <div className="sect"><b>Sounds</b></div>
        <SoundSwitch />
        <div className="grp">
          <Cell icon={<ShieldCheck size={18} />} iconTone="in" title="Security and phones" sub="2FA, fingerprint, phones set up" right={<Chev />} onClick={() => push(<Security />)} />
          <Cell icon={<ListChecks size={18} />} iconTone="in" title="Setup guide" sub="The steps that make an account ready" right={<Chev />} onClick={() => push(<SetupGuide />)} />
          <Cell icon={<Bell size={18} />} iconTone="mu" title="Notices" sub="SMS, e-mail and app, for every request that reaches you" />
          {FROM_PLAY
            ? <Cell icon={<Download size={18} />} iconTone="mu" title={`App version ${ver.version}`} sub="Updates come from Google Play" onClick={() => { window.location.href = PLAY_URL; }} right={<Chev />} />
            : <Cell icon={<Download size={18} />} iconTone={rel || bundle ? "wa" : "mu"} title={`App version ${ver.version}${screens && screens !== ver.version ? `, screens ${screens}` : ""}`} sub={!checked ? "Checking for a newer version…" : rel ? `Version ${rel.version} is ready` : bundle ? `Update ReqGen: a quick update with no reinstall (${bundle.version})` : "Up to date"} onClick={rel ? () => setSheet("update") : bundle ? () => setSheet("quick") : undefined} right={rel || bundle ? <Chev /> : undefined} />}
        </div>
        <button type="button" className="btn bsignout block" onClick={() => setSheet("out")}><LogOut size={18} />Sign out of this phone</button>
        <p className="foot">Developed by Barderian Enterprises, info@barderians.com.ng</p>
      </Body>
      <ChangePin open={sheet === "pin"} onClose={() => setSheet(null)} />
      {rel ? <UpdateSheet open={sheet === "update"} onClose={() => setSheet(null)} rel={rel} /> : null}
      {bundle ? <QuickSheet open={sheet === "quick"} onClose={() => setSheet(null)} b={bundle} /> : null}
      <SignOutSheet open={sheet === "out"} onClose={() => setSheet(null)} />
    </>
  );
}


/** 4.2.1: the person's own page, opened by tapping their photo on Home. */
export function ProfileScreen() {
  const { me } = useApp();
  const { push } = useNav();
  const [ver, setVer] = useState({ version: "2.0.0", build: 0 });
  const [sheet, setSheet] = useState<null | "about" | "out">(null);
  useEffect(() => { void appVersion().then(setVer); }, []);
  const ic = (n: React.ReactNode) => <span className="app-svg">{n}</span>;
  return (
    <>
      <Head title="Profile" />
      <Body>
        <div className="prof">
          <Avatar name={me.full_name} url={me.avatar_url} size="xl" />
          <b>{me.full_name}</b>
          <small>{[me.roleName, me.deptName].filter(Boolean).join(", ")}</small>
        </div>
        <AppGrid label="Your profile" items={[
          { key: "account", label: "My account", icon: ic(<UserRound size={28} />), color: "#146185", onClick: () => push(<Profile />) },
          { key: "sign", label: "Signature and photo", icon: ic(<PenLine size={28} />), color: "#F9A11F", onClick: () => push(<SignaturePhoto />) },
          { key: "access", label: "My access", icon: ic(<KeyRound size={28} />), color: "#31A8E0", onClick: () => push(<MyAccess />) },
          { key: "activity", label: "My activity", icon: ic(<History size={28} />), color: "#F47824", onClick: () => push(<MyActivity />) },
          { key: "notices", label: "Notices", icon: ic(<Bell size={28} />), color: "#7C4B03", onClick: () => push(<Notices meId={me.id} onRead={() => null} />) },
          { key: "about", label: "About ReqGen", icon: ic(<Info size={28} />), color: "#146185", onClick: () => setSheet("about") },
        ]} />
        <p className="mu" style={{ textAlign: "center", margin: 0 }}>ReqGen app {ver.version}{ver.build ? `, build ${ver.build}` : ""}</p>
        <button type="button" className="btn bsignout block" onClick={() => setSheet("out")}><LogOut size={18} />Sign out of this phone</button>
      </Body>
      <Sheet open={sheet === "about"} onClose={() => setSheet(null)} title="About ReqGen">
        <p className="mu" style={{ fontSize: 14 }}>IET ReqGen, the requisition and approval system of the Islamic Education Trust. App version {ver.version}.</p>
        <p className="mu" style={{ fontSize: 14 }}>Your data stays with IET. ReqGen never sells, shares or leaks it, and has no trackers or adverts. The app talks only to the ReqGen database.</p>
        <p className="mu" style={{ fontSize: 14 }}>Developed by Barderian Enterprises, info@barderians.com.ng</p>
        <button type="button" className="btn bs block" onClick={() => { setSheet(null); push(<Credits />); }}>Open-source credits</button>
      </Sheet>
      <SignOutSheet open={sheet === "out"} onClose={() => setSheet(null)} />
    </>
  );
}

function SignOutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { signOut } = useApp();
  return (
    <Sheet open={open} onClose={onClose} title="Sign out of this phone?">
      <p className="mu" style={{ fontSize: 14 }}>Your PIN, fingerprint and the lists saved on this phone are removed. Next time you sign in with your password and the code.</p>
      <button type="button" className="btn bd block" onClick={() => void signOut()}>Sign out</button>
      <button type="button" className="btn bs block" onClick={onClose}>Cancel</button>
    </Sheet>
  );
}

function ChangePin({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [step, setStep] = useState<"old" | "new" | "again">("old");
  const [first, setFirst] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { if (open) { setStep("old"); setMsg(null); } }, [open]);
  return (
    <Sheet open={open} onClose={onClose} title={step === "old" ? "Type your current PIN" : step === "new" ? "Choose a new PIN" : "Type the new PIN again"}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
        <PinPad key={step} error={msg} onFull={async (p) => {
          if (step === "old") { if (await pin.matches(p)) { setMsg(null); setStep("new"); return true; } setMsg("That PIN is not right."); return false; }
          if (step === "new") { if (/^(\d)\1{5}$/.test(p) || "0123456789".includes(p) || "9876543210".includes(p)) { setMsg("Too easy to guess. Choose another PIN."); return false; } setFirst(p); setMsg(null); setStep("again"); return true; }
          if (p !== first) { setMsg("The two PINs are not the same. Start again."); setStep("new"); return false; }
          await pin.set(p); toast("PIN changed."); onClose(); return true;
        }} />
      </div>
    </Sheet>
  );
}

/** 4.3.0 (BAS-1218): the quick screens update. One tap downloads it, checks it and restarts ReqGen. */
function QuickSheet({ open, onClose, b }: { open: boolean; onClose: () => void; b: Bundle }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Sheet open={open} onClose={() => { if (!busy) onClose(); }} title="Update ReqGen">
      <p className="mu">A quick update with no reinstall: version {b.version}{b.size_label ? `, ${b.size_label}` : ""}. Your data and sign-in stay.</p>
      {[...(b.notes?.new || []), ...(b.notes?.better || []), ...(b.notes?.fixed || [])].slice(0, 6).map((t, i) => <p key={i} className="mu" style={{ fontSize: 14 }}>{t}</p>)}
      {err ? <Note tone="er">{err}</Note> : null}
      <button type="button" className="btn bp block" disabled={busy} onClick={async () => {
        setBusy(true); setErr(null);
        try { await applyBundle(b); } catch { setErr("The update could not be downloaded or checked. Check the network and try again."); setBusy(false); }
      }}><Download size={18} />{busy ? "Updating… ReqGen restarts by itself" : "Update now"}</button>
    </Sheet>
  );
}

function UpdateSheet({ open, onClose, rel }: { open: boolean; onClose: () => void; rel: Release }) {
  const [pct, setPct] = useState<number | null>(null);
  const [stop, setStop] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Sheet open={open} onClose={() => { if (pct === null) onClose(); }} title={`Version ${rel.version} is ready`}>
      {rel.size ? <p className="mu">Download size {rel.size}.</p> : null}
      {[...(rel.new || []), ...(rel.better || []), ...(rel.fixed || [])].slice(0, 6).map((t, i) => <p key={i} className="mu" style={{ fontSize: 14 }}>{t}</p>)}
      {pct !== null ? <div className="bar-prog" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div> : null}
      {err ? <Note tone="er">{err}</Note> : null}
      {pct === null ? (
        <button type="button" className="btn bp block" onClick={async () => {
          setPct(0); setErr(null); setStop(false);
          try { await downloadAndInstall(rel, (p) => setPct(p), () => stop); } catch { setErr("The download stopped. Check the network and try again."); }
          setPct(null);
        }}><Download size={18} />Download and install</button>
      ) : <button type="button" className="btn bs block" onClick={() => setStop(true)}>Cancel</button>}
    </Sheet>
  );
}

/** 6.4.5: soft sounds for actions, on or off on this phone. */
function SoundSwitch() {
  const [on, setOn] = useState(soundOn());
  return (
    <div className="seg" role="radiogroup" aria-label="Sounds">
      {([true, false] as const).map((v) => (
        <button key={String(v)} type="button" role="radio" aria-selected={on === v} aria-checked={on === v} onClick={() => { setSoundOn(v); setOn(v); if (v) sound("done"); }}>{v ? "On" : "Off"}</button>
      ))}
    </div>
  );
}
