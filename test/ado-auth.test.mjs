/*
 * Azure CLI authentication: the one in-memory token provider, its failure
 * messages, the Bearer header on every ADO request, single-flight caching,
 * refresh before expiry, retry rules and the absence of any token file.
 *
 * Azure CLI is stubbed through the injected runner except in the one executable
 * test, which puts a fake `az` on a scratch PATH. Azure DevOps is always
 * stubbed fetch.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import {
  AZ_CLI_TOKEN_ARGS,
  azCliInvocation,
  createAzureCliTokenProvider,
  runAzureCli
} from "../lib/ado.mjs";
import {
  AZ_CLI_MISSING_MESSAGE,
  AZ_CLI_RESOURCE,
  AZ_CLI_SIGN_IN_MESSAGE,
  AZ_CLI_TLS_MESSAGE
} from "../public/lib/ado.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { failingRunner, missingCliRunner, missingCliOutcome, tokenRunner } from "../test-support/azure-cli.mjs";

const tempDir = scratch("ado-auth");
const TOKEN = "pact-test-token-0123456789abcdefghijKL";
const NEW_TOKEN = "pact-test-token-second-9876543210zyxwvu";

const MAPPING = {
  organizationUrl: "https://dev.azure.com/example",
  project: "PACT",
  projectLevels: ["Epic", "Feature"],
  assignmentLevels: ["User Story"]
};

const BACKLOGS = {
  count: 2,
  value: [
    { id: "Epics", name: "Epics", rank: 2, workItemTypes: [{ name: "Epic" }, { name: "Feature" }] },
    { id: "Stories", name: "Stories", rank: 1, workItemTypes: [{ name: "User Story" }] }
  ]
};

const TYPES = { count: 3, value: [{ name: "Epic" }, { name: "Feature" }, { name: "User Story" }] };

function reply(status, body, headers) {
  const sent = headers || {};
  return {
    status: status,
    headers: { get: (name) => sent[String(name).toLowerCase()] || null },
    text: async () => (body === undefined || body === null ? ""
      : typeof body === "string" ? body : JSON.stringify(body))
  };
}

function adoStub(behaviour) {
  const mode = behaviour || "ok";
  const calls = [];
  const fetchImpl = async (url, init) => {
    const options = init || {};
    calls.push({ url: url, method: options.method || "GET", headers: options.headers || {} });
    const pathname = new URL(url).pathname.replace(/^\/example/, "");
    if (typeof mode === "function") {
      const custom = await mode(url, options, calls.length);
      if (custom) return custom;
    }
    if (mode === "signin-once" && calls.length === 1) {
      return reply(203, "<html><title>Sign in to your account</title></html>",
        { "content-type": "text/html; charset=utf-8" });
    }
    if (mode === "401-once" && calls.length === 1) return reply(401, {});
    if (mode === "401-always") return reply(401, {});
    if (mode === "403") return reply(403, {});
    if (pathname === "/_apis/projects/PACT") return reply(200, { id: "proj-1", name: "PACT" });
    if (pathname === "/_apis/projects/proj-1/teams") {
      return reply(200, { count: 1, value: [{ id: "team-1", name: "PACT Team" }] });
    }
    if (pathname === "/PACT/PACT%20Team/_apis/work/backlogs") return reply(200, BACKLOGS);
    if (pathname === "/PACT/_apis/work/backlogs") return reply(200, BACKLOGS);
    if (pathname === "/PACT/_apis/wit/workitemtypes") return reply(200, TYPES);
    return reply(404, {});
  };
  return { fetchImpl: fetchImpl, calls: calls };
}

const servers = [];
after(() => Promise.all(servers.map((server) => new Promise((done) => server.close(done)))));

async function start(settings) {
  const fixture = settings || {};
  const dir = fixture.dir || tempDir();
  const store = createStore(path.join(dir, "plan.json"));
  store.setAdo({ ado: MAPPING });
  const stub = fixture.stub || adoStub(fixture.behaviour);
  const server = createServer(store, {
    configPath: path.join(dir, "config.json"),
    home: dir,
    platform: "linux",
    env: {},
    fetchImpl: stub.fetchImpl,
    azRunner: fixture.azRunner,
    now: fixture.now
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return { base: "http://127.0.0.1:" + server.address().port, dir: dir, stub: stub, store: store, server: server };
}

async function call(base, method, urlPath, body) {
  const options = { method: method, headers: {} };
  if (method !== "GET" || body !== undefined) options.headers["content-type"] = "application/json";
  if (body !== undefined) {
    options.body = JSON.stringify(body);
  }
  const res = await fetch(base + urlPath, options);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { json = null; }
  return { status: res.status, text: text, json: json, headers: Array.from(res.headers, ([k, v]) => k + ": " + v).join("\n") };
}

const testOf = (app) => call(app.base, "POST", "/api/ado/test", {
  organizationUrl: MAPPING.organizationUrl,
  project: MAPPING.project
});

/* --- the command and provider -------------------------------------------- */

test("the Azure CLI command names the fixed resource and passes no profile, tenant or subscription flags", () => {
  assert.equal(AZ_CLI_RESOURCE, "499b84ac-1321-427f-aa17-267ca6975798");
  assert.deepEqual(Array.from(AZ_CLI_TOKEN_ARGS), [
    "account", "get-access-token", "--resource", AZ_CLI_RESOURCE, "--output", "json"
  ]);
  const calls = [];
  const provider = createAzureCliTokenProvider({
    runner: tokenRunner(TOKEN, {
      reply: (args) => {
        calls.push(Array.from(args));
        return { error: null, code: 0, stdout: JSON.stringify({ accessToken: TOKEN, expires_on: 4102444800 }), stderr: "" };
      }
    }),
    now: () => 1000
  });
  return provider.getToken().then(() => {
    assert.deepEqual(calls[0], Array.from(AZ_CLI_TOKEN_ARGS));
    assert.equal(calls[0].some((arg) => /^--(tenant|subscription|profile)$/.test(arg)), false);
  });
});

test("on Windows az.cmd is invoked through the command interpreter as argument list, never a shell string", () => {
  const invocation = azCliInvocation("win32", { ComSpec: "C:\\Windows\\System32\\cmd.exe" });
  assert.equal(invocation.command, "C:\\Windows\\System32\\cmd.exe");
  assert.deepEqual(invocation.args.slice(0, 4), ["/d", "/s", "/c", "az.cmd"]);
  assert.deepEqual(invocation.args.slice(4), Array.from(AZ_CLI_TOKEN_ARGS));
  assert.equal(invocation.args.join(" ").includes("&"), false);
  const posix = azCliInvocation("linux", {});
  assert.equal(posix.command, "az");
  assert.deepEqual(posix.args, Array.from(AZ_CLI_TOKEN_ARGS));
});

test("the provider caches in memory, uses one in-flight call, and refreshes five minutes before expiry", async () => {
  let clock = 1_000_000;
  let calls = 0;
  let release = null;
  const runner = async (args) => {
    calls += 1;
    await new Promise((resolve) => { release = resolve; });
    return { error: null, code: 0,
      stdout: JSON.stringify({ accessToken: TOKEN, expires_on: Math.floor(clock / 1000) + 3600 }),
      stderr: "" };
  };
  const provider = createAzureCliTokenProvider({ runner: runner, now: () => clock });
  const first = provider.getToken();
  const second = provider.getToken();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 1, "concurrent calls spawned parallel az processes");
  release();
  assert.deepEqual(await Promise.all([first, second]), [TOKEN, TOKEN]);
  assert.equal(calls, 1);

  // Still cached just before the five-minute refresh boundary.
  clock = 1_000_000 + 3600 * 1000 - 5 * 60 * 1000 - 1;
  assert.equal(await provider.getToken(), TOKEN);
  assert.equal(calls, 1);

  // At exactly five minutes before expiry it acquires again.
  clock = 1_000_000 + 3600 * 1000 - 5 * 60 * 1000;
  const refreshed = provider.getToken();
  await new Promise((resolve) => setImmediate(resolve));
  release();
  assert.equal(await refreshed, TOKEN);
  assert.equal(calls, 2);
});

test("expires_on epoch is preferred over local-time expiresOn", async () => {
  const runner = tokenRunner(TOKEN, {
    reply: () => ({
      error: null,
      code: 0,
      stdout: JSON.stringify({
        accessToken: TOKEN,
        expiresOn: "2000-01-01 00:00:00.000000",
        expires_on: "4102444800"
      }),
      stderr: ""
    })
  });
  const provider = createAzureCliTokenProvider({ runner: runner, now: () => 1_000_000 });
  assert.equal(await provider.getToken(), TOKEN);
  assert.equal(runner.calls.length, 1);
});

/* --- failure messages ---------------------------------------------------- */

const CLI_FAILURES = [
  {
    name: "ENOENT (az is not on PATH)",
    outcome: missingCliOutcome(),
    expected: AZ_CLI_MISSING_MESSAGE,
    pattern: /Azure CLI \(az\) was not found on PATH/
  },
  {
    name: "a non-zero exit",
    outcome: { error: Object.assign(new Error("exit 1"), { code: 1 }), stdout: "", stderr: "Please run az login" },
    expected: AZ_CLI_SIGN_IN_MESSAGE,
    pattern: /not signed in, or its sign-in has expired/
  },
  {
    name: "empty output",
    outcome: { error: null, code: 0, stdout: "", stderr: "" },
    expected: AZ_CLI_SIGN_IN_MESSAGE,
    pattern: /not signed in, or its sign-in has expired/
  },
  {
    name: "malformed JSON",
    outcome: { error: null, code: 0, stdout: "{not json", stderr: "" },
    expected: AZ_CLI_SIGN_IN_MESSAGE,
    pattern: /not signed in, or its sign-in has expired/
  },
  {
    name: "no access token in the answer",
    outcome: { error: null, code: 0, stdout: JSON.stringify({ accessToken: "", expires_on: 4102444800 }), stderr: "" },
    expected: AZ_CLI_SIGN_IN_MESSAGE,
    pattern: /not signed in, or its sign-in has expired/
  },
  {
    name: "a timeout",
    outcome: { error: Object.assign(new Error("timed out"), { killed: true, signal: "SIGTERM" }), stdout: "", stderr: "" },
    expected: AZ_CLI_SIGN_IN_MESSAGE,
    pattern: /not signed in, or its sign-in has expired/
  }
];

for (const failure of CLI_FAILURES) {
  test("Azure CLI failure: " + failure.name + " names the cause without dumping stderr or stdout", async () => {
    const provider = createAzureCliTokenProvider({
      runner: failingRunner(failure.outcome),
      now: () => 1000
    });
    await assert.rejects(provider.getToken(), (err) => {
      assert.equal(err.status, 502);
      assert.equal(err.message, failure.expected);
      assert.match(err.message, failure.pattern);
      assert.equal(err.message.includes("Please run az login"), false);
      assert.equal(err.message.includes("{not json"), false);
      return true;
    });
  });
}

test("a TLS or proxy certificate failure guides both Azure CLI and Node trust stores", async () => {
  const outcome = {
    error: Object.assign(new Error("exit 1"), { code: 1 }),
    stdout: "",
    stderr: "ERROR: SSL: CERTIFICATE_VERIFY_FAILED certificate verify failed"
  };
  const provider = createAzureCliTokenProvider({ runner: failingRunner(outcome), now: () => 1000 });
  await assert.rejects(provider.getToken(), (err) => {
    assert.equal(err.message, AZ_CLI_TLS_MESSAGE);
    assert.match(err.message, /REQUESTS_CA_BUNDLE/);
    assert.match(err.message, /NODE_EXTRA_CA_CERTS/);
    assert.equal(err.message.includes("SSL: CERTIFICATE_VERIFY_FAILED"), false);
    return true;
  });
});

test("a real fake az executable on PATH is run without a shell and its token used", async () => {
  const dir = tempDir();
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin, { recursive: true });
  const cli = path.join(bin, "az");
  const expires = Math.floor(Date.now() / 1000) + 3600;
  fs.writeFileSync(cli, "#!/bin/sh\nprintf '%s\\n' '" + JSON.stringify({ accessToken: TOKEN, expires_on: expires }) + "'\n");
  fs.chmodSync(cli, 0o755);
  const outcome = await runAzureCli(Array.from(AZ_CLI_TOKEN_ARGS), { platform: "linux", env: { PATH: bin } });
  assert.equal(outcome.error, null);
  assert.equal(JSON.parse(outcome.stdout).accessToken, TOKEN);
  const stub = adoStub("ok");
  const app = await start({
    azRunner: (args) => runAzureCli(args, { platform: "linux", env: { PATH: bin } }),
    stub: stub
  });
  const res = await testOf(app);
  assert.equal(res.status, 200, res.text);
  assert.equal(stub.calls[0].headers.authorization, "Bearer " + TOKEN);
});

/* --- the server's use of the token --------------------------------------- */

test("GET /api/ado never runs az; Test connection acquires once, caches and sends Bearer", async () => {
  const az = tokenRunner(TOKEN);
  const stub = adoStub("ok");
  const app = await start({ azRunner: az, stub: stub });

  const state = await call(app.base, "GET", "/api/ado");
  assert.equal(state.status, 200);
  assert.equal("token" in state.json, false);
  assert.equal(az.calls.length, 0, "GET /api/ado ran Azure CLI");

  const first = await testOf(app);
  assert.equal(first.status, 200, first.text);
  assert.equal(az.calls.length, 1);
  assert.equal(az.calls[0][0], "account");
  assert.equal(stub.calls.every((made) => made.headers.authorization === "Bearer " + TOKEN), true);
  assert.equal(first.text.includes(TOKEN), false);
  assert.equal(first.headers.includes(TOKEN), false);

  const second = await testOf(app);
  assert.equal(second.status, 200, second.text);
  assert.equal(az.calls.length, 1, "the cached token was not reused");
});

test("a 401 on a read clears the cache, reacquires once, retries with the new Bearer token", async () => {
  const az = tokenRunner(TOKEN, {
    reply: (args, callNumber) => ({
      error: null,
      code: 0,
      stdout: JSON.stringify({
        accessToken: callNumber === 1 ? TOKEN : NEW_TOKEN,
        expires_on: Math.floor(Date.now() / 1000) + 3600
      }),
      stderr: ""
    })
  });
  const stub = adoStub("401-once");
  const app = await start({ azRunner: az, stub: stub });
  const res = await testOf(app);
  assert.equal(res.status, 200, res.text);
  assert.equal(az.calls.length, 2);
  assert.equal(stub.calls.length, 5, "the first read was retried once and then the remaining reads used the new token");
  assert.equal(stub.calls[0].headers.authorization, "Bearer " + TOKEN);
  assert.equal(stub.calls[1].headers.authorization, "Bearer " + NEW_TOKEN);
  assert.equal(stub.calls[2].headers.authorization, "Bearer " + NEW_TOKEN);
});

test("a 203 sign-in page is retried once with a fresh token", async () => {
  const az = tokenRunner(TOKEN, {
    reply: (args, callNumber) => ({
      error: null,
      code: 0,
      stdout: JSON.stringify({
        accessToken: callNumber === 1 ? TOKEN : NEW_TOKEN,
        expires_on: Math.floor(Date.now() / 1000) + 3600
      }),
      stderr: ""
    })
  });
  const stub = adoStub("signin-once");
  const app = await start({ azRunner: az, stub: stub });
  const res = await testOf(app);
  assert.equal(res.status, 200, res.text);
  assert.equal(az.calls.length, 2);
  assert.equal(stub.calls[0].headers.authorization, "Bearer " + TOKEN);
  assert.equal(stub.calls[1].headers.authorization, "Bearer " + NEW_TOKEN);
});

test("a 403 is never retried", async () => {
  const az = tokenRunner(TOKEN);
  const stub = adoStub("403");
  const app = await start({ azRunner: az, stub: stub });
  const res = await testOf(app);
  assert.equal(res.status, 502);
  assert.match(res.json.error, /refused the signed-in Azure CLI account/);
  assert.match(res.json.error, /Work Items \(read\) permission/);
  assert.equal(az.calls.length, 1, "a 403 reacquired the token");
  assert.equal(stub.calls.length, 1, "a 403 was retried");
});

test("a 401 that survives the retry surfaces the normal refusal", async () => {
  const az = tokenRunner(TOKEN);
  const stub = adoStub("401-always");
  const app = await start({ azRunner: az, stub: stub });
  const res = await testOf(app);
  assert.equal(res.status, 502);
  assert.match(res.json.error, /rejected the signed-in Azure CLI account \(401\)/);
  assert.equal(az.calls.length, 2, "the retry must reacquire exactly once");
  assert.equal(stub.calls.length, 2, "the read must be attempted exactly twice");
});

test("no token file is read, written or deleted during a connection", async () => {
  const dir = tempDir();
  const az = tokenRunner(TOKEN);
  const stub = adoStub("ok");
  const app = await start({ azRunner: az, stub: stub, dir: dir });
  const before = fs.readdirSync(dir).sort();
  const res = await testOf(app);
  assert.equal(res.status, 200, res.text);
  assert.equal(stub.calls[0].headers.authorization, "Bearer " + TOKEN);
  assert.deepEqual(fs.readdirSync(dir).sort(), before);
  assert.equal(fs.existsSync(path.join(dir, ".config")), false);
});

test("a missing CLI message comes from the shared constant and spawns no ADO call", async () => {
  const stub = adoStub("ok");
  const app = await start({ azRunner: missingCliRunner(), stub: stub });
  const res = await testOf(app);
  assert.equal(res.status, 502);
  assert.equal(res.json.error, AZ_CLI_MISSING_MESSAGE);
  assert.equal(stub.calls.length, 0);
});
