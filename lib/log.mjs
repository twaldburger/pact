/*
 * PACT's debugging log: the Azure DevOps calls the server made, and the presses
 * that asked for them. Two boundaries, read by eye in the terminal a sync or an
 * import was started from: an `api` line opens a request on arrival, its `ado`
 * children print as they complete, and a closing `api` line reports the final
 * status and total duration.
 *
 * A line is built from an event of fields - boundary, id, method, path, status,
 * duration, phase - and `formatEvent` is the only thing that turns an event into
 * text, so a test asserts fields rather than a string, and a change of shape
 * touches one function. `path` is the whole address as it was called, on both
 * boundaries, because a path alone does not say where a call went: an `ado`
 * line names its organisation, and an `api` line its origin.
 *
 * Every rendered line starts with a fixed three-column tree gutter before the
 * time column: a start header opens the group with `┌─ `, its children branch
 * with `├─ `, the closing line closes with `└─ `, and debug body lines continue
 * with `│  `. The gutter keeps time, id, boundary, method, status, duration and
 * address aligned at every level; an ADO call made outside any request keeps a
 * blank gutter.
 *
 * One variable, one dial: `PACT_LOG` reads `off`, `info` (the default) or
 * `debug`, in the manner of PORT and PACT_DATA. A typo must not leave somebody
 * without logs, so an unrecognised value logs at `info` and says so once.
 *
 * `info` prints only the requests that touch Azure DevOps, because the browser
 * already shows every other call in full: what the page asked for is in
 * DevTools, what the server did on Azure DevOps' behalf is here.
 *
 * `debug` is the same lines with the address as called - query string and all,
 * with a credential-shaped parameter's value masked by name - and the request
 * and response bodies beside each Azure DevOps call. A body is truncated to a
 * readable length and marked when it is, so one that stops mid-sentence never
 * reads as the whole answer.
 *
 * What a line never holds, at any level: a request or response header, which
 * is what keeps the token out. Bodies are printed for Azure DevOps calls only:
 * the browser already shows the app's own payloads, and a second copy of the
 * plan in a scrollback buffer buys nothing.
 */

export const QUIET_VARIABLE = "PACT_LOG";
export const LEVELS = ["off", "info", "debug"];
export const DEFAULT_LEVEL = "info";
// How many rendered lines the server keeps in memory for the Server logs dock.
export const TAIL_LIMIT = 500;

export function isLevel(value) {
  return typeof value === "string" && LEVELS.includes(value);
}

// The fixed width of the tree gutter before every line: an opening branch for
// a start header, blank for an ADO call outside any request, a branch for a
// child, a closing branch for the final api line, and a continuation for a
// debug body.
const GUTTER_BLANK = "   ";
const GUTTER_OPENING = "┌─ ";
const GUTTER_CHILD = "├─ ";
const GUTTER_CLOSING = "└─ ";
const GUTTER_BODY = "│  ";

// The address column's offset inside a line's own columns, after the gutter:
// every column before it is padded to a fixed width, so a body line indents to
// the same place its call's address starts.
const ADDRESS_COLUMN = 41;

// How much of a body reaches a line before it is cut. Long enough to read a
// work item's fields, short enough that a page of JSON stays scannable.
export const BODY_LIMIT = 800;

export const REDACTED = "redacted";

// The level `PACT_LOG` asks for, and the note when it asks for one that does
// not exist. An empty value is the default, silently: it is what an unset
// variable reads as.
export function levelFrom(env) {
  const raw = String((env && env[QUIET_VARIABLE]) || "").trim().toLowerCase();
  if (raw === "") return { level: DEFAULT_LEVEL, notice: "" };
  if (LEVELS.includes(raw)) return { level: raw, notice: "" };
  return {
    level: DEFAULT_LEVEL,
    notice: 'PACT_LOG: "' + raw.replace(/\s+/g, " ") + '" is not a level - off, info and debug are; logging at info.'
  };
}

// A parameter whose name is one of these, however the name is spelt, is logged
// as `name=redacted` rather than as its value. The name stays visible so the
// call is still identifiable, and the value never reaches a line.
const SECRET_PARTS = new Set([
  "token", "key", "secret", "sig", "signature", "code", "password",
  "credential", "credentials", "auth", "authorization", "pat", "bearer"
]);

function secretName(name) {
  return String(name).toLowerCase().split(/[^a-z0-9]+/)
    .some((part) => SECRET_PARTS.has(part));
}

// The address as it was called, with any credential-looking parameter's value
// masked by name. Nothing else is touched: every ordinary parameter, and the
// order of them, is what a reader is trying to see.
function maskQuery(url) {
  const text = String(url || "");
  const at = text.indexOf("?");
  if (at < 0) return text;
  const rest = text.slice(at + 1);
  const hash = rest.indexOf("#");
  const query = hash < 0 ? rest : rest.slice(0, hash);
  const masked = query.split("&").map(function (pair) {
    const equals = pair.indexOf("=");
    const name = equals < 0 ? pair : pair.slice(0, equals);
    return secretName(name) ? name + "=" + REDACTED : pair;
  }).join("&");
  return text.slice(0, at + 1) + masked + (hash < 0 ? "" : rest.slice(hash));
}

// The address as its path: everything before the `?`, and nothing from it. At
// `info` no parameter of any kind reaches a line, so there is nothing left to
// mask and a reader cannot mistake a mask for a licence to log one.
function pathOnly(url) {
  const text = String(url || "");
  const at = text.indexOf("?");
  return at < 0 ? text : text.slice(0, at);
}

function truncate(text) {
  const value = String(text === undefined || text === null ? "" : text);
  if (value.length <= BODY_LIMIT) return value;
  return value.slice(0, BODY_LIMIT) + " ... (truncated: " + (value.length - BODY_LIMIT) +
    " of " + value.length + " characters not shown)";
}

function event(fields) {
  const given = fields || {};
  const phase = String(given.phase || "");
  const missing = given.status === undefined || given.status === null || given.status === "";
  const text = function (value) {
    return String(value === undefined || value === null ? "" : value);
  };
  return {
    at: given.at || new Date(),
    id: String(given.id || ""),
    boundary: given.boundary,
    phase: phase,
    method: String(given.method || "").toUpperCase() || "-",
    path: String(given.path || ""),
    // A start header has no answer yet; a call with no answer has no status,
    // and saying so beats inventing one.
    status: phase === "start" ? "" : (missing ? "-" : String(given.status)),
    ms: Math.max(0, Number(given.ms) || 0),
    error: String(given.error || ""),
    // What was sent and what came back, for `debug`; `info` never prints them.
    sent: text(given.sent),
    received: text(given.received)
  };
}

// One inbound request, as it arrived: pending status and duration until the
// closing line reports the answer.
export function requestStartEvent(fields) {
  return event(Object.assign({}, fields, { boundary: "api", phase: "start" }));
}

// One inbound request's closing line, as the server answered it.
export function requestEvent(fields) {
  return event(Object.assign({}, fields, { boundary: "api", phase: "close" }));
}

// The origin a request was served on, for the address an `api` line carries:
// the address the caller actually used, read from the request's `Host` header,
// so a line stays truthful behind something that forwards to this server
// instead of naming the port PACT happens to listen on. A request that arrived
// with no `Host` - a bare HTTP/1.0 one - falls back to the address the
// connection landed on, which is the same server seen from the other end. The
// scheme is the socket's own rather than a constant, so TLS on it reads
// `https`; nothing here knows a port, a hostname or a default.
export function requestOrigin(req) {
  const asked = String((req && req.headers && req.headers.host) || "").trim();
  const socket = (req && req.socket) || {};
  const scheme = socket.encrypted ? "https" : "http";
  if (asked !== "") return scheme + "://" + asked;
  const address = String(socket.localAddress || "");
  if (address === "") return "";
  // An IPv6 address is bracketed the way a URL spells one.
  const host = address.includes(":") ? "[" + address + "]" : address;
  return scheme + "://" + host + (socket.localPort ? ":" + socket.localPort : "");
}

// One outbound Azure DevOps call, by its address.
export function adoEvent(fields) {
  return event(Object.assign({}, fields, { boundary: "ado" }));
}

function pad(value, width) {
  return String(value).padStart(width, "0");
}

// The gutter a line is rendered with. A start header opens the group; an ADO
// call made outside any request keeps a blank gutter; a child, a closing line
// and a body carry the tree mark.
function gutterFor(e) {
  if (e.phase === "start") return GUTTER_OPENING;
  if (e.phase === "close") return GUTTER_CLOSING;
  if (e.phase === "child") return GUTTER_CHILD;
  return GUTTER_BLANK;
}

// A body, on its own line(s) beneath its call and indented to column 41 after
// the gutter, so it lines up with its call's address. A body of many lines
// keeps every line indented, so a run stays scannable; a body that was cut says
// so in its own line.
function bodyLines(label, text, gutter) {
  const value = truncate(text);
  if (value === "") return [];
  const indent = gutter + " ".repeat(ADDRESS_COLUMN);
  return (label + ": " + value).split("\n").map((part) => indent + part);
}

// The one place a line's shape is decided: gutter, time, id, boundary, method,
// status, duration, then the address, and the transport error code when there
// was no answer. A start header prints `...` in the status and duration columns
// because neither is known yet. The address is the one field of unbounded
// length, so it comes last: every column before it lines up and a long address
// or a long body pushes nothing sideways. Bodies go beneath the line rather
// than beside it, continuing the tree gutter with `│  ` when the call has one.
export function formatEvent(e, level) {
  const at = e.at;
  const clock = pad(at.getHours(), 2) + ":" + pad(at.getMinutes(), 2) + ":" +
    pad(at.getSeconds(), 2) + "." + pad(at.getMilliseconds(), 3);
  const debug = level === "debug";
  const pending = e.phase === "start";
  const line = gutterFor(e) + [
    clock,
    e.id.padEnd(4),
    e.boundary.padEnd(3),
    e.method.padEnd(6),
    (pending ? "..." : e.status).padEnd(4),
    (pending ? "..." : (Math.round(e.ms) + "ms")).padStart(6),
    (debug ? maskQuery(e.path) : pathOnly(e.path)) || "-"
  ].join(" ");
  const head = e.error ? line + " " + e.error : line;
  if (!debug) return head;
  const bodyGutter = e.phase === "child" ? GUTTER_BODY : GUTTER_BLANK;
  const bodies = bodyLines("request", e.sent, bodyGutter)
    .concat(bodyLines("response", e.received, bodyGutter));
  return [head].concat(bodies).join("\n");
}

// Whether an event is a failed call, from its own fields rather than its
// rendered text: a 4xx/5xx status on an `ado` call or an `api` close line, a
// transport error code, or a call with no successful answer at all. A start
// header is pending rather than failed, and debug bodies are not calls.
export function eventFailed(e) {
  if (!e) return false;
  const status = String(e.status === undefined || e.status === null ? "" : e.status).trim();
  const numeric = /^\d{3}$/.test(status) ? Number(status) : NaN;
  const failedStatus = Number.isFinite(numeric) && numeric >= 400;
  const error = String(e.error || "").trim();
  if (e.boundary === "api") {
    // A start header has no answer yet; a closing line without a status is a
    // request that was killed before it could answer.
    if (e.phase !== "close") return false;
    return failedStatus || status === "-";
  }
  if (e.boundary === "ado") {
    // A call line is failed by a 4xx/5xx status, a transport error code, or no
    // successful answer at all (a `-` status); its debug bodies are not calls.
    return failedStatus || error !== "" || status === "-";
  }
  return false;
}

/*
 * The log itself. `write` is where a line goes - the console in the running
 * app, an array in a test - and `level` or `env` decide what goes at all. A
 * value `PACT_LOG` does not know is reported through `note` once, at startup,
 * rather than once per line. An id is minted for an event that arrives without
 * one, so a call made outside any request, such as a background read, keeps an
 * identity of its own.
 *
 * Every rendered line is also kept in a bounded in-memory tail, whether or not
 * anything has asked for it, so the first open of the Server logs dock shows
 * the session's existing lines. The level is live: `setLevel` changes what the
 * terminal and the tail receive from then on, without touching what is already
 * buffered. Subscribers hear about appends, clears and level changes.
 */
export function createLog(options) {
  const opts = options || {};
  const write = opts.write || function (line) { console.log(line); };
  const note = opts.note || function (line) { console.warn(line); };
  const asked = opts.level !== undefined
    ? { level: LEVELS.includes(opts.level) ? opts.level : DEFAULT_LEVEL, notice: "" }
    : levelFrom(opts.env || process.env);
  let level = asked.level;
  if (asked.notice) note(asked.notice);
  let minted = 0;
  // Request ids whose start header has been written and whose closing line has
  // not arrived yet: an ADO call carrying one is a child of that live request.
  const openRequests = new Set();
  const tailLimit = Number.isInteger(opts.tailLimit) && opts.tailLimit >= 0 ? opts.tailLimit : TAIL_LIMIT;
  // Each kept line carries its rendered text and whether it is a failed call.
  // The text stays what `tail()` returns; the flags travel beside it so the
  // dock never has to parse a rendered line to find a failure.
  let tail = [];
  const subscribers = new Set();

  function state(change) {
    const event = Object.assign({ level: level }, change);
    subscribers.forEach(function (listener) {
      try { listener(event); } catch (_) { /* a closed stream must not break the log */ }
    });
  }

  function record(text, failed) {
    const lines = String(text).split("\n");
    if (!lines.length) return { lines: [], failed: [] };
    const flags = lines.map(function (_, index) { return index === 0 && failed === true; });
    tail = tail.concat(lines.map(function (line, index) {
      return { text: line, failed: flags[index] };
    }));
    if (tail.length > tailLimit) tail = tail.slice(tail.length - tailLimit);
    return { lines: lines, failed: flags };
  }

  function nextId() {
    minted += 1;
    return minted.toString(36).padStart(4, "0");
  }

  function emit(build, fields, prepare) {
    const given = fields || {};
    const id = String(given.id || nextId());
    let finalFields = Object.assign({}, given, { id });
    // Track the open request even at `off`, so switching the level on during
    // a request still gives that request's children their tree gutter.
    if (prepare) finalFields = prepare(finalFields);
    if (level === "off") return;
    const built = build(finalFields);
    const text = formatEvent(built, level);
    write(text);
    const recorded = record(text, eventFailed(built));
    if (recorded.lines.length) {
      state({ type: "append", lines: recorded.lines, failed: recorded.failed });
    }
  }

  return {
    get level() { return level; },
    tailLimit: tailLimit,
    nextId: nextId,
    tail: function () { return tail.map(function (entry) { return entry.text; }); },
    tailFailed: function () { return tail.map(function (entry) { return entry.failed; }); },
    setLevel: function (next) {
      const wanted = String(next === undefined || next === null ? "" : next).trim().toLowerCase();
      if (!isLevel(wanted)) return false;
      if (wanted !== level) {
        level = wanted;
        state({ type: "level" });
      }
      return true;
    },
    clear: function () {
      tail = [];
      state({ type: "clear", lines: [], failed: [] });
    },
    subscribe: function (listener) {
      if (typeof listener !== "function") return function () {};
      subscribers.add(listener);
      return function () { subscribers.delete(listener); };
    },
    requestStart: function (fields) {
      emit(requestStartEvent, fields, function (given) {
        openRequests.add(String(given.id));
        return given;
      });
    },
    requestClose: function (fields) {
      emit(requestEvent, fields, function (given) {
        openRequests.delete(String(given.id));
        return given;
      });
    },
    ado: function (fields) {
      const given = fields || {};
      emit(adoEvent, given, function (finalFields) {
        const phase = openRequests.has(String(finalFields.id)) ? "child" : String(given.phase || "");
        return Object.assign({}, finalFields, { phase: phase });
      });
    }
  };
}
