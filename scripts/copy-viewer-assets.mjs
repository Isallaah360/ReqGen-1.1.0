// ReqGen 6.4.0: copy the pdf.js reader and its picture decoders (packed with ReqGen, no outside
// addresses) to the website (public/vendor/pdfjs). The app has its own copy step (mobile/app/copy-pdfjs.mjs).
// Runs before every build. Safe to run again.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const files = [
  ["legacy/build/pdf.worker.min.mjs", "pdf.worker.min.mjs"],
  ["wasm/jbig2.wasm", "wasm/jbig2.wasm"],
  ["wasm/jbig2_nowasm_fallback.js", "wasm/jbig2_nowasm_fallback.js"],
  ["wasm/openjpeg.wasm", "wasm/openjpeg.wasm"],
  ["wasm/openjpeg_nowasm_fallback.js", "wasm/openjpeg_nowasm_fallback.js"],
  ["wasm/qcms_bg.wasm", "wasm/qcms_bg.wasm"],
];
const targets = [
  [join(root, "node_modules/pdfjs-dist"), join(root, "public/vendor/pdfjs")],
];
for (const [from, to] of targets) {
  if (!existsSync(from)) continue;
  for (const [a, b] of files) {
    mkdirSync(dirname(join(to, b)), { recursive: true });
    copyFileSync(join(from, a), join(to, b));
  }
  console.log(`pdf.js reader copied to ${to.slice(root.length + 1)}`);
}
