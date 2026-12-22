"use client";

import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import AppFrame, { SiteFooter } from "@/app/components/v4/AppFrame";
import { isV4Page } from "@/lib/v4/modules";
import { applyTheme } from "@/lib/theme";

/**
 * ReqGen 6.2.0: website frame switch (Blueprint 08). Earlier: v4.0.0 app shell switch.
 * Public pages (home, sign-in, 2FA…) and embedded/print views render on their
 * own. Every signed-in page sits inside the v4 frame (left menu, top bar,
 * breadcrumb, footer). Pages not yet rebuilt in v4 keep their v3 styles via
 * the .rg-content wrapper.
 */
const PUBLIC_PATHS = new Set([
  "/",
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/mfa",
  "/mfa/setup",
  "/unauthorized",
  "/check",
  "/app",
  "/console",
  "/credits",
]);

export default function GovernmentAppShell({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<ShellFallback />}>
      <ShellSwitch>{children}</ShellSwitch>
    </Suspense>
  );
}

function ShellFallback() {
  return (
    <div className="v4-ui" style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
      <div className="v4-card v4-card-pad" style={{ textAlign: "center" }}>
        <strong>ReqGen</strong>
        <p className="v4-muted" style={{ margin: "4px 0 0" }}>Loading your secure workspace…</p>
      </div>
    </div>
  );
}

function ShellSwitch({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
  const params = useSearchParams();
  const embedded = params.get("embedded") === "1";
  const isPublic = PUBLIC_PATHS.has(pathname) || pathname.startsWith("/check/");

  if (embedded || pathname === "/console") return <>{children}</>;
  // 6.2.0: public pages (sign-in, sign-up, 2FA, password) sit in the same plain website frame
  if (isPublic) return <PublicFrame>{children}</PublicFrame>;

  const moduleKey = pathname.split("/").filter(Boolean)[0] || "dashboard";
  return (
    <AppFrame>
      {isV4Page(pathname)
        ? children
        : <div className={`rg-content v4-legacy module-${moduleKey}`} data-route={pathname}>{children}</div>}
    </AppFrame>
  );
}

function PublicFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="s6-site s6-public rb-public">
      <div className="rb-ribbon" aria-hidden="true" />
      <header className="rb-pub-top">
        <div className="rb-pub-in">
          <Link className="rb-pub-brand" href="/">
            <Image src="/v4/iet-logo.png" alt="Islamic Education Trust logo" width={46} height={46} priority />
            <span><b>Req<i>Gen</i></b><small>Islamic Education Trust, Request and Payment System</small></span>
          </Link>
          <nav className="rb-pub-nav" aria-label="ReqGen">
            <Link href="/">Home</Link>
            <Link href="/docs">How it works</Link>
            <Link href="/app">Android app</Link>
            <Link href="/docs#help">Help</Link>
            <ThemeButton />
            <Link className="v4-btn v4-btn-primary rb-pub-signin" href="/login">Sign in</Link>
          </nav>
        </div>
      </header>
      <main className="s6-page s6-public-page">{children}</main>
      <SiteFooter />
    </div>
  );
}

/** 6.4.4: light or dark, one tap, remembered on this device. */
function ThemeButton() {
  return (
    <button type="button" className="rb-theme" aria-label="Switch light or dark" onClick={() => {
      const dark = document.documentElement.dataset.theme === "dark";
      applyTheme(dark ? "light" : "dark");
    }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
    </button>
  );
}
