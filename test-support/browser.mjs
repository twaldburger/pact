/*
 * A headless Chrome or Chromium for a test that has to measure what the app
 * drew: the footer's one row and the Tag catalog's width are geometry read
 * back from the running app, not rules read from the stylesheet.
 *
 * The repository carries no dependency: the browser is spoken to over the
 * DevTools protocol through Node's own `WebSocket`. A machine with no Chrome or
 * Chromium, or a Node without that client, skips - saying which piece is
 * missing, never passing on nothing. Setting PACT_REQUIRE_BROWSER=1, as CI
 * does, turns a missing piece into a failure instead of a skip. It sits beside
 * test/ rather than in it because `node --test` runs every file under a
 * directory named test as a test file of its own.
 *
 * Every wait here is bounded: a browser that stalls or dies fails the test that
 * was waiting on it with an error naming what never answered, rather than
 * leaving the whole suite blocked on a promise no one will settle.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const BROWSERS = ["chromium", "chromium-browser", "google-chrome", "chrome"];

// How long a launch may take to print its socket, expose a page target and
// open that target's WebSocket, and how long any one DevTools request may go
// unanswered before the test waiting on it fails.
const LAUNCH_TIMEOUT_MS = 20000;
const REQUEST_TIMEOUT_MS = 20000;

function onPath(name) {
  for (const dir of (process.env.PATH || "").split(":")) {
    if (!dir) continue;
    const full = path.join(dir, name);
    try {
      fs.accessSync(full, fs.constants.X_OK);
      return full;
    } catch (_) { /* not this one */ }
  }
  return null;
}

const BROWSER = BROWSERS.map(onPath).find(Boolean) || null;

// Why a test that needs the browser cannot run here, or false when it can.
const MISSING = !BROWSER
  ? "no Chrome or Chromium on PATH, so nothing can be laid out to measure"
  : typeof WebSocket === "undefined"
    ? "this Node has no WebSocket client, so the browser cannot be spoken to"
    : false;

// In CI a missing browser must fail the job, not quietly skip every measured
// test. Throwing at import turns each measured test file into a clear failure.
if (MISSING && process.env.PACT_REQUIRE_BROWSER === "1") {
  throw new Error("PACT_REQUIRE_BROWSER is set, but " + MISSING);
}

export const SKIP = MISSING;

// A failure of the harness itself - a request that never answered or a
// connection that dropped - as opposed to one the page reported. `until`
// retries the page's own errors while it is navigating; it must never retry
// these, or a stalled browser would be waited out once per try.
export class HarnessError extends Error {
  constructor(message) {
    super(message);
    this.name = "HarnessError";
  }
}

/*
 * The requests in flight on one DevTools socket, kept apart from the socket so
 * its rules can be tested without Chrome: each request is answered once by the
 * message carrying its id, fails on its own timeout, or fails with every other
 * waiting request when the connection closes. `write` takes the JSON text to
 * put on the wire; `settle` takes a decoded message.
 */
export function requestBook(write, timeoutMs = REQUEST_TIMEOUT_MS) {
  let nextId = 0;
  let closed = null;
  const pending = new Map();

  const failAll = (error) => {
    if (!closed) closed = error;
    for (const waiting of pending.values()) {
      clearTimeout(waiting.timer);
      waiting.reject(closed);
    }
    pending.clear();
  };

  return {
    request(method, params, label) {
      if (closed) return Promise.reject(closed);
      const id = ++nextId;
      const what = label || method;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const waiting = pending.get(id);
          if (!waiting) return;
          pending.delete(id);
          waiting.reject(new HarnessError(what + " did not answer within " + timeoutMs + "ms"));
        }, timeoutMs);
        pending.set(id, { resolve, reject, timer });
        try {
          write(JSON.stringify({ id, method, params: params || {} }));
        } catch (error) {
          clearTimeout(timer);
          pending.delete(id);
          reject(new HarnessError(what + " could not be sent: " + error.message));
        }
      });
    },
    settle(message) {
      const waiting = pending.get(message.id);
      if (!waiting) return;
      pending.delete(message.id);
      clearTimeout(waiting.timer);
      if (message.error) waiting.reject(new Error(message.error.message));
      else waiting.resolve(message.result);
    },
    fail: failAll,
    close() { failAll(new HarnessError("the browser connection closed")); },
    pending: () => pending.size
  };
}

// A headless Chromium on its own profile, reached over its own DevTools socket:
// `--remote-debugging-port=0` lets the OS pick the port, and the socket it
// prints is how the port is learned. The caller owns the profile directory and
// kills the browser it gets back.
export async function launch(profileDir) {
  const args = [
    "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    "--disable-extensions", "--disable-background-networking", "--mute-audio",
    "--remote-debugging-port=0",
    "--user-data-dir=" + profileDir
  ];
  // CI containers disable unprivileged user namespaces, so Chrome refuses to
  // start with its sandbox there unless the workflow opts out explicitly.
  if (process.env.PACT_BROWSER_NO_SANDBOX === "1") args.push("--no-sandbox");
  args.push("about:blank");
  const child = spawn(BROWSER, args, { stdio: ["ignore", "pipe", "pipe"] });
  const reap = () => { try { child.kill("SIGKILL"); } catch (_) { /* already gone */ } };
  // Resolves once the browser process is gone. SIGKILL cannot be caught and an
  // already-exited child is immediate; the bound is only a backstop. Waiting
  // keeps the caller's cleanup from racing a process still writing its profile.
  const gone = () => new Promise((done) => {
    if (child.exitCode !== null || child.signalCode !== null) { done(); return; }
    const timer = setTimeout(done, 5000);
    timer.unref();
    child.once("exit", () => { clearTimeout(timer); done(); });
  });

  try {
    const socket = await waitForSocket(child);
    const endpoint = new URL(socket);
    const page = await waitForPage(endpoint);
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await openSocket(ws);

    const book = requestBook((text) => ws.send(text));
    const onMessage = (event) => {
      let message;
      try { message = JSON.parse(event.data); } catch (_) { return; }
      book.settle(message);
    };
    const onClose = () => book.close();
    ws.addEventListener("message", onMessage);
    ws.addEventListener("close", onClose);
    ws.addEventListener("error", onClose);

    const send = (method, params, label) => book.request(method, params, label);
    const evaluate = async (expression) => {
      const snippet = String(expression).replace(/\s+/g, " ").slice(0, 80);
      const answer = await book.request(
        "Runtime.evaluate",
        { expression, returnByValue: true, awaitPromise: true, userGesture: true },
        "Runtime.evaluate(" + JSON.stringify(snippet) + ")"
      );
      if (answer.exceptionDetails) {
        throw new Error("the page threw: " + (answer.exceptionDetails.exception || {}).description);
      }
      return answer.result.value;
    };
    let killed = null;
    const kill = () => {
      if (killed) return killed;
      book.close();
      ws.removeEventListener("message", onMessage);
      ws.removeEventListener("close", onClose);
      ws.removeEventListener("error", onClose);
      try { ws.close(); } catch (_) { /* already gone */ }
      reap();
      killed = gone();
      return killed;
    };
    return { send, evaluate, kill };
  } catch (error) {
    reap();
    await gone();
    throw error;
  }
}

// The DevTools socket the browser prints on its stderr, or a failure within the
// launch bound. The timer and listeners are cleared either way.
function waitForSocket(child) {
  return new Promise((resolve, reject) => {
    let log = "";
    let settled = false;
    const finish = (error, url) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.stderr.off("data", onData);
      child.off("exit", onExit);
      child.off("error", onError);
      if (error) reject(error); else resolve(url);
    };
    const onData = (chunk) => {
      log += chunk;
      const found = log.match(/DevTools listening on (ws:\/\/\S+)/);
      if (found) finish(null, found[1]);
    };
    const onExit = () => finish(new Error("the browser exited before it was listening:\n" + log));
    const onError = (error) => finish(new Error("the browser could not start: " + error.message));
    const timer = setTimeout(() => finish(new Error("the browser printed no DevTools socket within " + LAUNCH_TIMEOUT_MS + "ms")), LAUNCH_TIMEOUT_MS);
    child.stderr.on("data", onData);
    child.once("exit", onExit);
    child.once("error", onError);
  });
}

// The page's DevTools socket, opened or refused within the launch bound. A
// socket that neither opens nor errors is closed rather than left behind.
function openSocket(ws) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ws.removeEventListener("open", onOpen);
      ws.removeEventListener("error", onError);
      if (error) {
        try { ws.close(); } catch (_) { /* never opened */ }
        reject(error);
      } else {
        resolve();
      }
    };
    const onOpen = () => finish(null);
    const onError = () => finish(new Error("the page's DevTools socket refused"));
    const timer = setTimeout(() => finish(new Error("the page's DevTools socket did not open within " + LAUNCH_TIMEOUT_MS + "ms")), LAUNCH_TIMEOUT_MS);
    ws.addEventListener("open", onOpen, { once: true });
    ws.addEventListener("error", onError, { once: true });
  });
}

async function waitForPage(endpoint) {
  const end = Date.now() + LAUNCH_TIMEOUT_MS;
  while (Date.now() < end) {
    try {
      const res = await fetch("http://" + endpoint.host + "/json/list", { signal: AbortSignal.timeout(Math.max(1, end - Date.now())) });
      const targets = await res.json();
      const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch (_) { /* the endpoint is not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("the browser exposed no page target within " + LAUNCH_TIMEOUT_MS + "ms");
}

// The app draws from its first /api/plan and sets its presses in its own
// webfont, so a measurement waits for both: a fallback font measures a page
// nobody sees. `drawn` is the selector that says the page the caller wants is
// on screen.
export async function openApp(browser, base, width, height, drawn, urlPath) {
  await browser.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await browser.send("Page.navigate", { url: base + (urlPath || "/") });
  await until(browser, "!!document.querySelector(" + JSON.stringify(drawn) + ")", "the page never drew " + drawn);
  await browser.evaluate("document.fonts.ready.then(function () { return true; })");
  // Boot sets the initial scroller position on the next animation frame; the
  // app's own grid scroll listener closes an open panel on any scroll. Let that
  // frame and its scroll event settle before a test opens a panel, or a fast
  // run can close the panel out from under it.
  await browser.evaluate("new Promise(function (resolve) { requestAnimationFrame(function () { requestAnimationFrame(function () { setTimeout(function () { resolve(true); }, 50); }); }); })");
}

export async function until(browser, expression, failure, tries = 120) {
  for (let i = 0; i < tries; i++) {
    try {
      if (await browser.evaluate(expression)) return;
    } catch (error) {
      // A navigating page throws its own errors and is worth retrying; a
      // request that timed out or a connection that closed is not.
      if (error instanceof HarnessError) throw error;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(failure);
}
