/// <reference path="../globals.d.ts" />
import { sound } from "./sound";
import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";
import { StatusBar, Style } from "@capacitor/status-bar";
import { App } from "@capacitor/app";
import { NativeBiometric } from "@capgo/capacitor-native-biometric";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { FileOpener } from "@capacitor-community/file-opener";
import { APP_VERSION, db, isNative, store } from "./core";

/** Short vibrations on actions that matter. */
export const buzz = {
  tap: () => { if (isNative()) void Haptics.impact({ style: ImpactStyle.Light }).catch(() => null); },
  // 6.4.5: a soft sound with each success and error (switch off in Settings)
  ok: () => { sound("success"); if (isNative()) void Haptics.notification({ type: NotificationType.Success }).catch(() => null); },
  bad: () => { sound("error"); if (isNative()) void Haptics.notification({ type: NotificationType.Error }).catch(() => null); },
};

/** The status bar follows light and dark, readable on Android 15 and newer. */
export function paintStatusBar(dark: boolean) {
  if (!isNative()) return;
  void StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => null);
  // the page's own background (IET logo palette), read after the theme is applied
  const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() || (dark ? "#0B0C0D" : "#F5F7F8");
  void StatusBar.setBackgroundColor({ color: bg }).catch(() => null);
}

// ---- App PIN (6 numbers) and the 60-minute lock ------------------------------------------------------------
// 4.3.0 (security): the PIN is kept only as a salted, slow fingerprint (PBKDF2-SHA-256, 210,000 rounds, a random
// salt for this phone), so a copy of the phone's storage cannot be tried quickly. Five wrong PINs ask for the
// password again (Unlock) or the code (Confirm). A PIN kept the old way is checked once and moved to the new way.
const ROUNDS = 210000;
const hex = (b: ArrayBuffer | Uint8Array) => Array.from(b instanceof Uint8Array ? b : new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (h: string) => new Uint8Array((h.match(/../g) || []).map((x) => parseInt(x, 16)));
async function oldSha(text: string) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`reqgen-pin:${text}`)));
}
async function slow(text: string, salt: Uint8Array, rounds = ROUNDS) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(`reqgen-pin:${text}`), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: rounds }, key, 256));
}
async function seal(text: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ROUNDS}$${hex(salt)}$${await slow(text, salt)}`;
}
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
export const pin = {
  async isSet() { return !!(await store.get<string | null>("rg:pin", null)); },
  async set(p: string) { await store.set("rg:pin", await seal(p)); },
  async clear() { await store.del("rg:pin"); },
  async matches(p: string) {
    const kept = await store.get<string | null>("rg:pin", null);
    if (!kept) return false;
    const m = /^pbkdf2\$(\d+)\$([0-9a-f]+)\$([0-9a-f]{64})$/.exec(kept);
    if (m) return same(await slow(p, unhex(m[2]), Number(m[1])), m[3]);
    // a PIN kept by app 4.2.x or older: check it the old way, then keep it the new way
    if (!same(await oldSha(p), kept)) return false;
    await store.set("rg:pin", await seal(p));
    return true;
  },
};
const LOCK_AFTER = 60 * 60 * 1000; // 6.4.4: 60 minutes, as on the website
export async function touch() { await store.set("rg:active", Date.now()); }
export async function lockDue() { return Date.now() - (await store.get<number>("rg:active", 0)) > LOCK_AFTER; }

// ---- Fingerprint ------------------------------------------------------------------------------------
export const finger = {
  async ready() {
    if (!isNative()) return false;
    try { return (await NativeBiometric.isAvailable()).isAvailable; } catch { return false; }
  },
  async on() { return !!(await store.get<boolean>("rg:finger", false)); },
  async set(v: boolean) { await store.set("rg:finger", v); },
  async check(reason = "Open ReqGen") {
    await NativeBiometric.verifyIdentity({ reason, title: "ReqGen", subtitle: reason, description: "Use your fingerprint" });
  },
};

// ---- Back button, app version, updates -------------------------------------------------------------
export async function appVersion() {
  if (!isNative()) return { version: APP_VERSION, build: 0 };
  try { const i = await App.getInfo(); return { version: i.version, build: Number(i.build) || 0 }; } catch { return { version: APP_VERSION, build: 0 }; }
}
export type Release = { version: string; build: number; apk: string; size?: string; new?: string[]; fixed?: string[]; better?: string[] };
/** 4.0.0: the newest version is announced in the ReqGen database (Administration publishes it). */
export const PLAY_URL = "https://play.google.com/store/apps/details?id=ng.com.barderians.reqgen";
/** 4.2.2: true in the Google Play copy. Google Play updates it, so the app never downloads an APK itself. */
export const FROM_PLAY = __REQGEN_STORE__ === "play";
export async function newerRelease(): Promise<Release | null> {
  if (!isNative() || FROM_PLAY) return null;
  try {
    const { data, error } = await (await db()).from("reqgen_app_releases").select("version,build,apk_url,notes").order("build", { ascending: false }).limit(1).maybeSingle();
    if (error || !data) return null;
    const row = data as { version: string; build: number; apk_url: string; notes: { new?: string[]; fixed?: string[]; better?: string[]; size?: string } | null };
    const mine = await appVersion();
    return row.build > mine.build ? { version: row.version, build: row.build, apk: row.apk_url, ...(row.notes || {}) } : null;
  } catch { return null; }
}
export async function downloadAndInstall(rel: Release, onProgress: (pct: number, got: number, total: number) => void, cancelled: () => boolean) {
  const url = rel.apk;
  const l = await Filesystem.addListener("progress", (p) => { if (p.contentLength > 0) onProgress(Math.min(100, Math.round((p.bytes / p.contentLength) * 100)), p.bytes, p.contentLength); });
  try {
    await Filesystem.downloadFile({ url, path: "ReqGen-update.apk", directory: Directory.Cache, progress: true });
    if (cancelled()) { await Filesystem.deleteFile({ path: "ReqGen-update.apk", directory: Directory.Cache }).catch(() => null); return; }
    const { uri } = await Filesystem.getUri({ path: "ReqGen-update.apk", directory: Directory.Cache });
    await FileOpener.open({ filePath: uri, contentType: "application/vnd.android.package-archive" });
  } finally { await l.remove(); }
}
export function onBack(fn: () => void) {
  if (!isNative()) return () => undefined;
  const h = App.addListener("backButton", fn);
  return () => { void h.then((x) => x.remove()); };
}
export function onResume(fn: (active: boolean) => void) {
  if (!isNative()) return () => undefined;
  const h = App.addListener("appStateChange", ({ isActive }) => fn(isActive));
  return () => { void h.then((x) => x.remove()); };
}
export const exitApp = () => { if (isNative()) void App.exitApp(); };
