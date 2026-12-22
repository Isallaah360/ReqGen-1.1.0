import Image from "next/image";
import Link from "next/link";
import Icon from "./components/v4/Icon";

/**
 * ReqGen 6.4.4 home page (Ribbon, approved 22 Dec 2026): a short welcome with the IET logo in a slowly
 * turning ring, a moving strip of notices, how a request moves in five steps, and the Android app.
 * IET brand only; the developer appears in the footer. Motion stops when the device asks for less.
 */
const NOTES = (
  <>
    <span><b>New:</b> the ReqGen app for Android. <Link href="/app">Download it</Link></span>
    <span>A request that waits 25 working minutes moves to the officer&apos;s backup</span>
    <span>Sign in with your 2FA code once every 12 hours, then confirm with your fingerprint or WhatsApp</span>
    <span>Registry is told about every request until it is treated</span>
    <span>Need help? <Link href="/docs">Read the guide</Link></span>
  </>
);

const STEPS = [
  ["Raise", "Staff write the request, choose the subhead and send it."],
  ["Department review", "The HOD, HR Coordinator and other officers on the route approve or return it."],
  ["DG approval", "The DG approves and stamps. When he is away, the officer acting for him signs."],
  ["Payment voucher", "Account chooses the payee and makes the voucher. The Auditor and the counter signer sign."],
  ["Paid and filed", "Registry follows it until it is treated, without seeing what is inside."],
];

export default function HomePage() {
  return (
    <div className="rb-home">
      <section className="rb-hero" aria-labelledby="home-title">
        <div className="rb-hero-text">
          <span className="rb-eyebrow">Islamic Education Trust, General Headquarters, Minna</span>
          <h1 id="home-title">Requests and payments, <span className="rb-c1">signed, routed</span> and <span className="rb-c2">tracked.</span></h1>
          <p>ReqGen carries every IET request from the officer who raises it to the DG and Account, with transparent workflows, accountable approvals and efficient service.</p>
          <div className="rb-hero-actions">
            <Link className="v4-btn v4-btn-primary v4-btn-lg" href="/login"><Icon name="lock" />Sign in to your account</Link>
            <Link className="v4-btn v4-btn-secondary v4-btn-lg" href="/signup"><Icon name="user" />Create an account</Link>
          </div>
        </div>
        <div className="rb-hero-logo" aria-hidden="true">
          <span className="rb-ring" />
          <span className="rb-disc" />
          <Image src="/v4/iet-logo.png" alt="" width={236} height={236} priority />
        </div>
      </section>
      <div className="s6-home-strip rb-strip" role="region" aria-label="ReqGen notices">
        <div className="s6-run">
          <span>{NOTES}</span>
          <span aria-hidden="true" inert>{NOTES}</span>
        </div>
      </div>
      <section className="rb-steps" aria-labelledby="steps-title">
        <h2 id="steps-title">How a request moves</h2>
        <ol>
          {STEPS.map(([t, d], i) => (
            <li key={t}><span>{i + 1}</span><b>{t}</b><p>{d}</p></li>
          ))}
        </ol>
        <Link className="rb-appcard" href="/app">
          <i aria-hidden="true"><Icon name="smartphone" /></i>
          <span><b>The ReqGen app is here</b><small>Download it for your Android phone. It updates itself when a new version is ready.</small></span>
          <em>Download the app</em>
        </Link>
      </section>
    </div>
  );
}
