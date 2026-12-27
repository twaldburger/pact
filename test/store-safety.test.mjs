/*
 * Hardening the plan store: generic errors with no path or file content,
 * symlinks written through, private file and directory modes, read-only files
 * refused, seeded paths limited to the built-in default, no-op saves, clearing
 * a Person's email, and duplicate live emails refused.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  atomicWrite,
  createStore,
  PlanFileError,
  ValidationError,
  seedPlan,
  validatePlan
} from "../lib/plan.mjs";
import { resolvePlanFile } from "../lib/config.mjs";
import { resolvePlanPath } from "../public/lib/plan-file.mjs";
import {
  ambiguousEmailRefusal,
  peopleForEmail,
  personForEmail
} from "../public/lib/ado.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";

const tempDir = scratch("store-safety");

const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

async function startServer(planFile) {
  const dir = path.dirname(planFile);
  const store = createStore(planFile);
  const server = createServer(store, { configPath: path.join(dir, "config.json") });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return { base: "http://127.0.0.1:" + server.address().port, store: store };
}

function api(base, method, urlPath, body) {
  const options = { method: method, headers: {} };
  if (method !== "GET" || body !== undefined) options.headers["content-type"] = "application/json";
  if (body !== undefined) options.body = JSON.stringify(body);
  return fetch(base + urlPath, options).then(async (res) => ({
    status: res.status,
    body: await res.json().catch(() => null)
  }));
}

/* --- SYN-04: generic errors, unsafe paths ------------------------------- */

test("plan file errors carry no absolute path and no file-content snippet", async () => {
  const dir = tempDir();
  const active = path.join(dir, "default.pact.json");
  const store = createStore(active);

  const bad = path.join(dir, "broken.pact.json");
  const secret = "SUPER_SECRET_VALUE_123";
  fs.writeFileSync(bad, "{ \"" + secret + "\": oops", "utf8");
  assert.throws(() => createStore(bad), (err) => {
    assert.ok(err instanceof PlanFileError);
    assert.match(err.message, /not valid JSON/);
    assert.equal(err.message.includes(bad), false, "the error named the absolute path");
    assert.equal(err.message.includes(secret), false, "the error quoted the file's content");
    return true;
  });

  const missing = path.join(dir, "not-there.pact.json");
  assert.throws(() => store.openPlan(missing), (err) => {
    assert.ok(err instanceof PlanFileError);
    assert.match(err.message, /no plan file at/);
    assert.equal(err.message.includes(missing), false);
    return true;
  });

  const readOnly = path.join(dir, "readonly.pact.json");
  fs.copyFileSync(active, readOnly);
  fs.chmodSync(readOnly, 0o444);
  try {
    assert.throws(() => store.openPlan(readOnly), (err) => {
      assert.ok(err instanceof PlanFileError);
      assert.match(err.message, /not writable/);
      assert.equal(err.message.includes(readOnly), false);
      return true;
    });
  } finally {
    fs.chmodSync(readOnly, 0o644);
  }

  // The API answers with the same generic sentence, never the path or bytes.
  const app = await startServer(active);
  const refused = await api(app.base, "POST", "/api/plan-file/open", { path: bad });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /not valid JSON/);
  assert.equal(refused.body.error.includes(bad), false);
  assert.equal(refused.body.error.includes(secret), false);
});

test("a malformed or unsafe plan path is refused without being echoed", () => {
  const nul = resolvePlanPath("/tmp/bad\u0000name.pact.json", "/home/user");
  assert.ok(nul.error);
  assert.equal(nul.error.includes("bad"), false);
  assert.equal(/absolute path/.test(nul.error), true);
  assert.ok(resolvePlanPath({ path: "/tmp/x.pact.json" }, "/home/user").error);
  // PACT_DATA with a control character is refused plainly at selection time.
  const dir = tempDir();
  assert.throws(() => resolvePlanFile({ dataDir: dir, env: "/tmp/bad\u0000path" }),
    /not a valid path/);
  // A broken settings file falls back to the default with a generic notice: no
  // absolute path and no quoted bytes.
  const configFile = path.join(dir, "config.json");
  const secret = "SETTINGS_SECRET_456";
  fs.writeFileSync(configFile, "{ \"" + secret + "\": broken", "utf8");
  const resolved = resolvePlanFile({ dataDir: dir, configFile: configFile });
  assert.match(resolved.notice, /not valid JSON/);
  assert.equal(resolved.notice.includes(configFile), false);
  assert.equal(resolved.notice.includes(secret), false);
});

/* --- SYN-06: symlinks ---------------------------------------------------- */

test("opening a symlink writes through to the target and keeps the link", () => {
  const dir = tempDir();
  const target = path.join(dir, "real.pact.json");
  const link = path.join(dir, "link.pact.json");
  const first = createStore(target);
  first.setRange({ start: "2026-01-01", end: "2026-12-31" });
  fs.symlinkSync("real.pact.json", link);

  const store = createStore(link);
  assert.equal(store.planFilePath(), target);
  store.setRange({ start: "2030-01-01", end: "2030-12-31" });
  assert.equal(fs.lstatSync(link).isSymbolicLink(), true, "the symlink was replaced");
  assert.equal(fs.readlinkSync(link), "real.pact.json");
  assert.deepEqual(JSON.parse(fs.readFileSync(target, "utf8")).range,
    { start: "2030-01-01", end: "2030-12-31" });

  // Selecting the symlink through the store resolves to the same target and
  // still writes through it.
  const second = createStore(path.join(dir, "other.pact.json"));
  const opened = second.openPlan(link);
  assert.deepEqual(opened, { path: target });
  assert.equal(second.planFilePath(), target);
  second.createPerson({ name: "Dana Vo", availability: 90 });
  assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
  assert.equal(fs.readlinkSync(link), "real.pact.json");
  assert.equal(JSON.parse(fs.readFileSync(target, "utf8")).people.some((p) => p.name === "Dana Vo"), true);

  // Even a direct atomic write follows the link rather than replacing it.
  atomicWrite(link, "through the link");
  assert.equal(fs.readFileSync(target, "utf8"), "through the link");
  assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
});

/* --- SYN-15: modes, directories, read-only protection ------------------- */

test("atomicWrite creates private files and directories and preserves an existing mode", () => {
  const dir = tempDir();
  const nested = path.join(dir, "private", "deeper");
  const file = path.join(nested, "plan.pact.json");
  const before = process.umask(0o000);
  try {
    atomicWrite(file, "first");
  } finally {
    process.umask(before);
  }
  assert.equal(fs.readFileSync(file, "utf8"), "first");
  assert.equal(fs.statSync(file).mode & 0o777, 0o600, "a new file is not 0600");
  assert.equal(fs.statSync(path.join(dir, "private")).mode & 0o777, 0o700, "a new directory is not 0700");
  assert.equal(fs.statSync(nested).mode & 0o777, 0o700, "a new nested directory is not 0700");
  assert.deepEqual(fs.readdirSync(nested), ["plan.pact.json"], "a temporary file was left behind");

  // The existing file's mode and owner survive a rewrite.
  fs.chmodSync(file, 0o640);
  const owned = fs.statSync(file);
  atomicWrite(file, "second");
  const afterWrite = fs.statSync(file);
  assert.equal(afterWrite.mode & 0o777, 0o640, "the existing mode was not preserved");
  assert.equal(afterWrite.uid, owned.uid);
  assert.equal(afterWrite.gid, owned.gid);
  assert.equal(fs.readFileSync(file, "utf8"), "second");

  // A read-only target refuses the write rather than replacing it.
  fs.chmodSync(file, 0o444);
  try {
    assert.throws(() => atomicWrite(file, "third"));
    assert.equal(fs.readFileSync(file, "utf8"), "second");
  } finally {
    fs.chmodSync(file, 0o640);
  }
});

test("the store refuses a read-only plan file at load, not only on the first write", () => {
  const dir = tempDir();
  const file = path.join(dir, "readonly.pact.json");
  fs.writeFileSync(file, JSON.stringify(seedPlan(), null, 2) + "\n");
  fs.chmodSync(file, 0o444);
  try {
    assert.throws(() => createStore(file), (err) => {
      assert.ok(err instanceof PlanFileError);
      assert.match(err.message, /not writable/);
      assert.equal(err.message.includes(file), false);
      return true;
    });
  } finally {
    fs.chmodSync(file, 0o644);
  }
});

/* --- SYN-18: clearing a Person's email ----------------------------------- */

test("clearing a Person's email removes it from the record and the file", () => {
  const dir = tempDir();
  const file = path.join(dir, "plan.pact.json");
  const store = createStore(file);
  const person = store.createPerson({
    name: "Dana Vo", availability: 90, email: "dana@example.com"
  });
  assert.equal(person.email, "dana@example.com");

  const cleared = store.updatePerson(person.id, { email: "   " });
  assert.equal("email" in cleared, false, "the returned Person kept the old email");
  const stored = store.get().people.find((p) => p.id === person.id);
  assert.equal("email" in stored, false, "the plan kept the old email");
  assert.equal("email" in JSON.parse(fs.readFileSync(file, "utf8")).people.find((p) => p.id === person.id), false);
});

/* --- SYN-21: seeding only the built-in default --------------------------- */

test("only a seeded store fills a missing file; a chosen missing path is refused", () => {
  const dir = tempDir();
  const missing = path.join(dir, "chosen.pact.json");
  assert.throws(() => createStore(missing, { seed: false }), (err) => {
    assert.ok(err instanceof PlanFileError);
    assert.match(err.message, /no plan file at/);
    assert.equal(err.message.includes(missing), false);
    return true;
  });
  assert.equal(fs.existsSync(missing), false);
  // The built-in default is still allowed to seed a fresh checkout.
  assert.equal(createStore(missing, { seed: true }).get().people.length, 3);
  assert.equal(fs.existsSync(missing), true);
});

/* --- SYN-22: no-op saves -------------------------------------------------- */

test("a no-op save writes nothing and records no undo step", () => {
  const dir = tempDir();
  const file = path.join(dir, "plan.pact.json");
  const store = createStore(file);
  const person = store.createPerson({ name: "Dana Vo", availability: 90, note: "" });
  store.setStep({ step: 5 });
  const depth = store.historyDepth();
  const before = fs.readFileSync(file, "utf8");
  const inode = fs.statSync(file).ino;

  const returned = store.updatePerson(person.id, {
    name: person.name, availability: person.availability, note: person.note
  });
  assert.equal(returned.name, "Dana Vo");
  assert.deepEqual(store.historyDepth(), depth);
  assert.equal(fs.readFileSync(file, "utf8"), before);
  assert.equal(fs.statSync(file).ino, inode, "the no-op save rewrote the file");

  const range = store.get().range;
  store.setRange({ start: range.start, end: range.end });
  store.setStep({ step: 5 });
  assert.deepEqual(store.historyDepth(), depth);
  assert.equal(fs.readFileSync(file, "utf8"), before);

  // A real change still writes and still adds one step.
  store.setStep({ step: 10 });
  assert.equal(store.historyDepth().undo, depth.undo + 1);
  assert.notEqual(fs.readFileSync(file, "utf8"), before);
});

/* --- SYN-38: duplicate live emails --------------------------------------- */

test("two live People may not share an email, compared without case", () => {
  const dir = tempDir();
  const store = createStore(path.join(dir, "plan.pact.json"));
  const first = store.createPerson({
    name: "Anna One", availability: 100, email: "Shared@Example.com"
  });
  assert.throws(() => store.createPerson({
    name: "Anna Two", availability: 100, email: " shared@example.COM "
  }), (err) => {
    assert.ok(err instanceof ValidationError);
    assert.match(err.message, /another live Person/);
    return true;
  });

  const second = store.createPerson({ name: "Anna Two", availability: 100, email: "two@example.com" });
  assert.throws(() => store.updatePerson(second.id, { email: "SHARED@example.com" }),
    /another live Person/);
  // Clearing the first frees the email for the second.
  store.updatePerson(first.id, { email: "" });
  assert.equal(store.updatePerson(second.id, { email: "shared@example.com" }).email,
    "shared@example.com");

  // An archived Person's email does not block a live one; restoring a duplicate
  // is refused because it would make two live People share the email.
  store.archivePerson(second.id);
  const third = store.createPerson({
    name: "Anna Three", availability: 100, email: "shared@example.com"
  });
  assert.equal(third.email, "shared@example.com");
  assert.throws(() => store.updatePerson(second.id, { archived: false }), /another live Person/);
});

test("a legacy plan with duplicate live emails loads, and only setting a duplicate is refused", () => {
  const dir = tempDir();
  const file = path.join(dir, "legacy.pact.json");
  const plan = seedPlan();
  plan.people[0].email = "dup@example.com";
  plan.people[1].email = "DUP@example.com";
  assert.deepEqual(validatePlan(plan), []);
  fs.writeFileSync(file, JSON.stringify(plan, null, 2) + "\n");

  const store = createStore(file);
  assert.equal(store.get().people[0].email, "dup@example.com");
  // An unrelated edit to a legacy duplicate still works, and so does saving
  // the panel with the same email it already carried.
  assert.equal(store.updatePerson("anna", { availability: 95 }).availability, 95);
  assert.equal(store.updatePerson("anna", { availability: 90, email: "dup@example.com" }).availability, 90);
  // Giving another Person the shared email is refused.
  assert.throws(() => store.updatePerson("cara", { email: "dup@example.com" }), /another live Person/);
  // Giving one of them a distinct email resolves the clash.
  assert.equal(store.updatePerson("ben", { email: "ben@example.com" }).email, "ben@example.com");
});

test("ADO email matching refuses an ambiguous match on a legacy duplicate plan", () => {
  const people = [
    { id: "anna-one", name: "Anna One", email: "same@example.com" },
    { id: "anna-two", name: "Anna Two", email: "SAME@example.com" },
    { id: "gone", name: "Anna Gone", email: "same@example.com", archived: true }
  ];
  assert.equal(peopleForEmail(people, "same@example.com").length, 2);
  assert.equal(personForEmail(people, "same@example.com"), null, "an ambiguous match was guessed");
  const message = ambiguousEmailRefusal({
    workItemId: 1234,
    title: "PDF export",
    assignee: { kind: "person", name: "Anna", email: "same@example.com" },
    people: peopleForEmail(people, "same@example.com")
  });
  assert.match(message, /Work item 1234/);
  assert.match(message, /more than one live Person/);
  assert.match(message, /same@example\.com/);
});
