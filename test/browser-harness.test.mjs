/*
 * The browser harness's own rules, held without a browser: a stalled DevTools
 * request fails the test that was waiting on it instead of hanging the suite,
 * a dropped connection rejects everything still waiting and every later call,
 * an answered request clears its timer, and `until` does not swallow either
 * failure as if the page were merely navigating.
 *
 * Chrome is not launched here; the request book is exercised through a writer
 * that records or discards what would go on the wire, and `until` through a
 * stand-in browser. The healthy path is what the measured tests cover.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { HarnessError, requestBook, until } from "../test-support/browser.mjs";

const SUPPORT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "test-support");
const HARNESS = path.join(SUPPORT, "browser.mjs");
const SCRATCH = path.join(SUPPORT, "scratch.mjs");

test("a request is answered by the message carrying its id and stops waiting", async () => {
  const written = [];
  const book = requestBook((text) => written.push(JSON.parse(text)), 1000);
  const first = book.request("Runtime.evaluate", { expression: "1" }, "evaluate one");
  const second = book.request("Page.navigate", { url: "about:blank" });
  assert.equal(written.length, 2);
  assert.equal(written[0].id, 1);
  assert.equal(written[1].id, 2);

  book.settle({ id: 1, result: { value: 1 } });
  book.settle({ id: 2, result: { frameId: "root" } });
  assert.deepEqual(await first, { value: 1 });
  assert.deepEqual(await second, { frameId: "root" });
  assert.equal(book.pending(), 0);

  // A late answer is ignored rather than settling a request twice.
  book.settle({ id: 1, result: { value: 99 } });
  book.close();
});

test("a message with no waiting request is ignored", () => {
  const book = requestBook(() => {}, 1000);
  book.settle({ id: 42, result: {} });
  assert.equal(book.pending(), 0);
  book.close();
});

test("a message carrying an error rejects its request with the browser's reason", async () => {
  const book = requestBook(() => {}, 1000);
  const waiting = book.request("Page.navigate", {});
  book.settle({ id: 1, error: { message: "no such target" } });
  await assert.rejects(waiting, /no such target/);
  book.close();
});

test("a stalled request rejects within its timeout, naming what was asked, and is no longer pending", async () => {
  const written = [];
  const book = requestBook((text) => written.push(JSON.parse(text)), 30);
  const started = Date.now();
  await assert.rejects(
    book.request("Runtime.evaluate", { expression: "document.body" }, "Runtime.evaluate(\"document.body\")"),
    (error) => {
      assert.ok(error instanceof HarnessError);
      assert.match(error.message, /Runtime\.evaluate\("document\.body"\) did not answer within 30ms/);
      return true;
    }
  );
  assert.ok(Date.now() - started < 1000, "the timeout did not fire on time");
  assert.equal(book.pending(), 0);

  // A late answer for the timed-out request is ignored.
  book.settle({ id: written[0].id, result: { value: true } });
  assert.equal(book.pending(), 0);
  book.close();
});

test("a request settles while later ones stay pending on their own timers", async () => {
  const book = requestBook(() => {}, 40);
  const stalled = book.request("Runtime.evaluate", {}, "the stalled one");
  const other = book.request("Runtime.evaluate", {}, "the other");
  const failures = await Promise.allSettled([stalled, other]);
  assert.deepEqual(failures.map((f) => f.status), ["rejected", "rejected"]);
  assert.match(failures[0].reason.message, /the stalled one did not answer within 40ms/);
  assert.match(failures[1].reason.message, /the other did not answer within 40ms/);
  assert.equal(book.pending(), 0);
  book.close();
});

test("a connection that closes rejects every pending request and every later call", async () => {
  const book = requestBook(() => {}, 60000);
  const pending = [
    book.request("Runtime.evaluate", {}, "the first"),
    book.request("Page.navigate", {})
  ];
  book.close();
  assert.equal(book.pending(), 0);
  for (const waiting of pending) {
    await assert.rejects(waiting, /the browser connection closed/);
  }
  await assert.rejects(book.request("Runtime.evaluate", {}, "after the close"), /the browser connection closed/);
});

test("a request the socket refuses rejects at once and clears itself", async () => {
  const book = requestBook(() => { throw new Error("socket is not open"); }, 60000);
  await assert.rejects(book.request("Runtime.evaluate", {}, "Runtime.evaluate(\"1\")"), /Runtime\.evaluate\("1"\) could not be sent: socket is not open/);
  assert.equal(book.pending(), 0);
  book.close();
});

test("an answered request leaves no timer behind to hold the process open", async () => {
  const script = [
    "import { requestBook } from " + JSON.stringify(pathToFileURL(HARNESS).href) + ";",
    "const book = requestBook(() => {}, 60000);",
    "const waiting = book.request(\"Runtime.evaluate\", {});",
    "book.settle({ id: 1, result: { value: true } });",
    "await waiting;",
    "book.close();"
  ].join("\n");
  const child = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: ["ignore", "pipe", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const exited = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 5000);
    child.once("exit", (code, signal) => { clearTimeout(timer); resolve({ code, signal }); });
  });
  if (!exited) child.kill("SIGKILL");
  assert.notEqual(exited, false, "the child process stayed alive after its request was answered: " + stderr);
  assert.equal(exited.code, 0, "the child failed: " + stderr);
});

test("until retries a page's own error while it navigates and returns on the answer", async () => {
  let calls = 0;
  const browser = {
    async evaluate() {
      calls++;
      if (calls < 3) throw new Error("the page threw: Cannot read properties of null");
      return true;
    }
  };
  await until(browser, "true", "never settled");
  assert.equal(calls, 3);
});

test("until rethrows a stalled or closed connection immediately instead of waiting out its tries", async () => {
  let calls = 0;
  const browser = {
    async evaluate() {
      calls++;
      throw new HarnessError("Runtime.evaluate(\"true\") did not answer within 20000ms");
    }
  };
  const started = Date.now();
  await assert.rejects(until(browser, "true", "the page never drew"), /did not answer within 20000ms/);
  assert.equal(calls, 1);
  assert.ok(Date.now() - started < 1000);
});

test("a scratch root recreated by a file's own after hook is still removed when the process ends", async () => {
  const script = [
    "import test, { after } from \"node:test\";",
    "import fs from \"node:fs\";",
    "import path from \"node:path\";",
    "import { scratch } from " + JSON.stringify(pathToFileURL(SCRATCH).href) + ";",
    "const tempDir = scratch(\"scratch-order-check\");",
    "const dir = tempDir();",
    "after(() => {",
    "  const profile = path.join(dir, \"profile\");",
    "  fs.mkdirSync(profile, { recursive: true });",
    "  fs.writeFileSync(path.join(profile, \"late\"), \"x\");",
    "});",
    "test(\"files appear after the scratch cleanup hook\", () => {",
    "  process.stdout.write(\"SCRATCH_ROOT:\" + path.dirname(dir) + \"\\n\");",
    "});"
  ].join("\n");
  const child = spawn(process.execPath, ["--input-type=module", "-e", script], {
    stdio: ["ignore", "pipe", "pipe"]
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const exited = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 10000);
    child.once("exit", (code, signal) => { clearTimeout(timer); resolve({ code: code, signal: signal }); });
  });
  if (!exited) child.kill("SIGKILL");
  assert.notEqual(exited, false, "the scratch child stayed alive: " + stderr);
  assert.equal(exited.code, 0, "the scratch child failed: " + stderr);
  const found = stdout.match(/^SCRATCH_ROOT:(.+)$/m);
  assert.ok(found, "the child did not report its scratch root: " + stdout);
  assert.equal(fs.existsSync(found[1]), false,
    "the scratch root survived the file's own after hook: " + found[1]);
});
