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
 * What a line never holds: a token, in any form, a request or response body,
 * and a query string. The address is logged as its path - everything before
 * the `?`, and nothing from it - because the parameters of a call add width
 * without adding information: what a surprising answer is made of is in the
 * payload and the response, not in `api-version`, `$depth` or `$expand`.
 */

export const QUIET_VARIABLE = "PACT_LOG";

// The one variable that silences the log. Anything else, including nothing,
// leaves it on.
export function isQuiet(env) {
  return String((env && env[QUIET_VARIABLE]) || "").trim().toLowerCase() === "off";
}

// The address as its path: everything before the `?`, and nothing from it. No
// parameter of any kind reaches a line, so there is nothing left to mask and a
// later reader cannot mistake a mask for a licence to log one.
function address(url) {
  const text = String(url || "");
  const at = text.indexOf("?");
  return at < 0 ? text : text.slice(0, at);
}

function event(fields) {
  const given = fields || {};
  const missing = given.status === undefined || given.status === null || given.status === "";
  return {
    at: given.at || new Date(),
    id: String(given.id || ""),
    boundary: given.boundary,
    method: String(given.method || "").toUpperCase() || "-",
    path: address(given.path) || "-",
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
// duration, then the address, and the transport error code when there was no
// answer. The address is the one field of unbounded length, so it comes last:
// every column before it lines up and a long path pushes nothing sideways.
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
