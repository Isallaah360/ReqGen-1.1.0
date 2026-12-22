"use client";

import Image from "next/image";
import Link from "next/link";
import Icon from "@/app/components/v4/Icon";
import { useApp } from "@/lib/app/useApp";

/**
 * ReqGen v4 public card (home, sign-in, 2FA, create account, reset): IET logo,
 * title, the form, and the footer with "Powered by" Barderian Enterprises.
 */
export default function PublicAuthShell({
  title,
  subtitle,
  children,
  showHomeLink = true,
  steps,
  wide = false,
}: {
  title: string;
  subtitle: React.ReactNode;
  children: React.ReactNode;
  showHomeLink?: boolean;
  steps?: { total: number; current: number };
  wide?: boolean;
}) {
  const { app } = useApp();
  // 6.4.4 (Ribbon): a wide two-part card. The golden side explains how signing in works; the form has
  // room to breathe. Wide forms (create account) use the whole card.
  return (
    <main className={`v4-ui rb-auth${wide ? " rb-auth-wide" : ""}`}>
      <div className="rb-auth-card">
        {!wide ? (
          <aside className="rb-auth-side">
            <Image src="/v4/iet-logo.png" alt="Islamic Education Trust logo" width={84} height={84} priority />
            <h2>ReqGen for the Islamic Education Trust</h2>
            <p>Raise, approve and track requests and payment vouchers.</p>
            <ol>
              <li><b>1</b>Your password, and the 2FAS code once every 12 hours on this device</li>
              <li><b>2</b>Approve, sign and send with your fingerprint or a WhatsApp code</li>
              <li><b>3</b>In the app, your fingerprint does it in one touch</li>
            </ol>
          </aside>
        ) : null}
        <section className={`rb-auth-form v4-auth-card ${wide ? "v4-wide" : ""}`}>
          <h1 className="v4-auth-title">{title}</h1>
          <p className="v4-auth-sub">{subtitle}</p>
          {steps ? (
            <div className="v4-steps-dots" aria-label={`Step ${steps.current} of ${steps.total}`}>
              {Array.from({ length: steps.total }, (_, i) => <span key={i} className={i < steps.current ? "v4-on" : undefined} />)}
            </div>
          ) : null}
          <div className="v4-auth-form auth-body">{children}</div>
          {showHomeLink && !app ? <Link href="/" className="v4-back-home"><Icon name="left" size="sm" /> Back to the home page</Link> : null}
          {app ? <AppFoot /> : null}
        </section>
      </div>
    </main>
  );
}

export function PublicFoot() {
  return (
    <div className="v4-auth-foot">
      <div className="v4-auth-values"><span>Secure</span><i /><span>Reliable</span><i /><span>Accountable</span></div>
      <div className="v4-powered">
        <Image src="/v4/be-logo.png" alt="Barderian Enterprises logo" width={40} height={40} />
        <div><small>Powered by</small><strong>BARDERIAN <em>ENTERPRISES</em></strong></div>
      </div>
      <div className="v4-contact-row">
        <a href="https://barderians.com.ng" target="_blank" rel="noreferrer"><Icon name="info" size="sm" />barderians.com.ng</a>
        <a href="/go/whatsapp" target="_blank" rel="noreferrer"><Icon name="message" size="sm" />WhatsApp</a>
        <a href="mailto:info@barderians.com.ng"><Icon name="mail" size="sm" />info@barderians.com.ng</a>
      </div>
      <span>© {new Date().getFullYear()} Islamic Education Trust. All rights reserved. <Link href="/credits">Open-source credits</Link></span>
    </div>
  );
}

/** v4.6.11: the app's own short footer (brief §7): the year, the app version and the developer. */
export function AppFoot() {
  const { version } = useApp();
  return (
    <div className="v4-app-foot">
      <div>© {new Date().getFullYear()} Islamic Education Trust</div>
      <div>ReqGen app {version || ""}</div>
      <div>Developed by <b>Barderian Enterprises</b></div>
      <div><a href="/go/whatsapp" target="_blank" rel="noreferrer">WhatsApp</a>, <a href="mailto:info@barderians.com.ng">info@barderians.com.ng</a></div>
    </div>
  );
}
