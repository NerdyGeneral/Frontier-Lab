import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    "dist/**",
    ".vinext/**",
    ".wrangler/**",
    ".sites-runtime/**",
    "outputs/**",
    "work/**",
    // Local tool state, including isolated working copies.
    ".claude/**",
    // Archived evidence scripts and logs from earlier releases; not part of the app.
    "docs/**",
  ]),
  {
    // Test harnesses load panels through a local CommonJS shim named `module`;
    // the Next.js rule about the module global does not apply to them.
    files: ["tests/**/*.{ts,tsx}", "src/**/*.test.{ts,tsx}"],
    rules: { "@next/next/no-assign-module-variable": "off" },
  },
  {
    // React Compiler readiness rules. 49 existing sites in src/ui set state in an
    // effect or read a ref during render. They are reported as warnings until the
    // shell is restructured; new code should not add to them.
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
    },
  },
]);

export default eslintConfig;
