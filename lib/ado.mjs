/*
 * PACT's Azure DevOps calls, and the Azure CLI access token they use. Everything
 * here runs on the server: the token is acquired on demand from Azure CLI,
 * cached in server memory only, used as a Bearer credential, and never written
 * into a response, a log line or an error message.
 *
 * The only network calls PACT makes are the ones a press caused - Test
 * connection, Save mapping, an import, a link, a sync, a write back and the
 * stack rank sort - and every call is made here, per request. The access token
 * is cached in memory with a single-flight refresh before expiry; nothing is
 * cached on disk and nothing is acquired at startup or on a passive timer.
 */
import { execFile } from "node:child_process";
import { todayISO } from "./plan.mjs";
import { sprintsFor } from "../public/lib/sprints.mjs";
import {
  ADO_FIELDS,
  AZ_CLI_MISSING_MESSAGE,
  AZ_CLI_RESOURCE,
  AZ_CLI_SIGN_IN_MESSAGE,
  AZ_CLI_TLS_MESSAGE,
  adoForbiddenMessage,
  adoLinkGroupRefusal,
  adoRefusals,
  adoSignInRefusalMessage,
  adoUnauthorizedMessage,
  agreedTitle,
  allocationComment,
  ambiguousEmailRefusal,
  assignedIdentity,
  datePart,
  unlinkLine,
  unlinkBatchLine,
  diffLink,
  existingProjectOffer,
  goneOffer,
  assigneeChoiceOffer,
  importLevel,
  importLevelRefusal,
  importPlacement,
  iterationForDate,
  linkAnotherOffer,
  linkExistingLine,
  livePersonChoices,
  iterationRefusal,
  iterationStartFor,
  iterationWindows,
  mappingRefusal,
  nestingOffer,
  noPeopleRefusal,
  normalizeAdo,
  normalizeLink,
  parentIdOf,
  peopleForEmail,
  projectForTitle,
  projectFromChain,
  reparentOffer,
  readAdoAddress,
  readWorkItemId,
  reportedTypes,
  schedulingFields,
  syncCounts,
  SYNC_FIELDS,
  syncPatch,
  syncPreviewLine,
  syncResultLine,
  syncValue,
  typeRanks,
  WRITE_BACK_MARKER,
  writeBackLine,
  writeBackState
} from "../public/lib/ado.mjs";
import { outsideRangeRefusal } from "../public/lib/panels.mjs";
import { spanFteDays } from "../public/lib/workdays.mjs";
import { visiblePlan } from "../public/lib/visibility.mjs";
import { copyName } from "../public/lib/copy.mjs";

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

// Every operation validates its address through the same strict https-only
// rule before it acquires a token or makes a request, so an invalid address is
// refused in the browser, on every route, on plan load and save, and here.
function requireConnectionAddress(options) {
  const reading = readAdoAddress({
    organizationUrl: options && options.organizationUrl,
    project: options && options.project
  });
  if (reading.refusal !== "") throw new AdoError(reading.refusal, 400);
  return reading;
}

function requireMappingAddress(mapping) {
  const refusals = adoRefusals(mapping);
  if (refusals.length) {
    throw new AdoError("The plan's Azure DevOps mapping is not usable: " + refusals.join("; ") +
      " Re-enter the URL and project in the Settings Azure DevOps... panel and press Save mapping.", 400);
  }
  const reading = readAdoAddress(mapping);
  if (reading.refusal !== "") throw new AdoError(reading.refusal, 400);
  return reading;
}

// The final outbound guard: a request is only sent to https://dev.azure.com or
// an {org}.visualstudio.com host, with no user info and no port.
function adoOriginAllowed(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.username !== "" || parsed.password !== "" ||
        parsed.port !== "") return false;
    const host = parsed.hostname.toLowerCase();
    if (host === "dev.azure.com") return true;
    if (!host.endsWith(".visualstudio.com")) return false;
    return /^[a-z0-9][a-z0-9-]*$/i.test(host.slice(0, -".visualstudio.com".length));
  } catch (_) {
    return false;
  }
}

// Azure CLI is a local child process, bounded so a hung CLI never holds a
// request open. Its output is one small JSON object; a larger answer is not
// the token document PACT asked for.
const AZ_CLI_TIMEOUT_MS = 20000;
const AZ_CLI_MAX_BUFFER = 1024 * 1024;
const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000;

export const AZ_CLI_TOKEN_ARGS = Object.freeze([
  "account",
  "get-access-token",
  "--resource",
  AZ_CLI_RESOURCE,
  "--output",
  "json"
]);

// The command and arguments used to run Azure CLI without shell interpolation.
// On Windows az is a .cmd file, which is run through the command interpreter as
// its own argument list rather than by joining a shell string.
export function azCliInvocation(platform, env, args) {
  const environment = env || {};
  const cliArgs = Array.from(args || AZ_CLI_TOKEN_ARGS);
  const windows = String(platform || "").toLowerCase().startsWith("win");
  if (windows) {
    return {
      command: environment.ComSpec || environment.COMSPEC || "cmd.exe",
      args: ["/d", "/s", "/c", "az.cmd"].concat(cliArgs)
    };
  }
  return { command: "az", args: cliArgs };
}

// Run Azure CLI and resolve its child-process outcome without throwing, so the
// caller classifies spawn errors, exit codes and timeouts by shape rather than
// by one stderr sentence. stdout and stderr stay here; no caller prints them.
export function runAzureCli(args, options) {
  const config = options || {};
  const invocation = azCliInvocation(config.platform || process.platform,
    config.env || process.env, args);
  return new Promise((resolve) => {
    execFile(invocation.command, invocation.args, {
      timeout: AZ_CLI_TIMEOUT_MS,
      maxBuffer: AZ_CLI_MAX_BUFFER,
      windowsHide: true,
      encoding: "utf8",
      env: config.env ? Object.assign({}, process.env, config.env) : process.env
    }, (error, stdout, stderr) => {
      resolve({
        error: error || null,
        stdout: typeof stdout === "string" ? stdout : "",
        stderr: typeof stderr === "string" ? stderr : ""
      });
    });
  });
}

function looksLikeMissingCli(stderr) {
  return /is not recognized as an internal or external command|command not found/i.test(String(stderr || ""));
}

function looksLikeTlsFailure(stderr) {
  const text = String(stderr || "");
  return /CERTIFICATE_VERIFY_FAILED|certificate verify failed|self[- ]signed certificate|unable to get local issuer|SSLError|ProxyError|tunnel connection failed|certificate[^.\n]*(not trusted|verify)|\bTLS\b[^.\n]*certif|certif[^.\n]*\bTLS\b/i
    .test(text);
}

function classifyCliFailure(outcome) {
  const run = outcome || {};
  const error = run.error;
  const stderr = run.stderr || "";
  if (error) {
    const code = String(error.code || "");
    if (code === "ENOENT") return AZ_CLI_MISSING_MESSAGE;
    if (code === "ETIMEDOUT" || error.killed === true || error.signal) return AZ_CLI_SIGN_IN_MESSAGE;
    if (looksLikeMissingCli(stderr)) return AZ_CLI_MISSING_MESSAGE;
    if (looksLikeTlsFailure(stderr)) return AZ_CLI_TLS_MESSAGE;
    return AZ_CLI_SIGN_IN_MESSAGE;
  }
  const code = run.code;
  const codeText = code === undefined || code === null ? "" : String(code);
  if (codeText === "ENOENT") return AZ_CLI_MISSING_MESSAGE;
  if (codeText === "ETIMEDOUT" || run.killed === true || run.signal) return AZ_CLI_SIGN_IN_MESSAGE;
  if (code !== undefined && code !== null && Number(code) !== 0) {
    if (looksLikeMissingCli(stderr)) return AZ_CLI_MISSING_MESSAGE;
    if (looksLikeTlsFailure(stderr)) return AZ_CLI_TLS_MESSAGE;
    return AZ_CLI_SIGN_IN_MESSAGE;
  }
  return "";
}

function parseExpiry(payload) {
  const epoch = payload && payload.expires_on;
  if (epoch !== undefined && epoch !== null && String(epoch).trim() !== "") {
    const value = Number(epoch);
    if (Number.isFinite(value) && value > 0) return value > 1e12 ? value : value * 1000;
  }
  const local = payload && payload.expiresOn;
  if (typeof local === "string" && local.trim() !== "") {
    const text = local.trim();
    let parsed = Date.parse(text);
    if (!Number.isFinite(parsed)) parsed = Date.parse(text.replace(" ", "T"));
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/*
 * The access token provider: one per server process, in memory only. A token
 * is shared by concurrent callers through one in-flight Promise, reused until
 * five minutes before its expiry, and never read from or written to disk.
 * `runner` and `now` are injected in tests.
 */
export function createAzureCliTokenProvider(options) {
  const config = options || {};
  const runner = typeof config.runner === "function"
    ? config.runner
    : function (args) {
      return runAzureCli(args, { platform: config.platform, env: config.env });
    };
  const now = typeof config.now === "function" ? config.now : function () { return Date.now(); };
  let cached = null;
  let inflight = null;

  async function acquire() {
    let outcome;
    try {
      outcome = await runner(Array.from(AZ_CLI_TOKEN_ARGS));
    } catch (error) {
      outcome = { error: error, stdout: "", stderr: "" };
    }
    if (!outcome || typeof outcome !== "object") {
      throw new AdoError(AZ_CLI_SIGN_IN_MESSAGE, 502);
    }
    const failure = classifyCliFailure(outcome);
    if (failure) throw new AdoError(failure, 502);
    let payload;
    try {
      payload = JSON.parse(String(outcome.stdout || "").trim());
    } catch (_) {
      throw new AdoError(AZ_CLI_SIGN_IN_MESSAGE, 502);
    }
    const token = payload && typeof payload.accessToken === "string" ? payload.accessToken.trim() : "";
    if (token === "") throw new AdoError(AZ_CLI_SIGN_IN_MESSAGE, 502);
    const expiresAt = parseExpiry(payload);
    if (expiresAt === null) throw new AdoError(AZ_CLI_SIGN_IN_MESSAGE, 502);
    return { token: token, expiresAt: expiresAt };
  }

  function getToken(force) {
    if (force === true) cached = null;
    const current = now();
    if (cached && current < cached.expiresAt - TOKEN_REFRESH_MARGIN_MS) {
      return Promise.resolve(cached.token);
    }
    if (!inflight) {
      inflight = acquire().then(function (entry) {
        cached = entry;
        return entry.token;
      }).finally(function () {
        inflight = null;
      });
    }
    return inflight;
  }

  return {
    getToken: getToken,
    invalidate: function () { cached = null; }
  };
}

function makeAuth(token, provider) {
  return {
    isAdoAuth: true,
    token: token,
    provider: provider || null,
    async refresh() {
      if (!this.provider) return this.token;
      this.provider.invalidate();
      this.token = await this.provider.getToken(true);
      return this.token;
    }
  };
}

function normalizeAuth(value) {
  if (value && typeof value === "object" && value.isAdoAuth === true) return value;
  if (typeof value === "string" && value !== "") return makeAuth(value, null);
  return null;
}

function providerFor(options) {
  if (options && options.tokenProvider && typeof options.tokenProvider.getToken === "function") {
    return options.tokenProvider;
  }
  const provider = createAzureCliTokenProvider({
    runner: options && options.azRunner,
    now: options && options.now,
    platform: options && options.runtime && options.runtime.platform,
    env: options && options.runtime && options.runtime.env
  });
  if (options && typeof options === "object") {
    try { options.tokenProvider = provider; } catch (_) { /* frozen options get no cache */ }
  }
  return provider;
}

// The auth a call uses: an already-resolved auth object, a caller-supplied
// token in a direct unit call, or a fresh token acquired from Azure CLI.
async function requireToken(options) {
  const direct = normalizeAuth(options && options.token);
  if (direct) return direct;
  const provider = providerFor(options);
  return makeAuth(await provider.getToken(), provider);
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
      " is not trusted (" + code + "). Behind a TLS-inspecting proxy, name the " +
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

// One call against ADO with the access token as a Bearer credential. The token
// never appears in the URL, and a failure is reported as PACT's own sentence.
//
// A write names its own verb and content type, because the JSON Patch a
// conditional write needs is not JSON and is refused when it is sent as such.
// A 401 or ADO 203 sign-in-page auth failure clears the cached token and
// reacquires once for idempotent reads (GET, and a read-only WIQL query marked
// retryable) and never for a mutation.
//
// Every call is logged on the way out when there is a log to write to. The
// request id it logs under is an argument of the sender: a sender is made
// inside one request and its calls belong to it, while a module-level id would
// be shared by concurrent requests and mislabel both.
function createSender(fetchImpl, log, requestId) {
  const call = fetchImpl || globalThis.fetch;
  return async function send(method, url, auth, body, contentType, config) {
    if (!adoOriginAllowed(url)) {
      throw new AdoError("PACT refused to call an address that is not an allowed https:// Azure DevOps address.", 400);
    }
    const authState = normalizeAuth(auth);
    if (!authState) throw new AdoError(AZ_CLI_SIGN_IN_MESSAGE, 502);
    // The body is stringified once, and that same text is both sent and logged,
    // so what a debug line shows is exactly what Azure DevOps was given.
    const payload = body === undefined ? undefined : JSON.stringify(body);

    async function attempt() {
      const started = performance.now();
      let res;
      try {
        res = await call(url, {
          method: method,
          headers: {
            accept: "application/json",
            authorization: "Bearer " + authState.token,
            "content-type": contentType || "application/json"
          },
          body: payload,
          redirect: "manual",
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
    }

    const retryable = (config && config.retryable === true) || method === "GET";
    let answer = await attempt();
    if (retryable && authState.provider && authFailure(answer)) {
      await authState.refresh();
      answer = await attempt();
    }
    return answer;
  };
}

// An ADO auth failure that a fresh token may settle: a 401, or the 203
// sign-in page Azure DevOps redirects an unaccepted request to.
function authFailure(answer) {
  return answer.status === 401 || (answer.status === 203 && isSignInAnswer(answer));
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

function isSignInAnswer(answer) {
  return SIGN_IN_PAGE.test(answer.location || "") ||
    String(answer.type || "").toLowerCase().includes("text/html") ||
    SIGN_IN_PAGE.test(answer.text || "");
}

function signInRefusal(what) {
  return new AdoError(adoSignInRefusalMessage(what), 502);
}

function answerBody(answer, what) {
  const signIn = isSignInAnswer(answer);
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
    return new AdoError(adoUnauthorizedMessage(what, false), 502);
  }
  if (status === 403) {
    return new AdoError(adoForbiddenMessage(what, false), 502);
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
  const address = requireConnectionAddress(options);
  const base = address.organizationUrl;
  const project = address.project;
  const token = await requireToken(options);
  const get = createGetter(options.fetchImpl, options.log, options.requestId);

  const instance = await readProjectAndTeam(base, project, get, token);
  const record = instance.record;
  const projectId = instance.projectId;
  const team = instance.team;

  const backlogsResult = await get(base + "/" + encodeURIComponent(project) + "/" +
    encodeURIComponent(team.name) + "/_apis/work/backlogs?api-version=" + ADO_API_VERSION, token);
  const backlogsBody = answerBody(backlogsResult, "backlog levels of project '" + project + "'");

  const typesResult = await get(base + "/" + encodeURIComponent(project) +
    "/_apis/wit/workitemtypes?api-version=" + ADO_API_VERSION, token);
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
  const address = requireConnectionAddress(options);
  const token = await requireToken(options);
  const instance = await readInstance({
    organizationUrl: address.organizationUrl,
    project: address.project,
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
  const address = requireMappingAddress(mapping);
  const token = await requireToken(options);
  const instance = await readInstance({
    organizationUrl: address.organizationUrl,
    project: address.project,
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

// The state the panel reads at boot and after a saved mapping: the plan's
// mapping and whether extra certificates are loaded, in one reply with no
// credential in it. Reading it never invokes Azure CLI.
export function adoState(store, options) {
  return {
    mapping: store.get().ado || null,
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
      "Give the URL and the two lists of types in the settings under Settings, then press Save mapping.", 409);
  }
  const address = requireMappingAddress(mapping);
  const token = await requireToken(options);
  const linked = [];
  (plan.projects || []).forEach(function (project) {
    if (!project || project.archived) return;
    const workItemId = Number(project.link && project.link.workItemId);
    if (!Number.isInteger(workItemId) || workItemId <= 0) return;
    linked.push({ projectId: project.id, workItemId: workItemId });
  });
  const ranks = await readStackRanks({
    organizationUrl: address.organizationUrl,
    project: address.project,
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
 * an account scoped to one project cannot be pointed at another by a pasted id.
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
 * access token is the caller's, exactly as the other reads take them; a list
 * with no ids makes no call at all.
 */
export async function readStackRanks(options) {
  const address = requireConnectionAddress(options);
  const wanted = [];
  (options.workItemIds || []).forEach(function (asked) {
    const id = Number(asked);
    if (Number.isInteger(id) && id > 0 && !wanted.includes(id)) wanted.push(id);
  });
  if (wanted.length === 0) return new Map();
  const base = address.organizationUrl;
  const project = address.project;
  const token = await requireToken(options);
  const get = createGetter(options.fetchImpl, options.log, options.requestId);
  const order = await readBacklogOrder(base, project, get, token);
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
    const found = await readStackRankBatch(base, project, chunk, get, token);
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
 * purpose: a project with no team, iterations switched off, or an account without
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

// The live records already carrying one work item's link, with the names the
// offer and the import's refusals use. An archived record is history rather
// than a live link, so it is left out.
function liveLinkedRecords(plan, workItemId) {
  const id = Number(workItemId);
  const people = new Map();
  (plan.people || []).forEach(function (person) {
    if (person) people.set(person.id, person);
  });
  const projects = new Map();
  (plan.projects || []).forEach(function (project) {
    if (project) projects.set(project.id, project);
  });
  const records = [];
  (plan.projects || []).forEach(function (project) {
    if (!project || project.archived || !project.link || Number(project.link.workItemId) !== id) return;
    records.push({
      kind: "project",
      recordId: project.id,
      workItemId: id,
      name: String(project.name || "").trim(),
      person: "",
      project: String(project.name || "").trim()
    });
  });
  (plan.assignments || []).forEach(function (assignment) {
    if (!assignment || assignment.archived || !assignment.link ||
        Number(assignment.link.workItemId) !== id) return;
    const person = people.get(assignment.personId);
    const project = projects.get(assignment.projectId);
    records.push({
      kind: "assignment",
      recordId: assignment.id,
      workItemId: id,
      name: String(assignment.name || "").trim(),
      person: person ? String(person.name || "").trim() : "",
      project: project ? String(project.name || "").trim() : ""
    });
  });
  return records;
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
  const body = answerBody(await send("POST", url, token, { query: wiql }, undefined, { retryable: true }),
    "descendants of work item " + id);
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
  // A Project has no dates, so its link is the thin membership and its shared
  // baseline holds only the revision and the agreed title.
  const link = normalizeLink({
    workItemId: options.id,
    workItemType: options.workItemType,
    datesAssumed: false
  });
  const baseline = {
    rev: Number(options.item.rev),
    workItemType: options.workItemType,
    values: { title: title }
  };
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
    const project = options.store.linkProject({ projectId: existing.id, link: link, baseline: baseline });
    facts.created = false;
    facts.projectName = project.name;
    return { kind: "project", project: project, facts: facts };
  }

  const name = existing ? copyName(title, liveNames) : title;
  const project = options.store.importProject({
    project: { name: name, notes: "", tags: [] },
    link: link,
    baseline: baseline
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
      "Give the URL and the two lists of types in the settings under Settings, then press Save mapping.", 409);
  }

  const address = requireMappingAddress(mapping);
  const reading = readWorkItemId(options.id);
  if (reading.refusal) throw new AdoError(reading.refusal, 400);
  const id = reading.id;

  // A Person chosen from the dropdown, when one was chosen: the server checks
  // they are live and on the plan, and the import lands on them whether or not
  // ADO's own assignee matches them.
  let chosenPerson = null;
  if (options.personId !== undefined && options.personId !== null && String(options.personId).trim() !== "") {
    const wanted = String(options.personId).trim();
    const found = (plan.people || []).filter(function (person) {
      return person && person.id === wanted;
    })[0];
    if (!found || found.archived) {
      throw new AdoError("The plan has no live Person '" + wanted + "', so work item " + id +
        " cannot be imported onto them. Choose a live Person from the list, or add one to PACT first.", 409);
    }
    chosenPerson = found;
  }

  const token = await requireToken(options);
  const base = address.organizationUrl;
  const projectName = address.project;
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

  const assignee = assignedIdentity(fields);
  let matchedPerson = chosenPerson;
  if (!matchedPerson && assignee.kind === "person") {
    const matches = peopleForEmail(plan.people, assignee.email);
    if (matches.length > 1) {
      throw new AdoError(ambiguousEmailRefusal({
        workItemId: id,
        title: title,
        assignee: assignee,
        people: matches
      }), 409);
    }
    matchedPerson = matches.length === 1 ? matches[0] : null;
  }

  // An assignment-level import of a work item live records already carry is not
  // refused outright: it is offered another Assignment on the same work item,
  // and only the press that accepts it (addAnother) goes on to place one. A
  // project-level item keeps its own use-existing / import-copy offer below.
  if (level === "assignment" && options.addAnother !== true) {
    const records = liveLinkedRecords(plan, id);
    if (records.length > 0) {
      const samePerson = matchedPerson && (plan.assignments || []).some(function (assignment) {
        return assignment && !assignment.archived && assignment.link &&
          Number(assignment.link.workItemId) === id && assignment.personId === matchedPerson.id;
      }) ? matchedPerson.name : "";
      const offer = linkAnotherOffer({ workItemId: id, title: title, records: records, samePerson: samePerson });
      const refusal = new AdoError(offer.message, 409);
      // The panel draws this as its own press, so the offer travels with the
      // refusal rather than being read back out of its wording.
      refusal.offer = offer;
      // The existing live records travel beside it as a list, not prose.
      refusal.linked = records;
      throw refusal;
    }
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

  const contextFacts = {
    workItemId: id,
    workItemType: workItemType,
    assignmentName: title,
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
    skipped: ancestor.skipped,
    assignee: { kind: assignee.kind, name: assignee.name, email: assignee.email }
  };

  // No owner from ADO matching a live Person, and none chosen: return the item
  // and its context with every live Person so the panel can offer a dropdown.
  // With no live People at all the dropdown would be empty, so the import
  // refuses and says a Person must be added first.
  let person = chosenPerson || matchedPerson;
  if (!person) {
    const livePeople = livePersonChoices(plan);
    if (livePeople.length === 0) {
      throw new AdoError(noPeopleRefusal({ workItemId: id, title: title }), 409);
    }
    const choice = assigneeChoiceOffer({
      workItemId: id,
      title: title,
      assignee: assignee,
      people: livePeople
    });
    const reply = {
      kind: "choose-person",
      message: choice.message,
      label: choice.label,
      people: choice.people,
      item: workItemView(item, id),
      facts: contextFacts
    };
    if (options.addAnother === true) reply.addAnother = true;
    if (preview) reply.preview = true;
    return reply;
  }

  const link = normalizeLink({
    workItemId: id,
    workItemType: workItemType,
    datesAssumed: placement.datesAssumed
  });
  const baseline = {
    rev: Number(item.rev),
    workItemType: workItemType,
    values: { title: title }
  };

  const assignment = {
    projectId: project.id,
    personId: person.id,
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

  // The store keeps an existing shared baseline untouched: a second Assignment
  // on one work item attaches to the last agreement rather than replacing it
  // with this read's snapshot.
  const saved = store.importAssignment({
    assignment: assignment,
    baseline: baseline
  });

  return withPreview({
    kind: "assignment",
    assignment: saved.assignment,
    facts: Object.assign({}, contextFacts, {
      person: {
        name: person.name,
        email: assignee.kind === "person" ? assignee.email : String(person.email || "")
      }
    })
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
    return new AdoError(adoUnauthorizedMessage("write to work item " + id, true), 502);
  }
  if (answer.status === 403) {
    return new AdoError(adoForbiddenMessage("write to work item " + id, true), 502);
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
 * The shared baseline takes the revision the item is at once both calls have
 * landed - the read after the comment, or the patch's own answer when the
 * comment fails - so the next sync or write back starts from what both sides
 * now hold. A write only happens once the dates are a person's rather than
 * assumed, so nothing here clears a marker: the link's assumed flag only ever
 * gates the write.
 *
 * Every refusal happens before the first write, and each says its own cause: an
 * Assignment that is not linked, dates still assumed, a day covered by no
 * iteration or by two, an item that moved, an account that may not write, an item
 * that is gone. Nothing is retried: a 412 is reported, never re-sent with the
 * new revision.
 */
export async function writeBack(options) {
  const plan = options.store.get();
  const mapping = plan.ado;
  if (!mapping) {
    throw new AdoError("The plan has no ADO mapping, so there is nowhere to write back to. " +
      "Give the URL and the two lists of types in the settings under Settings, then press Save mapping.", 409);
  }
  const address = requireMappingAddress(mapping);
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
  const shared = (plan.adoBaselines || {})[String(Number(id))];
  if (!shared) {
    throw new AdoError("Work item " + id + " has no shared baseline in the plan, so there is nothing " +
      "to check a write back against. Import it again or relink the Assignment.", 409);
  }
  const person = (plan.people || []).filter(function (record) { return record.id === assignment.personId; })[0];

  const token = await requireToken(options);
  const base = address.organizationUrl;
  const projectName = address.project;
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
  const patchAnswer = await send("PATCH", patchUrl, token, writeIterationPatch(shared.rev, chosen.path),
    "application/json-patch+json");
  if (!carriedBody(patchAnswer.status)) throw writeRefusal(patchAnswer, id);
  const patched = answerBody(patchAnswer, "work item " + id);
  // A patch that sets the iteration the item already holds changes nothing, and
  // ADO answers the revision it was already at; a real change answers a higher
  // one. Either is a revision to record, and the test op above means the answer
  // can never be lower - only absent would be unrecordable.
  const rev = Number(patched && patched.rev);
  if (!Number.isInteger(rev) || rev < shared.rev) {
    throw new AdoError("Azure DevOps accepted the write to work item " + id + " without answering the " +
      "revision it is at, so PACT cannot record the baseline. Read the item in Azure DevOps before " +
      "writing back again.", 502);
  }

  // The shared baseline holds the revision and the agreed title; the dates and
  // iteration the write back publishes are read from the Assignment, not stored.
  const baselineAt = function (at) {
    const entry = { rev: at, values: { title: shared.values.title } };
    const type = String(shared.workItemType || link.workItemType || "").trim();
    if (type !== "") entry.workItemType = type;
    return entry;
  };

  const facts = {
    workItemId: id,
    workItemType: String(shared.workItemType || link.workItemType || "").trim(),
    iterationPath: chosen.path,
    rev: rev,
    comment: "posted"
  };
  // The size the report counts by default: archived absences are not working
  // days, exactly as Show archived off draws them.
  const scoped = Object.assign({}, plan, visiblePlan(plan, false));
  const text = allocationComment({
    personName: person ? person.name : "",
    share: assignment.share,
    start: assignment.start,
    end: assignment.end,
    fteDays: person ? spanFteDays(scoped, person, assignment.start, assignment.end, assignment.share) : 0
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
    options.store.applyAdoSync({ baselines: [{ workItemId: id, baseline: baselineAt(rev) }] });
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
  options.store.applyAdoSync({ baselines: [{ workItemId: id, baseline: baselineAt(settled) }] });
  const saved = options.store.get().assignments.filter(function (record) {
    return record && record.id === assignment.id;
  })[0];

  return { assignment: saved, facts: facts, line: writeBackLine(facts) };
}

/* --- linking an existing Assignment to its work item ----------------------- */

/*
 * Link a live, unlinked Assignment to a work item: read the item and its parent
 * chain, refuse a different Project (naming both), refuse a project-level item
 * unless it is the one the Assignment's own Project already links, and write the
 * thin link and the shared baseline in one commit through the store. The
 * record's own name, dates, share, tags, note and Person are untouched;
 * `datesAssumed` becomes false because a hand-drawn block is a person's
 * decision. An existing shared baseline is attached unchanged; only when the
 * work item has none yet is one created from this read.
 */
export async function linkExistingAssignment(options) {
  const plan = options.store.get();
  const mapping = plan.ado;
  if (!mapping) {
    throw new AdoError("The plan has no ADO mapping, so there is nothing to link to. " +
      "Give the URL and the two lists of types in the settings under Settings, then press Save mapping.", 409);
  }
  const address = requireMappingAddress(mapping);
  const assignmentId = String(options.assignmentId === undefined || options.assignmentId === null
    ? "" : options.assignmentId).trim();
  const assignment = (plan.assignments || []).filter(function (record) {
    return record && record.id === assignmentId;
  })[0];
  if (!assignment) {
    throw new AdoError("The plan has no Assignment '" + assignmentId + "'.", 404);
  }
  if (assignment.archived) {
    throw new AdoError("That Assignment is archived, so it is history rather than plan: restore it first " +
      "if it should be linked to a work item.", 409);
  }
  if (assignment.link) {
    throw new AdoError("That Assignment is already linked to work item " +
      Number(assignment.link.workItemId) + ": unlink it first if it should point at another item.", 409);
  }
  const reading = readWorkItemId(options.id);
  if (reading.refusal) throw new AdoError(reading.refusal, 400);
  const id = reading.id;
  const project = (plan.projects || []).filter(function (candidate) {
    return candidate && candidate.id === assignment.projectId;
  })[0];
  if (!project) {
    throw new AdoError("That Assignment's Project is not on the plan, so there is nowhere to link it.", 409);
  }

  const token = await requireToken(options);
  const base = address.organizationUrl;
  const projectName = address.project;
  const get = createGetter(options.fetchImpl, options.log, options.requestId);
  const reader = createItemReader({ base: base, project: projectName, get: get, token: token });
  await reader.read([id]);
  const item = reader.require(id);
  const fields = item.fields;
  const title = String(fields[ADO_FIELDS.title] || "").trim();
  if (title === "") {
    throw new AdoError("Work item " + id + " has no title, and its title is what the shared baseline holds.", 409);
  }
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
  if (level === "project") {
    const projectLinkedId = project.link ? Number(project.link.workItemId) : 0;
    if (projectLinkedId !== id) {
      throw new AdoError("Work item " + id + " (\"" + title + "\") is " +
        (workItemType === "" ? "of a project-level type" : workItemType + ", a project-level type") +
        ": a project-level work item can only be linked to an Assignment on the Project that already " +
        "links it" + (projectLinkedId > 0
          ? ", and the Project \"" + project.name + "\" is linked to work item " + projectLinkedId + " instead."
          : ", and the Project \"" + project.name + "\" has no linked work item."), 409);
    }
  } else {
    const walked = (await parentChainsOf([item], reader)).get(Number(item.id)) || { chain: [], broken: null };
    if (walked.broken) throw walked.broken;
    const ancestor = projectFromChain(walked.chain, mapping.projectLevels, plan.projects);
    if (ancestor.refusal) throw new AdoError(ancestor.refusal, 409);
    const itemProject = ancestor.project;
    if (itemProject.id !== project.id) {
      throw new AdoError("Work item " + id + " (\"" + title + "\") sits under the Project \"" +
        itemProject.name + "\", while this Assignment is on \"" + project.name +
        "\": a live Assignment can only link to a work item whose Project matches its own.", 409);
    }
  }

  const existing = plan.adoBaselines && plan.adoBaselines[String(id)];
  const baseline = existing || {
    rev: Number(item.rev),
    workItemType: workItemType,
    values: { title: title }
  };
  const link = normalizeLink({
    workItemId: id,
    workItemType: workItemType,
    datesAssumed: false
  });
  const saved = options.store.updateAssignment(assignment.id, { link: link, baseline: baseline });
  const person = (plan.people || []).filter(function (candidate) {
    return candidate && candidate.id === assignment.personId;
  })[0];
  return {
    linked: true,
    assignment: saved,
    line: linkExistingLine({
      place: "assignment",
      workItemId: id,
      workItemType: workItemType,
      name: assignment.name,
      person: person ? person.name : "",
      project: project.name
    })
  };
}

/* --- unlinking a record from its work item -------------------------------- */

/*
 * Unlink: the record's link goes, and the shared baseline too when no other
 * link references that work item any more; everything else stays - the dates,
 * the share, the tags, the note and both ends exactly as they were.
 *
 * It deliberately makes no call and acquires no token. This is the action that has
 * to work when the work item is gone, when the account cannot read it, or when the link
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

  const linkedId = Number(unlinked.link.workItemId);
  const remainingAssignments = (plan.assignments || []).filter(function (candidate) {
    return candidate && !(place === "assignment" && candidate.id === record.id) &&
      candidate.link && Number(candidate.link.workItemId) === linkedId;
  }).length;
  const remainingProjects = (plan.projects || []).filter(function (candidate) {
    return candidate && !(place === "project" && candidate.id === record.id) &&
      candidate.link && Number(candidate.link.workItemId) === linkedId;
  }).length;
  return {
    unlinked: true,
    place: place,
    line: unlinkLine({
      place: place,
      workItemId: unlinked.link.workItemId,
      workItemType: unlinked.link.workItemType,
      name: record.name,
      person: person ? person.name : "",
      project: project ? project.name : "",
      remaining: remainingAssignments + remainingProjects,
      remainingAssignments: remainingAssignments,
      remainingProjects: remainingProjects
    })
  };
}

/*
 * A batch unlink: the same plan write a single unlink makes, over a named list
 * of Project and Assignment records, in one commit so the whole group is one
 * Undo step back. Every record is checked before anything is unlinked - a
 * missing record or one with no link refuses the whole batch, and no call to
 * Azure DevOps is made or a token acquired, exactly as for a single unlink.
 */
export function unlinkWorkItems(options) {
  const requested = Array.isArray(options && options.records) ? options.records : [];
  if (requested.length === 0) {
    throw new AdoError("A batch unlink names at least one record: an Assignment or a Project.", 400);
  }
  const plan = options.store.get();
  const seen = new Set();
  const entries = [];
  requested.forEach((entry) => {
    const raw = entry || {};
    const place = raw.place === "project"
      ? "project"
      : raw.place === "assignment" ? "assignment" : "";
    if (place === "") {
      throw new AdoError("An unlink names what it acts on: an Assignment or a Project.", 400);
    }
    const id = String(raw.id === undefined || raw.id === null ? "" : raw.id).trim();
    const key = place + ":" + id;
    if (seen.has(key)) return;
    seen.add(key);
    const list = place === "project" ? plan.projects : plan.assignments;
    const record = (list || []).filter((candidate) => candidate && candidate.id === id)[0];
    const what = place === "project" ? "Project" : "Assignment";
    if (!record) throw new AdoError("The plan has no " + what + " '" + id + "'.", 404);
    if (!record.link) {
      throw new AdoError(what + " '" + id +
        "' has no Azure DevOps work item behind it, so there is nothing to unlink", 400);
    }
    entries.push({ place: place, id: id });
  });
  const results = options.store.unlinkLinks(entries);
  const removed = new Set(results.map((entry) => entry.place + ":" + entry.id));
  const remainingLinks = [];
  (plan.projects || []).forEach((project) => {
    if (project && project.link && !removed.has("project:" + project.id)) {
      remainingLinks.push(Number(project.link.workItemId));
    }
  });
  (plan.assignments || []).forEach((assignment) => {
    if (assignment && assignment.link && !removed.has("assignment:" + assignment.id)) {
      remainingLinks.push(Number(assignment.link.workItemId));
    }
  });
  const remainingOf = (workItemId) => remainingLinks.filter((id) => id === Number(workItemId)).length;
  const projects = results.filter((entry) => entry.place === "project").length;
  const assignments = results.filter((entry) => entry.place === "assignment").length;
  return {
    unlinked: true,
    count: results.length,
    projects: projects,
    assignments: assignments,
    records: results.map((entry) => {
      const record = entry.place === "project"
        ? (plan.projects || []).filter((candidate) => candidate && candidate.id === entry.id)[0]
        : (plan.assignments || []).filter((candidate) => candidate && candidate.id === entry.id)[0];
      return {
        place: entry.place,
        id: entry.id,
        workItemId: entry.link.workItemId,
        workItemType: entry.link.workItemType,
        name: record ? record.name : "",
        remaining: remainingOf(entry.link.workItemId)
      };
    }),
    line: unlinkBatchLine({ count: results.length, projects: projects, assignments: assignments })
  };
}

/* --- syncing a plan with Azure DevOps ------------------------------------- */

/*
 * The sync: one work item is one group. A group is the shared baseline in
 * `plan.adoBaselines` plus its active (non-archived) linked records - a Project
 * link and every active linked Assignment on the item, or every active linked
 * Assignment on an item no Project links. Only the title is compared and
 * written: start/end dates, the iteration path and the owner are never compared,
 * conflicted or written.
 *
 * What is compared is the group's aggregate against the shared baseline: PACT's
 * title is the common non-empty name when every active linked record agrees,
 * otherwise PACT has no title opinion. An arriving ADO title renames every
 * active linked record and updates the baseline title. A both-sides difference
 * is one conflict per work item and field, keyed by `workItemId.field`.
 * PACT-to-ADO is one conditional JSON Patch per work item with the shared
 * baseline revision as its single test op; a 412 refuses that whole work item
 * and leaves all its records and baseline untouched.
 */

// The active linked work items, each as one group in the plan's own order: the
// Projects first, then the Assignments. An archived record is history rather
// than plan, so it is excluded from the active set and receives nothing.
//
// `workItemIds` restricts the run to the work items named, which is how a press
// on one row of the panel's list reads the same comparison as `Sync all`
// restricted to that item.
function syncGroups(plan, workItemIds) {
  const wanted = Array.isArray(workItemIds) && workItemIds.length > 0
    ? new Set(workItemIds.map(Number).filter(function (id) { return id > 0; }))
    : null;
  const groups = new Map();
  const add = function (kind, record) {
    const link = record.link;
    if (!link) return;
    const id = Number(link.workItemId);
    if (!(id > 0) || (wanted && !wanted.has(id))) return;
    if (!groups.has(id)) {
      const baselines = plan.adoBaselines && typeof plan.adoBaselines === "object" ? plan.adoBaselines : {};
      groups.set(id, {
        workItemId: id,
        records: [],
        baseline: baselines[String(id)] || null,
        mismatch: adoLinkGroupRefusal(plan, id)
      });
    }
    groups.get(id).records.push({ kind: kind, id: record.id, record: record, link: link });
  };
  (plan.projects || []).forEach(function (project) {
    if (project && !project.archived && project.link) add("project", project);
  });
  (plan.assignments || []).forEach(function (assignment) {
    if (assignment && !assignment.archived && assignment.link) add("assignment", assignment);
  });
  return Array.from(groups.values());
}

// What PACT holds in the compared field, as the diff reads it: the shared title
// opinion across the group. A Project's title is its name and an Assignment's
// is its name, so a group holding both agrees only when every one of them is the
// same non-empty trimmed name; otherwise PACT has no title opinion.
function pactSyncValues(group) {
  return { title: agreedTitle(group.records.map(function (entry) { return entry.record.name; })) };
}

// What the work item holds in the compared field: its title, trimmed.
function adoItemValues(item) {
  const fields = item.fields || {};
  return {
    type: String(fields[ADO_FIELDS.type] || "").trim(),
    title: String(fields[ADO_FIELDS.title] || "").trim()
  };
}

// The people and Projects a sync's lines name, by id, so the words are the ones
// the panel's own row would use.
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

// What a sync's lines call one linked record: its own name, and - for an
// Assignment - the Person and Project it sits on.
function syncEntryFacts(plan, entry) {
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

// One linked record as a conflict or refusal names it: the work it is, on whose
// row, and the item it is linked to.
function syncEntryLabel(plan, entry) {
  const facts = syncEntryFacts(plan, entry);
  const item = "#" + facts.workItemId;
  if (entry.kind === "project") return "Project \"" + entry.record.name + "\" (" + item + ")";
  const name = entry.record.name ? "\"" + entry.record.name + "\"" : "an unnamed Assignment";
  return name + " for " + (facts.person || "an unknown Person") + " on " +
    (facts.project || "an unknown Project") + " (" + item + ")";
}

// The label for one work-item group: exactly the record's own label when one
// record is linked, and the work item with its linked records named when several
// are.
function syncGroupLabel(plan, group) {
  if (group.records.length === 1) return syncEntryLabel(plan, group.records[0]);
  const parts = group.records.map(function (entry) {
    if (entry.kind === "project") return "Project \"" + entry.record.name + "\"";
    const facts = syncEntryFacts(plan, entry);
    const name = entry.record.name ? "\"" + entry.record.name + "\"" : "an unnamed Assignment";
    return name + " for " + (facts.person || "an unknown Person");
  });
  return "Work item #" + group.workItemId + " (" + parts.join(", ") + ")";
}

function syncGroupRecords(plan, group) {
  return group.records.map(function (entry) {
    const facts = syncEntryFacts(plan, entry);
    return {
      recordId: facts.recordId,
      kind: facts.place,
      label: syncEntryLabel(plan, entry),
      name: facts.name || "",
      person: facts.person,
      project: facts.project
    };
  });
}

function syncRowView(plan, row) {
  const group = row.group;
  const rep = group.records[0];
  return {
    workItemId: group.workItemId,
    recordId: rep.id,
    kind: rep.kind,
    label: syncGroupLabel(plan, group),
    records: syncGroupRecords(plan, group),
    fields: row.fields
  };
}

function syncRefusedView(plan, row, message) {
  const group = row.group;
  const rep = group.records[0];
  return {
    workItemId: group.workItemId,
    recordId: rep.id,
    kind: rep.kind,
    label: syncGroupLabel(plan, group),
    records: syncGroupRecords(plan, group),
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
    return adoUnauthorizedMessage("sync's write to work item " + id, true);
  }
  if (answer.status === 403) {
    return adoForbiddenMessage("sync's write to work item " + id, true);
  }
  if (answer.status === 404) {
    return "Azure DevOps has no work item " + id + " (404), so there is nothing to write to. " +
      "It may have been deleted.";
  }
  return "Azure DevOps answered " + answer.status + " for the write to work item " + id +
    ", so nothing was applied to it.";
}

// One row per linked work item, either its title diff or the reason it could
// not be read, in the plan's own order. A record whose item is gone is flagged
// apart; every other failure is a refusal. A legacy mismatched live group is
// refused here with its sentence and its baseline left alone.
async function readSyncRows(context) {
  const ask = context.groups.filter(function (group) {
    return !group.mismatch && group.baseline;
  }).map(function (group) { return group.workItemId; });
  await context.reader.read(ask);
  return context.groups.map(function (group) {
    if (group.mismatch) return { group: group, error: new AdoError(group.mismatch, 409) };
    if (!group.baseline) {
      return {
        group: group,
        error: new AdoError("Work item " + group.workItemId + " has no shared baseline in the plan, so " +
          "PACT cannot compare its title. Reload the plan or relink the record.", 409)
      };
    }
    const answer = context.reader.answered(group.workItemId);
    if (!answer || !answer.item) {
      const failure = (answer && answer.error) ||
        new AdoError("Azure DevOps did not answer for work item " + group.workItemId + ".", 502);
      // A 404 is the item being gone rather than an answer about it, so it is
      // flagged apart: the records and baseline are untouched, and the flag
      // carries the offer to unlink.
      if (failure instanceof AdoError && failure.status === 404) return { group: group, gone: failure };
      return { group: group, error: failure };
    }
    try {
      const item = answer.item;
      const ado = adoItemValues(item);
      const fields = diffLink(
        group.baseline.values,
        pactSyncValues(group),
        ado,
        SYNC_FIELDS
      );
      return { group: group, item: item, ado: ado, fields: fields };
    } catch (err) {
      return { group: group, error: err };
    }
  });
}

/*
 * The work item a run cannot read because it is gone, as one row carrying the
 * press that ends it. Nothing about the records or the baseline changes.
 */
function syncGoneView(plan, row) {
  const group = row.group;
  const rep = group.records[0];
  const facts = syncEntryFacts(plan, rep);
  const offer = goneOffer(facts);
  let message = offer.message;
  if (group.records.length > 1) {
    const type = String(rep.link.workItemType || "").trim();
    const item = (type === "" ? "work item" : type) + " #" + group.workItemId;
    message = item + " is not in Azure DevOps any more: it answered 404, so there is nothing to compare " +
      "its linked Assignments with. Nothing about any of them has changed - their dates are their own " +
      "and the baseline is exactly as it was - and Unlink removes one record's link and leaves " +
      "everything else in place.";
  }
  return {
    workItemId: group.workItemId,
    recordId: facts.recordId,
    kind: facts.place,
    label: syncGroupLabel(plan, group),
    message: message,
    offer: { kind: offer.kind, label: offer.label, recordId: offer.recordId, place: offer.place },
    records: group.records.map(function (entry) {
      const entryFacts = syncEntryFacts(plan, entry);
      const entryOffer = goneOffer(entryFacts);
      return {
        recordId: entryFacts.recordId,
        kind: entryFacts.place,
        label: syncEntryLabel(plan, entry),
        offer: {
          kind: entryOffer.kind,
          label: entryOffer.label,
          recordId: entryOffer.recordId,
          place: entryOffer.place
        }
      };
    })
  };
}

/*
 * Where each linked work item's chain now resolves, walked once per work item:
 * one move offer naming the target Project, applying to every active linked
 * Assignment not already on it, and one missing report when the plan has no
 * Project by that title. A chain that reaches no project level says nothing,
 * and a Project link is never re-parented: a group holding one offers no move,
 * because its Assignments must stay on the Project that links the item.
 */
async function readSyncMoves(plan, rows, options) {
  const moves = [];
  const missing = [];
  const walking = rows.filter(function (row) {
    return !row.error && !row.gone && row.group.records[0].kind === "assignment";
  });
  const chains = await parentChainsOf(walking.map(function (row) { return row.item; }), options.reader);
  walking.forEach(function (row) {
    const group = row.group;
    const walked = chains.get(Number(row.item.id)) || { chain: [], broken: null };
    if (walked.broken) return;
    const rep = group.records[0];
    const facts = syncEntryFacts(plan, rep);
    const offer = reparentOffer({
      place: "assignment",
      projectId: rep.record.projectId,
      project: facts.project,
      name: facts.name,
      person: facts.person,
      workItemId: group.workItemId,
      chain: walked.chain,
      projectLevels: options.mapping.projectLevels,
      projects: plan.projects
    });
    if (!offer) return;
    let message = offer.message;
    if (group.records.length > 1) {
      const names = group.records.length;
      message = offer.kind === "move"
        ? "Work item #" + group.workItemId + " now sits under a parent the mapping places in " + offer.to +
          ", so its " + names + " linked Assignments can move there from " +
          (offer.from === "" ? "their Project" : offer.from) +
          ". They move only when the sync is applied, and their dates, share, tags and note go with " +
          "them unchanged."
        : "Work item #" + group.workItemId + " now sits under " + offer.to +
          ", and the plan has no Project of that name at any level above it, so its " + names +
          " linked Assignments stay on " + (offer.from === "" ? "their Project" : offer.from) +
          " and nothing is moved. Add that Project, or rename one to match, then sync again: a sync " +
          "never invents a Project.";
    }
    const view = {
      workItemId: group.workItemId,
      recordId: rep.id,
      kind: "assignment",
      label: syncGroupLabel(plan, group),
      from: offer.from,
      to: offer.to,
      message: message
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
 * Read the plan's linked work items and compare each one's title with its shared
 * baseline. With `apply` absent or false this is only the preview: nothing is
 * written anywhere. `workItemIds`, when given, restricts the run to those work
 * items; a restricted run leaves the plan's `adoSync.at` alone.
 */
export async function syncPlan(options) {
  const plan = options.store.get();
  const mapping = plan.ado;
  if (!mapping) {
    throw new AdoError("The plan has no ADO mapping, so there is nothing to sync with. Give the URL and the " +
      "two lists of types in the settings under Settings, then press Save mapping.", 409);
  }
  const address = requireMappingAddress(mapping);
  const full = !(Array.isArray(options.workItemIds) && options.workItemIds.length > 0);
  const groups = syncGroups(plan, full ? null : options.workItemIds);
  if (full && groups.length === 0) {
    throw new AdoError("No record on the plan carries an Azure DevOps link, so there is nothing to sync. " +
      "Import a work item first: the link an import records is what a sync compares against.", 409);
  }
  if (!full && groups.length === 0) {
    const named = options.workItemIds.map(Number).filter(function (id) { return id > 0; });
    throw new AdoError("No record on the plan is linked to work item " + named.join(", ") +
      ", so there is nothing to sync for that row. The link may have been unlinked already.", 409);
  }
  const token = await requireToken(options);
  const base = address.organizationUrl;
  const projectName = address.project;
  const get = createGetter(options.fetchImpl, options.log, options.requestId);
  const send = createSender(options.fetchImpl, options.log, options.requestId);
  const reader = createItemReader({ base: base, project: projectName, get: get, token: token });
  const context = { groups: groups, reader: reader };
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
      moves: edges.moves,
      missing: edges.missing,
      gone: gone,
      refused: refusedViews()
    };
  }

  const resolutions = options.resolutions && typeof options.resolutions === "object" ? options.resolutions : {};
  const unresolved = [];
  const refused = refusedViews();
  const movesByItem = new Map(edges.moves.map(function (move) { return [Number(move.workItemId), move]; }));
  const updates = [];
  const baselines = [];
  let fromAdo = 0;
  let toAdo = 0;
  let moved = 0;

  for (const row of readable) {
    const group = row.group;
    const itemId = group.workItemId;
    const baseline = group.baseline;

    // What a person answered, applied only where the conflict is still there.
    const decided = [];
    row.fields.forEach(function (field) {
      if (field.outcome !== "conflict") {
        decided.push(field);
        return;
      }
      const choice = resolutions[itemId + "." + field.field];
      if (choice === "ado" || choice === "pact") {
        decided.push(Object.assign({}, field, { outcome: choice, answered: true }));
      } else {
        unresolved.push(Object.assign(syncRowView(plan, Object.assign({}, row, { fields: [] })), field));
      }
    });

    // Arriving values from ADO are validated before anything is applied: a blank
    // title refuses the whole work item and leaves every record and the
    // baseline alone.
    let nextTitle = baseline.values.title;
    let arrivingTitle = null;
    let refusedThis = false;
    decided.forEach(function (field) {
      if (field.outcome !== "ado") return;
      if (field.field === "title") {
        if (field.ado === null || field.ado === "") {
          refused.push(syncRefusedView(plan, row, "Azure DevOps holds no title for work item " + itemId +
            ", and an item needs one, so nothing was applied to it. Give it a title and sync again."));
          refusedThis = true;
          return;
        }
        arrivingTitle = field.ado;
        nextTitle = field.ado;
      }
    });
    if (refusedThis) continue;

    // The plan side: an arriving title sets the name of every active linked
    // Assignment in the group (or the Project).
    const recordUpdates = group.records.map(function (entry) {
      return { entry: entry, fields: {} };
    });
    if (arrivingTitle !== null) {
      recordUpdates.forEach(function (patch) { patch.fields.name = arrivingTitle; });
    }

    // PACT-to-ADO: one conditional patch per work item, its test op against the
    // shared baseline revision and the title as its only field. A 412 refuses
    // the whole work item.
    const writes = decided.filter(function (field) { return field.outcome === "pact"; });
    let rev = Number(row.item.rev) || 0;
    if (writes.length > 0) {
      const changes = writes.map(function (field) {
        return { field: ADO_FIELDS.title, value: syncValue(field.pact) };
      });
      const url = base + "/" + encodeURIComponent(projectName) + "/_apis/wit/workitems/" + itemId +
        "?api-version=" + ADO_API_VERSION;
      const answer = await send("PATCH", url, token, syncPatch(baseline.rev, changes), "application/json-patch+json");
      if (!carriedBody(answer.status)) {
        refused.push(syncRefusedView(plan, row, syncWriteRefusal(answer, itemId)));
        continue;
      }
      const patched = answerBody(answer, "work item " + itemId);
      const answered = Number(patched && patched.rev);
      // A comment is a revision too, so the baseline takes the revision of the
      // read that follows the write, and the patch's own answer only when that
      // read cannot be made.
      const after = Number(await readWorkItemRevision(base, projectName, itemId, send, token));
      const settled = Number.isInteger(after) && after > 0 ? after : answered;
      rev = Number.isInteger(answered) && answered > settled ? answered : settled;
      if (!Number.isInteger(rev) || rev < baseline.rev) {
        refused.push(syncRefusedView(plan, row, "Azure DevOps accepted the write to work item " + itemId +
          " without answering the revision it is at, so PACT cannot record the baseline. Read the item in " +
          "Azure DevOps before syncing again."));
        continue;
      }
      writes.forEach(function (field) { nextTitle = field.pact; });
      toAdo += writes.length;
    }

    // A move is applied to every active linked Assignment not already on the
    // target Project, in the same commit as every arriving value and baseline.
    const move = movesByItem.get(Number(itemId));
    if (move) {
      let anyMoved = false;
      group.records.forEach(function (entry, index) {
        if (entry.kind !== "assignment") return;
        if (entry.record.projectId === move.projectId) return;
        recordUpdates[index].fields.projectId = move.projectId;
        anyMoved = true;
      });
      if (anyMoved) moved += 1;
    }

    recordUpdates.forEach(function (patch) {
      if (Object.keys(patch.fields).length === 0) return;
      updates.push({ record: patch.entry.kind, id: patch.entry.id, fields: patch.fields });
    });

    const nextBaseline = { rev: rev, values: { title: nextTitle } };
    const type = String(baseline.workItemType || row.ado.type || "").trim();
    if (type !== "") nextBaseline.workItemType = type;
    baselines.push({ workItemId: itemId, baseline: nextBaseline });
    fromAdo += decided.filter(function (field) { return field.outcome === "ado"; }).length;
  }

  // One commit for the whole run: every arriving value and every shared baseline,
  // so the run is one Undo step back. A run that applied nothing writes nothing -
  // not even the instant. Only a full run records the instant.
  const recorded = (plan.adoSync && plan.adoSync.at) || "";
  if (fromAdo + toAdo + moved > 0) {
    const write = { updates: updates, baselines: baselines };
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
