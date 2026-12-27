/*
 * The server's local boundary: loopback-only binding, same-origin JSON API
 * requests, and plain startup failures instead of raw stacks.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createStore } from "../lib/plan.mjs";
import { createServer, BIND_ADDRESS } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const SERVER = path.join(ROOT, "server.mjs");
const tempDir = scratch("server-boundary");

const servers = [];
const children = [];
after(() => Promise.all([
  ...servers.map((server) => new Promise((done) => server.close(done))),
  ...children.map((child) => new Promise((done) => {
    if (child.exitCode !== null || child.signalCode !== null) return done();
    child.once("close", done);
    child.kill();
  }))
]));

async function startServer() {
  const dir = tempDir();
  const store = createStore(path.join(dir, "default.pact.json"));
  const server = createServer(store, { configPath: path.join(dir, "config.json") });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return { base: "http://127.0.0.1:" + server.address().port, port: server.address().port, server: server, store: store };
}

async function request(base, method, urlPath, headers, body) {
  const options = { method: method, headers: headers || {} };
  if (body !== undefined) options.body = typeof body === "string" ? body : JSON.stringify(body);
  const res = await fetch(base + urlPath, options);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { json = null; }
  return { status: res.status, text: text, json: json };
}

function rawRequest(port, method, urlPath, headers) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: "127.0.0.1",
      port: port,
      path: urlPath,
      method: method,
      setHost: false,
      headers: headers || {}
    }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (part) => { text += part; });
      res.on("end", () => resolve({ status: res.statusCode, text: text }));
    });
    req.on("error", reject);
    req.end();
  });
}

function runServer(env) {
  const child = spawn(process.execPath, [SERVER], {
    cwd: ROOT,
    env: Object.assign({}, process.env, env)
  });
  children.push(child);
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const exited = new Promise((resolve) => child.on("close", (code, signal) => {
    resolve({ code: code, signal: signal, stdout: stdout, stderr: stderr });
  }));
  return {
    child: child,
    exited: exited,
    output: () => ({ stdout: stdout, stderr: stderr })
  };
}

function waitForLine(child, pattern, timeoutMs) {
  return new Promise((resolve, reject) => {
    let text = "";
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("timed out waiting for server output: " + text));
    }, timeoutMs || 5000);
    const onData = (chunk) => {
      text += chunk;
      const match = pattern.exec(text);
      if (match) {
        cleanup();
        resolve(match);
      }
    };
    const onExit = (code, signal) => {
      cleanup();
      reject(new Error("server exited before " + pattern + " (code " + code + ", signal " + signal + "): " + text));
    };
    const cleanup = () => {
      clearTimeout(timer);
      child.stdout.off("data", onData);
      child.off("close", onExit);
    };
    child.stdout.on("data", onData);
    child.once("close", onExit);
  });
}

test("the default server binds to loopback only", async () => {
  assert.equal(BIND_ADDRESS, "127.0.0.1");
  const dir = tempDir();
  const planFile = path.join(dir, "loopback.pact.json");
  createStore(planFile);
  const started = runServer({ PORT: "0", PACT_DATA: planFile });
  const match = await waitForLine(started.child, /PACT serving at http:\/\/127\.0\.0\.1:(\d+)/);
  const base = "http://127.0.0.1:" + match[1];
  const plan = await request(base, "GET", "/api/plan");
  assert.equal(plan.status, 200);
  assert.match(plan.json.today, /^\d{4}-\d{2}-\d{2}$/);

  // Where a non-loopback address exists, the port must not answer there.
  const outside = Object.values(os.networkInterfaces()).flat()
    .find((entry) => entry && !entry.internal && entry.family === "IPv4");
  if (outside) {
    const connected = await new Promise((resolve) => {
      const socket = net.connect({ host: outside.address, port: Number(match[1]) });
      const timer = setTimeout(() => { socket.destroy(); resolve(false); }, 500);
      socket.once("connect", () => {
        clearTimeout(timer);
        socket.destroy();
        resolve(true);
      });
      socket.once("error", () => {
        clearTimeout(timer);
        resolve(false);
      });
    });
    assert.equal(connected, false, "the server answered on " + outside.address + " instead of loopback only");
  }
  started.child.kill();
});

test("a same-origin JSON API write is accepted", async () => {
  const started = await startServer();
  const created = await request(started.base, "POST", "/api/people", {
    "content-type": "application/json",
    origin: started.base,
    "sec-fetch-site": "same-origin"
  }, { name: "Boundary Person", availability: 90 });
  assert.equal(created.status, 201, created.text);
  assert.equal(started.store.get().people.some((person) => person.name === "Boundary Person"), true);

  const withCharset = await request(started.base, "POST", "/api/undo", {
    "content-type": "application/json; charset=utf-8",
    origin: started.base
  });
  assert.equal(withCharset.status, 200, withCharset.text);
});

test("an API write with a non-JSON content type is refused and changes nothing", async () => {
  const started = await startServer();
  const before = JSON.stringify(started.store.get());
  const refused = await request(started.base, "POST", "/api/people", {
    "content-type": "text/plain",
    origin: started.base
  }, JSON.stringify({ name: "Plain Person", availability: 80 }));
  assert.equal(refused.status, 415);
  assert.match(refused.json.error, /application\/json/);
  assert.equal(JSON.stringify(started.store.get()), before);

  const missing = await request(started.base, "POST", "/api/people", {
    origin: started.base
  }, JSON.stringify({ name: "No Header", availability: 80 }));
  assert.equal(missing.status, 415);
  assert.equal(JSON.stringify(started.store.get()), before);
});

test("a cross-origin API request is refused and changes nothing", async () => {
  const started = await startServer();
  const before = JSON.stringify(started.store.get());
  const wrongOrigin = await request(started.base, "POST", "/api/people", {
    "content-type": "application/json",
    origin: "http://evil.example"
  }, { name: "Evil Person", availability: 80 });
  assert.equal(wrongOrigin.status, 403);
  assert.match(wrongOrigin.json.error, /cross-origin/);

  const crossSite = await request(started.base, "POST", "/api/people", {
    "content-type": "application/json",
    origin: started.base,
    "sec-fetch-site": "cross-site"
  }, { name: "Cross Site", availability: 80 });
  assert.equal(crossSite.status, 403);

  const sameSite = await request(started.base, "POST", "/api/people", {
    "content-type": "application/json",
    "sec-fetch-site": "same-site"
  }, { name: "Same Site", availability: 80 });
  assert.equal(sameSite.status, 403);

  const read = await request(started.base, "GET", "/api/plan", { origin: "http://evil.example" });
  assert.equal(read.status, 403);
  assert.equal(JSON.stringify(started.store.get()), before);

  const wrongHost = await rawRequest(started.port, "GET", "/api/plan", { host: "evil.example" });
  assert.equal(wrongHost.status, 403);
  const localHost = await rawRequest(started.port, "GET", "/api/plan", { host: "localhost:" + started.port });
  assert.equal(localHost.status, 200);
});

test("a malformed plan file stops startup with a plain message and no stack", async () => {
  const dir = tempDir();
  const planFile = path.join(dir, "broken.pact.json");
  fs.writeFileSync(planFile, "{ broken", "utf8");
  const started = runServer({ PORT: "0", PACT_DATA: planFile });
  const result = await started.exited;
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /PACT: the plan file could not be opened:/);
  assert.match(result.stderr, /not valid JSON/);
  assert.match(result.stderr, /PACT_DATA/);
  assert.doesNotMatch(result.stderr, /^\s+at\s/m);
  assert.equal(result.stdout.includes("PACT serving at"), false);
});

test("an invalid plan stops startup with a plain message and no stack", async () => {
  const dir = tempDir();
  const planFile = path.join(dir, "invalid.pact.json");
  fs.writeFileSync(planFile, JSON.stringify([]), "utf8");
  const started = runServer({ PORT: "0", PACT_DATA: planFile });
  const result = await started.exited;
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /PACT: the plan file could not be opened:/);
  assert.match(result.stderr, /not a valid plan/);
  assert.match(result.stderr, /PACT_DATA/);
  assert.doesNotMatch(result.stderr, /^\s+at\s/m);
});

test("a port already in use stops startup with a plain message and a PORT hint", async () => {
  const dir = tempDir();
  const planFile = path.join(dir, "busy.pact.json");
  createStore(planFile);
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, "127.0.0.1", resolve));
  const port = blocker.address().port;
  try {
    const started = runServer({ PORT: String(port), PACT_DATA: planFile });
    const result = await started.exited;
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /PACT: port \d+ is already in use/);
    assert.match(result.stderr, /PORT=\d+ node server\.mjs/);
    assert.doesNotMatch(result.stderr, /^\s+at\s/m);
    assert.equal(result.stdout.includes("PACT serving at"), false);
  } finally {
    await new Promise((done) => blocker.close(done));
  }
});
