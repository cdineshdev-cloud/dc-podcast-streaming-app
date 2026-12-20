// Only used for the initial Cloudflare Workers Builds credential migration.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const names = ["FIREBASE_SERVICE_ACCOUNT_BASE64", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET", "CLOUDINARY_CLOUD_NAME", "ADMIN_EMAILS"];
const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
if (config.name !== "dc-podcast-streaming-app" || process.env.WORKERS_CI !== "1" || process.env.WORKERS_CI_BRANCH !== "main") {
  throw new Error("Runtime migration is enabled only for this Worker's main branch in Workers Builds.");
}
for (const name of names) {
  if (!process.env[name]?.trim()) throw new Error(`Missing Cloudflare Build setting: ${name}`);
}
const secrets = Object.fromEntries(names.map((name) => [name, process.env[name]]));
const childEnv = { ...process.env };
for (const name of names) delete childEnv[name];
const dir = mkdtempSync(join(tmpdir(), "podcast-runtime-"));
try {
  const file = join(dir, "secrets.json");
  writeFileSync(file, JSON.stringify(secrets), { mode: 0o600, flag: "wx" });
  const result = spawnSync("./node_modules/.bin/wrangler", ["deploy", "--secrets-file", file], { env: childEnv, stdio: "inherit" });
  if (result.error) throw new Error("Unable to invoke Wrangler.");
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
