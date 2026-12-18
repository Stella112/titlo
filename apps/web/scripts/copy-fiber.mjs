// Copies the self-contained fiber-js browser bundle (WASM + workers inlined) to /public so it is served
// as a static, cacheable file and loaded on demand (not processed by the Next bundler).
import { copyFileSync, mkdirSync, readFileSync, statSync } from "node:fs";
const pkgDir = "node_modules/@nervosnetwork/fiber-js";
const { version } = JSON.parse(readFileSync(`${pkgDir}/package.json`, "utf8"));
if (version !== "0.10.1") throw new Error(`expected fiber-js 0.10.1, got ${version}`);
mkdirSync("public/fiber", { recursive: true });
const out = `public/fiber/fiber-js-${version}.js`;
copyFileSync(`${pkgDir}/dist/index.js`, out);
console.log(`copied ${out} (${(statSync(out).size / 1e6).toFixed(1)} MB)`);

// The public guides shown at /docs.
import { cpSync, mkdirSync as mk } from "node:fs";
const docs = new URL("../public/docs/", import.meta.url);
mk(docs, { recursive: true });
for (const f of ["openapi.yaml", "quickstart.md", "mcp.md", "api.md", "webhooks.md", "status.md"]) cpSync(new URL(`../../../docs/${f}`, import.meta.url), new URL(f, docs));
