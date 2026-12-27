/*
 * The top bar's save status, kept apart from the DOM so `node --test` can pin
 * the one decision it makes. The status tracks plan writes: a non-GET API call
 * writes the plan unless it is one of the calls that only stores a saved
 * setting, reads the instance, or previews without writing anything.
 */
export const SAVED = "Saved";
export const SAVING = "Saving\u2026";
export const NOT_SAVED = "Not saved";

// While a write is in flight the word is Saving…; with none in flight the most
// recent write's fate decides, and Not saved stays until a later write lands.
export function saveStatusWord(pending, lastWriteFailed) {
  if (pending > 0) return SAVING;
  return lastWriteFailed ? NOT_SAVED : SAVED;
}

function apiPath(url) {
  const text = String(url || "");
  const cut = text.indexOf("?");
  const pathname = cut === -1 ? text : text.slice(0, cut);
  return pathname.startsWith("http") ? new URL(pathname).pathname : pathname;
}

// Whether this call is a plan write the save status tracks. GET reads nothing
// into the status; POST /api/view stores saved settings and PATCH/POST plan
// routes are plan writes. ADO's test, stack rank read, import preview and
// un-applied sync preview write nothing anywhere, so none of them says Saving.
export function isSaveStatusWrite(method, url, body) {
  if (String(method || "GET").toUpperCase() === "GET") return false;
  const path = apiPath(url);
  if (path === "/api/view") return false;
  if (path === "/api/ado/test" || path === "/api/ado/stack-ranks") return false;
  if (path === "/api/ado/import" && body && body.preview === true) return false;
  if (path === "/api/ado/sync" && !(body && body.apply === true)) return false;
  return true;
}
