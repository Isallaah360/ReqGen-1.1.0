// ReqGen app 4.3.0: copy the pdf.js reader (packed in the app, no outside addresses) into public/pdfjs
// so the attachment viewer can draw PDF files. Runs before every build.
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const from = join(here, "node_modules/pdfjs-dist");
const to = join(here, "public/pdfjs");
for (const [a, b] of [
  ["legacy/build/pdf.worker.min.mjs", "pdf.worker.min.mjs"],
  ["wasm/jbig2.wasm", "wasm/jbig2.wasm"],
  ["wasm/jbig2_nowasm_fallback.js", "wasm/jbig2_nowasm_fallback.js"],
  ["wasm/openjpeg.wasm", "wasm/openjpeg.wasm"],
  ["wasm/openjpeg_nowasm_fallback.js", "wasm/openjpeg_nowasm_fallback.js"],
  ["wasm/qcms_bg.wasm", "wasm/qcms_bg.wasm"],
]) {
  mkdirSync(dirname(join(to, b)), { recursive: true });
  copyFileSync(join(from, a), join(to, b));
}
