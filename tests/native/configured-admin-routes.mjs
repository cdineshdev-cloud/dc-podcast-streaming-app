/** Production server smoke with synthetic public config, no Firebase credentials.
 * Run after the existing unconfigured native suite. Never run with local .env
 * files, real authorization cookies, media IDs, or provider requests.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

assert.equal(process.env.POD_CONFIGURED_ROUTE_QA, "YES", "Explicit disposable synthetic configuration required");
assert.equal(process.versions.node.split(".")[0], "24", "Use the same Node major as deployment and CI");
for (const name of [".env", ".env.local", ".env.production", ".env.production.local"]) {
  assert.ok(!existsSync(resolve(name)), "Refusing configured route smoke with local environment files");
}
const dir = await mkdtemp(join(tmpdir(), "pod-configured-route-"));
const preload = join(dir, "loopback-only.cjs");
const denied = join(dir, "denied-connection");
const next = resolve("node_modules/next/dist/bin/next");
// Only synthetic public values. No inherited Firebase Admin, B2, Cloudinary,
// Google credentials or auth token; neither build nor HTTP routes receives them.
const env = {
  PATH: process.env.PATH ?? "", HOME: dir, TMPDIR: dir, XDG_CONFIG_HOME: dir,
  NEXT_TELEMETRY_DISABLED: "1", NODE_ENV: "production",
  NEXT_PUBLIC_FIREBASE_API_KEY: "synthetic-public-placeholder",
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "pod-route-fixture.invalid",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: "pod-route-fixture",
  NEXT_PUBLIC_FIREBASE_APP_ID: "1:123456789:web:syntheticfixture",
  POD_QA_DENIED_PATH: denied,
};
const base = "http://127.0.0.1:31379";
let server;
// The preload additionally confines the actual Node HTTP server/SDK sockets
// to loopback or IPC, without replacing Firebase SDK behavior. Even a caught
// attempted external connection fails the smoke via its marker file.
const guard = `const net = require("node:net"), fs = require("node:fs");
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const a = Array.isArray(args[0]) ? args[0] : args;
  const first = a[0];
  const options = first && typeof first === "object" ? first : null;
  if (options?.path || (typeof first === "string" && !/^\\d+$/.test(first))) {
    return connect.apply(this, args); // Unix IPC
  }
  const host = options?.host ?? (typeof a[1] === "string" ? a[1] : "localhost");
  if (!["localhost", "127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(host)) {
    fs.writeFileSync(process.env.POD_QA_DENIED_PATH, "non-loopback socket blocked");
    throw new Error("Synthetic route fixture forbids non-loopback connections");
  }
  return connect.apply(this, args);
};`;
function child(args, childEnv) {
  const proc = spawn(process.execPath, [next, ...args], { env: childEnv, stdio: "inherit" });
  const done = new Promise((ok, fail) => {
    proc.once("error", fail);
    proc.once("exit", (code, signal) => ok({ code, signal }));
  });
  return { proc, done };
}
try {
  await writeFile(preload, guard);
  const guardedEnv = { ...env, NODE_OPTIONS: "--require=" + preload };
  const build = child(["build"], guardedEnv);
  assert.deepEqual(await build.done, { code: 0, signal: null }, "Synthetic configured production build failed");
  server = child(["start", "--hostname", "127.0.0.1", "--port", "31379"], guardedEnv);
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (server.proc.exitCode !== null || server.proc.signalCode !== null) break;
    try {
      const r = await fetch(base + "/", { redirect: "manual", signal: AbortSignal.timeout(2000) });
      await r.arrayBuffer();
      if (r.status === 200) { ready = true; break; }
    } catch { /* allow startup */ }
    await delay(1000);
  }
  assert.ok(ready, "Synthetic configured server did not become ready");
  // No cookies, no redirect following, no token, malformed audio ID guarantees
  // the actual route's regex check runs before provider lookup.
  const request = path => fetch(base + path, { redirect: "manual", signal: AbortSignal.timeout(15000) });
  const admin = await request("/admin"), html = await admin.text();
  assert.equal(admin.status, 200, "Direct configured Admin should present its own email gate");
  assert.match(html, /<dialog[^>]+class="admin-email-dialog"/i, "Expected actual direct email-gate markup");
  assert.match(html, /Guess admin email/);
  assert.doesNotMatch(html, /<button[^>]*>[^<]*Continue with Google/, "Google sign-in should not be exposed until email approval");
  const listener = await request("/?admin=1"), listenerHtml = await listener.text();
  assert.equal(listener.status, 200);
  assert.doesNotMatch(listenerHtml, /<dialog[^>]+class="admin-email-dialog"|<a[^>]+href="\/admin"/i, "No public listener gate or Admin navigation");
  assert.equal(admin.headers.get("x-frame-options"), "DENY");
  const content = await request("/api/admin/content");
  assert.equal(content.status, 401);
  assert.deepEqual(await content.json(), { error: "Unauthorized" });
  assert.match(content.headers.get("cache-control") ?? "", /no-store/);
  const session = await request("/api/auth/session");
  assert.equal(session.status, 405);
  await session.arrayBuffer();
  const malformed = await request("/api/audio/%21");
  assert.equal(malformed.status, 404);
  assert.match(malformed.headers.get("cache-control") ?? "", /no-store/);
  await malformed.arrayBuffer();
  assert.ok(!existsSync(denied), "A route attempted an external socket");
  console.log(JSON.stringify({ configured: "synthetic public placeholders only", admin: admin.status, adminContent: content.status, sessionGet: session.status, malformedAudio: malformed.status, externalConnections: 0 }));
} finally {
  if (server) {
    server.proc.kill("SIGTERM");
    await Promise.race([server.done, delay(5000)]);
    if (server.proc.exitCode === null && server.proc.signalCode === null) {
      server.proc.kill("SIGKILL");
      await server.done;
    }
  }
  await rm(dir, { recursive: true, force: true });
}
