/*
 * PACT's Azure DevOps calls, and the token file they read. Everything here runs
 * on the server: the token is read from this machine's config directory, used
 * as a Basic credential, and never written into a response, a log line or an
 * error message. The browser is told whether a token is set and where the file
 * is, and nothing more.
 *
 * The only network calls PACT makes are the ones a press caused - the ADO
 * panel's Test connection and Save, and its token actions - and every call is
 * made here, per request, with no cache, timer or background refresh. ADO is
 * read for one thing in this slice: the project, its backlog levels and its
 * work-item types, so the mapping's slots can be checked against the instance.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readConfig } from "./config.mjs";
import { todayISO } from "./plan.mjs";
import { sprintsFor } from "../public/lib/sprints.mjs";
import { expandHome } from "../public/lib/plan-file.mjs";
import {
  ADO_FIELDS,
  ADO_PLACEHOLDER,
  adoRefusals,
  allocationComment,
  assignedIdentity,
  datePart,
  defaultTokenFile,
  unlinkLine,
  diffLink,
  existingProjectOffer,
  goneOffer,
  importLevel,
  importLevelRefusal,
  importPlacement,
  iterationForDate,
  iterationRefusal,
  iterationStartFor,
  iterationWindows,
  mappingRefusal,
  nestingOffer,
  noTokenMessage,
  normalizeAdo,
  normalizeLink,
  parentIdOf,
  personForEmail,
  projectForTitle,
  projectFromChain,
  reparentOffer,
  readWorkItemId,
  reportedTypes,
  schedulingFields,
  syncCounts,
  syncDateRefusal,
  syncFieldsFor,
  syncPatch,
  syncPreviewLine,
  syncResultLine,
  syncWriteField,
  syncWriteValue,
  trimOrganizationUrl,
  typeRanks,
  unmatchedAssigneeOffer,
  WRITE_BACK_MARKER,
  writeBackLine,
  writeBackState
} from "../public/lib/ado.mjs";
import { outsideRangeRefusal } from "../public/lib/panels.mjs";
import { spanFteDays } from "../public/lib/workdays.mjs";
import { copyName } from "../public/lib/copy.mjs";

// The token lives beside the app's own config, outside the repository,
// readable only by its owner: `$XDG_CONFIG_HOME/pact/ado-pat` or
// `~/.config/pact/ado-pat` on Linux and macOS, `%LOCALAPPDATA%\pact\ado-pat`
// on Windows. `ado.tokenFile` in the config may move it; the plan may not name
// it at all. The path itself is `defaultTokenFile` in the shared module, which
// takes the platform and the environment so its Windows branch is tested.
const TOKEN_FILE_MODE = 0o600;
const TOKEN_DIR_MODE = 0o700;

const ADO_API_VERSION = "7.1";
const TIMEOUT_MS = 15000;

// A refusal PACT words itself, with the status it should reach the browser as.
// Every ADO failure is one of these, so no library's own message - which could
// quote a request - can reach a response.
export class AdoError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "AdoError";
    this.status = status || 502;
  }
}

/* --- the token file ------------------------------------------------------ */

// Where the token is read from and written to: `ado.tokenFile` in the app's
// config when it names one, else the platform's own default. Never the plan.
// `runtime` carries `platform` and `env` so a test can stand in for Windows on
// a Linux machine; the running server passes nothing and gets its own.
export function resolveTokenFile(configPath, home, runtime) {
  const options = runtime || {};
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const resolvedHome = home || os.homedir();
  const fallback = defaultTokenFile(platform, env, resolvedHome);
  const { config } = configPath ? readConfig(configPath) : { config: null };
  const ado = config && config.ado;
  const named = ado && typeof ado.tokenFile === "string" ? ado.tokenFile.trim() : "";
  if (named === "") return { path: fallback, overridden: false };
  return { path: path.resolve(expandHome(named, resolvedHome)), overridden: true };
}

function readTokenFile(filePath) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (_) {
    return { present: false, token: "", placeholder: false };
  }
  const value = raw.trim();
  // An empty file, or one still holding the text that shipped in it, is no
  // token: there is nothing to send, so nothing is sent.
  if (value === "" || value === ADO_PLACEHOLDER) {
    return { present: false, token: "", placeholder: value === ADO_PLACEHOLDER };
  }
  return { present: true, token: value, placeholder: false };
}

// The token state as the browser is told it: whether one is set, where the
// file is, and nothing that could be replayed as the credential.
export function tokenState(configPath, home, runtime) {
  const file = resolveTokenFile(configPath, home, runtime);
  const read = readTokenFile(file.path);
  return { present: read.present, path: file.path, overridden: file.overridden, placeholder: read.placeholder };
}

// The token itself, for a call that needs it. Exported for the tests and for
// nothing else: no route serializes this value.
export function readToken(configPath, home, runtime) {
  const { path: filePath } = resolveTokenFile(configPath, home, runtime);
  const read = readTokenFile(filePath);
  return read.present ? read.token : "";
}

// The token a call must have, or the refusal that says where to put one.
function requireToken(configPath, home, runtime) {
  const token = readToken(configPath, home, runtime);
  if (token === "") throw new AdoError(noTokenMessage(tokenState(configPath, home, runtime)), 409);
  return token;
}

// Store a token the owner typed in the panel. The directory is created when it
// is missing, and the mode is forced on every write so an existing file with a
// looser mode is tightened rather than left open.
//
// The POSIX modes are only attempted on POSIX: on Windows fs.chmod toggles the
// read-only bit and says nothing about who may read the file, and the profile's
// own ACL is what protects it there.
export function writeToken(configPath, home, value, runtime) {
  const options = runtime || {};
  const platform = options.platform || process.platform;
  const posix = !String(platform).toLowerCase().startsWith("win");
  const token = typeof value === "string" ? value.trim() : "";
  if (token === "") throw new AdoError("Type the personal access token first.", 400);
  if (token === ADO_PLACEHOLDER) throw new AdoError("That is the placeholder text, not a token.", 400);
  if (/\s/.test(token)) throw new AdoError("A token is one word with no spaces; paste the whole value ADO gave you.", 400);
  if (token.length > 512) throw new AdoError("That is too long to be a personal access token.", 400);
  const file = resolveTokenFile(configPath, home, options);
  fs.mkdirSync(path.dirname(file.path), posix ? { recursive: true, mode: TOKEN_DIR_MODE } : { recursive: true });
  fs.writeFileSync(file.path, token + "\n", posix ? { mode: TOKEN_FILE_MODE } : {});
  if (posix) fs.chmodSync(file.path, TOKEN_FILE_MODE);
  return tokenState(configPath, home, options);
}

// Clearing is deleting the file: an absent file already reads as no token, so
// there is nothing to keep in its place.
export function clearToken(configPath, home, runtime) {
  const file = resolveTokenFile(configPath, home, runtime);
  try {
    fs.unlinkSync(file.path);
  } catch (_) {
    // Nothing there is the state Clear asks for.
  }
  return tokenState(configPath, home, runtime);
}

/* --- talking to ADO ------------------------------------------------------ */

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch (_) {
    return "the address given";
  }
}

// The transport codes Node raises when it refuses a certificate because it
// cannot build a trusted chain to the host: a TLS-inspecting proxy's root CA is
// missing from the trust store. Any other code is the generic unreachable case.
const CERTIFICATE_TRUST_CODES = [
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "DEPTH_ZERO_SELF_SIGNED_CERT"
];

// What a fetch that got no answer is reported as. A certificate failure is
// named as such, because an ordinary network sentence sends a reader looking
// at the wrong thing; every other code keeps the generic unreachable sentence.
export function transportMessage(code, url) {
  const origin = originOf(url);
  if (CERTIFICATE_TRUST_CODES.includes(String(code))) {
    return "PACT could not reach Azure DevOps - the certificate for " + origin +
      " is not trusted (" + code + "). Behind a corporate proxy that inspects TLS, name the " +
      "proxy's root CA in NODE_EXTRA_CA_CERTS before PACT starts.";
  }
  return "PACT could not reach Azure DevOps - no answer from " + origin +
    ". Check the organisation address and this machine's connection.";
}

// What ADO's answer held, read once: the status, the body text, the parsed body
// when it is JSON at all, and the content type and location a refused call is
// recognised by.
async function readAnswer(res) {
  let text = "";
  try {
    text = await res.text();
  } catch (_) {
    text = "";
  }
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch (_) {
      body = null;
    }
  }
  const headers = res.headers;
  const header = (name) => (headers && typeof headers.get === "function" ? String(headers.get(name) || "") : "");
  return { status: res.status, text: text, body: body, type: header("content-type"), location: header("location") };
}

// One call against ADO with the token as a Basic credential. The token never
// appears in the URL, and a failure is reported as PACT's own sentence.
//
// A write names its own verb and content type, because the JSON Patch a
// conditional write needs is not JSON and is refused when it is sent as such.
//
// Every call is logged on the way out when there is a log to write to. The
// request id it logs under is an argument of the sender: a sender is made
// inside one request and its calls belong to it, while a module-level id would
// be shared by concurrent requests and mislabel both.
function createSender(fetchImpl, log, requestId) {
  const call = fetchImpl || globalThis.fetch;
  return async function send(method, url, token, body, contentType) {
    const started = performance.now();
    // The body is stringified once, and that same text is both sent and logged,
    // so what a debug line shows is exactly what Azure DevOps was given.
    const payload = body === undefined ? undefined : JSON.stringify(body);
    let res;
    try {
      res = await call(url, {
        method: method,
        headers: {
          accept: "application/json",
          authorization: "Basic " + Buffer.from(":" + token, "utf8").toString("base64"),
          "content-type": contentType || "application/json"
        },
        body: payload,
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
    } catch (err) {
      // No answer is a different story from a refusal, and its code is what
      // tells them apart: ENOTFOUND is the wrong address, ECONNRESET a dropped
      // connection, TimeoutError a silent instance, and a certificate code a
      // trust store missing a corporate proxy's root CA.
      const code = transportCode(err);
      if (log) {
        log.ado({
          id: requestId,
          method: method,
          path: url,
          status: "-",
          ms: performance.now() - started,
          error: code,
          sent: payload
        });
      }
      throw new AdoError(transportMessage(code, url), 502);
    }
    // The answer's text is read once here and handed on in `answer`, so a
    // debugging log cannot consume the stream the parser still needs.
    const answer = await readAnswer(res);
    if (log) {
      log.ado({
        id: requestId,
        method: method,
        path: url,
        status: answer.status,
        ms: performance.now() - started,
        sent: payload,
        received: answer.text
      });
    }
    return answer;
  };
}

// What a transport failure is called. fetch reports a socket error as a
// TypeError whose `cause` carries the code, a timeout as a named DOM error.
function transportCode(err) {
  if (!err) return "error";
  return String(err.code || (err.cause && err.cause.code) || err.name || "error");
}

function createGetter(fetchImpl, log, requestId) {
  const send = createSender(fetchImpl, log, requestId);
  return function get(url, token) {
    return send("GET", url, token);
  };
}

// A status that carried a body PACT can read. Any 2xx, not just 200: an
// intermediary between the client and ADO can answer 203 Non-Authoritative
// Information for a response it rewrote, and that is still the instance
// telling us what it holds.
function carriedBody(status) {
  return status >= 200 && status < 300;
}

// A 2xx is not on its own an answer. A request Azure DevOps did not accept is
// redirected to its sign-in page, which answers 203 with an HTML login form -
// read as the project, that would report a connection over a form.
// So a call is answered only when its status is 2xx and its body is JSON;
// anything else is refused in words a person can act on.
const SIGN_IN_PAGE = /_signin|sign in to your account/i;

function signInRefusal(what) {
  return new AdoError("Azure DevOps did not accept the token: it redirected the request for the " + what +
    " to its sign-in page. The token may be wrong for this organisation, expired or revoked, or missing a " +
    "scope: Work Items (read) and Project and Team (read) both need to be granted.", 502);
}

function answerBody(answer, what) {
  const signIn = SIGN_IN_PAGE.test(answer.location || "") ||
    String(answer.type || "").toLowerCase().includes("text/html") ||
    SIGN_IN_PAGE.test(answer.text || "");
  if (!carriedBody(answer.status)) {
    if (signIn) throw signInRefusal(what);
    throw refusalFor(answer.status, what);
  }
  if (signIn && (!answer.body || typeof answer.body !== "object")) throw signInRefusal(what);
  if (!String(answer.text || "").trim()) {
    throw new AdoError("Azure DevOps answered " + answer.status + " for the " + what + " with no content.", 502);
  }
  if (!answer.body || typeof answer.body !== "object") {
    throw new AdoError("Azure DevOps answered " + answer.status + " for the " + what +
      " with a body that is not JSON.", 502);
  }
  return answer.body;
}

function refusalFor(status, what) {
  if (status === 401) {
    return new AdoError("Azure DevOps rejected the token (401): it may be expired, revoked, " +
      "or not allowed to read work items.", 502);
  }
  if (status === 403) {
    return new AdoError("Azure DevOps refused this token the " + what + " (403). " +
      "The token may lack the Work Items (read) scope.", 502);
  }
  if (status === 404) return new AdoError("Azure DevOps has no " + what + " (404).", 404);
  return new AdoError("Azure DevOps answered " + status + " for the " + what + ".", 502);
}

/*
 * The project and its first team, which is what every later read is addressed
 * by: the backlog levels are a team's, and so are the iterations. Two reads,
 * made by whoever asks for them.
 */
async function readProjectAndTeam(base, project, get, token) {
  const projectResult = await get(base + "/_apis/projects/" + encodeURIComponent(project) +
    "?api-version=" + ADO_API_VERSION, token);
  const record = answerBody(projectResult, "project '" + project + "' at " + base);
  const projectId = typeof record.id === "string" ? record.id : "";
  if (projectId === "") {
    throw new AdoError("Azure DevOps answered about project '" + project + "' without an id.", 502);
  }

  const teamsResult = await get(base + "/_apis/projects/" + encodeURIComponent(projectId) +
    "/teams?api-version=" + ADO_API_VERSION, token);
  const teamsBody = answerBody(teamsResult, "teams of project '" + project + "'");
  const teams = Array.isArray(teamsBody.value) ? teamsBody.value : [];
  const team = teams.filter(function (entry) { return entry && typeof entry.name === "string"; })[0];
  if (!team) throw new AdoError("Project '" + project + "' has no team to read its backlog levels from.", 502);

  return { record: record, projectId: projectId, team: team, status: projectResult.status };
}

/*
 * What one project of one instance reports, which is everything this slice
 * needs to check a mapping: the project itself, its team, the backlog levels
 * with their type ranks, and the type names it knows. Four reads, all caused by
 * the press that asked for them.
 */
export async function readInstance(options) {
  const base = trimOrganizationUrl(options.organizationUrl);
  const project = String(options.project || "").trim();
  const get = createGetter(options.fetchImpl, options.log, options.requestId);

  const instance = await readProjectAndTeam(base, project, get, options.token);
  const record = instance.record;
  const projectId = instance.projectId;
  const team = instance.team;

  const backlogsResult = await get(base + "/" + encodeURIComponent(project) + "/" +
    encodeURIComponent(team.name) + "/_apis/work/backlogs?api-version=" + ADO_API_VERSION, options.token);
  const backlogsBody = answerBody(backlogsResult, "backlog levels of project '" + project + "'");

  const typesResult = await get(base + "/" + encodeURIComponent(project) +
    "/_apis/wit/workitemtypes?api-version=" + ADO_API_VERSION, options.token);
  const typesBody = answerBody(typesResult, "work-item types of project '" + project + "'");

  return {
    project: { name: String(record.name || project), id: projectId },
    team: String(team.name),
    ranks: typeRanks(backlogsBody),
    reported: reportedTypes(typesBody),
    // The status the project read came back with, for the panel's `title`: a
    // 203 is a clue that something sits between this machine and ADO, and no
    // business of a reader who is not debugging one.
    status: instance.status
  };
}

/*
 * Test connection: read the instance and report what came back. The project,
 * the types and their ranks - never the token, and nothing PACT has to guess.
 * The status travels so the panel can put it in the success line's `title`.
 */
export async function testConnection(options) {
  const token = requireToken(options.configPath, options.home, options.runtime);
  const instance = await readInstance({
    organizationUrl: options.organizationUrl,
    project: options.project,
    token: token,
    fetchImpl: options.fetchImpl,
    log: options.log,
    requestId: options.requestId
  });
  return {
    project: instance.project,
    team: instance.team,
    types: instance.ranks,
    reported: instance.reported,
    status: instance.status
  };
}

/*
 * Save the mapping: a plan write through the store, so the validation, the
 * atomic write, the changed-underneath guard and Undo apply as they do to any
 * other plan change. The slots are checked against the instance's own ranks
 * first, and a refused check writes nothing.
 */
export async function saveMapping(options) {
  const refusals = adoRefusals(options.mapping);
  if (refusals.length) throw new AdoError(refusals.join("; "), 400);
  const mapping = normalizeAdo(options.mapping);
  const token = requireToken(options.configPath, options.home, options.runtime);
  const instance = await readInstance({
    organizationUrl: mapping.organizationUrl,
    project: mapping.project,
    token: token,
    fetchImpl: options.fetchImpl,
    log: options.log,
    requestId: options.requestId
  });
  const refusal = mappingRefusal(mapping, instance);
  if (refusal) throw new AdoError(refusal, 400);
  const saved = options.store.setAdo({ ado: mapping });
  return { mapping: saved.ado };
}

// The extra root certificates Node was started with, from NODE_EXTRA_CA_CERTS.
// It is read from the environment at server start and displayed, never stored:
// an empty or whitespace-only value reads as absent.
function extraCertificates(runtime) {
  const env = (runtime && runtime.env) || process.env;
  const value = env && env.NODE_EXTRA_CA_CERTS;
  return typeof value === "string" ? value.trim() : "";
}

// The state the panel reads at boot and after every token action: the plan's
// mapping, whether a token is set and whether extra certificates are loaded,
// in one reply with no credential in it.
export function adoState(store, options) {
  return {
    mapping: store.get().ado || null,
    token: tokenState(options.configPath, options.home, options.runtime),
    extraCertificates: extraCertificates(options.runtime)
  };
}

/*
 * The stack rank of each live linked Project's work item, keyed by Project id
 * so the browser can map each rank back to its Project. A rank is the item's
 * position in the Azure Boards backlog order, with the numeric order field as
 * the fallback for an item outside every backlog. The plan's mapping and the
 * token are resolved here, so a missing one is refused in PACT's own sentence
 * exactly as the other ADO reads are. Nothing is cached: the call is made once
 * per press and the ranks are held by the caller.
 */
export async function projectStackRanks(options) {
  const plan = options.store.get();
  const mapping = plan.ado;
  if (!mapping) {
    throw new AdoError("The plan has no ADO mapping, so there are no stack ranks to read. " +
      "Give the URL and the two lists of types in the settings under Options, then press Save mapping.", 409);
  }
  const token = requireToken(options.configPath, options.home, options.runtime);
  const linked = [];
  (plan.projects || []).forEach(function (project) {
    if (!project || project.archived) return;
    const workItemId = Number(project.link && project.link.workItemId);
    if (!Number.isInteger(workItemId) || workItemId <= 0) return;
    linked.push({ projectId: project.id, workItemId: workItemId });
  });
  const ranks = await readStackRanks({
    organizationUrl: mapping.organizationUrl,
    project: mapping.project,
    workItemIds: linked.map(function (entry) { return entry.workItemId; }),
    token: token,
    fetchImpl: options.fetchImpl,
    log: options.log,
    requestId: options.requestId
  });
  const byProject = {};
  linked.forEach(function (entry) {
    if (ranks.has(entry.workItemId)) byProject[entry.projectId] = ranks.get(entry.workItemId);
  });
  return { ranks: byProject };
}

/* --- importing one work item ---------------------------------------------- */

/*
 * How far up a hierarchy an import will walk looking for the project level. ADO
 * hierarchies are four or five levels deep in every template; the limit is only
 * there so a malformed parent chain cannot loop, and a chain that hits it is
 * refused as one that reaches no project level.
 */
const PARENT_LIMIT = 20;

// A Person created by an import is full time until somebody says otherwise:
// ADO knows nothing about availability, and guessing a reduced one would hide
// capacity the plan actually has.
const IMPORTED_AVAILABILITY = 100;

// An imported Assignment takes the whole of that Person for those dates. ADO has
// no notion of "40% of Anna", and neither the plan's step nor anything else in
// the work item suggests a slice, so a smaller number would be a guess dressed
// as a plan. The person narrows it in the panel when the work is not full time,
// and over-allocation is drawn rather than hidden, so an import that commits
// somebody past their Availability says so on the grid instead of understating
// the work.
//
// Exported because the feature reference states the share it starts at, and a
// sentence quoting a constant cannot go stale behind it.
export const IMPORTED_SHARE = 100;

/* --- reading work items -------------------------------------------------- */

/*
 * One work item in the shape every caller reads it by - the id, the revision,
 * the fields and the relations - whichever call answered it: a read of one item
 * and a read of a list put the same four facts on each item.
 */
function itemFromAnswer(body, askedId) {
  const fields = body && typeof body.fields === "object" && body.fields ? body.fields : {};
  return {
    id: Number(body && body.id) || askedId,
    // A narrowed read answers the revision in `fields` and not beside them, so
    // the field is where a missing `rev` is looked for.
    rev: Number(body && body.rev) || Number(fields[ADO_FIELDS.rev]) || 0,
    fields: fields,
    relations: Array.isArray(body && body.relations) ? body.relations : []
  };
}

// How many ids one call may ask for: a longer list is refused outright - "You
// requested 205 work items which exceeds the limit of 200" - so a run of ids
// larger than this is read in pieces rather than in one call or in none.
const WORK_ITEM_BATCH_LIMIT = 200;

/*
 * The items one call answers for, by id, addressed inside the mapped project so
 * a token scoped to one project cannot be pointed at another by a pasted id.
 *
 * Two things this call does differently from the read of one item, probed on the
 * lab instance and pinned here because both decide the design:
 *
 * - `$expand=relations` and a field selection cannot be asked for together.
 *   `fields` beside `$expand` is refused - 400, "The expand parameter can not be
 *   used with the fields parameter" - and `$fields` beside it is silently
 *   ignored, answering the whole field set. A batch therefore answers the full
 *   fields, which is the narrowed read's superset, and the comparison reads the
 *   same names out of them. `System.Parent` comes with them and agrees with the
 *   hierarchy-reverse relation, so neither walk can end somewhere different.
 * - One id that does not exist fails the whole call with a 404 - "TF401232:
 *   Work item 999999 does not exist, or you do not have permissions to read it"
 *   - naming one id and holding no item at all. `errorPolicy=omit` turns that
 *   into a 200 whose `value` simply leaves the id out, so the items that do
 *   exist still arrive in the same call. The reader below asks for `omit` and
 *   reads whatever did not come back on its own, which is how a gone item keeps
 *   the 404 the `Unlink` flag is drawn from.
 */
async function readWorkItemBatch(base, project, ids, get, token) {
  const what = "work items " + ids.join(", ") + " in project '" + project + "'";
  const url = base + "/" + encodeURIComponent(project) + "/_apis/wit/workitems?ids=" + ids.join(",") +
    "&errorPolicy=omit&$expand=relations&api-version=" + ADO_API_VERSION;
  const body = answerBody(await get(url, token), what);
  const found = new Map();
  const value = Array.isArray(body && body.value) ? body.value : [];
  value.forEach(function (raw) {
    const id = Number(raw && raw.id);
    if (Number.isInteger(id) && id > 0) found.set(id, itemFromAnswer(raw, id));
  });
  return found;
}

/*
 * The stack rank of each work item in one batch call, used for the items the
 * backlog order does not hold. This is its own reader rather than
 * `readWorkItemBatch`: a field selection and `$expand=relations` cannot be
 * asked for together, and the stack rank reads only the order fields. Agile,
 * CMMI and Basic store backlog order in StackRank, while Scrum and the
 * processes inherited from it store it in BacklogPriority, so both fields are
 * asked for in the same call; the numeric StackRank wins when present, else
 * the numeric BacklogPriority. `errorPolicy=omit` leaves a gone item out of
 * `value` instead of failing the whole call, so an id the answer omits is
 * simply absent from the map.
 */
async function readStackRankBatch(base, project, ids, get, token) {
  const what = "work items " + ids.join(", ") + " in project '" + project + "'";
  const url = base + "/" + encodeURIComponent(project) + "/_apis/wit/workitems?ids=" + ids.join(",") +
    "&fields=" + encodeURIComponent(ADO_FIELDS.stackRank + "," + ADO_FIELDS.backlogPriority) +
    "&errorPolicy=omit&api-version=" + ADO_API_VERSION;
  const body = answerBody(await get(url, token), what);
  const ranks = new Map();
  const numeric = function (value) {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  };
  const value = Array.isArray(body && body.value) ? body.value : [];
  value.forEach(function (raw) {
    const id = Number(raw && raw.id);
    if (!Number.isInteger(id) || id <= 0) return;
    const fields = raw && raw.fields ? raw.fields : {};
    const stackRank = numeric(fields[ADO_FIELDS.stackRank]);
    const rank = stackRank !== null ? stackRank : numeric(fields[ADO_FIELDS.backlogPriority]);
    if (rank !== null) ranks.set(id, rank);
  });
  return ranks;
}

/*
 * The order Azure Boards shows a project's backlog in, as a list of work-item
 * ids: each backlog level in portfolio hierarchy order - highest first, which is
 * the levels sorted by their own rank descending - and within a level the order
 * the board API returns the items in. ADO leaves StackRank and BacklogPriority
 * empty on an item until it is moved on a backlog, so this is the only order an
 * untouched item has. A level with no usable id or rank contributes nothing,
 * and an item listed on two levels keeps its first place.
 */
async function readBacklogOrder(base, project, get, token) {
  const instance = await readProjectAndTeam(base, project, get, token);
  const teamPath = base + "/" + encodeURIComponent(project) + "/" + encodeURIComponent(instance.team.name);
  const backlogsBody = answerBody(
    await get(teamPath + "/_apis/work/backlogs?api-version=" + ADO_API_VERSION, token),
    "backlog levels of project '" + project + "'"
  );
  const levels = (Array.isArray(backlogsBody && backlogsBody.value) ? backlogsBody.value : [])
    .map(function (level) {
      const rank = Number(level && level.rank);
      const id = level && level.id !== undefined && level.id !== null ? String(level.id).trim() : "";
      const name = level && typeof level.name === "string" ? level.name.trim() : "";
      return { id: id, name: name, rank: rank };
    })
    .filter(function (level) { return level.id !== "" && Number.isFinite(level.rank); })
    .sort(function (a, b) { return b.rank - a.rank; });
  const order = [];
  const seen = new Set();
  for (const level of levels) {
    const body = answerBody(
      await get(teamPath + "/_apis/work/backlogs/" + encodeURIComponent(level.id) +
        "/workItems?api-version=" + ADO_API_VERSION, token),
      "work items of backlog " + (level.name || level.id) + " in project '" + project + "'"
    );
    const items = Array.isArray(body && body.workItems) ? body.workItems : [];
    items.forEach(function (entry) {
      const id = Number(entry && entry.target && entry.target.id);
      if (!Number.isInteger(id) || id <= 0 || seen.has(id)) return;
      seen.add(id);
      order.push(id);
    });
  }
  return order;
}

/*
 * The stack rank per work item id. A linked item's rank is its position in the
 * project's Azure Boards backlog order, counting every item on the boards and
 * starting at 1, so a lower rank comes first; an item the backlog order does
 * not hold falls back to its numeric StackRank or BacklogPriority field, read
 * in batches of no more than the endpoint's limit, and an item with neither is
 * unranked and left out. The mapping supplies the address and project and the
 * token is the caller's, exactly as the other reads take them; a list with no
 * ids makes no call at all.
 */
export async function readStackRanks(options) {
  const wanted = [];
  (options.workItemIds || []).forEach(function (asked) {
    const id = Number(asked);
    if (Number.isInteger(id) && id > 0 && !wanted.includes(id)) wanted.push(id);
  });
  if (wanted.length === 0) return new Map();
  const base = trimOrganizationUrl(options.organizationUrl);
  const project = String(options.project || "").trim();
  const get = createGetter(options.fetchImpl, options.log, options.requestId);
  const order = await readBacklogOrder(base, project, get, options.token);
  const position = new Map();
  order.forEach(function (id, index) { position.set(id, index + 1); });
  const ranks = new Map();
  const missing = [];
  wanted.forEach(function (id) {
    if (position.has(id)) ranks.set(id, position.get(id));
    else missing.push(id);
  });
  for (let at = 0; at < missing.length; at += WORK_ITEM_BATCH_LIMIT) {
    const chunk = missing.slice(at, at + WORK_ITEM_BATCH_LIMIT);
    const found = await readStackRankBatch(base, project, chunk, get, options.token);
    found.forEach(function (rank, id) { ranks.set(id, rank); });
  }
  return ranks;
}

/*
 * The work items one request reads, each asked for once.
 *
 * A sync asks about its linked records and then about their ancestors, so an
 * item that is both would arrive twice - the duplicate the owner's log showed -
 * unless the run remembered what it already holds. The memory is made with the
 * request and thrown away with it: a reader kept between presses would answer a
 * later press from an earlier reading, and reading again is what makes a press's
 * numbers trustworthy.
 *
 * `read` takes a list of ids and makes one call for the ones it does not hold,
 * in pieces no larger than the endpoint accepts; an id the batch did not answer
 * for is read on its own, so a missing item is still the 404 a gone record is
 * flagged by, and a batch that could not be answered at all falls back to the
 * reads this replaced. What came back for an id is `answered`; `require` is the
 * item, or the failure that stopped it - a record's problem, never the run's.
 */
function createItemReader(options) {
  const project = options.project;
  const held = new Map();
  const ask = async function (id) {
    const what = "work item " + id + " in project '" + project + "'";
    const url = options.base + "/" + encodeURIComponent(project) + "/_apis/wit/workitems/" + id +
      "?$expand=relations&api-version=" + ADO_API_VERSION;
    try {
      held.set(id, { item: itemFromAnswer(answerBody(await options.get(url, options.token), what), id) });
    } catch (err) {
      held.set(id, { error: err });
    }
  };
  return {
    read: async function (ids) {
      const wanted = [];
      (ids || []).forEach(function (asked) {
        const id = Number(asked);
        if (Number.isInteger(id) && id > 0 && !held.has(id) && !wanted.includes(id)) wanted.push(id);
      });
      // One id is one read of one item: a list of one buys no call and brings
      // the list's own rules about a miss to a call that has none.
      if (wanted.length === 1) {
        await ask(wanted[0]);
        return;
      }
      for (let at = 0; at < wanted.length; at += WORK_ITEM_BATCH_LIMIT) {
        const chunk = wanted.slice(at, at + WORK_ITEM_BATCH_LIMIT);
        if (chunk.length === 1) {
          await ask(chunk[0]);
          continue;
        }
        try {
          const found = await readWorkItemBatch(options.base, project, chunk, options.get, options.token);
          found.forEach(function (item, id) { held.set(id, { item: item }); });
        } catch (_) {
          // A list ADO will not answer for is no answer at all, so every id in
          // it is read on its own - which is what this call replaced.
        }
        for (const id of chunk) {
          if (!held.has(id)) await ask(id);
        }
      }
    },
    answered: function (id) {
      return held.get(Number(id)) || null;
    },
    require: function (id) {
      const answer = held.get(Number(id));
      if (answer && answer.item) return answer.item;
      if (answer && answer.error) throw answer.error;
      throw new AdoError("Azure DevOps did not answer for work item " + id + " in project '" + project + "'.", 502);
    }
  };
}

/*
 * The ancestors above each of `roots`, nearest first, one depth at a time. One
 * rule for both walks that need it - an import placing a block by its parents,
 * and a sync asking whether the item has been re-parented since - so the two
 * cannot disagree about where the chain ends: `parentIdOf`, a limit against a
 * malformed chain, and a seen-set against a cycle.
 *
 * The walk goes level by level so that the levels batch: every parent at one
 * depth is asked for in one call, and a parent the request already holds -
 * another root, or an ancestor walked for another root - costs no call at all.
 * A chain is linear, so one root reaches the same number of calls it always
 * did; the saving is between chains.
 *
 * What comes back for a root is its chain and, when a parent could not be read,
 * that failure: a chain cut short by a refusal is not a chain that ends here,
 * and the callers answer the two differently.
 */
async function parentChainsOf(roots, reader) {
  const chains = new Map();
  let walking = [];
  (roots || []).forEach(function (item) {
    const id = Number(item && item.id) || 0;
    const seen = new Set([id]);
    const parentId = parentIdOf(item);
    if (parentId > 0 && !seen.has(parentId)) {
      seen.add(parentId);
      walking.push({ id: id, chain: [], seen: seen, parentId: parentId });
    } else {
      chains.set(id, { chain: [], broken: null });
    }
  });
  while (walking.length > 0) {
    await reader.read(walking.map(function (state) { return state.parentId; }));
    const next = [];
    walking.forEach(function (state) {
      const answer = reader.answered(state.parentId);
      if (!answer || !answer.item) {
        const failure = (answer && answer.error) ||
          new AdoError("Azure DevOps did not answer for work item " + state.parentId + ".", 502);
        chains.set(state.id, { chain: state.chain, broken: failure });
        return;
      }
      const parent = answer.item;
      state.chain.push({
        id: parent.id,
        type: String(parent.fields[ADO_FIELDS.type] || "").trim(),
        title: String(parent.fields[ADO_FIELDS.title] || "").trim()
      });
      const parentId = parentIdOf(parent);
      if (parentId > 0 && state.chain.length < PARENT_LIMIT && !state.seen.has(parentId)) {
        state.seen.add(parentId);
        state.parentId = parentId;
        next.push(state);
        return;
      }
      chains.set(state.id, { chain: state.chain, broken: null });
    });
    walking = next;
  }
  return chains;
}

/*
 * The start date of the iteration a path names, or empty. Best effort on
 * purpose: a project with no team, iterations switched off, or a token without
 * Project and Team (read) must not refuse an import whose work item was read
 * perfectly well - the block then takes the assumed month and the panel's line
 * says the sprint could not be matched.
 */
async function readIterationStart(base, project, path, get, token) {
  try {
    const instance = await readProjectAndTeam(base, project, get, token);
    const url = base + "/" + encodeURIComponent(project) + "/" + encodeURIComponent(instance.team.name) +
      "/_apis/work/teamsettings/iterations?api-version=" + ADO_API_VERSION;
    const body = answerBody(await get(url, token), "iterations of project '" + project + "'");
    return iterationStartFor(Array.isArray(body.value) ? body.value : [], path);
  } catch (_) {
    return "";
  }
}

/*
 * What ADO holds for one item, as a preview reports it: the fields an import
 * reads, in the names it reads them by, so a caller planning a batch does not
 * have to infer an item's type or owner from what the import made of it.
 */
function workItemView(item, id) {
  const fields = (item && item.fields) || {};
  const type = String(fields[ADO_FIELDS.type] || "").trim();
  const scheduling = schedulingFields(type);
  const assignee = assignedIdentity(fields);
  return {
    id: Number(id),
    rev: Number(item && item.rev) || 0,
    type: type,
    title: String(fields[ADO_FIELDS.title] || "").trim(),
    assignedTo: assignee.kind === "person" ? { name: assignee.name, email: assignee.email } : null,
    start: datePart(fields[scheduling.start]) || null,
    end: scheduling.end === "" ? null : datePart(fields[scheduling.end]) || null,
    iterationPath: String(fields[ADO_FIELDS.iterationPath] || "").trim() || null
  };
}

/*
 * The store an import writes through, or the same store rehearsed: a preview
 * runs every rule and every refusal the write does and writes nothing, so what
 * a caller plans against is what the press will do. The three writes an import
 * can make are the whole of it; the mapping, the item, the parents and the
 * dates are read exactly as before.
 */
function previewStore(store) {
  return {
    importAssignment: function (input) { return store.previewImportAssignment(input); },
    importProject: function (input) { return store.previewImportProject(input); },
    linkProject: function (input) { return store.previewLinkProject(input); }
  };
}

/*
 * A preview's reply, or the reply an applied import gets. `preview` is the whole
 * of the difference: it adds the marker, what ADO holds for the item and the
 * record the plan already carries that link on, and names the record the store
 * rehearsed - which carries no id, because the id is minted at the write. So a
 * preview and its press describe one import, and neither can drift from the
 * other's rules.
 */
function withPreview(reply, options) {
  if (options.preview !== true) return reply;
  return Object.assign({
    preview: true,
    item: workItemView(options.item, options.id),
    linked: linkedRecords(options.plan).get(Number(options.id)) || null
  }, reply);
}

function describeAssignment(assignment, person, project) {
  const name = assignment.name ? "\"" + assignment.name + "\"" : "an unnamed Assignment";
  return name + " (" + (person ? person.name : "an unknown Person") + " on " +
    (project ? project.name : "an unknown Project") + ")";
}

/*
 * The records the plan already carries a link on, by work-item id, each with the
 * place it holds - a Project or an Assignment - because the warning has to know
 * which: a Project's row in the report is the sum of its assignments, so it
 * carries no figures of its own to count twice. An archived record has been put
 * away and so plans nothing. `place` is the word the warning uses for what the
 * item became, and `title` is that record's name on the plan.
 */
function linkedRecords(plan) {
  const found = new Map();
  const add = function (record, place) {
    const link = record && record.link;
    if (!link || !Number.isInteger(link.workItemId)) return;
    const existing = found.get(link.workItemId);
    // An Assignment wins an id that both places carry: the Assignment is the
    // overlap, and the Project would hide it.
    if (existing && existing.place === "Assignment") return;
    found.set(link.workItemId, {
      id: link.workItemId,
      type: String(link.workItemType || "").trim(),
      place: place,
      title: String(record.name || "").trim()
    });
  };
  (plan.projects || []).forEach(function (project) {
    if (project && !project.archived) add(project, "Project");
  });
  (plan.assignments || []).forEach(function (assignment) {
    if (assignment && !assignment.archived) add(assignment, "Assignment");
  });
  return found;
}

// How many rows a descendant query takes back. `$top` truncates a tree query
// silently - the answer carries no continuation token - so a subtree larger than
// this is read in part, and the intersection below is made over the part that
// came back. The ceiling is high enough for a real hierarchy (the walk this
// replaced stopped at twenty-five reads) and the cost of reaching it is a
// missing warning, never a failed import.
const DESCENDANT_QUERY_LIMIT = 1000;

/*
 * The ids of the work items below one item, in one WIQL query. `MODE(Recursive)`
 * on a link query walks the hierarchy ADO already holds, so the whole subtree
 * arrives as a set of ids rather than as one read per child. The answer lists the
 * item itself first, as the sole row with no link; that row is not a descendant.
 */
function descendantIdsOf(body) {
  const rows = Array.isArray(body && body.workItemRelations) ? body.workItemRelations : [];
  const ids = [];
  rows.forEach(function (row) {
    if (!row || !row.rel || !row.target) return;
    const id = Number(row.target.id);
    if (Number.isInteger(id) && id > 0) ids.push(id);
  });
  return ids;
}

async function readDescendantIds(base, project, id, send, token) {
  const wiql = "SELECT [System.Id] FROM WorkItemLinks" +
    " WHERE Source.[System.Id] = " + id +
    " AND [System.Links.LinkType] = 'System.LinkTypes.Hierarchy-Forward'" +
    " AND Target.[System.Id] > 0" +
    " MODE(Recursive)";
  const url = base + "/" + encodeURIComponent(project) + "/_apis/wit/wiql?api-version=" + ADO_API_VERSION +
    "&$top=" + DESCENDANT_QUERY_LIMIT;
  const body = answerBody(await send("POST", url, token, { query: wiql }), "descendants of work item " + id);
  return descendantIdsOf(body);
}

/*
 * The first linked Assignment below the item, or null.
 *
 * This was a breadth-first walk that read each child only to reach its own, up to
 * twenty-five reads: importing one Epic in the owner's log cost thirteen round
 * trips to answer what a link query answers in one. The question is whether any
 * descendant is already linked on the plan, and the plan's own links are the
 * other half of it - so the subtree comes back as ids and is intersected with
 * them, and nothing below the item is read at all. The linked record already
 * carries the type and title the warning names, so naming the winner costs no
 * read either. A descendant linked as a Project is stepped over rather than
 * answered with, since only an Assignment holds figures of its own.
 *
 * Best effort throughout: a query that fails answers with nothing and lets the
 * import through, exactly as a walk that hit its limit did - the warning exists
 * so a person can see the overlap, never so an import can be refused for want of
 * an answer.
 */
async function linkedDescendant(linked, readDescendants) {
  let ids;
  try {
    ids = await readDescendants();
  } catch (_) {
    return null;
  }
  const below = ids
    .map(function (id) { return linked.get(id); })
    .filter(function (found) { return found && found.place === "Assignment"; });
  return below[0] || null;
}

/*
 * The nesting warning this import would get, or null. An ancestor of the item -
 * the chain the import walks anyway - and any descendant of it are both asked
 * about, because the same work can be planned at either end: an Epic imported
 * above a Feature already on the plan, and a Feature imported above a User Story
 * already on it, are the same overlap seen from two sides. Only an Assignment at
 * either end is an overlap; a Project is the container the work sits in, so it
 * is context and warns about nothing.
 */
async function nestingWarning(options) {
  const linked = linkedRecords(options.plan);
  if (linked.size === 0) return null;
  const ancestor = options.chain
    .map(function (entry) { return linked.get(entry.id); })
    .filter(function (found) { return found && found.place === "Assignment"; })[0];
  if (ancestor) return nestingOffer({ workItemId: options.id, workItemType: options.workItemType, relation: "ancestor", relative: ancestor });
  const descendant = await linkedDescendant(linked, options.readDescendants);
  if (descendant) return nestingOffer({ workItemId: options.id, workItemType: options.workItemType, relation: "descendant", relative: descendant });
  return null;
}

/*
 * A project-level import: the item's own type is the mapping's project level,
 * so the item becomes the Project - the title verbatim as its name, the
 * least-used colour as any new Project takes, no notes - and its `AssignedTo`
 * is never read, because a Project needs no owner.
 *
 * A live Project already carrying that title is not duplicated behind the
 * panel's back: the refusal carries the offer to use it or to import a copy,
 * and nothing is written until one of those is pressed. Using it stores the
 * link on it and creates nothing; a copy takes the app's own `X (copy)` name,
 * numbered while a live Project holds that name. Each outcome is one commit, so
 * the Project and its link land together or not at all.
 */
function importProjectItem(options) {
  const plan = options.plan;
  const title = options.title;
  // A Project has no dates, so its baseline holds the revision and the agreed
  // title and leaves the dates empty: whether a block's dates are assumed is
  // the Assignment's business, and a Project's link never had any.
  const link = normalizeLink({
    workItemId: options.id,
    rev: options.item.rev,
    workItemType: options.workItemType,
    datesAssumed: false,
    values: { title: title, project: title, start: null, end: null, iterationPath: null }
  }, "project");
  const liveNames = plan.projects.filter(function (project) {
    return project && !project.archived;
  }).map(function (project) {
    return String(project.name || "");
  });
  const existing = projectForTitle(plan.projects, title);

  if (existing && !options.useExisting && !options.copyProject) {
    const offer = existingProjectOffer(existing, copyName(title, liveNames));
    const refusal = new AdoError(offer.message, 409);
    // The panel draws the two presses from this field, never by parsing the
    // sentence back out of it.
    refusal.offer = offer;
    // An existing Project that already carries this very work item's link is not
    // a clash with a namesake: it is the item already on the plan, and the offer
    // is the way to store the link again. The fact travels with the refusal so a
    // caller planning a batch can tell the two apart without reading English.
    const linked = linkedRecords(plan).get(Number(options.id));
    if (linked) refusal.linked = linked;
    throw refusal;
  }

  const facts = { workItemId: options.id, workItemType: options.workItemType };
  if (existing && options.useExisting) {
    const project = options.store.linkProject({ projectId: existing.id, link: link });
    facts.created = false;
    facts.projectName = project.name;
    return { kind: "project", project: project, facts: facts };
  }

  const name = existing ? copyName(title, liveNames) : title;
  const project = options.store.importProject({
    project: { name: name, notes: "", tags: [] },
    link: link
  });
  facts.created = true;
  facts.projectName = project.name;
  return { kind: "project", project: project, facts: facts };
}

/*
 * Import one work item. What it becomes is decided by the item's own level
 * before anything else: a project-level item becomes a Project carrying its
 * link (or takes the offer to use one already on the plan); an assignment-level
 * item - and a level between that and the project's - resolves its Person, its
 * Project and its dates and is written as an Assignment; a tag-level or
 * below-the-assignment-level item is refused for what its level is for.
 *
 * Every refusal happens before the commit, so nothing is half-imported by
 * construction: the only writes are the store's own - importAssignment,
 * importProject and linkProject - each of which validates, writes atomically
 * and records one undo step, or throws and writes nothing at all. The order of
 * the refusals is the order a reader would want them in: what was pasted, right
 * for an Assignment whether it is already on the plan, whether PACT may talk to
 * ADO, then what the item turned out to be.
 */
export async function importWorkItem(options) {
  const plan = options.store.get();
  // A preview runs every rule below and writes nothing: the store it uses
  // rehearses each of the three writes instead of making one, so an item this
  // answer calls importable is one the press will place, and an item it refuses
  // is refused by the same sentence.
  const preview = options.preview === true;
  const store = preview ? previewStore(options.store) : options.store;
  const mapping = plan.ado;
  if (!mapping) {
    throw new AdoError("The plan has no ADO mapping, so there is nothing to import into. " +
      "Give the URL and the two lists of types in the settings under Options, then press Save mapping.", 409);
  }

  const reading = readWorkItemId(options.id);
  if (reading.refusal) throw new AdoError(reading.refusal, 400);
  const id = reading.id;

  // One work item may be several Assignments by design, so a duplicate is not
  // refused on principle - but a second press of the same paste almost always
  // is a mistake, and a duplicate that says which one it duplicates is cheap.
  const already = plan.assignments.filter(function (assignment) {
    return assignment && !assignment.archived && assignment.link && assignment.link.workItemId === id;
  })[0];
  if (already) {
    const person = plan.people.filter(function (candidate) { return candidate.id === already.personId; })[0];
    const project = plan.projects.filter(function (candidate) { return candidate.id === already.projectId; })[0];
    throw new AdoError("Work item " + id + " is already on the plan as " +
      describeAssignment(already, person, project) +
      ". Archive that Assignment first if this really is a second block of the same work.", 409);
  }

  const token = requireToken(options.configPath, options.home, options.runtime);
  const base = trimOrganizationUrl(mapping.organizationUrl);
  const projectName = String(mapping.project || "").trim();
  // The sender is made once for the request and both verbs come through it: the
  // item reads are GETs, and the one descendant query is the branch's POST.
  const send = createSender(options.fetchImpl, options.log, options.requestId);
  const get = function (url, token) { return send("GET", url, token); };
  // The reader is made once for this import and every item it reads goes
  // through it: the item itself and then its parents, one call per depth and
  // nothing asked for twice.
  const reader = createItemReader({ base: base, project: projectName, get: get, token: token });
  const readDescendants = function () {
    return readDescendantIds(base, projectName, id, send, token);
  };

  await reader.read([id]);
  const item = reader.require(id);
  const fields = item.fields;

  const title = String(fields[ADO_FIELDS.title] || "").trim();
  if (title === "") {
    throw new AdoError("Work item " + id + " has no title, and its title is what the Assignment's Name would be.", 409);
  }

  // The item's own type decides what it becomes, before any person or ancestor
  // is considered: a type in the mapping's project levels becomes a Project and
  // never reads who it is assigned to, a type in its assignment levels becomes
  // an Assignment, and a type in neither is refused, naming both lists.
  const workItemType = String(fields[ADO_FIELDS.type] || "").trim();
  const level = importLevel(mapping, workItemType);
  if (level === "neither") {
    throw new AdoError(importLevelRefusal({
      workItemId: id,
      title: title,
      workItemType: workItemType,
      mapping: mapping
    }), 409);
  }

  // The parents, walked upward for both paths. An Assignment's Project is the
  // nearest ancestor whose type is in the mapping's project levels and whose
  // title is a live Project on the plan - never the item itself, because a
  // record cannot be its own container, and never a level the plan is behind on,
  // because the Project above it still holds the work - and an import at the
  // project level walks them only to see what it would nest inside.
  // A parent the instance will not answer for refuses the import rather than
  // placing the block on a chain this run could not see.
  const walked = (await parentChainsOf([item], reader)).get(Number(item.id)) || { chain: [], broken: null };
  if (walked.broken) throw walked.broken;
  const chain = walked.chain;

  // Nesting is a warning with a press behind it, not a refusal: with two lists a
  // plan may legitimately hold an item and something inside it, and what has to
  // be said is that the two records' figures overlap. `confirmNesting` is that
  // press, and nothing is written before it.
  if (options.confirmNesting !== true) {
    const nesting = await nestingWarning({
      plan: plan,
      item: item,
      chain: chain,
      id: id,
      workItemType: workItemType,
      readDescendants: readDescendants
    });
    if (nesting) {
      const refusal = new AdoError(nesting.message, 409);
      // The panel draws the press from this field, never by parsing the
      // sentence back out of it.
      refusal.offer = nesting;
      throw refusal;
    }
  }

  if (level === "project") {
    return withPreview(importProjectItem({
      plan: plan,
      store: store,
      item: item,
      id: id,
      title: title,
      workItemType: workItemType,
      useExisting: options.useExisting === true,
      copyProject: options.copyProject === true
    }), { preview: preview, item: item, id: id, plan: plan });
  }

  const assignee = assignedIdentity(fields);
  if (assignee.kind === "unassigned") {
    throw new AdoError("Work item " + id + " (\"" + title + "\") is not assigned to anybody. " +
      "An import puts work on a Person's row, so give it an owner in ADO and import it again.", 409);
  }
  if (assignee.kind === "group") {
    throw new AdoError("Work item " + id + " (\"" + title + "\") is assigned to '" + assignee.name +
      "', a group or an identity with no email, so PACT cannot match it to a Person. " +
      "Assign it to a person in ADO and import it again.", 409);
  }

  const matchedPerson = personForEmail(plan.people, assignee.email);
  if (!matchedPerson && !options.createPerson) {
    const offer = unmatchedAssigneeOffer(assignee);
    const refusal = new AdoError(offer.message, 409);
    // The panel draws this as its own press, so the offer travels with the
    // refusal rather than being read back out of its wording.
    refusal.offer = offer;
    throw refusal;
  }

  // One walk decides the Project, and it is the same walk a sync's re-parenting
  // offer makes: the nearest project level above the item that the plan has, so
  // an Epic the plan does not have yet is stepped over rather than blocking the
  // Initiative's Project behind it. `skipped` names those levels, so the line
  // after the import can say which one is missing.
  const ancestor = projectFromChain(chain, mapping.projectLevels, plan.projects);
  if (ancestor.refusal) throw new AdoError(ancestor.refusal, 409);
  const project = ancestor.project;

  // Dates: ADO's own when the item's type carries both, the iteration's sprint
  // next, the assumed month last.
  const scheduling = schedulingFields(fields[ADO_FIELDS.type]);
  const adoStart = datePart(fields[scheduling.start]);
  const adoEnd = scheduling.end === "" ? "" : datePart(fields[scheduling.end]);
  const iterationPath = String(fields[ADO_FIELDS.iterationPath] || "").trim();
  let iterationStart = "";
  if (iterationPath !== "" && !(adoStart !== "" && adoEnd !== "")) {
    iterationStart = await readIterationStart(base, projectName, iterationPath, get, token);
  }
  const placement = importPlacement({
    period: plan.range,
    today: todayISO(),
    adoStart: adoStart,
    adoEnd: adoEnd,
    iterationStart: iterationStart,
    sprints: sprintsFor(plan.cadence, plan.sprints, plan.range)
  });

  const link = normalizeLink({
    workItemId: id,
    rev: item.rev,
    workItemType: workItemType,
    datesAssumed: placement.datesAssumed,
    values: {
      title: title,
      personEmail: assignee.email,
      project: ancestor.title,
      start: adoStart === "" ? null : adoStart,
      end: adoEnd === "" ? null : adoEnd,
      iterationPath: iterationPath === "" ? null : iterationPath
    }
  });

  const assignment = {
    projectId: project.id,
    start: placement.start,
    end: placement.end,
    // The Share is PACT's own number and ADO has no equivalent, so an import
    // takes all of the person until one is set here.
    share: IMPORTED_SHARE,
    name: title,
    tags: [],
    note: "",
    link: link
  };
  if (matchedPerson) assignment.personId = matchedPerson.id;

  const saved = store.importAssignment({
    person: matchedPerson ? null : { name: assignee.name, email: assignee.email, availability: IMPORTED_AVAILABILITY },
    assignment: assignment
  });

  return withPreview({
    kind: "assignment",
    assignment: saved.assignment,
    person: saved.person,
    facts: {
      workItemId: id,
      workItemType: workItemType,
      assignmentName: title,
      person: {
        name: saved.person ? saved.person.name : matchedPerson.name,
        email: assignee.email,
        created: !!saved.person
      },
      projectName: project.name,
      start: placement.start,
      end: placement.end,
      datesAssumed: placement.datesAssumed,
      source: placement.source,
      iterationStart: iterationStart,
      sprint: placement.sprint,
      // The project levels the walk stepped over, nearest first, as data rather
      // than as prose in the line: a caller that plans a batch reads which level
      // the plan is behind on without parsing English. Empty when the import
      // skipped nothing, and an empty list says nothing in any line.
      skipped: ancestor.skipped
    }
  }, { preview: preview, item: item, id: id, plan: plan });
}

/* --- writing one Assignment back ------------------------------------------ */

// How deep the iteration tree is read: ADO hierarchies are a handful of levels
// and a sprint sits under the project's Iterations root, so five reaches it with
// room for a team that nests its own.
const ITERATION_DEPTH = 5;

// The comments API is a preview resource and says so: the released api-version
// answers 400 asking for the preview flag, so the flag is part of the address.
const COMMENT_API_VERSION = "7.1-preview.4";

/*
 * The refusal a write of one kind or another earns, each naming its own cause.
 * 412 is the conditional write doing its job: the item is no longer at the
 * revision PACT holds, so somebody else changed it and PACT reports that rather
 * than retrying over their change with the new revision.
 */
function writeRefusal(answer, workItemId) {
  const id = workItemId;
  if (answer.status === 412) {
    return new AdoError("Work item " + id + " changed in Azure DevOps since PACT read it (it answered 412), " +
      "so nothing was written: its iteration and its comment are exactly as they were. PACT will not " +
      "write over somebody else's change with the revision it holds.", 409);
  }
  if (answer.status === 401) {
    return new AdoError("Azure DevOps rejected the token (401) when PACT tried to write work item " + id +
      ": it may be expired or revoked.", 502);
  }
  if (answer.status === 403) {
    return new AdoError("Azure DevOps refused this token the write to work item " + id + " (403). " +
      "The token needs the Work Items (write) scope; add it to the personal access token and write " +
      "back again.", 502);
  }
  if (answer.status === 404) {
    return new AdoError("Azure DevOps has no work item " + id + " (404), so there is nothing to write " +
      "back to. It may have been deleted.", 404);
  }
  return new AdoError("Azure DevOps answered " + answer.status + " for the write to work item " + id + ".", 502);
}

// The project's iterations, as the windows a date can be placed in. A project
// with iterations switched off answers without a tree, which reads as no
// windows - the refusal for a day no sprint covers, rather than a crash.
async function readIterationWindows(base, project, send, token) {
  const url = base + "/" + encodeURIComponent(project) + "/_apis/wit/classificationnodes/iterations" +
    "?$depth=" + ITERATION_DEPTH + "&api-version=" + ADO_API_VERSION;
  const body = answerBody(await send("GET", url, token), "iterations of project '" + project + "'");
  return iterationWindows(body);
}

/*
 * The conditional write, as one JSON Patch: the `test` op is the condition. The
 * `If-Match` header this API documents is silently ignored, so the revision is
 * checked by the patch itself - the item moves or the whole patch does.
 */
function writeIterationPatch(rev, iterationPath) {
  return [
    { op: "test", path: "/rev", value: rev },
    { op: "add", path: "/fields/" + ADO_FIELDS.iterationPath, value: iterationPath }
  ];
}

// The revision the item is at now, or 0 when ADO will not answer. Best effort on
// purpose: both writes have landed by the time this is asked, so a failure here
// must not fail the write back - the caller keeps the revision the patch gave.
async function readWorkItemRevision(base, project, id, send, token) {
  try {
    const url = base + "/" + encodeURIComponent(project) + "/_apis/wit/workitems/" + id +
      "?$fields=" + encodeURIComponent(ADO_FIELDS.rev) + "&api-version=" + ADO_API_VERSION;
    const answer = await send("GET", url, token);
    if (!carriedBody(answer.status)) return 0;
    const body = answerBody(answer, "work item " + id);
    return Number(body && body.rev) || 0;
  } catch (_) {
    return 0;
  }
}

/*
 * The comment on the item: PACT's own one, edited in place, or a new one posted
 * only when none begins with the marker. A comment somebody else wrote is left
 * alone whether or not it mentions PACT, so the marker being the first thing in
 * the text is what makes a comment PACT's.
 *
 * It returns which of the two happened, because the caller reports both halves
 * of the write and "updated" is not "posted".
 */
async function writeAllocationComment(options) {
  const path = options.base + "/" + encodeURIComponent(options.project) + "/_apis/wit/workItems/" +
    options.id + "/comments";
  const list = await options.send("GET", path + "?api-version=" + COMMENT_API_VERSION, options.token);
  if (!carriedBody(list.status)) throw writeRefusal(list, options.id);
  const body = answerBody(list, "comments of work item " + options.id);
  const comments = Array.isArray(body.comments) ? body.comments : [];
  const mine = comments.filter(function (comment) {
    const text = comment && typeof comment.text === "string" ? comment.text : "";
    return text.trimStart().startsWith(WRITE_BACK_MARKER);
  })[0];
  const url = mine
    ? path + "/" + mine.id + "?api-version=" + COMMENT_API_VERSION
    : path + "?api-version=" + COMMENT_API_VERSION;
  const answer = await options.send(mine ? "PATCH" : "POST", url, options.token, { text: options.text });
  if (!carriedBody(answer.status)) throw writeRefusal(answer, options.id);
  answerBody(answer, "comment on work item " + options.id);
  return mine ? "edited" : "posted";
}

/*
 * Write one Assignment back: its allocation as a comment on its work item, and
 * the iteration of the sprint it starts in. Two calls, and the order between
 * them is the whole of the honesty here - the iteration patch is the one that can
 * fail on somebody else's change, so it goes first and the comment follows only
 * once it has landed. A comment can therefore never claim a state the item is
 * not in, and a comment that fails afterwards says exactly that: the iteration
 * moved and the comment did not.
 *
 * The baseline is recorded from the patch's own answer before the comment is
 * attempted, so the plan holds the revision the item is actually at, and a
 * person's confirmed dates stop being marked assumed - a write only happens once
 * they are a person's.
 *
 * Every refusal happens before the first write, and each says its own cause: an
 * Assignment that is not linked, dates still assumed, a day covered by no
 * iteration or by two, an item that moved, a token that may not write, an item
 * that is gone. Nothing is retried: a 412 is reported, never re-sent with the
 * new revision.
 */
export async function writeBack(options) {
  const plan = options.store.get();
  const mapping = plan.ado;
  if (!mapping) {
    throw new AdoError("The plan has no ADO mapping, so there is nowhere to write back to. " +
      "Give the URL and the two lists of types in the settings under Options, then press Save mapping.", 409);
  }
  const assignment = (plan.assignments || []).filter(function (record) {
    return record && record.id === options.assignmentId;
  })[0];
  if (!assignment) {
    throw new AdoError("The plan has no Assignment '" + options.assignmentId + "'.", 404);
  }
  if (assignment.archived) {
    throw new AdoError("That Assignment is archived, so it is history rather than plan: restore it first " +
      "if its work item should be written to.", 409);
  }
  const state = writeBackState(assignment.link);
  if (!state.enabled) throw new AdoError(state.title, 409);

  const link = assignment.link;
  const id = link.workItemId;
  const person = (plan.people || []).filter(function (record) { return record.id === assignment.personId; })[0];

  const token = requireToken(options.configPath, options.home, options.runtime);
  const base = trimOrganizationUrl(mapping.organizationUrl);
  const projectName = String(mapping.project || "").trim();
  const send = createSender(options.fetchImpl, options.log, options.requestId);

  const chosen = iterationForDate(
    await readIterationWindows(base, projectName, send, token),
    assignment.start
  );
  if (chosen.path === "") {
    throw new AdoError(iterationRefusal({ project: projectName, date: chosen.date, covers: chosen.covers }), 409);
  }

  // The conditional patch first: it is the call that can fail on somebody
  // else's change, so the comment must not go out ahead of it.
  const patchUrl = base + "/" + encodeURIComponent(projectName) + "/_apis/wit/workitems/" + id +
    "?api-version=" + ADO_API_VERSION;
  const patchAnswer = await send("PATCH", patchUrl, token, writeIterationPatch(link.rev, chosen.path),
    "application/json-patch+json");
  if (!carriedBody(patchAnswer.status)) throw writeRefusal(patchAnswer, id);
  const patched = answerBody(patchAnswer, "work item " + id);
  // A patch that sets the iteration the item already holds changes nothing, and
  // ADO answers the revision it was already at; a real change answers a higher
  // one. Either is a revision to record, and the test op above means the answer
  // can never be lower - only absent would be unrecordable.
  const rev = Number(patched && patched.rev);
  if (!Number.isInteger(rev) || rev < link.rev) {
    throw new AdoError("Azure DevOps accepted the write to work item " + id + " without answering the " +
      "revision it is at, so PACT cannot record the baseline. Read the item in Azure DevOps before " +
      "writing back again.", 502);
  }

  const baseline = function (at) {
    return normalizeLink({
      workItemId: link.workItemId,
      rev: at,
      workItemType: link.workItemType,
      datesAssumed: false,
      values: {
        title: link.values.title,
        personEmail: link.values.personEmail,
        project: link.values.project,
        start: assignment.start,
        end: assignment.end,
        iterationPath: chosen.path
      }
    });
  };

  const facts = {
    workItemId: id,
    workItemType: String(link.workItemType || "").trim(),
    iterationPath: chosen.path,
    rev: rev,
    comment: "posted"
  };
  const text = allocationComment({
    personName: person ? person.name : link.values.personEmail,
    share: assignment.share,
    start: assignment.start,
    end: assignment.end,
    fteDays: person ? spanFteDays(plan, person, assignment.start, assignment.end, assignment.share) : 0
  });
  try {
    facts.comment = await writeAllocationComment({
      base: base, project: projectName, id: id, text: text, send: send, token: token
    });
  } catch (err) {
    // The iteration landed and the comment did not, and the plan says so: it
    // records the revision the patch answered with, which is the item's revision
    // until the comment would have moved it. A later write back then reports a
    // moved item rather than pretending the pair agreed.
    options.store.updateAssignment(assignment.id, { link: baseline(rev) });
    throw new AdoError("Work item " + id + "'s iteration is now " + chosen.path + ", but its comment was " +
      "not written: " + (err && err.message ? err.message : "Azure DevOps did not answer") +
      " The plan holds the revision the item moved to, so writing back again publishes the comment.", 502);
  }

  // A comment is a revision of the work item too - ADO answers one revision for
  // the patch and the next for the comment - so the baseline takes the revision
  // the item is at once both calls have landed. Taking the patch's alone would
  // have the next write back see PACT's own comment as somebody else's change and
  // refuse it with a 412 for ever.
  const after = Number(await readWorkItemRevision(base, projectName, id, send, token));
  const settled = Number.isInteger(after) && after >= rev ? after : rev;
  facts.rev = settled;
  const saved = options.store.updateAssignment(assignment.id, { link: baseline(settled) });

  return { assignment: saved, facts: facts, line: writeBackLine(facts) };
}

/* --- unlinking a record from its work item -------------------------------- */

/*
 * Unlink: the link and the baseline it holds go, and everything else stays -
 * the dates, the share, the tags, the note and both ends exactly as they were.
 *
 * It deliberately makes no call and reads no token. This is the action that has
 * to work when the work item is gone, when the token is wrong, or when the link
 * was made against the wrong item - the cases where reaching ADO is precisely
 * what cannot happen - so it is a plan write and nothing else. The store writes
 * it in one commit, which makes the whole unlink one Undo step back, and the
 * notice names what came off which record.
 */
export function unlinkWorkItem(options) {
  const place = options.place === "project"
    ? "project"
    : options.place === "assignment" ? "assignment" : "";
  if (place === "") {
    throw new AdoError("An unlink names what it acts on: an Assignment or a Project.", 400);
  }
  const id = String(options.id === undefined || options.id === null ? "" : options.id).trim();
  const plan = options.store.get();
  const list = place === "project" ? plan.projects : plan.assignments;
  const record = (list || []).filter(function (candidate) { return candidate && candidate.id === id; })[0];
  const what = place === "project" ? "Project" : "Assignment";
  if (!record) throw new AdoError("The plan has no " + what + " '" + id + "'.", 404);

  const unlinked = place === "project"
    ? options.store.unlinkProjectLink(record.id)
    : options.store.unlinkAssignmentLink(record.id);
  const person = place === "assignment"
    ? (plan.people || []).filter(function (candidate) { return candidate.id === record.personId; })[0]
    : null;
  const project = (plan.projects || []).filter(function (candidate) {
    return candidate.id === (place === "project" ? record.id : record.projectId);
  })[0];

  return {
    unlinked: true,
    place: place,
    line: unlinkLine({
      place: place,
      workItemId: unlinked.link.workItemId,
      workItemType: unlinked.link.workItemType,
      name: record.name,
      person: person ? person.name : "",
      project: project ? project.name : ""
    })
  };
}

/* --- syncing a plan with Azure DevOps ------------------------------------- */

/*
 * The two-way. One press reads every linked record's work item, compares each
 * field with the baseline the import recorded, and then - on the press that
 * follows - applies what it agreed: the values that arrived from ADO onto their
 * records, and PACT's own values back to ADO through the same conditional patch
 * the write back proved.
 *
 * What is compared is the baseline's own fields - the title, the two dates and
 * the iteration path - and nothing else: state, tags and story points are ADO's
 * business, and an owner is an assignment rather than the work. A Project's
 * link is compared on its title alone, and a work-item type ADO gives no end
 * date is not compared on one.
 *
 * The runs are two requests and the second one reads ADO again. A preview that
 * were applied from a stale reading would apply values nobody saw, so the commit
 * always compares afresh and the answers a person gave to a conflict are only
 * used where that conflict is still there.
 */

// Every record on the plan that carries a link, in the plan's own order. An
// archived record is history rather than plan, so it is not synced - it holds
// work nobody is planning, and its item is somebody else's to keep.
//
// `workItemIds` restricts the run to the records linked to those items, which is
// how a press on one row of the panel's list reads the same comparison as `Sync
// all` restricted to what the person pointed at. It filters the records this one
// function returns, so the diff, the writes, the baselines and the commit are the
// same code either way; an absent or empty list is the default, whole-plan run.
function syncRecords(plan, workItemIds) {
  const wanted = Array.isArray(workItemIds) && workItemIds.length > 0
    ? new Set(workItemIds.map(Number).filter(function (id) { return id > 0; }))
    : null;
  const linked = function (link) { return !wanted || wanted.has(Number(link.workItemId)); };
  const records = [];
  (plan.projects || []).forEach(function (project) {
    if (project && !project.archived && project.link && linked(project.link)) {
      records.push({ kind: "project", id: project.id, record: project, link: project.link });
    }
  });
  (plan.assignments || []).forEach(function (assignment) {
    if (assignment && !assignment.archived && assignment.link && linked(assignment.link)) {
      records.push({ kind: "assignment", id: assignment.id, record: assignment, link: assignment.link });
    }
  });
  return records;
}

// What PACT holds in the compared fields, as the diff reads them. A date is the
// Assignment's own; the iteration path is derived rather than stored, because
// PACT records dates and the sprint is the window those dates fall in - the rule
// the write back uses. It is given a value only when PACT's own start moved, so
// an item nobody touched is quiet about its sprint even when ADO's iteration is
// not the one covering its start, and an iteration that moved in ADO arrives on
// its own rather than as a conflict with PACT's rule.
function pactSyncValues(entry, windows) {
  const record = entry.record;
  const link = entry.link;
  if (entry.kind === "project") {
    return { title: record.name, start: null, end: null, iterationPath: null, datesAssumed: false };
  }
  const startMoved = record.start !== datePart(link.values.start);
  let iterationPath = null;
  if (startMoved && !link.datesAssumed) {
    const chosen = iterationForDate(windows, record.start);
    iterationPath = chosen.path === "" ? null : chosen.path;
  }
  return {
    title: record.name,
    start: record.start,
    end: record.end,
    iterationPath: iterationPath,
    datesAssumed: link.datesAssumed === true
  };
}

// What the work item holds in the same fields, read in UTC as every date in this
// app is. The type is read rather than trusted from the link, because it decides
// where the end date lives and an item can be changed from one type to another.
function adoItemValues(item, link) {
  const fields = item.fields || {};
  const type = String(fields[ADO_FIELDS.type] || (link && link.workItemType) || "").trim();
  const scheduling = schedulingFields(type);
  return {
    type: type,
    title: String(fields[ADO_FIELDS.title] || "").trim(),
    start: datePart(fields[ADO_FIELDS.startDate]),
    end: scheduling.end === "" ? "" : datePart(fields[scheduling.end]),
    iterationPath: String(fields[ADO_FIELDS.iterationPath] || "").trim()
  };
}

// A record as the panel names it in a conflict or a refusal: the work it is, on
// whose row, and the item it is linked to - because two Assignments of one item
// are legal, and a figure without its record would leave a person guessing which
// block is about to move.
function syncRecordLabel(plan, entry) {
  const record = entry.record;
  const item = "#" + entry.link.workItemId;
  if (entry.kind === "project") return "Project \"" + record.name + "\" (" + item + ")";
  const person = (plan.people || []).filter(function (entryPerson) {
    return entryPerson.id === record.personId;
  })[0];
  const project = (plan.projects || []).filter(function (entryProject) {
    return entryProject.id === record.projectId;
  })[0];
  const name = record.name ? "\"" + record.name + "\"" : "an unnamed Assignment";
  return name + " for " + (person ? person.name : "an unknown Person") + " on " +
    (project ? project.name : "an unknown Project") + " (" + item + ")";
}

function syncRowView(plan, row) {
  return {
    recordId: row.entry.id,
    kind: row.entry.kind,
    label: syncRecordLabel(plan, row.entry),
    workItemId: row.entry.link.workItemId,
    fields: row.fields
  };
}

function syncRefusedView(plan, row, message) {
  return {
    recordId: row.entry.id,
    kind: row.entry.kind,
    label: syncRecordLabel(plan, row.entry),
    workItemId: row.entry.link.workItemId,
    message: message
  };
}

/*
 * The refusal a sync's conditional write earns, each naming its own cause. The
 * 412 is the item having moved during the run: nothing is applied to it and its
 * baseline is left exactly as PACT found it, because the revision both sides
 * agreed is what the next comparison should be against.
 */
function syncWriteRefusal(answer, workItemId) {
  const id = workItemId;
  if (answer.status === 412) {
    return "Work item " + id + " changed in Azure DevOps during the sync (it answered 412), so nothing " +
      "was applied to it and its baseline is exactly as PACT found it. Sync again to compare against " +
      "the change.";
  }
  if (answer.status === 401) {
    return "Azure DevOps rejected the token (401) when the sync tried to write work item " + id +
      ": it may be expired or revoked.";
  }
  if (answer.status === 403) {
    return "Azure DevOps refused this token the write to work item " + id + " (403). The token needs the " +
      "Work Items (write) scope; add it to the personal access token and sync again.";
  }
  if (answer.status === 404) {
    return "Azure DevOps has no work item " + id + " (404), so there is nothing to write to. " +
      "It may have been deleted.";
  }
  return "Azure DevOps answered " + answer.status + " for the write to work item " + id +
    ", so nothing was applied to it.";
}

// One row per linked record, either its diff or the reason it could not be read,
// in the plan's own order: the batch answers what it answers, and a row is never
// moved because the answer came back in another order. A record ADO will not
// answer for does not stop the others - a deleted item is one item's problem,
// and the rest of the plan still compares.
async function readSyncRows(context) {
  await context.reader.read(context.records.map(function (entry) { return entry.link.workItemId; }));
  return context.records.map(function (entry) {
    const answer = context.reader.answered(entry.link.workItemId);
    if (!answer || !answer.item) {
      const failure = (answer && answer.error) ||
        new AdoError("Azure DevOps did not answer for work item " + entry.link.workItemId + ".", 502);
      // A 404 is the item being gone rather than an answer about it, so it is
      // flagged apart: the record and its baseline are untouched, and the flag
      // carries the offer to unlink. Every other failure is a refusal.
      if (failure instanceof AdoError && failure.status === 404) return { entry: entry, gone: failure };
      return { entry: entry, error: failure };
    }
    try {
      const item = answer.item;
      const ado = adoItemValues(item, entry.link);
      const fields = diffLink(
        entry.link.values,
        pactSyncValues(entry, context.windows),
        ado,
        syncFieldsFor(entry.kind, ado.type)
      );
      return { entry: entry, item: item, ado: ado, fields: fields };
    } catch (err) {
      return { entry: entry, error: err };
    }
  });
}

// The people and Projects a sync's lines name, by id, so the words for a record
// are the same ones the panel's own row would use.
function peopleById(plan) {
  const found = new Map();
  (plan.people || []).forEach(function (person) {
    if (person) found.set(person.id, person);
  });
  return found;
}

function projectsById(plan) {
  const found = new Map();
  (plan.projects || []).forEach(function (project) {
    if (project) found.set(project.id, project);
  });
  return found;
}

// What a sync's lines call a record: its own name, and - for an Assignment - the
// Person and Project it sits on, because an Assignment's name is optional and a
// reader still has to recognise which block a line is about.
function syncRecordFacts(plan, entry) {
  const people = peopleById(plan);
  const projects = projectsById(plan);
  const record = entry.record;
  const project = projects.get(entry.kind === "project" ? record.id : record.projectId);
  const person = entry.kind === "assignment" ? people.get(record.personId) : null;
  return {
    place: entry.kind,
    recordId: entry.id,
    workItemId: entry.link.workItemId,
    workItemType: String(entry.link.workItemType || "").trim(),
    name: record.name,
    person: person ? person.name : "",
    project: project ? project.name : ""
  };
}

/*
 * The work items a run cannot read because they are gone, as rows carrying the
 * press that ends them. Nothing about the records changes: a read that failed
 * must not be able to erase the record of what both sides agreed, so the
 * baseline stays exactly where the import put it.
 */
function syncGoneView(plan, row) {
  const facts = syncRecordFacts(plan, row.entry);
  const offer = goneOffer(facts);
  return {
    recordId: facts.recordId,
    kind: facts.place,
    label: syncRecordLabel(plan, row.entry),
    workItemId: facts.workItemId,
    message: offer.message,
    offer: { kind: offer.kind, label: offer.label, recordId: offer.recordId, place: offer.place }
  };
}

/*
 * Where each linked Assignment's chain now resolves, asked only of the items
 * that answered: a move the plan can make, and a move it cannot because it has
 * no Project by that title. A Project's own link is never re-parented, and a
 * chain that reaches no project level says nothing at all - `reparentOffer`
 * decides all three, so the preview and the press read one judgement.
 *
 * Every Assignment's chain is walked in one go, level by level, so the parents
 * of the whole run are read in a call per depth rather than a call per parent -
 * and a parent that is also a linked record is already in hand.
 */
async function readSyncMoves(plan, rows, options) {
  const moves = [];
  const missing = [];
  const walking = rows.filter(function (row) {
    return !row.error && !row.gone && row.entry.kind === "assignment";
  });
  const chains = await parentChainsOf(walking.map(function (row) { return row.item; }), options.reader);
  walking.forEach(function (row) {
    const walked = chains.get(Number(row.item.id)) || { chain: [], broken: null };
    // A parent ADO will not answer for is a chain this run cannot resolve, so
    // the record stays where it is and nothing is said about moving it: an
    // unclear answer is not a reason to move somebody's work.
    if (walked.broken) return;
    const facts = syncRecordFacts(plan, row.entry);
    const offer = reparentOffer({
      place: facts.place,
      projectId: row.entry.record.projectId,
      project: facts.project,
      name: facts.name,
      person: facts.person,
      workItemId: facts.workItemId,
      chain: walked.chain,
      projectLevels: options.mapping.projectLevels,
      projects: plan.projects
    });
    if (!offer) return;
    const view = {
      recordId: facts.recordId,
      kind: "assignment",
      label: syncRecordLabel(plan, row.entry),
      workItemId: facts.workItemId,
      from: offer.from,
      to: offer.to,
      message: offer.message
    };
    if (offer.kind === "move") {
      view.projectId = offer.projectId;
      view.move = offer.label;
      moves.push(view);
    } else {
      missing.push(view);
    }
  });
  return { moves: moves, missing: missing };
}

/*
 * Read the plan's linked items and compare each field with its baseline. With
 * `apply` absent or false this is only the preview: nothing is written anywhere,
 * and the reply carries the counts, the per-field diffs and the records ADO
 * would not answer for.
 *
 * `workItemIds`, when given, restricts the run to the records linked to those
 * items: the panel's per-row press and its `Sync all` press read one comparison,
 * one set of writes and one commit, and differ only in how many records they
 * name. A restricted run leaves the plan's `adoSync.at` alone, because that
 * instant is the record of when the whole plan last synced and a single row
 * moving must not turn it into a claim about records it never read.
 */
export async function syncPlan(options) {
  const plan = options.store.get();
  const mapping = plan.ado;
  if (!mapping) {
    throw new AdoError("The plan has no ADO mapping, so there is nothing to sync with. Give the URL and the " +
      "two lists of types in the settings under Options, then press Save mapping.", 409);
  }
  const full = !(Array.isArray(options.workItemIds) && options.workItemIds.length > 0);
  const records = syncRecords(plan, full ? null : options.workItemIds);
  if (full && records.length === 0) {
    throw new AdoError("No record on the plan carries an Azure DevOps link, so there is nothing to sync. " +
      "Import a work item first: the link an import records is what a sync compares against.", 409);
  }
  if (!full && records.length === 0) {
    const named = options.workItemIds.map(Number).filter(function (id) { return id > 0; });
    throw new AdoError("No record on the plan is linked to work item " + named.join(", ") +
      ", so there is nothing to sync for that row. The link may have been unlinked already.", 409);
  }
  const token = requireToken(options.configPath, options.home, options.runtime);
  const base = trimOrganizationUrl(mapping.organizationUrl);
  const projectName = String(mapping.project || "").trim();
  const get = createGetter(options.fetchImpl, options.log, options.requestId);
  const send = createSender(options.fetchImpl, options.log, options.requestId);
  // One reader for the whole press: the linked records go out in one call, the
  // ancestors in a call per depth, and an item that is both is read once. It is
  // thrown away with the request, so a second press reads Azure DevOps again.
  const reader = createItemReader({ base: base, project: projectName, get: get, token: token });

  // The project's iterations, read only to derive PACT's opinion on a sprint its
  // own dates moved into. Best effort: an instance that will not answer here
  // must not refuse a sync whose items were read perfectly well - PACT then has
  // no sprint opinion, and every item keeps the iteration ADO has.
  let windows = [];
  try {
    windows = await readIterationWindows(base, projectName, send, token);
  } catch (_) {
    windows = [];
  }

  const context = {
    records: records,
    reader: reader,
    windows: windows
  };
  const rows = await readSyncRows(context);
  const at = new Date().toISOString();
  const readable = rows.filter(function (row) { return !row.error && !row.gone; });
  const edges = await readSyncMoves(plan, rows, { mapping: mapping, reader: reader });
  const gone = rows.filter(function (row) { return row.gone; })
    .map(function (row) { return syncGoneView(plan, row); });
  const refusedViews = function () {
    return rows.filter(function (row) { return row.error; }).map(function (row) {
      return syncRefusedView(plan, row, row.error && row.error.message ? row.error.message : "Azure DevOps did not answer.");
    });
  };

  if (options.apply !== true) {
    const counts = syncCounts(readable);
    return {
      preview: true,
      at: at,
      counts: counts,
      line: syncPreviewLine(counts, edges.moves.length),
      items: readable.filter(function (row) { return row.fields.length > 0; })
        .map(function (row) { return syncRowView(plan, row); }),
      // The two edges are their own rows rather than fields: a record whose item
      // moved is offered a move, a record whose Project the plan lacks is told
      // so, and a record whose item is gone carries the press that ends it.
      moves: edges.moves,
      missing: edges.missing,
      gone: gone,
      refused: refusedViews()
    };
  }

  const resolutions = options.resolutions && typeof options.resolutions === "object" ? options.resolutions : {};
  const unresolved = [];
  const refused = refusedViews();
  const movesById = new Map(edges.moves.map(function (move) { return [move.recordId, move]; }));
  const updates = [];
  let fromAdo = 0;
  let toAdo = 0;
  let moved = 0;

  for (const row of readable) {
    const entry = row.entry;
    const link = entry.link;
    const itemId = row.item.id;

    // What a person answered, applied only where the conflict is still there:
    // a field that has since settled one way is settled, and an answer given to
    // a comparison that no longer holds would apply a value nobody saw.
    const decided = [];
    row.fields.forEach(function (field) {
      if (field.outcome !== "conflict") {
        decided.push(field);
        return;
      }
      const choice = resolutions[entry.id + "." + field.field];
      if (choice === "ado" || choice === "pact") {
        decided.push(Object.assign({}, field, { outcome: choice, answered: true }));
      } else {
        unresolved.push(Object.assign(syncRowView(plan, Object.assign({}, row, { fields: [] })), field));
      }
    });

    // The plan side first: an arriving value that the plan cannot hold refuses
    // this record and leaves its baseline alone, so nothing half-arrives.
    const values = Object.assign({}, link.values);
    const patch = {};
    decided.forEach(function (field) {
      if (field.outcome !== "ado") return;
      values[field.field] = field.ado;
      if (field.field === "title") patch.name = field.ado;
      else if (entry.kind === "assignment" && field.field === "start") patch.start = field.ado;
      else if (entry.kind === "assignment" && field.field === "end") patch.end = field.ado;
    });

    const arrivingDate = decided.filter(function (field) {
      return field.outcome === "ado" && (field.field === "start" || field.field === "end");
    })[0];
    if (arrivingDate && arrivingDate.ado === null) {
      refused.push(syncRefusedView(plan, row, syncDateRefusal({
        workItemId: itemId, cause: "missing", field: arrivingDate.field
      })));
      continue;
    }
    if (values.title === null || values.title === "") {
      refused.push(syncRefusedView(plan, row, "Azure DevOps holds no title for work item " + itemId +
        ", and an item needs one, so nothing was applied to it. Give it a title and sync again."));
      continue;
    }
    if (entry.kind === "assignment") {
      const nextStart = patch.start !== undefined ? patch.start : entry.record.start;
      const nextEnd = patch.end !== undefined ? patch.end : entry.record.end;
      if (nextStart > nextEnd) {
        refused.push(syncRefusedView(plan, row, syncDateRefusal({
          workItemId: itemId, cause: "crossed", start: nextStart, end: nextEnd
        })));
        continue;
      }
      const rangeRefusal = outsideRangeRefusal(nextStart, nextEnd, plan.range);
      if (rangeRefusal) {
        refused.push(syncRefusedView(plan, row, syncDateRefusal({
          workItemId: itemId, cause: "range", detail: rangeRefusal, start: nextStart, end: nextEnd
        })));
        continue;
      }
    }

    // Then ADO: one conditional patch for every field PACT's own values move,
    // and the revision the item is at once it has landed.
    const writes = decided.filter(function (field) { return field.outcome === "pact"; });
    let rev = Number(row.item.rev) || 0;
    if (writes.length > 0) {
      const changes = writes.map(function (field) {
        return { field: syncWriteField(field.field, row.ado.type), value: syncWriteValue(field.field, field.pact) };
      });
      if (changes.some(function (change) { return change.field === ""; })) {
        refused.push(syncRefusedView(plan, row, "Azure DevOps carries no field for one of the values " +
          "work item " + itemId + " would be given, so nothing was applied to it."));
        continue;
      }
      const url = base + "/" + encodeURIComponent(projectName) + "/_apis/wit/workitems/" + itemId +
        "?api-version=" + ADO_API_VERSION;
      const answer = await send("PATCH", url, token, syncPatch(link.rev, changes), "application/json-patch+json");
      if (!carriedBody(answer.status)) {
        refused.push(syncRefusedView(plan, row, syncWriteRefusal(answer, itemId)));
        continue;
      }
      const patched = answerBody(answer, "work item " + itemId);
      const answered = Number(patched && patched.rev);
      // A comment is a revision too, and this run may be one of several writers;
      // so the baseline takes the revision of the read that follows the last
      // write, and the patch's own answer only when that read cannot be made.
      const after = Number(await readWorkItemRevision(base, projectName, itemId, send, token));
      const settled = Number.isInteger(after) && after > 0 ? after : answered;
      rev = Number.isInteger(answered) && answered > settled ? answered : settled;
      if (!Number.isInteger(rev) || rev < link.rev) {
        refused.push(syncRefusedView(plan, row, "Azure DevOps accepted the write to work item " + itemId +
          " without answering the revision it is at, so PACT cannot record the baseline. Read the item in " +
          "Azure DevOps before syncing again."));
        continue;
      }
      writes.forEach(function (field) { values[field.field] = field.pact; });
      toAdo += writes.length;
    }

    // The move is applied here, in the same commit as every arriving value and
    // every baseline: one press of Apply moves the Assignment, and the baseline
    // records the Project both sides now agree on. A record whose move the plan
    // cannot make keeps its Project and is reported instead.
    const move = movesById.get(entry.id);
    if (move) {
      patch.projectId = move.projectId;
      values.project = move.to;
      moved += 1;
    }

    const datesMoved = decided.some(function (field) {
      return (field.field === "start" || field.field === "end") &&
        (field.outcome === "ado" || field.outcome === "pact");
    });
    updates.push({
      record: entry.kind,
      id: entry.id,
      fields: patch,
      link: normalizeLink({
        workItemId: link.workItemId,
        rev: rev,
        workItemType: link.workItemType || row.ado.type,
        datesAssumed: datesMoved ? false : link.datesAssumed,
        values: values
      }, entry.kind === "project" ? "project" : undefined)
    });
    fromAdo += decided.filter(function (field) { return field.outcome === "ado"; }).length;
  }

  // One commit for the whole run: every baseline and every value that arrived,
  // so the run is one Undo step back and the validation covers all of it at
  // once. A run that applied nothing writes nothing - not even the instant - so
  // a quiet sync leaves no history to step back through. Only a full run records
  // the instant: a restricted one compared a few records, and an instant that
  // spoke for every link would then be a lie about the rest of the plan.
  const recorded = (plan.adoSync && plan.adoSync.at) || "";
  if (fromAdo + toAdo + moved > 0) {
    const write = { updates: updates };
    if (full) write.at = at;
    try {
      options.store.applyAdoSync(write);
    } catch (err) {
      throw new AdoError("PACT wrote to Azure DevOps but could not write the plan: " +
        (err && err.message ? err.message : "the plan's store refused the change") +
        " Azure DevOps holds what this run applied; read the plan and sync again once the plan's write " +
        "can be made.", 409);
    }
  }

  return {
    preview: false,
    at: full && fromAdo + toAdo + moved > 0 ? at : recorded,
    applied: { fromAdo: fromAdo, toAdo: toAdo, moved: moved },
    unresolved: unresolved,
    refused: refused,
    // The moves the plan could not make, and the items that are gone: neither is
    // applied, and both are reported rather than quietly dropped.
    missing: edges.missing,
    gone: gone,
    line: syncResultLine({
      applied: { fromAdo: fromAdo, toAdo: toAdo, moved: moved },
      unresolved: unresolved,
      refused: refused,
      missing: edges.missing,
      gone: gone
    })
  };
}
