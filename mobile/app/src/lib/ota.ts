import { CapacitorUpdater } from "@capgo/capacitor-updater";
import { APP_VERSION, SUPABASE_URL, db, isNative } from "./core";
import { FROM_PLAY } from "./native";

/**
 * App 4.3.0 (BAS-1218): new screens reach every phone over the air, with no reinstall.
 *  - The newest screens update is read from ReqGen's own database (reqgen_app_bundles), never from
 *    Capgo's servers: autoUpdate, statsUrl, updateUrl and channelUrl are switched off in
 *    capacitor.config.json.
 *  - The new screens must say "ready" within 15 seconds (screensReady below). If they do not, the
 *    phone goes back to the last good screens by itself and that update is never tried again.
 *  - A new APK is still needed only for a new permission or plugin, a new icon or name, or a new key.
 */
export type Bundle = { version: string; min_build: number; path: string; checksum: string; size_label: string | null; notes: { new?: string[]; fixed?: string[]; better?: string[] } | null };

/** Call once the first screen has drawn: it tells the updater these screens work. */
export function screensReady() {
  if (!isNative()) return;
  void CapacitorUpdater.notifyAppReady().catch(() => undefined);
}

const parts = (v: string) => v.split(/[^0-9]+/).filter(Boolean).map(Number);
export function newer(a: string, b: string) {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; }
  return false;
}

/** The screens running now: the last update applied, or the APK's own. */
export async function screensVersion(apkVersion = APP_VERSION): Promise<string> {
  if (!isNative()) return apkVersion;
  try {
    const c = await CapacitorUpdater.current();
    return c.bundle && c.bundle.id !== "builtin" && c.bundle.version ? c.bundle.version : apkVersion;
  } catch { return apkVersion; }
}

/** The newest active screens update this APK can take (min_build ≤ this APK's build), if newer than what runs now. */
export async function latestBundle(build: number, apkVersion = APP_VERSION): Promise<Bundle | null> {
  if (!isNative() || FROM_PLAY) return null;
  try {
    const { data, error } = await (await db()).from("reqgen_app_bundles").select("version,min_build,path,checksum,size_label,notes").eq("active", true).lte("min_build", build).order("released_at", { ascending: false }).limit(1).maybeSingle();
    if (error || !data) return null;
    const row = data as Bundle;
    return newer(row.version, await screensVersion(apkVersion)) ? row : null;
  } catch { return null; }
}

const bundleUrl = (path: string) => (/^https:\/\//.test(path) ? path : `${SUPABASE_URL}/storage/v1/object/public/app-releases/${path.replace(/^\/+/, "")}`);

/** Downloads the update, checks it (SHA-256), and restarts ReqGen on the new screens. Data and sign-in stay. */
export async function applyBundle(row: Bundle) {
  const b = await CapacitorUpdater.download({ url: bundleUrl(row.path), version: row.version, checksum: row.checksum });
  await CapacitorUpdater.set({ id: b.id });
}
