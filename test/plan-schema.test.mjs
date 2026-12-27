/*
 * The plan file's top-level schema version: legacy plans load as version 1 and
 * gain the field on their next save, while a future or malformed version is
 * refused without touching the file - through the store, the API and the CLI.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  SCHEMA_VERSION,
  createStore,
  emptyPlan,
  seedPlan,
  validatePlan,
  PlanFileError
} from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, "..", "test-support", "fixtures");
const BIN = path.join(HERE, "..", "bin", "pact.mjs");
const tempDir = scratch("plan-schema");

function fixtureText(name) {
  return fs.readFileSync(path.join(FIXTURES, name), "utf8");
}

function copyFixture(name, targetName) {
  const file = path.join(tempDir(), targetName || name);
  fs.writeFileSync(file, fixtureText(name));
  return file;
}

function cli(args) {
  const out = Object.assign({}, process.env);
  delete out.PACT_DATA;
  const result = spawnSync(process.execPath, [BIN].concat(args), {
    cwd: path.dirname(BIN),
    env: out,
    encoding: "utf8"
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

function startServer(planFile) {
  const store = createStore(planFile);
  const server = createServer(store, { configPath: path.join(path.dirname(planFile), "config.json") });
  servers.push(server);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({ base: "http://127.0.0.1:" + server.address().port, store: store });
    });
  });
}

function api(base, method, urlPath, body) {
  const options = { method: method, headers: {} };
  if (body !== undefined) {
    options.headers["content-type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  return fetch(base + urlPath, options).then(async (res) => {
    let payload = null;
    try {
      payload = await res.json();
    } catch (_) {
      payload = null;
    }
    return { status: res.status, body: payload };
  });
}

test("new plans carry schemaVersion 1 and validate", () => {
  assert.equal(SCHEMA_VERSION, 1);
  for (const plan of [seedPlan(), emptyPlan()]) {
    assert.equal(plan.schemaVersion, 1);
    assert.deepEqual(validatePlan(plan), []);
  }
  const file = path.join(tempDir(), "seeded.pact.json");
  createStore(file);
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).schemaVersion, 1);
});

test("a legacy plan without schemaVersion loads as version 1 and gains it on the next save", () => {
  const bytes = fixtureText("legacy-plan.pact.json");
  const file = copyFixture("legacy-plan.pact.json");
  const store = createStore(file);

  assert.equal(store.get().schemaVersion, 1);
  assert.equal(store.get().people[0].name, "Anna Meier");
  // Loading alone does not rewrite the file.
  assert.equal(fs.readFileSync(file, "utf8"), bytes);

  store.createPerson({ name: "Dana Vo", availability: 90 });
  const filed = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(filed.schemaVersion, 1);
  assert.deepEqual(filed.people.map((person) => person.name), ["Anna Meier", "Dana Vo"]);
  assert.equal(createStore(file).get().schemaVersion, 1);
});

test("a version 1 plan round-trips through a save unchanged in version", () => {
  const file = copyFixture("schema-v1-plan.pact.json");
  const store = createStore(file);
  assert.equal(store.get().schemaVersion, 1);

  store.setRange({ start: "2026-11-01", end: "2026-12-31" });
  const filed = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(filed.schemaVersion, 1);
  assert.deepEqual(createStore(file).get(), filed);
});

test("a future schemaVersion is refused with a clear reason and leaves the file untouched", () => {
  const bytes = fixtureText("future-plan.pact.json");
  const file = copyFixture("future-plan.pact.json");

  assert.match(validatePlan(JSON.parse(bytes)).join("; "), /schemaVersion 2 is newer than this PACT supports \(1\)/);
  assert.throws(() => createStore(file), (err) => {
    assert.ok(err instanceof PlanFileError);
    assert.match(err.message, /schemaVersion 2 is newer than this PACT supports \(1\): upgrade PACT to open this plan/);
    return true;
  });
  assert.equal(fs.readFileSync(file, "utf8"), bytes);

  // Opening it from a running store is refused too, and the active plan stays.
  const active = path.join(tempDir(), "active.pact.json");
  const store = createStore(active);
  const before = store.get();
  assert.throws(() => store.openPlan(file), /schemaVersion 2 is newer/);
  assert.deepEqual(store.get(), before);
  assert.equal(store.planFilePath(), active);
  assert.equal(fs.readFileSync(file, "utf8"), bytes);
});

test("malformed schemaVersion values are refused and a malformed file is left untouched", () => {
  const plan = JSON.parse(fixtureText("schema-v1-plan.pact.json"));
  for (const value of ["1", 0, -1, 1.5, null, true, [], {}]) {
    const bad = Object.assign({}, plan, { schemaVersion: value });
    assert.deepEqual(validatePlan(bad), ["schemaVersion must be a whole number of at least 1"],
      "schemaVersion " + JSON.stringify(value));
  }
  // A plan with no field at all is the legacy version 1 plan, not malformed.
  const legacy = JSON.parse(fixtureText("legacy-plan.pact.json"));
  assert.equal("schemaVersion" in legacy, false);
  assert.deepEqual(validatePlan(legacy), []);

  const bytes = fixtureText("malformed-version-plan.pact.json");
  const file = copyFixture("malformed-version-plan.pact.json");
  assert.throws(() => createStore(file), (err) => {
    assert.ok(err instanceof PlanFileError);
    assert.match(err.message, /schemaVersion must be a whole number of at least 1/);
    return true;
  });
  assert.equal(fs.readFileSync(file, "utf8"), bytes);
});

test("the API opens a legacy plan, saves it with schemaVersion, and refuses bad versions", async () => {
  const planFile = copyFixture("legacy-plan.pact.json", "default.pact.json");
  const legacyBytes = fs.readFileSync(planFile, "utf8");
  const { base, store } = await startServer(planFile);

  const read = await api(base, "GET", "/api/plan");
  assert.equal(read.status, 200);
  assert.deepEqual(read.body.people.map((person) => person.name), ["Anna Meier"]);
  assert.equal(fs.readFileSync(planFile, "utf8"), legacyBytes, "a read wrote the plan");

  const created = await api(base, "POST", "/api/people", { name: "Dana Vo", availability: 90 });
  assert.equal(created.status, 201);
  const filed = JSON.parse(fs.readFileSync(planFile, "utf8"));
  assert.equal(filed.schemaVersion, 1);
  assert.deepEqual(filed.people.map((person) => person.name), ["Anna Meier", "Dana Vo"]);

  const futureFile = copyFixture("future-plan.pact.json");
  const futureBytes = fs.readFileSync(futureFile, "utf8");
  const future = await api(base, "POST", "/api/plan-file/open", { path: futureFile });
  assert.equal(future.status, 400);
  assert.match(future.body.error, /schemaVersion 2 is newer than this PACT supports \(1\)/);
  assert.equal(store.planFilePath(), planFile);
  assert.equal(fs.readFileSync(futureFile, "utf8"), futureBytes);

  const malformedFile = copyFixture("malformed-version-plan.pact.json");
  const malformedBytes = fs.readFileSync(malformedFile, "utf8");
  const malformed = await api(base, "POST", "/api/plan-file/open", { path: malformedFile });
  assert.equal(malformed.status, 400);
  assert.match(malformed.body.error, /schemaVersion must be a whole number of at least 1/);
  assert.equal(store.planFilePath(), planFile);
  assert.equal(fs.readFileSync(malformedFile, "utf8"), malformedBytes);

  const freshPath = path.join(path.dirname(planFile), "fresh");
  const fresh = await api(base, "POST", "/api/plan-file/new", { path: freshPath });
  assert.equal(fresh.status, 200);
  assert.equal(JSON.parse(fs.readFileSync(fresh.body.path, "utf8")).schemaVersion, 1);
});

test("the CLI reads legacy and version 1 plans and refuses future or malformed versions", () => {
  const legacy = copyFixture("legacy-plan.pact.json");
  const legacyBytes = fs.readFileSync(legacy, "utf8");
  const legacyRead = cli(["people", "--plan", legacy, "--json"]);
  assert.equal(legacyRead.status, 0, legacyRead.stderr);
  assert.equal(JSON.parse(legacyRead.stdout).people[0].name, "Anna Meier");
  assert.equal(fs.readFileSync(legacy, "utf8"), legacyBytes, "a CLI read wrote the plan");

  const v1 = copyFixture("schema-v1-plan.pact.json");
  const v1Read = cli(["people", "--plan", v1, "--json"]);
  assert.equal(v1Read.status, 0, v1Read.stderr);
  assert.equal(JSON.parse(v1Read.stdout).people[0].name, "Anna Meier");

  const future = copyFixture("future-plan.pact.json");
  const futureBytes = fs.readFileSync(future, "utf8");
  const futureRead = cli(["people", "--plan", future, "--json"]);
  assert.equal(futureRead.status, 1);
  assert.match(JSON.parse(futureRead.stderr).error,
    /schemaVersion 2 is newer than this PACT supports \(1\): upgrade PACT to open this plan/);
  assert.equal(fs.readFileSync(future, "utf8"), futureBytes);

  const malformed = copyFixture("malformed-version-plan.pact.json");
  const malformedBytes = fs.readFileSync(malformed, "utf8");
  const malformedRead = cli(["people", "--plan", malformed, "--json"]);
  assert.equal(malformedRead.status, 1);
  assert.match(JSON.parse(malformedRead.stderr).error,
    /schemaVersion must be a whole number of at least 1/);
  assert.equal(fs.readFileSync(malformed, "utf8"), malformedBytes);
});
