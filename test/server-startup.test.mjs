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
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: appDir,
    env: Object.assign({}, process.env, env),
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

  const serving = "PACT serving at http://localhost:" + port + " (plan: ";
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

test("node server.mjs seeds PACT_DATA and keeps the plan and config across a restart", async () => {
  const dir = tempDir();
  const appDir = path.join(dir, "app");
  copyApp(appDir);
  const planFile = path.join(dir, "shared.pact.json");
  const configFile = path.join(appDir, "data", "config.json");
  const port = await freePort();
  const env = { PACT_DATA: planFile, PORT: String(port) };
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
    assert.equal(fs.existsSync(planFile), true, "the PACT_DATA plan file was not created from the seed");

    const planState = await api(first.base, "GET", "/api/plan-file");
    assert.equal(planState.status, 200);
    assert.equal(planState.body.path, planFile);
    assert.equal(planState.body.source, "env");
    assert.equal(planState.body.locked, true);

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
