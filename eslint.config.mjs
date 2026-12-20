import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["scripts/**/*.cjs"],
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // v4.6.11: the Android app project (built on the laptop with MAKE_APP.bat)
    "mobile/**",
    // 6.0.0: Supabase Edge Functions run on Deno, not in the website build
    "supabase/**",
    // 6.4.0: the pdf.js reader, copied from node_modules before each build
    "public/vendor/**",
  ]),
]);

export default eslintConfig;
