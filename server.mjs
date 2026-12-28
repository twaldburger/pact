/*
 * PACT server: one local Node process, no dependencies, no build step.
 *
 * It serves public/ and keeps the active plan, by default in
 * data/default.pact.json, as the single source of truth behind a small JSON
 * API. The active file is chosen at start from PACT_DATA, then from
 * data/config.json, then the default; the running server can switch it through
 * the plan-file API. Start it with `node server.mjs`; the plan file is created
 * on first run from a seeded plan (convenience data).
 */
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createStore, todayISO, ValidationError, NotFoundError, PlanFileError } from "./lib/plan.mjs";
import { resolvePlanFile, readView, writeView, writePlanFile } from "./lib/config.mjs";
import { AdoError, adoState, createAzureCliTokenProvider, projectStackRanks, unlinkWorkItem, unlinkWorkItems, importWorkItem, linkExistingAssignment, saveMapping, syncPlan, testConnection, writeBack } from "./lib/ado.mjs";
import { addressRefusals, linkGroups } from "./public/lib/ado.mjs";
import { resolvePlanPath, withPlanSuffix } from "./public/lib/plan-file.mjs";
import { visiblePlan } from "./public/lib/visibility.mjs";
import { normalizeStep } from "./public/lib/panels.mjs";
import { normalizeCurrency } from "./public/lib/cost.mjs";
import { helpDocument } from "./public/lib/help.mjs";
import { createLog, requestOrigin } from "./lib/log.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8"
};

const COLLECTIONS = {
  people: { create: "createPerson", update: "updatePerson", archive: "archivePerson", destroy: "destroyPerson" },
  projects: { create: "createProject", update: "updateProject", archive: "archiveProject", destroy: "destroyProject" },
  assignments: { create: "createAssignment", update: "updateAssignment", archive: "archiveAssignment", destroy: "destroyAssignment" },
  // A Milestone has no archived state: it either exists or it is gone, so the
  // collection takes every route but the archive one, which stays a refusal.
  milestones: { create: "createMilestone", update: "updateMilestone", destroy: "destroyMilestone" }
};

function sendJSON(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(text),
    "cache-control": "no-store"
  });
  res.end(text);
}

function sendError(res, status, message) {
  sendJSON(res, status, { error: message });
}

function logState(log) {
  return { level: log.level, lines: log.tail(), limit: log.tailLimit };
}

// The live stream for the Server logs dock. A snapshot goes out first, then
// one event per append, clear or level change; a keep-alive comment keeps an
// idle local connection from being mistaken for dead.
function openLogStream(req, res, log) {
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store",
    "connection": "keep-alive"
  });
  const send = function (event) {
    if (res.writableEnded || res.destroyed) return;
    res.write("data: " + JSON.stringify(event) + "\n\n");
  };
  send({ type: "snapshot", level: log.level, lines: log.tail(), limit: log.tailLimit });
  const unsubscribe = log.subscribe(send);
  const beat = setInterval(function () {
    if (res.writableEnded || res.destroyed) return;
    res.write(": keep-alive\n\n");
  }, 15000);
  beat.unref();
  let closed = false;
  const close = function () {
    if (closed) return;
    closed = true;
    clearInterval(beat);
    unsubscribe();
  };
  req.on("close", close);
  res.on("close", close);
}

// 0.1 has one network mode: loopback only. The API also checks who is asking
// and how, because a browser page anywhere could otherwise send a request to
// this machine's loopback port.
export const BIND_ADDRESS = "127.0.0.1";
const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const API_WRITE_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

function hostIsLoopback(req) {
  const raw = String((req.headers && req.headers.host) || "").trim();
  if (raw === "") return true;
  let parsed;
  try {
    parsed = new URL("http://" + raw);
  } catch (_) {
    return false;
  }
  if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
    return false;
  }
  return LOOPBACK_HOSTNAMES.has(parsed.hostname.toLowerCase());
}

function originMatchesHost(req) {
  const raw = String((req.headers && req.headers.origin) || "").trim();
  if (raw === "") return true;
  let origin;
  try {
    origin = new URL(raw);
  } catch (_) {
    return false;
  }
  if (origin.protocol !== "http:" && origin.protocol !== "https:") return false;
  const expectedRaw = requestOrigin(req);
  if (expectedRaw === "") return false;
  let expected;
  try {
    expected = new URL(expectedRaw);
  } catch (_) {
    return false;
  }
  return origin.protocol === expected.protocol && origin.host === expected.host;
}

function apiBoundaryRefusal(req) {
  if (!hostIsLoopback(req)) {
    return {
      status: 403,
      message: "PACT only accepts API requests addressed to loopback (localhost, 127.0.0.1 or [::1])"
    };
  }
  if (!originMatchesHost(req)) {
    return { status: 403, message: "PACT refused a cross-origin API request" };
  }
  const site = String((req.headers && req.headers["sec-fetch-site"]) || "").trim().toLowerCase();
  if (site !== "" && site !== "same-origin" && site !== "none") {
    return { status: 403, message: "PACT refused a cross-origin API request" };
  }
  if (API_WRITE_METHODS.has(String(req.method || "").toUpperCase())) {
    const type = String((req.headers && req.headers["content-type"]) || "")
      .split(";")[0].trim().toLowerCase();
    if (type !== "application/json") {
      return { status: 415, message: "API writes require content-type: application/json" };
    }
  }
  return null;
}

function planForClient(store, includeArchived, notice) {
  const plan = store.get();
  // Archived records stay in the file. By default the interface only ever sees
  // the live plan, so an archived Person or Project takes its Assignments off
  // the screen with it without anything being lost. The archive view asks for
  // them back with ?archived=1, marked as archived, so they can be restored.
  // What a given toggle state draws is the shared rule in
  // public/lib/visibility.mjs, so the server and the interface cannot drift.
  const visible = visiblePlan(plan, includeArchived);
  return {
    today: todayISO(),
    range: plan.range,
    // Set only when this load adopted a plan file changed on disk, so the page
    // can say that Undo and Redo were cleared rather than losing them silently.
    notice: notice || "",
    // The step is the interface's rule; an absent one reads as the default 10.
    step: normalizeStep(plan.step),
    // The plan's Currency, passed through as the rule reads it: USD when the
    // plan carries none, so every screen prints amounts in one currency.
    currency: normalizeCurrency(plan.currency),
    // The sprint cadence and its per-sprint adjustments, passed through as
    // stored. Both are absent until sprints are defined, so a plan without a
    // cadence reaches the client exactly as it always has.
    cadence: plan.cadence,
    sprints: plan.sprints,
    // The Locations and dates configured as holidays, passed through as stored.
    // Absent until holidays are configured, so a plan without them reaches the
    // client exactly as it always has.
    holidays: plan.holidays,
    // The Milestones the plan marks, passed through as stored, with whatever
    // Project ids they still name. Absent until one is created, so a plan that
    // never had one reaches the client exactly as it always has.
    milestones: plan.milestones,
    // The typed tags' colour-by-key choices and value colours, passed through
    // as stored. Absent until configured, so a plan without them reaches the
    // client exactly as it always has.
    tagColours: plan.tagColours,
    // The report's by-tag split, passed through as stored. Absent until the
    // owner chooses one, so a plan without it reaches the client exactly as it
    // always has.
    tagSplit: plan.tagSplit,
    people: visible.people,
    projects: visible.projects,
    assignments: visible.assignments,
    // Whether the running server's in-memory history can step either way, so
    // the two top-bar controls can state their own availability.
    canUndo: store.canUndo(),
    canRedo: store.canRedo()
  };
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1000000) throw new ValidationError("request body is too large");
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (text.trim() === "") return {};
  try {
    return JSON.parse(text);
  } catch (_) {
    throw new ValidationError("request body is not valid JSON");
  }
}

function matchApi(pathname) {
  const match = /^\/api\/(people|projects|assignments|milestones)(?:\/([^/]+))?(\/destroy)?$/.exec(pathname);
  if (!match) return null;
  return { collection: match[1], id: match[2] || null, destroy: match[3] === "/destroy" };
}

async function handleApi(req, res, store, route) {
  const ops = COLLECTIONS[route.collection];
  // Deletion is its own path, not the meaning of DELETE on the collection: the
  // bare DELETE stays the archive it has always been.
  if (route.destroy) {
    if (req.method !== "DELETE" || !route.id) return sendError(res, 405, "method not allowed");
    return sendJSON(res, 200, store[ops.destroy](route.id));
  }
  if (!route.id) {
    if (req.method !== "POST") return sendError(res, 405, "method not allowed");
    return sendJSON(res, 201, store[ops.create](await readBody(req)));
  }
  if (req.method === "PATCH") return sendJSON(res, 200, store[ops.update](route.id, await readBody(req)));
  if (req.method === "DELETE") {
    if (!ops.archive) return sendError(res, 405, "method not allowed");
    return sendJSON(res, 200, store[ops.archive](route.id));
  }
  return sendError(res, 405, "method not allowed");
}

function serveStatic(res, publicDir, pathname) {
  const relative = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.normalize(path.join(publicDir, relative));
  if (filePath !== publicDir && !filePath.startsWith(publicDir + path.sep)) {
    return sendError(res, 403, "forbidden");
  }
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch (_) {
    return sendError(res, 404, "not found");
  }
  if (stat.isDirectory()) return sendError(res, 404, "not found");
  const body = fs.readFileSync(filePath);
  res.writeHead(200, {
    "content-type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream",
    "content-length": body.length,
    "cache-control": "no-store"
  });
  res.end(body);
}

export function createServer(store, options) {
  const publicDir = (options && options.publicDir) || path.join(HERE, "public");
  const configPath = options && options.configPath;
  const home = (options && options.home) || os.homedir();
  // The one door to Azure DevOps. A test passes its own fetch here, so the
  // suite never calls the owner's instance; the running app uses the global.
  const adoFetch = options && options.fetchImpl;
  // The platform and environment used to invoke Azure CLI, as arguments so a
  // test can stand in for a platform or a PATH.
  const adoRuntime = {
    platform: (options && options.platform) || process.platform,
    env: (options && options.env) || process.env
  };
  // One in-memory token cache per server process: acquired on demand, never
  // read from or written to disk. Tests inject their own runner and clock.
  const tokenProvider = (options && options.tokenProvider) || createAzureCliTokenProvider({
    runner: options && options.azRunner,
    now: options && options.now,
    platform: adoRuntime.platform,
    env: adoRuntime.env
  });
  const envLocked = !!(options && options.envLocked);
  // The terminal's debugging log: one line per Azure DevOps call, and one per
  // request that touches Azure DevOps. A test passes a log it captures; the
  // running app gets the console's, whose level `PACT_LOG` sets.
  const log = (options && options.log) || createLog({ env: options && options.env });
  // What the plan-file panel reads: the active file, where that choice came
  // from, whether PACT_DATA fixes it, and any one-time report such as a move.
  const state = {
    source: (options && options.source) || "default",
    notice: (options && options.notice) || ""
  };

  function planFileState() {
    return {
      path: store.planFilePath(),
      source: state.source,
      locked: envLocked,
      notice: state.notice
    };
  }

  // The config is the app's own settings store, beside the app and not the plan:
  // a plan may live anywhere, while this file stays in the app's `data/`. Its view
  // settings and the plan path share the one file, so this write must keep the
  // view. A failed config write never fails the plan-file switch that just
  // succeeded; it is reported and the choice simply does not survive a restart.
  function persistConfig() {
    if (!configPath) return;
    try {
      writePlanFile(configPath, store.planFilePath());
    } catch (err) {
      console.error("PACT: could not write " + configPath + ": " + err.message);
    }
  }

  return http.createServer((req, res) => {
    // This chain is the one place a request passes, so its lines are written
    // here rather than from each route: a start header on arrival and a closing
    // line when the response is done. `close` is reached by a request that
    // threw or was aborted too, and both are measured on a monotonic clock. A
    // request killed before any header went out has no status to report, and
    // says so rather than claiming a 200.
    const started = performance.now();
    // Only a request that touches Azure DevOps keeps its lines, and only it
    // mints an id: every other call is already in the browser's Network panel,
    // and logging it twice is noise rather than a second opinion. The page's
    // static files would also leave gaps in the sequence for a reader to wonder
    // about.
    const called = String(req.url || "");
    const target = called.split("?")[0];
    const api = target === "/api/ado" || target.startsWith("/api/ado/");
    const requestId = api ? log.nextId() : "";
    if (api) {
      // The address, before the response is gone: the origin is this request's
      // own - the address the caller used, or the one it arrived on - so both
      // lines say where the call went without a lookup, and follow the port
      // rather than asserting one.
      const origin = requestOrigin(req);
      const address = origin + called;
      log.requestStart({
        id: requestId,
        method: req.method,
        path: address
      });
      res.on("close", () => {
        log.requestClose({
          id: requestId,
          method: req.method,
          path: address,
          status: res.headersSent ? res.statusCode : "-",
          ms: performance.now() - started
        });
      });
    }
    let pathname;
    let includeArchived = false;
    try {
      const url = new URL(req.url, "http://localhost");
      pathname = decodeURIComponent(url.pathname);
      includeArchived = url.searchParams.get("archived") === "1";
    } catch (_) {
      return sendError(res, 400, "bad request");
    }
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      const refusal = apiBoundaryRefusal(req);
      if (refusal) return sendError(res, refusal.status, refusal.message);
    }
    Promise.resolve()
      .then(() => {
        // The server-side log tail and its live stream: the dock reads the
        // snapshot, follows the stream, changes the in-memory level and clears
        // the tail. These routes add nothing to the log themselves and keep
        // the existing /api routes' contract unchanged.
        if (pathname === "/api/logs" || pathname.startsWith("/api/logs/")) {
          if (pathname === "/api/logs") {
            if (req.method !== "GET") return sendError(res, 405, "method not allowed");
            return sendJSON(res, 200, logState(log));
          }
          if (pathname === "/api/logs/stream") {
            if (req.method !== "GET") return sendError(res, 405, "method not allowed");
            return openLogStream(req, res, log);
          }
          if (pathname === "/api/logs/level") {
            if (req.method !== "POST") return sendError(res, 405, "method not allowed");
            return readBody(req).then((body) => {
              const wanted = body && body.level;
              if (!log.setLevel(wanted)) {
                return sendError(res, 400, "level must be off, info or debug");
              }
              return sendJSON(res, 200, { level: log.level });
            });
          }
          if (pathname === "/api/logs/clear") {
            if (req.method !== "POST") return sendError(res, 405, "method not allowed");
            return readBody(req).then(() => {
              log.clear();
              return sendJSON(res, 200, logState(log));
            });
          }
          return sendError(res, 404, "no such endpoint");
        }
        // The plan-file endpoints: read the active file and switch it. Switching
        // reloads the named file, and the choice is remembered in the config so
        // it survives a restart.
        if (pathname === "/api/plan-file") {
          if (req.method === "GET") return sendJSON(res, 200, planFileState());
          return sendError(res, 405, "method not allowed");
        }
        if (pathname === "/api/plan-file/open" || pathname === "/api/plan-file/new") {
          if (req.method !== "POST") return sendError(res, 405, "method not allowed");
          // PACT_DATA is the deliberate per-run choice: the panel says so and
          // the switch is refused rather than silently ignored.
          if (envLocked) {
            return sendError(res, 409, "PACT_DATA is set, so the plan file is fixed for this run");
          }
          return readBody(req).then((body) => {
            const resolved = resolvePlanPath(body && body.path, home);
            if (resolved.error) return sendError(res, 400, resolved.error);
            // A new plan is always offered under the .pact.json suffix.
            const target = pathname === "/api/plan-file/new" ? withPlanSuffix(resolved.path) : resolved.path;
            if (pathname === "/api/plan-file/new") store.newPlan(target);
            else store.openPlan(target);
            persistConfig();
            state.source = "config";
            state.notice = "";
            return sendJSON(res, 200, planFileState());
          });
        }
        // The saved settings: the app's own display state, kept in the config
        // beside the app. Reading falls back per key, so a malformed
        // value never breaks a view. Writing stores the sent keys over the
        // stored view - one write per change - and never touches the plan path;
        // the reply is the view as it now stands.
        if (pathname === "/api/view") {
          if (req.method === "GET") return sendJSON(res, 200, readView(configPath));
          if (req.method !== "POST") return sendError(res, 405, "method not allowed");
          if (!configPath) return sendError(res, 409, "no settings file to write");
          return readBody(req).then((body) => sendJSON(res, 200, writeView(configPath, body)));
        }
        if (pathname === "/api/plan") {
          if (req.method === "GET") {
            // A page load re-reads the disk when someone else changed it; an
            // ordinary reload of an unchanged file keeps the server's history.
            const reload = store.reloadIfChanged();
            return sendJSON(res, 200, planForClient(store, includeArchived, reload.notice));
          }
          // The plan's settings: the period, set with both ends together, the
          // percentage step, and the sprint cadence with its adjustments. Each
          // is its own write and its own body.
          if (req.method === "PATCH") {
            return readBody(req).then((body) => {
              if (body && Object.prototype.hasOwnProperty.call(body, "step")) {
                return sendJSON(res, 200, store.setStep(body));
              }
              if (body && Object.prototype.hasOwnProperty.call(body, "currency")) {
                return sendJSON(res, 200, store.setCurrency(body));
              }
              if (body && (Object.prototype.hasOwnProperty.call(body, "cadence") ||
                  Object.prototype.hasOwnProperty.call(body, "sprints"))) {
                return sendJSON(res, 200, store.setSprints(body));
              }
              if (body && Object.prototype.hasOwnProperty.call(body, "holidays")) {
                return sendJSON(res, 200, store.setHolidays(body));
              }
              if (body && Object.prototype.hasOwnProperty.call(body, "tagColours")) {
                return sendJSON(res, 200, store.setTagColours(body));
              }
              if (body && Object.prototype.hasOwnProperty.call(body, "tagSplit")) {
                return sendJSON(res, 200, store.setTagSplit(body));
              }
              return sendJSON(res, 200, store.setRange(body));
            });
          }
          return sendError(res, 405, "method not allowed");
        }
        // One step through the in-memory history. The client refreshes from
        // the plan as it does after any other change, so the reply is only an
        // acknowledgement.
        if (pathname === "/api/undo" || pathname === "/api/redo") {
          if (req.method !== "POST") return sendError(res, 405, "method not allowed");
          if (pathname === "/api/undo") {
            store.undo();
            return sendJSON(res, 200, { undone: true });
          }
          store.redo();
          return sendJSON(res, 200, { redone: true });
        }
        // The help's documents, by name and never by path: `HELP_DOCUMENTS`
        // names the files the panel may read, and a name that is not on that
        // list is refused here rather than resolved. The file is read on every
        // request rather than cached, so the panel can never show a copy that
        // has moved on. GET only: nothing here writes.
        if (pathname === "/api/help" || pathname.startsWith("/api/help/")) {
          if (req.method !== "GET") return sendError(res, 405, "method not allowed");
          const doc = helpDocument(pathname.slice("/api/help/".length));
          if (!doc) return sendError(res, 404, "no such document");
          let markdown;
          try {
            markdown = fs.readFileSync(path.join(HERE, doc.path), "utf8");
          } catch (err) {
            return sendError(res, 500, "the help document could not be read");
          }
          return sendJSON(res, 200, { key: doc.key, label: doc.label, path: doc.path, markdown: markdown });
        }
        // The Azure DevOps connection. GET reads the plan's mapping and never
        // invokes Azure CLI; the POSTs act on a press and are the only routes
        // that can reach the network. No reply here carries the access token,
        // and every refusal is worded by lib/ado.mjs.
        if (pathname === "/api/ado" || pathname.startsWith("/api/ado/")) {
          // The id travels to every call this request makes, so an Azure
          // DevOps line names the request that caused it.
          const ado = {
            runtime: adoRuntime,
            tokenProvider: tokenProvider,
            fetchImpl: adoFetch,
            store: store,
            log: log,
            requestId: requestId
          };
          if (pathname === "/api/ado") {
            if (req.method !== "GET") return sendError(res, 405, "method not allowed");
            return sendJSON(res, 200, adoState(store, ado));
          }
          if (pathname === "/api/ado/test" || pathname === "/api/ado/mapping") {
            if (req.method !== "POST") return sendError(res, 405, "method not allowed");
            return readBody(req).then((body) => {
              const input = body || {};
              if (pathname === "/api/ado/test") {
                const refusals = addressRefusals(input);
                if (refusals.length) return sendError(res, 400, refusals.join("; "));
                return testConnection(Object.assign({}, ado, {
                  organizationUrl: input.organizationUrl,
                  project: input.project
                })).then((result) => sendJSON(res, 200, result));
              }
              return saveMapping(Object.assign({}, ado, { mapping: input })).then((result) => {
                // The client refreshes the plan from /api/ado after a save, so
                // one reply carries both what was stored and the current state.
                return sendJSON(res, 200, Object.assign(adoState(store, ado), result));
              });
            });
          }
          // The import: one work item, by id or link, read from ADO and written
          // to the plan in one commit. `addAnother` is set only by the press
          // that accepts the offer an already-linked item raises; `personId` is
          // the Person chosen from the dropdown for an item whose ADO owner
          // matched nobody; `useProject` / `copyProject` only by the two presses
          // a project-level item's name clash offers; and `confirmNesting` only
          // by the press the nesting warning carries - so no overlapping work is
          // planned without a second confirmation. `preview` is the same import
          // read and not written: it answers what ADO holds, what the import
          // would make of it and any offer it would raise, and it is what a
          // caller planning a batch reads before deciding to press.
          if (pathname === "/api/ado/import") {
            if (req.method !== "POST") return sendError(res, 405, "method not allowed");
            return readBody(req).then((body) => {
              const input = body || {};
              return importWorkItem(Object.assign({}, ado, {
                id: input.id,
                preview: input.preview === true,
                addAnother: input.addAnother === true,
                personId: input.personId,
                useExisting: input.useProject === true,
                copyProject: input.copyProject === true,
                confirmNesting: input.confirmNesting === true
              })).then((result) => sendJSON(res, 200, result));
            });
          }
          // Linking an existing unlinked Assignment: reads the item and its
          // parent chain, refuses a project-level type or a different Project,
          // and writes the thin link and baseline in one plan commit. The
          // Assignment's own name, dates, share, tags, note and Person stay.
          if (pathname === "/api/ado/link") {
            if (req.method !== "POST") return sendError(res, 405, "method not allowed");
            return readBody(req).then((body) => {
              const input = body || {};
              return linkExistingAssignment(Object.assign({}, ado, {
                assignmentId: input.assignmentId,
                id: input.id
              })).then((result) => sendJSON(res, 200, result));
            });
          }
          // The write back: one linked Assignment's allocation as a comment on
          // its work item, and the iteration of the sprint it starts in. A POST
          // because it writes, and it writes to ADO as well as to the plan: the
          // baseline takes the new revision in the same answer, so the panel
          // refreshes from the plan rather than from a second read of the item.
          // Every refusal - an unlinked or assumed Assignment, a day no sprint
          // covers, an item that moved - is lib/ado.mjs's own sentence.
          if (pathname === "/api/ado/write-back") {
            if (req.method !== "POST") return sendError(res, 405, "method not allowed");
            return readBody(req).then((body) => {
              const input = body || {};
              return writeBack(Object.assign({}, ado, {
                assignmentId: input.assignmentId
              })).then((result) => sendJSON(res, 200, result));
            });
          }
          // The unlink: the link and its baseline off one record, and nothing
          // else touched. It is the one write here that reaches nothing - the
          // store writes the plan and no call is made - so it works with Azure
          // CLI unavailable, with the item deleted, and with ADO unreachable. An
          // explicit `records` array is the batch form: every named Project and
          // Assignment record is unlinked in one plan commit and one Undo step,
          // and the single `{ place, id }` form is unchanged.
          if (pathname === "/api/ado/unlink") {
            if (req.method !== "POST") return sendError(res, 405, "method not allowed");
            return readBody(req).then((body) => {
              const input = body || {};
              if (Array.isArray(input.records)) {
                return sendJSON(res, 200, unlinkWorkItems(Object.assign({}, ado, {
                  records: input.records
                })));
              }
              return sendJSON(res, 200, unlinkWorkItem(Object.assign({}, ado, {
                place: input.place,
                id: input.id
              })));
            });
          }
          // The linked items the operations panel lists: every record on the
          // plan - archived ones included - grouped under its Project in the
          // plan's order, and the instant the whole plan last synced. It reads
          // the plan the store already holds and calls nothing, which is what
          // lets the panel draw its list with no Azure DevOps round trip and
          // with no read of fifty work items: what a run finds out about an item
          // is that run's answer, not the list's.
          if (pathname === "/api/ado/links") {
            if (req.method !== "GET") return sendError(res, 405, "method not allowed");
            const plan = store.get();
            return sendJSON(res, 200, {
              at: (plan.adoSync && plan.adoSync.at) || "",
              groups: linkGroups(plan)
            });
          }
          // The stack rank of each live linked Project's work item, one batch
          // call on an explicit POST: the Projects sort key that needs them is
          // the only caller, and the browser keeps the ranks in the view.
          if (pathname === "/api/ado/stack-ranks") {
            if (req.method !== "POST") return sendError(res, 405, "method not allowed");
            return readBody(req).then(() => projectStackRanks(ado))
              .then((result) => sendJSON(res, 200, result));
          }
          // The sync: every linked record compared field by field with the
          // baseline it was imported with. Without `apply` it is the preview and
          // writes nothing anywhere; with it, the run applies what it agreed -
          // the values that arrived onto the plan and PACT's own values back to
          // ADO - as one plan change, so it is one Undo step back. `resolutions`
          // carries only the answers a person gave to a conflict, keyed by
          // record and field, and a field that has since settled is settled.
          // `workItemIds` restricts the same run to the records linked to those
          // items, which is what a press on one row of the panel's list sends;
          // it is absent for the whole-plan run, so nothing else changes.
          if (pathname === "/api/ado/sync") {
            if (req.method !== "POST") return sendError(res, 405, "method not allowed");
            return readBody(req).then((body) => {
              const input = body || {};
              return syncPlan(Object.assign({}, ado, {
                apply: input.apply === true,
                resolutions: input.resolutions,
                workItemIds: input.workItemIds
              })).then((result) => sendJSON(res, 200, result));
            });
          }
          return sendError(res, 404, "no such endpoint");
        }
        if (pathname === "/api/assignments/batch") {
          if (req.method !== "POST") return sendError(res, 405, "method not allowed");
          return readBody(req).then((body) => sendJSON(res, 200, store.applyAssignments(body)));
        }
        const route = matchApi(pathname);
        if (route) return handleApi(req, res, store, route);
        if (pathname.startsWith("/api/")) return sendError(res, 404, "no such endpoint");
        return serveStatic(res, publicDir, pathname);
      })
      .catch((err) => {
        if (err instanceof AdoError) {
          // A refusal that carries an offer carries it as a field too: the panel
          // draws the choice, and never parses it out of the sentence. A refusal
          // about an item the plan already links carries that record beside them,
          // so a caller can tell a namesake from the item itself.
          if (err.offer) {
            const body = { error: err.message, offer: err.offer };
            if (err.linked) body.linked = err.linked;
            return sendJSON(res, err.status, body);
          }
          return sendError(res, err.status, err.message);
        }
        if (err instanceof PlanFileError) return sendError(res, err.status || 400, err.message);
        if (err instanceof ValidationError) return sendError(res, 400, err.message);
        if (err instanceof NotFoundError) return sendError(res, 404, err.message);
        console.error(err);
        if (!res.headersSent) return sendError(res, 500, "internal error");
        res.end();
      });
  });
}

function errorMessage(err) {
  return err && err.message ? err.message : String(err);
}

export function main() {
  const port = Number(process.env.PORT || 4173);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    process.stderr.write("PACT: PORT must be a whole number from 0 to 65535, for example PORT=4174 node server.mjs\n");
    process.exitCode = 1;
    return { server: null, store: null };
  }
  const dataDir = path.join(HERE, "data");
  const configFile = path.join(dataDir, "config.json");
  // PACT_DATA wins, then the config, then the default - moving the old default
  // name to the new one when that is what sits there.
  let resolved;
  try {
    resolved = resolvePlanFile({
      dataDir: dataDir,
      configFile: configFile,
      env: process.env.PACT_DATA
    });
  } catch (err) {
    process.stderr.write("PACT: could not resolve the plan file: " + errorMessage(err) + "\n");
    process.stderr.write("  Fix the plan file, or set PACT_DATA to another plan file.\n");
    process.exitCode = 1;
    return { server: null, store: null };
  }
  if (resolved.notice) console.log("PACT: " + resolved.notice);
  let store;
  try {
    // Only the built-in default file is seeded on a fresh checkout. A path
    // chosen by config or PACT_DATA must already exist: creating a new plan
    // there silently would hide a wrong path behind a brand-new empty-looking plan.
    store = createStore(resolved.path, { seed: resolved.source === "default" });
  } catch (err) {
    if (err instanceof PlanFileError || err instanceof ValidationError) {
      process.stderr.write("PACT: the plan file could not be opened: " + err.message + "\n");
      if (resolved.source === "env") {
        process.stderr.write("  PACT_DATA names the plan file, and it could not be opened.\n");
      } else if (resolved.source === "config") {
        process.stderr.write("  data/config.json names the plan file, and it could not be opened.\n");
      }
      process.stderr.write("  Fix the plan file, or set PACT_DATA to another plan file.\n");
      process.exitCode = 1;
      return { server: null, store: null };
    }
    throw err;
  }
  const server = createServer(store, {
    configPath: configFile,
    home: os.homedir(),
    envLocked: resolved.source === "env",
    source: resolved.source,
    notice: resolved.notice
  });
  server.on("error", (err) => {
    if (err && err.code === "EADDRINUSE") {
      process.stderr.write("PACT: port " + port + " is already in use. Stop the other process, or start PACT on another port with PORT=4174 node server.mjs\n");
      process.exitCode = 1;
      return;
    }
    process.stderr.write("PACT: could not start the server: " + errorMessage(err) + "\n");
    process.exitCode = 1;
  });
  server.listen(port, BIND_ADDRESS, () => {
    const address = server.address();
    const servingPort = address && typeof address === "object" ? address.port : port;
    console.log("PACT serving at http://" + BIND_ADDRESS + ":" + servingPort + " (plan: " + store.planFilePath() + ")");
  });
  return { server: server, store: store };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
