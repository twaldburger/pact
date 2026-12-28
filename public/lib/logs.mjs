/*
 * The Server logs dock's own rules: the labels, hints and empty states that
 * belong to each level, and the bounded height of the log viewport. A plain ES
 * module with no imports, so the browser (public/app.js) and `node --test`
 * read exactly the same source.
 */

export const SERVER_LOGS_TITLE = "Server logs";

export const SERVER_LOGS_LEVELS = Object.freeze([
  Object.freeze({ key: "off", label: "Off" }),
  Object.freeze({ key: "info", label: "Info" }),
  Object.freeze({ key: "debug", label: "Debug" })
]);

export const SERVER_LOGS_DEFAULT_LEVEL = "info";

// The shared opening of every header hint. The exact Info sentence is the one
// the dock shows at the default level; Off and Debug keep the same place with
// shorter tails, and Debug warns inline about personal data.
const HINT_PREFIX = "PACT's ADO endpoint calls. Kept in memory until the server restarts. ";

export const SERVER_LOGS_HINTS = Object.freeze({
  off: HINT_PREFIX + "Off: no new ADO endpoint requests are recorded.",
  info: HINT_PREFIX + "Info: PACT endpoint requests and any DevOps calls; query strings omitted.",
  debug: HINT_PREFIX + "Debug: full addresses; response bodies may contain personal data."
});

export const SERVER_LOGS_EMPTY = Object.freeze({
  off: "Logging is off and no new ADO endpoint requests are recorded.",
  info: "No requests to the ADO endpoints yet at the selected level.",
  debug: "No requests to the ADO endpoints yet at the selected level."
});

export const SERVER_LOGS_HEIGHT_MIN = 8;
export const SERVER_LOGS_HEIGHT_MAX = 30;
export const SERVER_LOGS_HEIGHT_DEFAULT = 13;
export const SERVER_LOGS_HEIGHT_STEP = 1;

export function isServerLogLevel(value) {
  return SERVER_LOGS_LEVELS.some(function (entry) { return entry.key === value; });
}

export function normalizeServerLogLevel(value) {
  const raw = String(value === undefined || value === null ? "" : value).trim().toLowerCase();
  return isServerLogLevel(raw) ? raw : SERVER_LOGS_DEFAULT_LEVEL;
}

export function serverLogLevelLabel(level) {
  const key = normalizeServerLogLevel(level);
  return SERVER_LOGS_LEVELS.find(function (entry) { return entry.key === key; }).label;
}

export function serverLogsHint(level) {
  return SERVER_LOGS_HINTS[normalizeServerLogLevel(level)];
}

export function serverLogsEmpty(level) {
  return SERVER_LOGS_EMPTY[normalizeServerLogLevel(level)];
}

export function clampLogsHeight(rem) {
  const value = Number(rem);
  if (!Number.isFinite(value)) return SERVER_LOGS_HEIGHT_DEFAULT;
  return Math.min(SERVER_LOGS_HEIGHT_MAX, Math.max(SERVER_LOGS_HEIGHT_MIN, value));
}
