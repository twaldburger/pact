/*
 * A headless Chrome or Chromium for a test that has to measure what the app
 * drew: the footer's one row and the Tags Catalog's width are geometry read
 * back from the running app, not rules read from the stylesheet.
 *
 * The repository carries no dependency: the browser is spoken to over the
 * DevTools protocol through Node's own `WebSocket`. A machine with no Chrome or
 * Chromium, or a Node without that client, skips - saying which piece is
 * missing, never passing on nothing. It sits beside test/ rather than in it
 * because `node --test` runs every file under a directory named test as a test
 * file of its own.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const BROWSERS = ["chromium", "chromium-browser", "google-chrome", "chrome"];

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
export const SKIP = !BROWSER
  ? "no Chrome or Chromium on PATH, so nothing can be laid out to measure"
  : typeof WebSocket === "undefined"
    ? "this Node has no WebSocket client, so the browser cannot be spoken to"
    : false;

// A headless Chromium on its own profile, reached over its own DevTools socket:
// `--remote-debugging-port=0` lets the OS pick the port, and the socket it
// prints is how the port is learned. The caller owns the profile directory and
// kills the browser it gets back.
export async function launch(profileDir) {
  const child = spawn(BROWSER, [
    "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    "--disable-extensions", "--disable-background-networking", "--mute-audio",
    "--remote-debugging-port=0",
    "--user-data-dir=" + profileDir,
    "about:blank"
  ], { stdio: ["ignore", "pipe", "pipe"] });

  const socket = await new Promise((resolve, reject) => {
    let log = "";
    const done = (err) => {
      child.stderr.off("data", onData);
      child.off("exit", onExit);
      if (err) reject(err); else resolve(socketUrl);
    };
    let socketUrl = null;
    const onData = (chunk) => {
      log += chunk;
      const found = log.match(/DevTools listening on (ws:\/\/\S+)/);
      if (found && !socketUrl) {
        socketUrl = found[1];
        done(null);
      }
    };
    const onExit = () => done(new Error("the browser exited before it was listening:\n" + log));
    child.stderr.on("data", onData);
    child.once("exit", onExit);
    setTimeout(() => done(new Error("the browser printed no DevTools socket within 20s")), 20000).unref();
  });

  const endpoint = new URL(socket);
  const page = await waitForPage(endpoint);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", () => reject(new Error("the page's DevTools socket refused")), { once: true });
  });

  let nextId = 0;
  const pending = new Map();
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    const waiting = pending.get(message.id);
    if (!waiting) return;
    pending.delete(message.id);
    if (message.error) waiting.reject(new Error(message.error.message));
    else waiting.resolve(message.result);
  });
  const send = (method, params) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
  const evaluate = async (expression) => {
    const answer = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (answer.exceptionDetails) {
      throw new Error("the page threw: " + (answer.exceptionDetails.exception || {}).description);
    }
    return answer.result.value;
  };
  const kill = () => new Promise((done) => {
    try { ws.close(); } catch (_) { /* already gone */ }
    child.kill("SIGKILL");
    done();
  });
  return { send, evaluate, kill };
}

async function waitForPage(endpoint) {
  const end = Date.now() + 20000;
  while (Date.now() < end) {
    try {
      const targets = await fetch("http://" + endpoint.host + "/json/list").then((r) => r.json());
      const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch (_) { /* the endpoint is not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("the browser exposed no page target");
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
}

export async function until(browser, expression, failure, tries = 120) {
  for (let i = 0; i < tries; i++) {
    try { if (await browser.evaluate(expression)) return; } catch (_) { /* navigating */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(failure);
}
