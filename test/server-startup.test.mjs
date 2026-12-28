/*
 * Starting the real server: `node server.mjs` in its own app folder, against
 * the plan file `PACT_DATA` names and a free port, creates the seeded plan on
 * first run and keeps both the plan and the app's config across a restart.
 *
 * The app files are copied into the scratch folder so the run has its own
 * `data/` beside them: the real checkout's `data/config.json` and plan are
 * never touched, and `node server.mjs` is started as a person starts it.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { scratch } from "../test-support/scratch.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const tempDir = scratch("server-startup");

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const port = probe.address().port;
      probe.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function copyApp(appDir) {
  fs.mkdirSync(appDir, { recursive: true });
  for (const entry of ["server.mjs", "lib", "public"]) {
    fs.cpSync(path.join(ROOT, entry), path.join(appDir, entry), { recursive: true });
  }
}

async function launchServer(appDir, env, port) {
  const merged = Object.assign({}, process.env);
  delete merged.PACT_DATA;
  Object.assign(merged, env);
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: appDir,
    env: merged,
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  let exit = null;
  child.on("error", (error) => { exit = { error: error }; });
  child.once("exit", (code, signal) => { exit = { code: code, signal: signal }; });

  const serving = "PACT serving at http://127.0.0.1:" + port + " (plan: ";
  const deadline = Date.now() + 15000;
  while (!output.includes(serving)) {
    if (exit) {
      throw new Error("node server.mjs exited before serving (" + JSON.stringify(exit) + "):\n" + output);
    }
    if (Date.now() > deadline) {
      child.kill("SIGKILL");
      throw new Error("node server.mjs did not print its serving line within 15s:\n" + output);
    }
    await delay(25);
  }
  return { child: child, base: "http://127.0.0.1:" + port, output: () => output };
}

async function stopServer(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once("exit", resolve));
  child.kill("SIGTERM");
  await Promise.race([exited, delay(3000)]);
  if (child.exitCode !== null || child.signalCode !== null) return;
  const killed = new Promise((resolve) => child.once("exit", resolve));
  child.kill("SIGKILL");
  await Promise.race([killed, delay(3000)]);
}

async function api(base, method, urlPath, body) {
  const options = { method: method, headers: {} };
  if (body !== undefined) {
    options.headers["content-type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const res = await fetch(base + urlPath, options);
  const payload = await res.json().catch(() => null);
  return { status: res.status, body: payload };
}

test("node server.mjs seeds the default plan on a fresh checkout and keeps plan and config across a restart", async () => {
  const dir = tempDir();
  const appDir = path.join(dir, "app");
  copyApp(appDir);
  const planFile = path.join(appDir, "data", "default.pact.json");
  const configFile = path.join(appDir, "data", "config.json");
  const port = await freePort();
  const env = { PORT: String(port) };
  let child = null;
  try {
    const first = await launchServer(appDir, env, port);
    child = first.child;

    const seeded = await api(first.base, "GET", "/api/plan");
    assert.equal(seeded.status, 200);
    assert.deepEqual(seeded.body.people.map((person) => person.id), ["anna", "ben", "cara"]);
    assert.deepEqual(seeded.body.projects.map((project) => project.id),
      ["atlas", "borealis", "cara-onboarding", "warehouse-move"]);
    assert.match(seeded.body.today, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(fs.existsSync(planFile), true, "the default plan file was not created from the seed");
    assert.equal(fs.statSync(planFile).mode & 0o777, 0o600, "the new plan file is not private");
    assert.equal(fs.statSync(path.dirname(planFile)).mode & 0o777, 0o700, "the new data directory is not private");

    const planState = await api(first.base, "GET", "/api/plan-file");
    assert.equal(planState.status, 200);
    assert.equal(planState.body.path, planFile);
    assert.equal(planState.body.source, "default");
    assert.equal(planState.body.locked, false);

    const patch = await api(first.base, "PATCH", "/api/plan", { step: 5 });
    assert.equal(patch.status, 200);
    assert.equal(patch.body.step, 5);
    const view = await api(first.base, "POST", "/api/view", { zoom: "week", minimap: true, marker: false });
    assert.equal(view.status, 200);
    assert.equal(view.body.zoom, "week");
    assert.equal(fs.existsSync(configFile), true, "the view was not written to the app's data/config.json");

    await stopServer(child);
    child = null;

    const second = await launchServer(appDir, env, port);
    child = second.child;

    const restarted = await api(second.base, "GET", "/api/plan");
    assert.equal(restarted.status, 200);
    assert.equal(restarted.body.step, 5, "the plan edit did not survive the restart");
    assert.deepEqual(restarted.body.people.map((person) => person.id), ["anna", "ben", "cara"],
      "the seeded people did not survive the restart");
    const viewAgain = await api(second.base, "GET", "/api/view");
    assert.equal(viewAgain.status, 200);
    assert.equal(viewAgain.body.zoom, "week", "the stored view did not survive the restart");
    assert.equal(viewAgain.body.minimap, true);
    assert.equal(viewAgain.body.marker, false);
  } finally {
    if (child) await stopServer(child);
  }
});

test("a missing PACT_DATA plan file is refused rather than seeded", async () => {
  const dir = tempDir();
  const appDir = path.join(dir, "app");
  copyApp(appDir);
  const planFile = path.join(dir, "not-there.pact.json");
  const port = await freePort();
  const started = await launchServer(appDir, { PACT_DATA: planFile, PORT: String(port) }, port)
    .then((started) => started)
    .catch((err) => ({ error: err }));
  if (started.child) {
    await stopServer(started.child);
    assert.fail("the server started even though PACT_DATA named a missing file");
  }
  assert.match(String(started.error && started.error.message), /no plan file/);
  assert.match(String(started.error && started.error.message), /PACT_DATA/);
  assert.equal(fs.existsSync(planFile), false, "the missing PACT_DATA file was seeded behind the owner's back");
});

test("a missing config plan file is refused rather than seeded", async () => {
  const dir = tempDir();
  const appDir = path.join(dir, "app");
  copyApp(appDir);
  const missing = path.join(dir, "from-config.pact.json");
  fs.mkdirSync(path.join(appDir, "data"), { recursive: true });
  fs.writeFileSync(path.join(appDir, "data", "config.json"),
    JSON.stringify({ planFile: missing }, null, 2) + "\n");
  const port = await freePort();
  const started = await launchServer(appDir, { PORT: String(port) }, port)
    .then((started) => started)
    .catch((err) => ({ error: err }));
  if (started.child) {
    await stopServer(started.child);
    assert.fail("the server started even though config named a missing file");
  }
  assert.match(String(started.error && started.error.message), /no plan file/);
  assert.equal(fs.existsSync(missing), false, "the missing config file was seeded behind the owner's back");
});

test("a read-only plan file stops startup plainly, with no stack", async () => {
  const dir = tempDir();
  const appDir = path.join(dir, "app");
  copyApp(appDir);
  const planFile = path.join(dir, "readonly.pact.json");
  fs.writeFileSync(planFile, JSON.stringify({ range: { start: "2026-01-01", end: "2026-12-31" }, people: [], projects: [], assignments: [] }) + "\n");
  fs.chmodSync(planFile, 0o444);
  const port = await freePort();
  let result;
  try {
    const started = await launchServer(appDir, { PACT_DATA: planFile, PORT: String(port) }, port)
      .catch((err) => err);
    if (started && started.child) await stopServer(started.child);
    result = started instanceof Error ? started.message : "server started";
  } finally {
    fs.chmodSync(planFile, 0o644);
  }
  assert.match(String(result), /not writable/);
  assert.match(String(result), /PACT_DATA/);
  assert.doesNotMatch(String(result), /^\s+at\s/m);
});

test("the live log level and log tail reset to PACT_LOG when the server restarts", async () => {
  const dir = tempDir();
  const appDir = path.join(dir, "app");
  copyApp(appDir);
  const port = await freePort();
  const env = { PORT: String(port), PACT_LOG: "off" };
  let child = null;
  try {
    const first = await launchServer(appDir, env, port);
    child = first.child;
    const initial = await api(first.base, "GET", "/api/logs");
    assert.equal(initial.status, 200);
    assert.equal(initial.body.level, "off");
    assert.deepEqual(initial.body.lines, []);

    const changed = await api(first.base, "POST", "/api/logs/level", { level: "debug" });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.level, "debug");
    const links = await api(first.base, "GET", "/api/ado/links");
    assert.equal(links.status, 200);
    const live = await api(first.base, "GET", "/api/logs");
    assert.equal(live.body.level, "debug");
    assert.ok(live.body.lines.length >= 2, "the live debug lines were not buffered");

    await stopServer(child);
    child = null;

    const second = await launchServer(appDir, env, port);
    child = second.child;
    const restarted = await api(second.base, "GET", "/api/logs");
    assert.equal(restarted.status, 200);
    assert.equal(restarted.body.level, "off", "the live level survived a server restart");
    assert.deepEqual(restarted.body.lines, [], "the log tail survived a server restart");
  } finally {
    if (child) await stopServer(child);
  }
});
