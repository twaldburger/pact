/*
 * PACT's debugging log: the requests the app sent the server, and the calls the
 * server sent Azure DevOps. Two boundaries, one line each, read by eye in the
 * terminal a sync or an import was started from.
 *
 * A line is built from an event of fields - boundary, id, method, path, status,
 * duration - and `formatEvent` is the only thing that turns an event into text,
 * so a test asserts fields rather than a string, and a change of shape touches
 * one function.
 *
 * On unless `PACT_LOG=off`, in the manner of PORT and PACT_DATA: no flag to
 * remember is how a run comes to have no log at all when one is needed. Silence
 * means no lines, not fewer.
 *
 * What a line never holds: a token, in any form, and a request or response
 * body. The address is logged as it was called - a query names the call, and
 * `api-version`, `$depth` and `$expand` are what a reader needs when the answer
 * is surprising - except that a parameter whose name looks like a credential is
 * masked, because another API's address may carry one.
 */

export const QUIET_VARIABLE = "PACT_LOG";

// The one variable that silences the log. Anything else, including nothing,
// leaves it on.
export function isQuiet(env) {
  return String((env && env[QUIET_VARIABLE]) || "").trim().toLowerCase() === "off";
}

// A parameter whose name is one of these, however the name is spelt, is logged
// as `name=redacted` rather than as its value. The name stays visible so the
// call is still identifiable, and the value never reaches a line.
const SECRET_PARTS = new Set([
  "token", "key", "secret", "sig", "signature", "code", "password",
  "credential", "credentials", "auth", "authorization", "pat", "bearer"
]);

export const REDACTED = "redacted";

function secretName(name) {
  return String(name).toLowerCase().split(/[^a-z0-9]+/)
    .some((part) => SECRET_PARTS.has(part));
}

// The address as called, with any credential-looking parameter's value masked
// by name. Nothing else is touched: every ordinary parameter, and the order of
// them, is what a reader is trying to see.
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

function event(fields) {
  const given = fields || {};
  const missing = given.status === undefined || given.status === null || given.status === "";
  return {
    at: given.at || new Date(),
    id: String(given.id || ""),
    boundary: given.boundary,
    method: String(given.method || "").toUpperCase() || "-",
    path: maskQuery(given.path) || "-",
    // A call with no answer has no status, and saying so beats inventing one.
    status: missing ? "-" : String(given.status),
    ms: Math.max(0, Number(given.ms) || 0),
    error: String(given.error || "")
  };
}

// One inbound request, as the server answered it.
export function requestEvent(fields) {
  return event(Object.assign({}, fields, { boundary: "api" }));
}

// One outbound Azure DevOps call, by its address.
export function adoEvent(fields) {
  return event(Object.assign({}, fields, { boundary: "ado" }));
}

function pad(value, width) {
  return String(value).padStart(width, "0");
}

// The one place a line's shape is decided: time, id, boundary, method, status,
// duration, then the address as it was called, and the transport error code
// when there was no answer. The address is the one field of unbounded length,
// so it comes last: every column before it lines up and a long query pushes
// nothing sideways.
export function formatEvent(e) {
  const at = e.at;
  const clock = pad(at.getHours(), 2) + ":" + pad(at.getMinutes(), 2) + ":" +
    pad(at.getSeconds(), 2) + "." + pad(at.getMilliseconds(), 3);
  const line = [
    clock,
    e.id.padEnd(4),
    e.boundary.padEnd(3),
    e.method.padEnd(6),
    e.status.padEnd(4),
    (Math.round(e.ms) + "ms").padStart(6),
    e.path
  ].join(" ");
  return e.error ? line + " " + e.error : line;
}

/*
 * The log itself. `write` is where a line goes - the console in the running
 * app, an array in a test - and `quiet` or `env` decide whether it goes at all.
 * An id is minted for an event that arrives without one, so a call made outside
 * any request, such as a background read, keeps an identity of its own.
 */
export function createLog(options) {
  const opts = options || {};
  const write = opts.write || function (line) { console.log(line); };
  const quiet = opts.quiet !== undefined ? opts.quiet === true : isQuiet(opts.env || process.env);
  let minted = 0;

  function nextId() {
    minted += 1;
    return minted.toString(36).padStart(4, "0");
  }

  function emit(build, fields) {
    if (quiet) return;
    const given = fields || {};
    write(formatEvent(build(Object.assign({}, given, { id: given.id || nextId() }))));
  }

  return {
    quiet: quiet,
    nextId: nextId,
    request: function (fields) { emit(requestEvent, fields); },
    ado: function (fields) { emit(adoEvent, fields); }
  };
}
