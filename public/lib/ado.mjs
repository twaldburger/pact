/*
 * PACT's Azure DevOps connection: the mapping a plan carries, and the rules
 * around the access token that never leaves the server. Plain rules and no
 * imports, so the store's validation, the server's ADO calls and the panel word
 * the same refusal the same way - and `node --test` reads the same source the
 * browser does.
 *
 * Nothing here makes a network call or reads a secret. The plan's block holds
 * two addresses and two lists of type names, and a credential is refused rather
 * than stored; the access token is acquired from Azure CLI by lib/ado.mjs on
 * the server and kept in server memory only.
 */

// The Azure CLI resource for Azure DevOps, and the command PACT runs to get
// the signed-in user's access token. The resource is a fixed public GUID.
export const AZ_CLI_RESOURCE = "499b84ac-1321-427f-aa17-267ca6975798";
export const AZ_CLI_TOKEN_COMMAND =
  "az account get-access-token --resource " + AZ_CLI_RESOURCE + " --output json";

// What Azure CLI failures read as, shared so the server and its tests word
// them once. Raw stdout and stderr never reach any of these sentences.
export const AZ_CLI_MISSING_MESSAGE =
  "Azure CLI (az) was not found on PATH. Install Azure CLI, run az login in the " +
  "terminal that starts PACT, then try again.";
export const AZ_CLI_SIGN_IN_MESSAGE =
  "Azure CLI is not signed in, or its sign-in has expired. Run az login in the " +
  "terminal that starts PACT, then try again.";
export const AZ_CLI_TLS_MESSAGE =
  "Azure CLI could not verify a TLS certificate. Name the proxy's root CA in " +
  "REQUESTS_CA_BUNDLE for Azure CLI and in NODE_EXTRA_CA_CERTS for Node before " +
  "starting PACT.";

// The settings panel's read-only authentication note.
export const ADO_AUTH_NOTE =
  "PACT uses Azure CLI authentication. Run az login in the terminal that starts " +
  "PACT (before starting PACT if it is not signed in), then press Test connection.";

// ADO's own auth refusals, worded for the signed-in Azure CLI account. The
// read and write permissions differ, so the caller says which the refused call
// needed.
export function adoSignInRefusalMessage(what) {
  return "Azure DevOps did not accept the signed-in Azure CLI account: it redirected the " +
    "request for the " + what + " to its sign-in page. Run az login in the terminal that " +
    "starts PACT; the account needs Work Items (read) and Project and Team (read).";
}

export function adoUnauthorizedMessage(what, write) {
  return "Azure DevOps rejected the signed-in Azure CLI account (401) on the " + what +
    ": its sign-in may have expired, or it may not be allowed to " +
    (write ? "write work items" : "read work items") + ". Run az login in the terminal that starts PACT and try again.";
}

export function adoForbiddenMessage(what, write) {
  return "Azure DevOps refused the signed-in Azure CLI account the " + what + " (403). " +
    (write
      ? "The account may lack the Work Items (write) permission."
      : "The account may lack the Work Items (read) permission.");
}

// The block the plan carries, exactly these keys. The first two are the
// address, the two lists are ADO work-item type names, and the singular keys
// are the shape the build before the lists wrote: a plan carrying them is read
// as one-item lists, so no plan needs migrating.
export const ADO_ADDRESS_KEYS = ["organizationUrl", "project"];
export const ADO_LEVEL_LISTS = ["projectLevels", "assignmentLevels"];
export const ADO_LEGACY_LEVEL_KEYS = ["projectLevel", "assignmentLevel"];
// A tag level is no longer part of the mapping. An older plan may still carry
// one; it is accepted and left out of the block as it is stored, so a plan
// written here is never broken by a key this build has stopped using.
export const ADO_DROPPED_KEYS = ["tagLevel"];
export const ADO_KEYS = ADO_ADDRESS_KEYS.concat(ADO_LEVEL_LISTS, ADO_LEGACY_LEVEL_KEYS, ADO_DROPPED_KEYS);

// A key shaped like a secret. A plan is a file people share, so one of these
// inside the block is refused by name rather than quietly stored.
const CREDENTIAL_KEYS = [
  "token",
  "pat",
  "password",
  "passwd",
  "secret",
  "credential",
  "credentials",
  "accesstoken",
  "apitoken",
  "personalaccesstoken",
  "clientsecret"
];

export function isCredentialKey(key) {
  return CREDENTIAL_KEYS.includes(String(key).trim().toLowerCase());
}

// An organisation's address as it is stored: trimmed, with no trailing slash,
// so one address has one spelling in a file people compare.
export function trimOrganizationUrl(value) {
  return String(value === undefined || value === null ? "" : value).trim().replace(/\/+$/, "");
}

function isNonEmptyText(value) {
  return typeof value === "string" && value.trim() !== "";
}

/*
 * One URL in, the address pair out, through one strict https-only validator.
 *
 * The panel asks for a URL because that is what a person has to hand - the
 * browser bar, or a work item pasted out of a chat - while the plan stores the
 * two things every API call needs. Asking a person to cut their own URL into
 * two fields is where a wrong split fails at the worst moment: after a round
 * trip to ADO, in Test connection, rather than at the paste.
 *
 * The forms, all of them real:
 *
 *   https://dev.azure.com/{org}/{project}
 *   https://dev.azure.com/{org}                         (no project yet)
 *   https://{org}.visualstudio.com/{project}
 *   https://{org}.visualstudio.com/DefaultCollection/{project}
 *   https://dev.azure.com/{org}/{project}/_workitems/edit/{id}
 *
 * and the same deep links under a board or another ADO page. The project is a
 * path segment and never `_workitems` or `_boards`; a trailing slash and
 * `%20`-style encoding are normalised, so `PACT%20Lab` is the project
 * `PACT Lab`. Only https is read: plaintext http, user info, a port, a query
 * string, a fragment, a host that is neither dev.azure.com nor
 * {org}.visualstudio.com, and a path that is not an ADO organisation, project
 * or page address are all refused rather than coerced into one.
 *
 * A URL carrying no project is not an error: the organisation is read and the
 * project comes back empty, which `addressFromUrl` refuses - the panel asks for
 * one URL, so the project has to be in it.
 */
export const ADO_URL_SHAPES =
  "Paste https://dev.azure.com/<organisation>, https://dev.azure.com/<organisation>/<project>, " +
  "https://<organisation>.visualstudio.com/<project>, " +
  "https://<organisation>.visualstudio.com/DefaultCollection/<project>, " +
  "or a work item or board link below one of them.";

const DEV_AZURE_HOST = "dev.azure.com";
const VISUAL_STUDIO_SUFFIX = ".visualstudio.com";
const COLLECTION_SEGMENT = "defaultcollection";
// An organisation's name is a DNS label: ADO uses it as one.
const ORGANISATION_NAME = /^[a-z0-9][a-z0-9-]*$/i;
const URL_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
// ADO pages a project link may point at. Anything else below the project is an
// arbitrary path and is refused with the organisation address.
const ADO_PAGE_SEGMENTS = new Set([
  "_workitems",
  "_boards",
  "_queries",
  "_sprints",
  "_backlogs",
  "_iterations",
  "_releases",
  "_wiki",
  "_dashboards",
  "_pipelines",
  "_environments",
  "_analytics",
  "_settings",
  "_test"
]);

// What a failed read answers: no address, and the refusal with the shapes it
// would have accepted named, because "invalid URL" alone leaves a reader stuck.
function unreadable(reason) {
  return { organizationUrl: "", organization: "", project: "", refusal: reason + " " + ADO_URL_SHAPES };
}

function readable(organizationUrl, organization, project) {
  return { organizationUrl: organizationUrl, organization: organization, project: project, refusal: "" };
}

// A path as its segments, empty ones dropped, each one decoded: a project's
// name may be percent-encoded, and `PACT%20Lab` is `PACT Lab`.
function pathSegments(pathname) {
  return String(pathname || "")
    .split("/")
    .filter(function (segment) { return segment !== ""; })
    .map(function (segment) {
      try {
        return decodeURIComponent(segment);
      } catch (_) {
        return segment;
      }
    });
}

function pagePathAllowed(tail) {
  if (tail.length === 0) return true;
  return ADO_PAGE_SEGMENTS.has(String(tail[0]).toLowerCase());
}

/*
 * A pasted ADO address, read once: the host, the decoded path segments and the
 * refusal that says why PACT cannot read it. One definition of what an ADO
 * address is, shared by the mapping's URL reader and the work-item reader, so
 * a host the panel accepts for an organisation is a host it accepts for a work
 * item, and every rejected shape is rejected in the same place.
 */
function adoAddress(raw) {
  const text = String(raw === undefined || raw === null ? "" : raw).trim();
  if (text === "") return { refusal: "Enter the URL of your Azure DevOps organisation or project." };
  if (text.startsWith("//")) return { refusal: "That is not a URL." };
  const hasScheme = URL_SCHEME.test(text);
  let parsed;
  try {
    parsed = new URL(hasScheme ? text : "https://" + text);
  } catch (_) {
    return { refusal: "That is not a URL." };
  }
  if (parsed.protocol !== "https:") {
    return {
      refusal: "PACT reads Azure DevOps over https:// only, and '" +
        parsed.protocol.replace(/:$/, "") + "://' is not https."
    };
  }
  const rest = hasScheme ? text.slice(text.indexOf("://") + 3) : text;
  const authority = rest.split(/[/?#]/, 1)[0] || "";
  // The URL's authority must be exactly the host: no credentials before it and
  // no port after it. Reading parsed.username or parsed.port alone misses an
  // empty user info marker and a default port, so the raw authority is checked.
  if (authority.indexOf("@") !== -1 || parsed.username !== "" || parsed.password !== "") {
    return { refusal: "An Azure DevOps URL must not carry a user name or password." };
  }
  if (authority.indexOf(":") !== -1 || parsed.port !== "") {
    return { refusal: "An Azure DevOps URL must not name a port." };
  }
  if (text.indexOf("?") !== -1 || text.indexOf("#") !== -1 || parsed.search !== "" || parsed.hash !== "") {
    return { refusal: "An Azure DevOps URL must not carry a query string or a fragment." };
  }
  const host = parsed.hostname.toLowerCase();
  // A host is letters, digits, dots and hyphens. Anything else - a sentence
  // with spaces in it, most of all - is prose that happened to parse, and is
  // refused as prose rather than quoted back as if it were a host.
  if (!/^[a-z0-9.-]+$/.test(host)) return { refusal: "That is not a URL." };
  return {
    host: host,
    segments: pathSegments(parsed.pathname),
    refusal: ""
  };
}

export function readAdoUrl(text) {
  const raw = String(text === undefined || text === null ? "" : text).trim();
  if (raw === "") return unreadable("Enter the URL of your Azure DevOps organisation or project.");
  const address = adoAddress(raw);
  if (address.refusal) return unreadable(address.refusal);
  const host = address.host;
  const segments = address.segments;

  if (host === DEV_AZURE_HOST) {
    const organization = String(segments[0] || "").toLowerCase();
    if (!ORGANISATION_NAME.test(organization)) {
      return unreadable("https://dev.azure.com/ needs the organisation's name after it.");
    }
    const rest = segments.slice(1);
    let project = "";
    if (rest.length > 0) {
      if (rest[0].charAt(0) === "_") {
        return unreadable("The URL needs the project's name before its pages.");
      }
      project = rest[0];
      if (!pagePathAllowed(rest.slice(1))) {
        return unreadable("The path after the project is not an Azure DevOps page PACT reads.");
      }
    }
    return readable("https://" + DEV_AZURE_HOST + "/" + organization, organization, project);
  }

  if (host.endsWith(VISUAL_STUDIO_SUFFIX)) {
    const organization = host.slice(0, -VISUAL_STUDIO_SUFFIX.length).toLowerCase();
    if (!ORGANISATION_NAME.test(organization)) {
      return unreadable("PACT reads 'dev.azure.com' and '<organisation>.visualstudio.com' " +
        "addresses, and '" + host + "' is neither.");
    }
    let rest = segments;
    if (rest[0] && rest[0].toLowerCase() === COLLECTION_SEGMENT) rest = rest.slice(1);
    let project = "";
    if (rest.length > 0) {
      if (rest[0].charAt(0) === "_") {
        return unreadable("The URL needs the project's name before its pages.");
      }
      project = rest[0];
      if (!pagePathAllowed(rest.slice(1))) {
        return unreadable("The path after the project is not an Azure DevOps page PACT reads.");
      }
    }
    return readable("https://" + organization + VISUAL_STUDIO_SUFFIX, organization, project);
  }

  return unreadable("PACT reads 'dev.azure.com' and '<organisation>.visualstudio.com' " +
    "addresses, and '" + host + "' is neither.");
}

/*
 * The address pair as the URL the panel shows, so a stored mapping reads as one
 * URL and a paste of it reads back to the same pair.
 */
export function adoUrlFor(input) {
  const block = input || {};
  const base = trimOrganizationUrl(block.organizationUrl);
  const project = String(block.project === undefined || block.project === null ? "" : block.project).trim();
  if (base === "") return "";
  return project === "" ? base : base + "/" + encodeURIComponent(project);
}

// What a URL with no project is refused with. The panel's one address field is
// a URL, so an address too short to call anything is said here rather than
// waiting for a round trip to ADO to fail on a missing project.
export const ADO_PROJECT_IN_URL =
  "The URL must name the project as well: https://dev.azure.com/<organisation>/<project>.";

/*
 * The URL read as the address pair every call needs, or the refusal. This is
 * the panel's only address input, so a URL naming no project is refused here.
 * A refusal from the parser is passed through untouched: one set of accepted
 * shapes, worded once.
 */
export function addressFromUrl(text) {
  const reading = readAdoUrl(text);
  if (reading.refusal !== "") return reading;
  if (reading.project === "") {
    return { organizationUrl: reading.organizationUrl, organization: reading.organization, project: "", refusal: ADO_PROJECT_IN_URL };
  }
  return reading;
}

/*
 * The strict refusal for a stored organisation address: https only, the ADO
 * host allowlist, no user info, no port, no query, no fragment, and no project
 * path (the project is the mapping's own field).
 */
function organizationAddressRefusal(value) {
  const raw = trimOrganizationUrl(value);
  if (raw === "") return "The organisation address is required, as https://dev.azure.com/<organisation>.";
  if (!/^https:\/\//i.test(raw)) {
    return "The organisation address must start https://, as https://dev.azure.com/<organisation>.";
  }
  const reading = readAdoUrl(raw);
  if (reading.refusal !== "") return reading.refusal;
  if (reading.project !== "") {
    return "The organisation address must name only the organisation, as https://dev.azure.com/<organisation>, without a project path.";
  }
  return "";
}

/*
 * The mapping's two address fields read as one canonical pair, or the refusal.
 * Shared by server routes, plan validation and every ADO operation before a
 * token is acquired or a request is made.
 */
export function readAdoAddress(input) {
  const block = input || {};
  const organizationUrl = trimOrganizationUrl(block.organizationUrl);
  const refusal = organizationAddressRefusal(organizationUrl);
  if (refusal !== "") return { organizationUrl: "", organization: "", project: "", refusal: refusal };
  const project = String(block.project === undefined || block.project === null ? "" : block.project).trim();
  if (project === "") {
    return { organizationUrl: "", organization: "", project: "", refusal: "The ADO project name is required." };
  }
  const reading = readAdoUrl(organizationUrl);
  return {
    organizationUrl: reading.organizationUrl,
    organization: reading.organization,
    project: project,
    refusal: ""
  };
}

/*
 * What the panel's two mapping rows say on hover, one sentence each. They are
 * titles rather than on-screen lines because the panel's owner asked for the
 * explanation to be on hover and the rows to be named after PACT's own things:
 * each value is a list of ADO work-item type names, so the label only has to
 * say which PACT thing they produce.
 */
export const ADO_ROW_TIPS = {
  project: "The ADO work-item types that become PACT Projects; every type here must rank " +
    "above every type on the Assignment row.",
  assignment: "The ADO work-item types that become PACT Assignments - the levels that carry a " +
    "person and their time."
};
/*
 * The address pair: what the panel's two text fields hold and what a test
 * connection needs before it can call anything. Returns the refusals as plain
 * sentences, or an empty array when the addresses may be used.
 */
export function addressRefusals(input) {
  const block = input || {};
  const errors = [];
  if (!isNonEmptyText(block.organizationUrl)) {
    errors.push("The organisation address is required, as https://dev.azure.com/<organisation>.");
  } else {
    const refusal = organizationAddressRefusal(block.organizationUrl);
    if (refusal !== "") errors.push(refusal);
  }
  if (!isNonEmptyText(block.project)) errors.push("The ADO project name is required.");
  return errors;
}

/*
 * One list of the mapping, read from the plural key the plan stores now or from
 * the singular key the build before it wrote. A mapping names ADO work-item
 * types, so a list is trimmed, a blank name is dropped and a repeated name is
 * kept once - and a bare string is read as the one-item list it means, which is
 * what lets a legacy block travel through the same rules.
 */
function levelNames(block, listKey, slotKey) {
  const source = block || {};
  const given = source[listKey] !== undefined && source[listKey] !== null
    ? source[listKey]
    : source[slotKey];
  const list = given === undefined || given === null ? [] : Array.isArray(given) ? given : [given];
  const names = [];
  list.forEach(function (name) {
    const text = isNonEmptyText(name) ? name.trim() : "";
    if (text !== "" && !names.includes(text)) names.push(text);
  });
  return names;
}

// What a list of the mapping is for, said in the sentence an empty one is
// refused with: a list is refused for having nothing in it, and the reason is
// what its types produce on the plan, not that a field is empty.
export function emptyListRefusal(listKey) {
  if (listKey === "projectLevels") {
    return "ado.projectLevels must name at least one work-item type: the ADO types whose " +
      "items become PACT Projects.";
  }
  return "ado.assignmentLevels must name at least one work-item type: the ADO types whose " +
    "items become PACT Assignments.";
}

// The names as prose, the way a refusal and a status line say them: 'Epic',
// 'Epic and Initiative', 'Epic, Initiative and Feature'.
export function listWords(names) {
  const list = (Array.isArray(names) ? names : []).filter(function (name) {
    return isNonEmptyText(name);
  });
  if (list.length === 0) return "none";
  if (list.length === 1) return list[0];
  return list.slice(0, -1).join(", ") + " and " + list[list.length - 1];
}

/*
 * The plan's `ado` block, checked for shape. Optional in a plan: a plan without
 * one is a plan without a connection. Both lists are required and neither may
 * be empty, because a mapping that names no type produces no record; a singular
 * slot from an older plan is read as the one-item list it means; and a tag
 * level is no longer validated at all - it is accepted and left out when the
 * block is stored. What this cannot check is the type names' ranks, which only
 * the instance knows - `mappingRefusal` does that against what a test
 * connection read.
 */
export function adoRefusals(block) {
  if (!block || typeof block !== "object" || Array.isArray(block)) return ["ado must be an object"];
  const errors = [];
  Object.keys(block).forEach(function (key) {
    if (isCredentialKey(key)) {
      errors.push("ado must never carry a credential: remove ado." + key +
        " - PACT never stores a credential in the plan");
    } else if (!ADO_KEYS.includes(key)) {
      errors.push("ado has an unknown field '" + key + "'");
    }
  });
  addressRefusals(block).forEach(function (message) { errors.push(message); });
  [
    { listKey: "projectLevels", slotKey: "projectLevel" },
    { listKey: "assignmentLevels", slotKey: "assignmentLevel" }
  ].forEach(function (setting) {    const given = block[setting.listKey];
    if (given === undefined || given === null) {
      // No plural key: an older block's singular one is a list of one, and a
      // block with neither has an empty list and is refused for it.
      if (levelNames(block, setting.listKey, setting.slotKey).length === 0) {
        errors.push(emptyListRefusal(setting.listKey));
      }
      return;
    }
    if (!Array.isArray(given)) {
      errors.push("ado." + setting.listKey + " must be a list of work-item type names");
    } else if (given.length === 0) {
      errors.push(emptyListRefusal(setting.listKey));
    } else if (given.some(function (name) { return !isNonEmptyText(name); })) {
      errors.push("ado." + setting.listKey + " must hold work-item type names, and nothing blank");
    }
  });
  return errors;
}

// The block as it is stored: the address trimmed, each list trimmed and deduped
// in the order it was given, and a singular slot read as the list of one it
// means. A tag level - the key this build no longer uses - is not carried.
export function normalizeAdo(block) {
  const trimmed = trimOrganizationUrl(block.organizationUrl);
  const reading = readAdoUrl(trimmed);
  return {
    organizationUrl: reading.refusal === "" ? reading.organizationUrl : trimmed,
    project: String(block.project).trim(),
    projectLevels: levelNames(block, "projectLevels", "projectLevel"),
    assignmentLevels: levelNames(block, "assignmentLevels", "assignmentLevel")
  };
}

// The two lists of a mapping, whatever shape it was handed in.
export function mappingLevels(mapping, listKey) {
  const slotKey = listKey === "projectLevels" ? "projectLevel" : "assignmentLevel";
  return levelNames(mapping, listKey, slotKey);
}

/*
 * The instance's own backlog levels, from `GET .../_apis/work/backlogs`: one
 * number per work-item type, higher meaning a higher level, which is the whole
 * rule the mapping's slots are checked by. A type listed on two levels keeps
 * its highest rank, and a level without a usable rank adds none.
 */
export function typeRanks(backlogs) {
  const levels = Array.isArray(backlogs && backlogs.value) ? backlogs.value : [];
  const found = new Map();
  levels.forEach(function (level) {
    const rank = Number(level && level.rank);
    if (!Number.isFinite(rank)) return;
    const types = Array.isArray(level.workItemTypes) ? level.workItemTypes : [];
    types.forEach(function (type) {
      const name = type && isNonEmptyText(type.name) ? type.name.trim() : "";
      if (!name) return;
      if (!found.has(name) || found.get(name) < rank) found.set(name, rank);
    });
  });
  return Array.from(found, function (entry) { return { name: entry[0], rank: entry[1] }; })
    .sort(function (a, b) { return b.rank - a.rank || a.name.localeCompare(b.name); });
}

// The type names `GET .../_apis/wit/workitemtypes` reports, in the order it
// reports them: what the panel's lists may offer, ranked or not.
export function reportedTypes(types) {
  const list = Array.isArray(types && types.value) ? types.value : [];
  return list
    .map(function (type) { return isNonEmptyText(type && type.name) ? type.name.trim() : ""; })
    .filter(function (name) { return name !== ""; });
}

export function levelRank(ranks, name) {
  const found = (ranks || []).filter(function (type) { return type && type.name === name; })[0];
  return found ? found.rank : null;
}

/*
 * The one rule the lists are checked by, against what the instance reported:
 * every name in each list must be a type the instance ranks, and every
 * assignment type must rank below every project type - `min(project ranks) >
 * max(assignment ranks)`. The refusal names the offending pair with both of
 * their ranks, because "not allowed" alone leaves a reader guessing which of
 * the names to change.
 */
export function mappingRefusal(mapping, instance) {
  const ranks = (instance && instance.ranks) || [];
  const projects = mappingLevels(mapping, "projectLevels");
  const assignments = mappingLevels(mapping, "assignmentLevels");
  for (const name of projects) {
    if (levelRank(ranks, name) === null) {
      return "This instance gives no backlog level to the project type '" + name +
        "'; choose a type the instance ranks.";
    }
  }
  for (const name of assignments) {
    if (levelRank(ranks, name) === null) {
      return "This instance gives no backlog level to the assignment type '" + name +
        "'; choose a type the instance ranks.";
    }
  }
  // An empty list is refused by shape before a save gets here; the guard keeps
  // the arithmetic below honest for a caller that skipped that check.
  if (projects.length === 0 || assignments.length === 0) return null;
  const lowestProject = projects
    .map(function (name) { return { name: name, rank: levelRank(ranks, name) }; })
    .reduce(function (low, entry) { return entry.rank < low.rank ? entry : low; });
  const highestAssignment = assignments
    .map(function (name) { return { name: name, rank: levelRank(ranks, name) }; })
    .reduce(function (high, entry) { return entry.rank > high.rank ? entry : high; });
  if (lowestProject.rank <= highestAssignment.rank) {
    return "The project type '" + lowestProject.name + "' (rank " + lowestProject.rank +
      ") must be a higher level than the assignment type '" + highestAssignment.name +
      "' (rank " + highestAssignment.rank + "): every assignment type has to rank below every " +
      "project type.";
  }
  return null;
}

/* --- the two doors -------------------------------------------------------
 *
 * The connection has two surfaces, and each holds one kind of thing: the
 * settings - the URL and the mapping's two lists - live under Settings, and the
 * operations - the import and the sync - open from a button in the top bar.
 * The button is always in the bar, so it is always found, and it is withheld
 * until an operation could actually work: a mapping in the plan. Azure CLI
 * authentication is acquired on demand and its failures surface on the press,
 * so no CLI state withholds the door.
 *
 * The words are here rather than in the browser because a reason is a rule.
 */
export const ADO_CONNECT_FIRST =
  "Connect PACT to Azure DevOps first: Settings then Azure DevOps\u2026";

/*
 * The presses that reach Azure DevOps: the whole of the egress, as data. A call
 * is made only in answer to one of these, never on a timer and never in the
 * background. The list lives here rather than in prose because three documents
 * make the same promise - the README, the glossary and the feature reference -
 * and one list quoted three times cannot drift the way three descriptions can.
 *
 * Opening the settings panel is deliberately absent: it reads the plan's
 * mapping only, never Azure DevOps and never Azure CLI. Test connection is the
 * explicit check.
 */
export const ADO_EGRESS_ACTIONS = Object.freeze([
  "Test connection",
  "Save mapping",
  "an import",
  "linking an existing Assignment",
  "a sync",
  "a write back",
  "picking the ADO stack rank sort"
]);

// A mapping is in the plan when the store would accept it: the address pair
// and the two levels an Assignment is drawn from. The tag level is optional
// there, so it is optional here too.
export function adoMappingInPlan(mapping) {
  return !!mapping && adoRefusals(mapping).length === 0;
}

/*
 * The operation surface's state: whether it may be opened, and what the bar's
 * button says about it. `missing` names what is absent - `mapping` or nothing -
 * so a caller can say it without parsing a sentence, and `title` is the whole
 * of that sentence: what opening it offers when it may be opened, and why it
 * may not when it may not.
 */
export function adoOperationState(mapping) {
  if (adoMappingInPlan(mapping)) {
    return { enabled: true, missing: "", title: "Import a work item from Azure DevOps" };
  }
  return { enabled: false, missing: "mapping", title: ADO_CONNECT_FIRST };
}

/* --- the panel's status lines --------------------------------------------
 *
 * The panel draws an authentication note under its form, the extra certificates
 * when there are any, and the connection's line once a test has run. The note
 * and the certificate line are neutral; the connection's is toned: a good one
 * reads in --ok and a failed one in --signal. Both the words and the class that
 * colours them are worded here, so a test holds each state to the line and the
 * class it draws, and no component names either colour.
 */
const LINE_CLASS = "panel__sub ado__line";

function line(kind, text, title, tone) {
  return {
    text: text,
    title: title || "",
    className: LINE_CLASS + " " + kind + (tone ? " is-" + tone : "")
  };
}

// The read-only authentication note: neutral, always drawn.
export function authenticationNoteLine() {
  return line("ado__authnote", ADO_AUTH_NOTE);
}

// The extra certificates line: drawn only when the server started with
// NODE_EXTRA_CA_CERTS set, in the same neutral style as the note.
export function extraCertificatesLine(path) {
  const value = typeof path === "string" ? path.trim() : "";
  if (value === "") return null;
  return line("ado__certificates", "Extra certificates loaded from " + value + ".");
}

/*
 * The connection's line: nothing until a test has run, the outcome when it has.
 * `test` is `null` before the first press, `{ ok: true, project, team, types,
 * status }` after a success and `{ ok: false, message }` after a failure. A
 * success states the project, its team and each backlog type with its rank -
 * what the mapping rows are chosen from, and why the line is worded that way
 * rather than as a bare "connected". The status code is the line's `title`
 * and never its words.
 */
export function connectionLine(test) {
  if (!test) return null;
  if (test.ok) {
    const ranks = (test.types || []).map((type) => type.name + " " + type.rank);
    return line(
      "ado__connection",
      "Connected to " + test.project + " (" + test.team + "): " + ranks.join(", ") + ".",
      test.status ? "Azure DevOps answered " + test.status + "." : "",
      "ok"
    );
  }
  return line("ado__connection", test.message || "Could not connect to Azure DevOps.", "", "failed");
}

/*
 * --- importing one work item ---------------------------------------------
 *
 * An import reads one work item and puts it on the grid: a Person's row from
 * the item's AssignedTo, a Project from its parents through the mapping, an
 * Assignment's dates from ADO's own or from the plan's rules, and a Link
 * carrying the baseline that a later sync compares against.
 *
 * The rules live here rather than in the server so the same source decides
 * them for the browser, the server and `node --test`: what a work-item link
 * looks like, which date field a type carries, who an AssignedTo is, which
 * ancestor is the Project, where a block goes when ADO has no dates, and the
 * shape of the baseline. Nothing here makes a network call.
 */

/*
 * The work-item fields an import reads, by their reference names rather than
 * their captions: a process template may relabel a field, and the reference
 * name is what survives that.
 *
 * `System.State` is deliberately not one of them. PACT plans time, not work
 * state: a closed item keeps its Assignment and is reported nowhere, so naming
 * the field here would only give a later reader a way to read it.
 */
export const ADO_FIELDS = Object.freeze({
  title: "System.Title",
  type: "System.WorkItemType",
  assignedTo: "System.AssignedTo",
  parent: "System.Parent",
  iterationPath: "System.IterationPath",
  rev: "System.Rev",
  startDate: "Microsoft.VSTS.Scheduling.StartDate",
  stackRank: "Microsoft.VSTS.Common.StackRank",
  backlogPriority: "Microsoft.VSTS.Common.BacklogPriority"
});

/*
 * The end date is two different reference names on one instance, which is the
 * spike's finding and the reason this is resolved per type rather than held as
 * one constant: Epic and Feature end in a TargetDate, User Story and Task in a
 * FinishDate, and a Bug carries neither. A type with no end field is not an
 * error - it is an item with no dates, which the assumed rule already covers.
 */
export const END_DATE_FIELDS = Object.freeze({
  Epic: "Microsoft.VSTS.Scheduling.TargetDate",
  Feature: "Microsoft.VSTS.Scheduling.TargetDate",
  "User Story": "Microsoft.VSTS.Scheduling.FinishDate",
  Task: "Microsoft.VSTS.Scheduling.FinishDate"
});

// The two scheduling fields a work-item type carries: the start date every
// type shares, and the end date its own type decides.
export function schedulingFields(type) {
  const name = String(type === undefined || type === null ? "" : type).trim();
  return {
    start: ADO_FIELDS.startDate,
    end: Object.prototype.hasOwnProperty.call(END_DATE_FIELDS, name) ? END_DATE_FIELDS[name] : ""
  };
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function isDateText(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(Date.UTC(+value.slice(0, 4), +value.slice(5, 7) - 1, +value.slice(8, 10)));
  return date.getUTCFullYear() + "-" + pad2(date.getUTCMonth() + 1) + "-" + pad2(date.getUTCDate()) === value;
}

function dateFromISO(iso) {
  return new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)));
}

function isoFromDate(date) {
  return date.getUTCFullYear() + "-" + pad2(date.getUTCMonth() + 1) + "-" + pad2(date.getUTCDate());
}

function addDays(iso, n) {
  return isoFromDate(new Date(dateFromISO(iso).getTime() + n * 86400000));
}

// A month added or taken with the day clamped to the target month's length, so
// moving a month back from the 31st lands on the 30th rather than sliding into
// the month after it.
function addMonths(iso, n) {
  const date = dateFromISO(iso);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + n;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return isoFromDate(new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), last))));
}

/*
 * The date part of a value ADO gave, read in UTC.
 *
 * ADO answers a date field as an instant, not as a day - `2026-01-05T00:00:00Z`,
 * or whatever local midnight was sent - so PACT takes the date part in a stated
 * zone rather than pretending the instant is a date. UTC is that zone, and it is
 * the same rule the iteration dates are read by: formatting the instant in this
 * machine's local time would move the day for any offset west of Greenwich and
 * place the block in the wrong sprint.
 */
export function datePart(value) {
  const text = String(value === undefined || value === null ? "" : value).trim();
  const match = /^(\d{4}-\d{2}-\d{2})(?:$|[T ])/.exec(text);
  if (!match || !isDateText(match[1])) return "";
  return match[1];
}

/*
 * The work item a paste means: its id, or the refusal that says what a paste
 * may be. Two forms are read, because those are the two forms a person has to
 * hand - the bare id from a chat message, and the browser's own work-item link.
 *
 *   12345
 *   #12345
 *   https://dev.azure.com/{org}/{project}/_workitems/edit/12345
 *   https://{org}.visualstudio.com/DefaultCollection/{project}/_workitems/edit/12345
 *
 * The whole link goes through the same strict https-only address reader as the
 * organisation URL, so a host, scheme, user info, port, query, fragment or
 * path it refuses is refused here too, with the same sentence. `_workitems` is
 * ADO's own page name, always written with a leading underscore, so no project
 * name is ever mistaken for it.
 */
export const ADO_WORK_ITEM_SHAPES =
  "Paste a work-item id such as 12345, or a work-item link such as " +
  "https://dev.azure.com/<organisation>/<project>/_workitems/edit/12345.";

function workItemRefusal(reason) {
  return { id: 0, refusal: reason + " " + ADO_WORK_ITEM_SHAPES };
}

export function readWorkItemId(text) {
  const raw = String(text === undefined || text === null ? "" : text).trim();
  if (raw === "") return workItemRefusal("Enter a work item id or link.");
  const bare = /^#?(\d{1,9})$/.exec(raw);
  if (bare) {
    const id = Number(bare[1]);
    // Zero is no id at all, and ADO numbers its work items from one.
    return id > 0 ? { id: id, refusal: "" } : workItemRefusal("A work item id starts at 1.");
  }
  const address = adoAddress(raw);
  if (address.refusal) return workItemRefusal(address.refusal === "Enter the URL of your Azure DevOps organisation or project."
    ? "That is not a work item id or link."
    : address.refusal);
  const reading = readAdoUrl(raw);
  if (reading.refusal !== "") return workItemRefusal(reading.refusal);
  const at = address.segments.findIndex(function (segment) {
    return segment.toLowerCase().indexOf("_workitems") === 0;
  });
  if (at !== -1) {
    // Below `_workitems`, the id is the one number-segment there is: the page
    // name `edit` sits between it and `_workitems`, so a segment of digits is
    // looked for rather than a fixed offset.
    const digits = address.segments.slice(at + 1).filter(function (segment) {
      return segment.toLowerCase() !== "edit";
    }).filter(function (segment) {
      return /^\d{1,9}$/.test(segment);
    })[0];
    if (digits) return { id: Number(digits), refusal: "" };
  }
  return workItemRefusal("That link names no work item.");
}

/*
 * Who the item is assigned to, as the three answers PACT can act on.
 *
 * A Person is matched by email - ADO's `uniqueName` - and never by display
 * name: "Anna Meier" and "Meier, Anna (EXT)" are one person and no string
 * comparison can know that, while the email is the instance's own identifier
 * for them. An identity with no email is a group (or an answer too old to carry
 * the mailbox), and there is nothing to match; an absent one is work nobody
 * owns, which also cannot be placed.
 */
export function assignedIdentity(fields) {
  const value = (fields || {})[ADO_FIELDS.assignedTo];
  if (value === undefined || value === null || value === "") {
    return { kind: "unassigned", name: "", email: "" };
  }
  if (typeof value === "string") {
    return { kind: "group", name: value.trim(), email: "" };
  }
  const name = typeof value.displayName === "string" ? value.displayName.trim() : "";
  const email = typeof value.uniqueName === "string" ? value.uniqueName.trim() : "";
  if (email === "") return { kind: "group", name: name, email: "" };
  return { kind: "person", name: name, email: email };
}

// Every live Person carrying an email. Archived People are not matched: work
// does not land on somebody the plan has put away. Email is compared without
// case, because a mailbox is not case-sensitive.
export function peopleForEmail(people, email) {
  const wanted = String(email === undefined || email === null ? "" : email).trim().toLowerCase();
  if (wanted === "") return [];
  return (people || []).filter(function (person) {
    return person && !person.archived && typeof person.email === "string" &&
      person.email.trim().toLowerCase() === wanted;
  });
}

// The one live Person carrying an email, or null when none or more than one
// does. A legacy plan may hold two live People with one email; refusing to pick
// between them is the honest answer rather than silently taking the first.
export function personForEmail(people, email) {
  const matches = peopleForEmail(people, email);
  return matches.length === 1 ? matches[0] : null;
}

// The refusal an import earns when ADO's owner matches more than one live
// Person on a legacy plan: it does not guess which one the work belongs to.
export function ambiguousEmailRefusal(facts) {
  const f = facts || {};
  const id = f.workItemId;
  const title = String(f.title || "").trim();
  const assignee = f.assignee || {};
  const who = String(assignee.name || "").trim() === ""
    ? String(assignee.email || "").trim()
    : String(assignee.name).trim() + " <" + String(assignee.email || "").trim() + ">";
  const names = (Array.isArray(f.people) ? f.people : []).map(function (person) {
    return String((person && person.name) || "").trim();
  }).filter(function (name) { return name !== ""; }).join(", ");
  return "Work item " + id + (title === "" ? "" : " (\"" + title + "\")") +
    " is assigned to " + who + ", an email shared by more than one live Person on the plan" +
    (names === "" ? "" : " (" + names + ")") +
    ". Give each live Person a distinct email, then import it again.";
}

// The live Project with a name, matched without case and without surrounding
// spaces: the ADO title is copied as it reads, and a trailing space in a title
// is no reason to refuse an import.
export function projectForTitle(projects, title) {
  const wanted = String(title === undefined || title === null ? "" : title).trim().toLowerCase();
  if (wanted === "") return null;
  return (projects || []).filter(function (project) {
    return project && !project.archived && String(project.name || "").trim().toLowerCase() === wanted;
  })[0] || null;
}

// The parent a work item points at: the `System.Parent` field, or, where the
// template does not carry it, the hierarchy-reverse relation ADO also answers
// with. Zero means the item sits at the top of its tree.
export function parentIdOf(item) {
  const fields = (item && item.fields) || {};
  const direct = Number(fields[ADO_FIELDS.parent]);
  if (Number.isInteger(direct) && direct > 0) return direct;
  const relations = Array.isArray(item && item.relations) ? item.relations : [];
  const up = relations.filter(function (relation) {
    return relation && relation.rel === "System.LinkTypes.Hierarchy-Reverse" &&
      typeof relation.url === "string";
  })[0];
  if (!up) return 0;
  const match = /\/(\d+)\/?$/.exec(up.url);
  return match ? Number(match[1]) : 0;
}

function chainSummary(chain) {
  return chain.map(function (entry) {
    return String(entry.type || "").trim() + " '" + String(entry.title || "").trim() + "'";
  }).join(", ");
}

/*
 * The Project from the chain of ancestors above the item.
 *
 * The mapping lists the work-item types a PACT Project comes from, and the
 * position of a type in the hierarchy is its level, so the Project is the
 * **nearest** ancestor whose type is in that list **whose title is a live
 * Project on the plan**. A project level the plan does not have yet is walked
 * past rather than blocking the walk: the work still sits inside the Project
 * above it, and refusing there would turn a plan that is merely behind into an
 * import that cannot be made at all. Depth is unbounded - a Theme above an
 * Initiative above an Epic resolves to whichever of them exists - and the
 * levels stepped over come back as `skipped`, nearest first, so the line a
 * person reads can say which level is missing and where the work went instead.
 *
 * Only types in that list are candidates: a title that happens to match an
 * ancestor of some other type is not a Project, so the mapping stays the
 * authority on what a Project is. The live Projects are passed in - the caller
 * holds the plan - because the answer depends on the plan, and import, the
 * sync's re-parenting offer and the command line must all ask one walk.
 *
 * The item itself is never its own container: an item whose own type is one of
 * the project levels does not reach here at all, because `importLevel` sends it
 * down the path that makes it a Project of its own.
 *
 * A chain with no Project anywhere above refuses, naming every level it walked
 * and the levels it was looking for: an import that guessed a Project would put
 * real work in the wrong place.
 */
export function projectFromChain(chain, projectLevels, projects) {
  const levels = mappingLevels({ projectLevels: projectLevels }, "projectLevels");
  const walked = (Array.isArray(chain) ? chain : []).filter(function (entry) {
    return entry && typeof entry === "object";
  });
  // The ancestors at a project level, nearest first, each with the live Project
  // its title names - or none, when the plan is behind and this level is not a
  // Project yet.
  const candidates = walked.filter(function (entry) {
    return levels.includes(String(entry.type || "").trim()) && String(entry.title || "").trim() !== "";
  }).map(function (entry) {
    return { entry: entry, project: projectForTitle(projects, entry.title) };
  });
  const attached = candidates.filter(function (candidate) { return candidate.project; })[0];
  if (attached) {
    return {
      title: String(attached.entry.title).trim(),
      id: attached.entry.id || 0,
      type: String(attached.entry.type || "").trim(),
      project: attached.project,
      skipped: candidates.slice(0, candidates.indexOf(attached)).map(function (candidate) {
        return {
          id: candidate.entry.id || 0,
          type: String(candidate.entry.type || "").trim(),
          title: String(candidate.entry.title).trim()
        };
      }),
      refusal: ""
    };
  }
  const named = "the project levels the mapping names (" +
    listWords(levels.map(function (name) { return "'" + name + "'"; })) + ")";
  const refused = function (message) {
    return { title: "", id: 0, type: "", project: null, skipped: [], refusal: message };
  };
  if (walked.length === 0) {
    return refused("The work item has no parent, so nothing above it is at " + named +
      ": an import needs one there to give the Assignment a Project, and an import never invents one.");
  }
  if (candidates.length === 0) {
    return refused("The work item's parents are " + chainSummary(walked) + "; none is at " + named +
      ", so the import has no Project to place the work under, and an import never invents one.");
  }
  // Project levels above the item, and not one of them is a Project on the plan:
  // the walk had nothing to attach to. The nearest one is named so a reader
  // knows which Project is missing, and so the sync can report the move it
  // cannot make rather than saying nothing.
  const nearest = candidates[0].entry;
  return {
    title: String(nearest.title).trim(),
    id: nearest.id || 0,
    type: String(nearest.type || "").trim(),
    project: null,
    skipped: [],
    refusal: "The work item's parents are " + chainSummary(walked) + ", and none of them carries " +
      "the title of a Project on the plan; the import looked at " + named + ". Add that Project " +
      "first, or rename one to match: an import never invents a Project."
  };
}

/*
 * Which record an item's type becomes, decided before any Person or ancestor is
 * considered:
 *
 *   "project"    - the item's own type is in the mapping's project levels
 *   "assignment" - it is in the mapping's assignment levels
 *   "neither"    - it is in neither list, and refusing names both of them
 *
 * The two lists say where the line is, so nothing here consults the instance's
 * ranks: an import reads what the mapping says and never guesses a level.
 *
 * An item is never its own container, so a project-level type is the item's own
 * type here and nowhere else: `projectFromChain` still refuses to read the item
 * itself as the Project it sits under.
 */
export function importLevel(mapping, type) {
  const name = String(type === undefined || type === null ? "" : type).trim();
  if (name === "") return "neither";
  if (mappingLevels(mapping, "projectLevels").includes(name)) return "project";
  if (mappingLevels(mapping, "assignmentLevels").includes(name)) return "assignment";
  return "neither";
}

/*
 * The refusal an item whose type is in neither list gets: it names both lists
 * and the raw item, so the reader can see which list the type belongs in
 * without being told to go and find an owner for work that needs none.
 */
export function importLevelRefusal(facts) {
  const result = facts || {};
  const mapping = result.mapping || {};
  const type = String(result.workItemType || "").trim();
  const id = result.workItemId;
  const title = String(result.title || "").trim();
  const item = "Work item " + id + " (\"" + title + "\") is " + (type === "" ? "of a type" : type);
  const projects = mappingLevels(mapping, "projectLevels");
  const assignments = mappingLevels(mapping, "assignmentLevels");
  return item + ", which is in neither of the mapping's lists: your project levels are " +
    listWords(projects) + " and your assignment levels are " + listWords(assignments) +
    ". A type at a project level becomes a Project and one at an assignment level becomes an " +
    "Assignment, so add " + (type === "" ? "this type" : "'" + type + "'") +
    " to one of the lists in the settings to import it.";
}

/*
 * The work items below an item, from the hierarchy's forward relations of a
 * read made with `$expand=relations`. The same relation-reading rule as
 * `parentIdOf`, pointing the other way.
 */
export function childIdsOf(item) {
  const relations = Array.isArray(item && item.relations) ? item.relations : [];
  return relations
    .filter(function (relation) {
      return relation && relation.rel === "System.LinkTypes.Hierarchy-Forward" &&
        typeof relation.url === "string";
    })
    .map(function (relation) {
      const match = /\/(\d+)\/?$/.exec(relation.url);
      return match ? Number(match[1]) : 0;
    })
    .filter(function (id) { return id > 0; });
}

/*
 * The warning an import that would nest gets: a work item above or below it is
 * already linked on the plan, so the same work would be planned twice. It is a
 * warning with a press and not a refusal, because the two lists make planning
 * an item *and* something inside it a legitimate choice - what must be said is
 * that the two records' figures overlap, so the report adds them together.
 */
export function nestingOffer(facts) {
  const result = facts || {};
  const relative = result.relative || {};
  const item = String(result.workItemType || "work item").trim() + " #" + result.workItemId;
  const linked = (String(relative.type || "").trim() === "" ? "work item" : String(relative.type).trim()) +
    " #" + relative.id + " \"" + String(relative.title || "").trim() + "\"";
  const side = result.relation === "ancestor" ? "above it" : "below it";
  const place = String(relative.place || "record").trim();
  const article = /^[aeiou]/i.test(place) ? "an" : "a";
  return {
    kind: "nesting",
    label: "Import anyway",
    relation: result.relation === "ancestor" ? "ancestor" : "descendant",
    message: linked + " is already on the plan as " + article + " " + place + " and sits " + side +
      ". Importing " + item + " would plan the same work twice: the two records' figures overlap, " +
      "so the report adds them together. Press Import anyway to place it as well."
  };
}

/*
 * The offer a project-level item gets when a live Project already carries its
 * title. It carries both ways out: using the existing Project, which stores the
 * link on it and creates nothing, and importing as a copy under the app's own
 * `X (copy)` naming rule. `copyName` is that rule's answer, computed by the
 * caller that holds the plan's live Project names.
 */
export function existingProjectOffer(project, copyName) {
  const name = String(project && project.name || "").trim();
  const copy = String(copyName === undefined || copyName === null ? "" : copyName).trim();
  return {
    kind: "use-project",
    projectId: project && project.id ? project.id : "",
    name: name,
    label: "Use \"" + name + "\"",
    altLabel: "Import as a copy",
    copyName: copy,
    message: "The plan already has a live Project named \"" + name + "\", which is this work item's title. " +
      "Using it stores the item's link on that Project and creates nothing" +
      (copy === "" ? "." : ", or PACT can import the item as a second Project named \"" + copy + "\".")
  };
}

/*
 * What a finished project-level import reads as in the panel's line: the item
 * and the Project it became, and whether a Project was created or an existing
 * one took the link. It never names a Person, because an import at this level
 * makes none and reads no owner.
 */
export function projectImportLine(facts) {
  const result = facts || {};
  const item = importItemText(result);
  const name = "\"" + String(result.projectName || "").trim() + "\"";
  if (result.created) {
    return "Imported " + item + " as the new Project " + name +
      ": its link and baseline are stored on the Project, so a later sync can keep its name current.";
  }
  return "Linked " + item + " to the existing Project " + name + ": nothing was created.";
}

/*
 * The three lines a preview reads as: what an import would do before it is
 * written. They are the same facts and the same date rule as the lines above,
 * said in the future, so a preview and the line that follows an applied import
 * cannot describe one import two ways - and the command line, which has no
 * panel to draw, reads them rather than wording them again.
 */
export function importPreviewLine(facts) {
  const result = facts || {};
  const person = result.person || {};
  const skipped = skippedProjectLevelLine(result.skipped);
  return "would create the Assignment \"" + result.assignmentName + "\": " + person.name +
    " on " + result.projectName + ", " + result.start + " to " + result.end +
    (skipped === "" ? ". " : "; " + skipped + ". ") + importDatesText(result);
}

export function projectImportPreviewLine(facts) {
  const result = facts || {};
  const item = importItemText(result);
  const name = "\"" + String(result.projectName || "").trim() + "\"";
  if (result.created) {
    return "would create the Project " + name + ": its link and baseline land on it, so a later sync " +
      "can keep its name current.";
  }
  return "would link " + item + " to the existing Project " + name + ": nothing created.";
}

// The item a line is about, as the panel names it: its type when the link
// recorded one, and always its id.
function importItemText(facts) {
  const type = String(facts.workItemType || "").trim();
  return (type === "" ? "work item" : type) + " #" + facts.workItemId;
}

// The start date of the iteration a path names, as a date, or empty when the
// instance reports no such iteration - an item in the backlog has no path at
// all, and a path the team settings do not list has no dates either way.
export function iterationStartFor(iterations, path) {
  const wanted = String(path === undefined || path === null ? "" : path).trim();
  if (wanted === "") return "";
  const found = (iterations || []).filter(function (iteration) {
    return iteration && String(iteration.path || "").trim() === wanted;
  })[0];
  if (!found) return "";
  return datePart(found.attributes && found.attributes.startDate);
}

// The PACT sprint whose dates contain a day, or null. String comparison on ISO
// dates is date order, and both ends are inclusive: a sprint ending on the 14th
// contains the 14th.
export function sprintForDate(date, sprints) {
  const iso = isDateText(date) ? date : datePart(date);
  if (iso === "") return null;
  return (sprints || []).filter(function (sprint) {
    return sprint && typeof sprint.start === "string" && typeof sprint.end === "string" &&
      sprint.start <= iso && iso <= sprint.end;
  })[0] || null;
}

/*
 * The block an item with no dates gets: one month, kept inside the plan period
 * rather than landing off-screen.
 *
 * Today is where it wants to be. When today falls before the period the block
 * starts at the period's start and still runs a month; when it falls after the
 * period the block ends at the period's end and reaches a month back. A period
 * shorter than a month holds what it can: the block is clamped to the period and
 * never refused for being longer than it.
 */
export function assumedWindow(today, period) {
  const start = String(period && period.start || "").trim();
  const end = String(period && period.end || "").trim();
  if (!isDateText(start) || !isDateText(end)) return { start: "", end: "" };
  let from = isDateText(today) ? today : start;
  if (from < start) from = start;
  let to = addDays(addMonths(from, 1), -1);
  if (from > end) {
    to = end;
    from = addDays(addMonths(end, -1), 1);
  }
  if (from < start) from = start;
  if (to > end) to = end;
  if (to < from) { from = start; to = end; }
  return { start: from, end: to };
}

/*
 * Where an imported block goes, and whether its dates are ADO's or PACT's.
 *
 * 1. ADO's own dates win whenever it has both, and are recorded as not assumed.
 *    One date alone is not a span, so a item carrying only a start is treated
 *    as having no dates rather than given an invented end.
 * 2. Otherwise the item's iteration decides: an iteration whose start date falls
 *    in a PACT sprint places the block on that sprint's dates - the sprint's
 *    start where the sprint began before the plan period, its end where it runs
 *    past it.
 * 3. Otherwise the block is the assumed month, and `source` says which of the
 *    two fallbacks it was so the panel can say so: an iteration outside every
 *    sprint reads differently from an item with no iteration at all.
 *
 * Every date that is not ADO's is assumed, and an assumed date is never written
 * back to ADO until a person confirms it.
 */
export function importPlacement(input) {
  const settings = input || {};
  const period = settings.period || {};
  const adoStart = datePart(settings.adoStart);
  const adoEnd = datePart(settings.adoEnd);
  if (adoStart !== "" && adoEnd !== "") {
    return { start: adoStart, end: adoEnd, datesAssumed: false, source: "ado", sprint: null, iterationStart: "" };
  }
  const iterationStart = datePart(settings.iterationStart);
  const sprint = sprintForDate(iterationStart, settings.sprints);
  if (sprint) {
    const start = isDateText(period.start) && sprint.start < period.start ? period.start : sprint.start;
    const end = isDateText(period.end) && sprint.end > period.end ? period.end : sprint.end;
    return {
      start: start,
      end: end,
      datesAssumed: true,
      source: "sprint",
      sprint: { index: sprint.index, name: sprint.name, start: sprint.start, end: sprint.end },
      iterationStart: iterationStart
    };
  }
  const window = assumedWindow(datePart(settings.today), period);
  return {
    start: window.start,
    end: window.end,
    datesAssumed: true,
    source: "assumed",
    sprint: null,
    iterationStart: iterationStart
  };
}

/*
 * The Link: the membership that ties a record to an Azure DevOps work item.
 *
 * It sits in the plan beside the Assignment or the Project, because the plan is
 * what travels, and it is deliberately thin: the work item's id, the type name
 * the row shows, and whether the Assignment's dates are PACT's own guess rather
 * than ADO's answer. Everything shared with the work item - the revision and the
 * agreed title - lives once in `plan.adoBaselines`, so several linked records on
 * one work item cannot disagree about what both sides last agreed.
 *
 * The shape an older build wrote - a baseline copied into every link - is still
 * read so existing plans load and are migrated (`migrateAdoLinks` in
 * lib/plan.mjs). A credential-shaped key is refused in either shape, exactly as
 * it is inside the mapping.
 */
export const LINK_KEYS = Object.freeze(["workItemId", "workItemType", "datesAssumed"]);
export const LEGACY_LINK_KEYS = Object.freeze(["workItemId", "rev", "workItemType", "values", "datesAssumed"]);
export const LEGACY_LINK_VALUE_KEYS = Object.freeze(["title", "personEmail", "project", "start", "end", "iterationPath"]);
export const BASELINE_KEYS = Object.freeze(["rev", "workItemType", "values"]);
export const BASELINE_VALUE_KEYS = Object.freeze(["title"]);

// A link carrying the older build's own baseline: `rev`, or a `values` object.
// A thin link has neither, so the two shapes are told apart by what they carry
// rather than by a version number.
export function isLegacyLink(link) {
  if (!link || typeof link !== "object" || Array.isArray(link)) return false;
  return Object.prototype.hasOwnProperty.call(link, "rev") ||
    Object.prototype.hasOwnProperty.call(link, "values");
}

function baselineValueRefusals(values, what, errors, keys) {
  if (!values || typeof values !== "object" || Array.isArray(values)) {
    errors.push(what + " must be an object");
    return;
  }
  Object.keys(values).forEach(function (key) {
    if (isCredentialKey(key)) {
      errors.push(what + " must never carry a credential: remove " + what + "." + key);
    } else if (!keys.includes(key)) {
      errors.push(what + " has an unknown field '" + key + "'");
    }
  });
}

function legacyLinkRefusals(link) {
  const errors = [];
  Object.keys(link).forEach(function (key) {
    if (isCredentialKey(key)) {
      errors.push("the link must never carry a credential: remove link." + key);
    } else if (!LEGACY_LINK_KEYS.includes(key)) {
      errors.push("link has an unknown field '" + key + "'");
    }
  });
  if (!Number.isInteger(link.workItemId) || link.workItemId <= 0) {
    errors.push("link.workItemId must be a work item id");
  }
  if (!Number.isInteger(link.rev) || link.rev < 0) {
    errors.push("link.rev must be the work item's revision, a whole number from 0");
  }
  if (typeof link.datesAssumed !== "boolean") errors.push("link.datesAssumed must be a boolean");
  if (link.workItemType !== undefined && !isNonEmptyText(link.workItemType)) {
    errors.push("link.workItemType must be a work-item type name when it is given");
  }
  const values = link.values;
  baselineValueRefusals(values, "link.values", errors, LEGACY_LINK_VALUE_KEYS);
  if (!values || typeof values !== "object" || Array.isArray(values)) return errors;
  ["title", "project"].forEach(function (key) {
    if (!isNonEmptyText(values[key])) errors.push("link.values." + key + " must be a non-empty string");
  });
  // The old owner's email is tolerated on a legacy link only so an old plan
  // loads and migrates; it is no longer validated and never stored.
  ["start", "end"].forEach(function (key) {
    if (values[key] !== null && !isDateText(values[key])) {
      errors.push("link.values." + key + " must be a YYYY-MM-DD date or null");
    }
  });
  if (values.iterationPath !== null && typeof values.iterationPath !== "string") {
    errors.push("link.values.iterationPath must be an iteration path or null");
  }
  return errors;
}

/*
 * The same rule checks a Project's link and an Assignment's: the thin shape is
 * identical for both homes.
 */
export function linkRefusals(link) {
  if (!link || typeof link !== "object" || Array.isArray(link)) return ["link must be an object"];
  if (isLegacyLink(link)) return legacyLinkRefusals(link);
  const errors = [];
  Object.keys(link).forEach(function (key) {
    if (isCredentialKey(key)) {
      errors.push("the link must never carry a credential: remove link." + key);
    } else if (!LINK_KEYS.includes(key)) {
      errors.push("link has an unknown field '" + key + "'");
    }
  });
  if (!Number.isInteger(link.workItemId) || link.workItemId <= 0) {
    errors.push("link.workItemId must be a work item id");
  }
  if (typeof link.datesAssumed !== "boolean") errors.push("link.datesAssumed must be a boolean");
  if (link.workItemType !== undefined && !isNonEmptyText(link.workItemType)) {
    errors.push("link.workItemType must be a work-item type name when it is given");
  }
  return errors;
}

// The thin link as it is stored: the type trimmed and left out when empty. A
// legacy link normalises to the same thin shape, its shared values left for the
// baseline and its dropped fields (owner, dates, iteration, project, revision)
// gone.
export function normalizeLink(link) {
  const normalized = {
    workItemId: Number(link && link.workItemId),
    datesAssumed: !!(link && link.datesAssumed)
  };
  const type = link && link.workItemType !== undefined && link.workItemType !== null
    ? String(link.workItemType).trim()
    : "";
  if (type !== "") {
    // Canonical key order beside workItemId, as one row's identity reads.
    return { workItemId: normalized.workItemId, workItemType: type, datesAssumed: normalized.datesAssumed };
  }
  return normalized;
}

// The baseline an older build copied into a link: the work item's revision, its
// type name and the title both sides agreed. Dates and iteration are dropped -
// sync compares and writes title only - and the owner's email was never a
// shared value at all.
export function legacyLinkBaseline(link) {
  const baseline = { rev: Number(link && link.rev) };
  const type = link && link.workItemType !== undefined && link.workItemType !== null
    ? String(link.workItemType).trim()
    : "";
  if (type !== "") baseline.workItemType = type;
  const title = link && link.values ? link.values.title : "";
  baseline.values = { title: String(title === undefined || title === null ? "" : title).trim() };
  return baseline;
}

/*
 * The shared baseline: one per work item, keyed in `plan.adoBaselines` by the
 * work item's id. It holds the revision both sides last agreed and the title
 * they agreed on - the only field sync compares and writes. The optional type
 * name is kept because it is the work item's own fact.
 */
export function baselineRefusals(baseline, what) {
  const name = what || "baseline";
  if (!baseline || typeof baseline !== "object" || Array.isArray(baseline)) {
    return [name + " must be an object"];
  }
  const errors = [];
  Object.keys(baseline).forEach(function (key) {
    if (isCredentialKey(key)) {
      errors.push(name + " must never carry a credential: remove " + name + "." + key);
    } else if (!BASELINE_KEYS.includes(key)) {
      errors.push(name + " has an unknown field '" + key + "'");
    }
  });
  if (!Number.isInteger(baseline.rev) || baseline.rev < 0) {
    errors.push(name + ".rev must be the work item's revision, a whole number from 0");
  }
  if (baseline.workItemType !== undefined && !isNonEmptyText(baseline.workItemType)) {
    errors.push(name + ".workItemType must be a work-item type name when it is given");
  }
  const values = baseline.values;
  baselineValueRefusals(values, name + ".values", errors, BASELINE_VALUE_KEYS);
  if (values && typeof values === "object" && !Array.isArray(values) && !isNonEmptyText(values.title)) {
    errors.push(name + ".values.title must be a non-empty string");
  }
  return errors;
}

export function normalizeBaseline(baseline) {
  const normalized = { rev: Number(baseline && baseline.rev) };
  const type = baseline && baseline.workItemType !== undefined && baseline.workItemType !== null
    ? String(baseline.workItemType).trim()
    : "";
  if (type !== "") normalized.workItemType = type;
  const title = baseline && baseline.values ? baseline.values.title : "";
  normalized.values = { title: String(title === undefined || title === null ? "" : title).trim() };
  return normalized;
}

/*
 * The reference rules that tie links and baselines together on a whole plan:
 * every thin link's work item has a baseline entry, no baseline is orphaned with
 * no link pointing at it, and the baseline shapes hold. A legacy link carries
 * its own baseline and is migrated on load, so it needs no entry to be valid.
 */
export function adoLinkRefusals(plan) {
  const errors = [];
  const baselines = plan && plan.adoBaselines;
  const entries = {};
  if (baselines !== undefined) {
    if (!baselines || typeof baselines !== "object" || Array.isArray(baselines)) {
      errors.push("adoBaselines must be an object");
    } else {
      Object.keys(baselines).forEach(function (key) {
        if (!/^[1-9]\d*$/.test(key)) {
          errors.push("adoBaselines has a key that is not a work item id: '" + key + "'");
          return;
        }
        entries[key] = baselines[key];
        baselineRefusals(baselines[key], "adoBaselines." + key).forEach(function (message) {
          errors.push(message);
        });
      });
    }
  }
  const referenced = new Set();
  const records = [];
  const listOf = function (list, place) {
    (Array.isArray(list) ? list : []).forEach(function (record) {
      if (!record || !record.link) return;
      const id = Number(record.link.workItemId);
      if (Number.isInteger(id) && id > 0) {
        referenced.add(String(id));
        records.push({ record: record, place: place });
      }
    });
  };
  listOf(plan && plan.projects, "project");
  listOf(plan && plan.assignments, "assignment");
  records.forEach(function (entry) {
    const link = entry.record.link;
    if (isLegacyLink(link)) return;
    const id = String(Number(link.workItemId));
    if (!Object.prototype.hasOwnProperty.call(entries, id)) {
      errors.push("the " + entry.place + " " + (entry.record.id || "") + " links work item #" + id +
        " with no baseline entry in adoBaselines");
    }
  });
  Object.keys(entries).forEach(function (key) {
    if (!referenced.has(key)) {
      errors.push("adoBaselines." + key + " has no link referencing it");
    }
  });
  return errors;
}

/*
 * The rule for a live work item's links as a group: live linked Assignments on
 * one item share one Project, and when a live Project links that item every
 * live Assignment on it belongs to that Project. One work item may therefore be
 * linked by its Project and by one or more Assignments on that same Project; an
 * Assignment from another Project is refused. Legacy plans still load with a
 * mismatch; the store refuses to create or change one, and a sync refuses the
 * group with one of these sentences.
 */
export function adoLinkGroupRefusal(plan, workItemId) {
  const id = Number(workItemId);
  if (!(id > 0)) return "";
  const projectNames = new Map();
  (plan && Array.isArray(plan.projects) ? plan.projects : []).forEach(function (project) {
    if (project) projectNames.set(project.id, project.name || "");
  });
  const projects = [];
  const assignments = [];
  (plan && Array.isArray(plan.projects) ? plan.projects : []).forEach(function (project) {
    if (project && !project.archived && project.link && Number(project.link.workItemId) === id) {
      projects.push(project);
    }
  });
  (plan && Array.isArray(plan.assignments) ? plan.assignments : []).forEach(function (assignment) {
    if (assignment && !assignment.archived && assignment.link && Number(assignment.link.workItemId) === id) {
      assignments.push(assignment);
    }
  });
  const projectIds = [];
  assignments.forEach(function (assignment) {
    if (!projectIds.includes(assignment.projectId)) projectIds.push(assignment.projectId);
  });
  if (projectIds.length > 1) {
    const names = projectIds.map(function (projectId) {
      return "\"" + (projectNames.get(projectId) || "an unknown Project") + "\"";
    });
    return "Assignments linked to work item #" + id + " sit on two Projects, " +
      names.join(" and ") + ": live Assignments linked to one work item must share one Project.";
  }
  if (projects.length > 0 && assignments.length > 0) {
    const projectIdSet = projects.map(function (project) { return project.id; });
    const stray = assignments.filter(function (assignment) {
      return !projectIdSet.includes(assignment.projectId);
    })[0];
    if (stray) {
      return "Work item #" + id + " is linked by the Project \"" + (projects[0].name || "") +
        "\", while the Assignment \"" + (stray.name || "an unnamed Assignment") +
        "\" sits on the Project \"" + (projectNames.get(stray.projectId) || "an unknown Project") +
        "\": a live Assignment linked to a Project's work item must belong to that same Project.";
    }
  }
  return "";
}

export function adoLinkGroupRefusals(plan) {
  const ids = [];
  const add = function (record) {
    const id = Number(record && record.link && record.link.workItemId);
    if (id > 0 && !ids.includes(id)) ids.push(id);
  };
  (plan && Array.isArray(plan.projects) ? plan.projects : []).forEach(function (project) {
    if (project && !project.archived && project.link) add(project);
  });
  (plan && Array.isArray(plan.assignments) ? plan.assignments : []).forEach(function (assignment) {
    if (assignment && !assignment.archived && assignment.link) add(assignment);
  });
  return ids.map(function (id) { return adoLinkGroupRefusal(plan, id); })
    .filter(function (message) { return message !== ""; });
}

/*
 * Every live Person the plan holds, as the choices an import offers when ADO's
 * owner cannot be matched or is absent. Archived People are left out: work
 * does not land on somebody the plan has put away.
 */
export function livePersonChoices(plan) {
  return (Array.isArray(plan && plan.people) ? plan.people : []).filter(function (person) {
    return person && !person.archived;
  }).map(function (person) {
    return { id: person.id, name: person.name };
  });
}

/*
 * The answer an assignment-level import gives when the item's ADO owner matches
 * no live Person - or the item is unassigned or assigned to a group: nothing is
 * refused and no Person is created. The item's context travels with the list of
 * every live Person, so the panel can offer a dropdown and continue the import
 * on the Person chosen.
 */
export function assigneeChoiceOffer(facts) {
  const f = facts || {};
  const id = f.workItemId;
  const title = String(f.title || "").trim();
  const assignee = f.assignee || {};
  const who = assignee.kind === "unassigned"
    ? "is not assigned to anybody"
    : assignee.kind === "group"
      ? "is assigned to '" + String(assignee.name || "a group") + "', a group or identity with no email"
      : "is assigned to " + (String(assignee.name || "").trim() === ""
        ? String(assignee.email || "").trim()
        : String(assignee.name).trim() + " <" + String(assignee.email || "").trim() + ">") +
        ", which matches no live Person on the plan";
  const item = "Work item " + id + (title === "" ? "" : " (\"" + title + "\")");
  return {
    kind: "choose-person",
    label: "Choose a Person",
    message: item + " " + who + ". Choose the Person to import it onto from PACT's live People.",
    people: (Array.isArray(f.people) ? f.people : []).filter(function (person) {
      return person && !person.archived;
    }).map(function (person) {
      return { id: person.id, name: person.name };
    })
  };
}

// The refusal when an import needs a Person to choose from and the plan holds
// none: the dropdown would be empty, so the way in is to add a Person first.
export function noPeopleRefusal(facts) {
  const f = facts || {};
  const title = String(f.title || "").trim();
  return "Work item " + f.workItemId + (title === "" ? "" : " (\"" + title + "\")") +
    " cannot be imported because PACT has no live People to import it onto. " +
    "Add a Person to PACT first, then import it again.";
}

function linkedRecordWords(record) {
  const name = String(record && record.name || "").trim();
  if (record && record.kind === "project") {
    return "the Project \"" + name + "\"";
  }
  const person = String(record && record.person || "").trim();
  const project = String(record && record.project || "").trim();
  const on = person !== "" && project !== "" ? " (" + person + " on " + project + ")"
    : person !== "" ? " (" + person + ")" : "";
  return (name === "" ? "an unnamed Assignment" : "\"" + name + "\"") + on;
}

/*
 * The offer an assignment-level import gets when live records already carry the
 * work item: it names them, states the same-Person case when the matched Person
 * already has a linked Assignment, and offers the one press that adds another
 * Assignment on the same work item.
 */
export function linkAnotherOffer(facts) {
  const f = facts || {};
  const id = f.workItemId;
  const title = String(f.title || "").trim();
  const records = Array.isArray(f.records) ? f.records : [];
  const samePerson = String(f.samePerson || "").trim();
  let message = "Work item " + id + (title === "" ? "" : " (\"" + title + "\")") +
    " is already on the plan as " + records.map(linkedRecordWords).join(", ") +
    ". Importing another Assignment adds one more block linked to the same work item, which stays " +
    "one Azure DevOps work item.";
  if (samePerson !== "") {
    message += " " + samePerson + " already has a linked Assignment for this item; importing another " +
      "makes a second block with the same dates and 100% share until you change it.";
  }
  return {
    kind: "link-another",
    label: "Import another Assignment",
    message: message,
    records: records,
    samePerson: samePerson
  };
}

// What linking an existing Assignment to a work item reads as: the connection
// changed and the record's own fields did not.
export function linkExistingLine(facts) {
  const f = facts || {};
  const type = String(f.workItemType || "").trim();
  const item = (type === "" ? "work item" : type) + " #" + f.workItemId;
  return "Linked " + item + " to " + recordWords(f) +
    ": its name, dates, share, tags, note and Person are unchanged, and its dates are now decided " +
    "rather than assumed.";
}

/*
 * What a finished import reads as, in the panel's own line: the item, the
 * Assignment's name, the Person, the Project and the dates, then which of the
 * date rules placed the block. A created Person is named too, because an import
 * that added one should not leave it to be discovered on the grid.
 */
export function importLine(facts) {
  const result = facts || {};
  const person = result.person || {};
  const type = String(result.workItemType || "").trim();
  const skipped = skippedProjectLevelLine(result.skipped);
  const text = "Imported " + (type === "" ? "" : type + " ") + "#" + result.workItemId + " as \"" +
    result.assignmentName + "\": " + person.name + " on " + result.projectName + ", " +
    result.start + " to " + result.end + (skipped === "" ? "." : "; " + skipped + ".");
  return text + " " + importDatesText(result);
}

/*
 * The level an import walked past, in the words the panel's line, the tool's
 * text output and the reference all use: its own sentence, so an import that
 * attached to a Project further up says which level is missing rather than
 * leaving a person to wonder why the block is not where the hierarchy says.
 * One level or several, nearest first, named by type and title; no levels
 * skipped says nothing at all, because an import that skipped nothing has
 * nothing extra to report.
 */
export function skippedProjectLevelLine(skipped) {
  const levels = (Array.isArray(skipped) ? skipped : []).filter(function (level) {
    return level && String(level.title || "").trim() !== "";
  });
  if (levels.length === 0) return "";
  const named = listWords(levels.map(function (level) {
    const type = String(level.type || "").trim();
    return (type === "" ? "a project level" : type) + " \"" + String(level.title).trim() + "\"";
  }));
  return "its " + named + (levels.length === 1 ? " is" : " are") +
    " not on the plan; attached to the nearest Project above it instead";
}

// Which of the three date rules placed the block, in the words both the line
// after an import and the line before one use: one sentence, so a preview and
// its outcome cannot read one import differently.
function importDatesText(facts) {
  const result = facts || {};
  if (!result.datesAssumed) return "The dates are the work item's own.";
  if (result.source === "sprint") {
    const sprint = result.sprint || {};
    return "The dates are assumed: the work item has none, and the block sits at " + sprint.name +
      " (" + sprint.start + " to " + sprint.end + ").";
  }
  if (result.iterationStart) {
    return "The dates are assumed: the work item has none, and its iteration starts on " +
      result.iterationStart + ", which is in no PACT sprint, so the block is one month long, " +
      "placed inside the plan period.";
  }
  return "The dates are assumed: the work item has none, so the block is one month long, " +
    "placed inside the plan period.";
}

/*
 * The work item's own page: `https://dev.azure.com/{org}/{project}/_workitems/
 * edit/{id}`, or the same page under `{org}.visualstudio.com`. The address is
 * the mapping's, not the link's, because a plan carries one connection and a
 * link stores the item rather than where it was read from.
 *
 * No mapping means no address: a plan whose mapping was removed still holds its
 * links, and an address invented for it would point somewhere real and wrong.
 * So an empty string here is the row's `not linked`, and it is never guessed at.
 */
export function workItemUrl(link, mapping) {
  const id = Number(link && link.workItemId);
  const base = adoUrlFor(mapping);
  if (!(id > 0) || base === "") return "";
  return base + "/_workitems/edit/" + id;
}

/*
 * The id the row links: the work item's own number and nothing else, because
 * that is what a reader recognises the item by now that it can be clicked.
 */
export function linkLabel(link) {
  const id = Number(link && link.workItemId);
  return id > 0 ? String(id) : "";
}

/*
 * The type the row names beside the id, as the link stores it - no lookup, and
 * no fallback: a link that recorded no type shows the id alone rather than being
 * called a "work item", which is what its absence would be read as.
 */
export function linkType(link) {
  const type = link && link.workItemType;
  return typeof type === "string" ? type.trim() : "";
}

/*
 * What a row's hover title says: the work item's type and id, and the assumed
 * marker when its dates are PACT's own guess rather than ADO's answer. The
 * revision is the shared baseline's business and is not repeated here.
 */
export function linkFacts(link, sharedCount) {
  const facts = link || {};
  const type = String(facts.workItemType === undefined || facts.workItemType === null ? "" : facts.workItemType).trim();
  let text = (type === "" ? "Work item " : type + " ") + "#" + facts.workItemId;
  if (facts.datesAssumed) text += " - its dates are assumed";
  const shared = Number(sharedCount) || 0;
  if (shared > 0) {
    text += ". Shared with " + shared + " other Assignment" + (shared === 1 ? "" : "s");
  }
  return text + ".";
}

// The two explanations the row's hover title ends with. The link's own facts
// lead it; these say what the row is not, which is the part a reader cannot
// tell by looking at it. Sync is title only: dates and iteration never sync.
const LINK_READ_ONLY_TIP =
  "It is read-only here: an import or a Link establishes the link, a sync compares and writes the " +
  "title only, and dates and iteration are never compared or written.";
const LINK_NOT_LINKED_TIP =
  "No Azure DevOps work item behind this record: an import establishes one, and a live Assignment's " +
  "ADO row offers Link to connect one. A sync compares and writes the title only, and dates and " +
  "iteration are never compared or written.";

// What the Assignment panel's inline Link field explains on hover: the shapes
// a paste may take, what linking keeps and that sync is title only.
export const LINK_TIP = ADO_WORK_ITEM_SHAPES +
  " Linking connects this Assignment to the work item and keeps its name, dates, share, tags, note " +
  "and Person; its dates become decided rather than assumed. A sync then compares and writes the " +
  "title only, and dates and iteration are never compared or written.";

/*
 * The ADO row of a panel, as one rule, so an Assignment's row and a Project's
 * cannot drift apart: what it reads, where it points and what it says on hover.
 *
 * The row names the work item's type and links its id - `Feature 1234` with the
 * number clickable - because the type is what tells a reader which kind of thing
 * they are looking at, and the id is what they came to follow.
 *
 * It is drawn for a Project as well as an Assignment, and always: with a link it
 * reads the type and the id and points at the work item, and without one it
 * reads `not linked`, which is information rather than an error - seeing that no
 * work item is behind a record is worth the row. A record is linked only when
 * the plan's mapping can build its address, so a plan with no mapping reads `not
 * linked` rather than any invented one.
 *
 */
export function linkRow(link, mapping, sharedCount) {
  const url = workItemUrl(link, mapping);
  if (url === "") {
    return { linked: false, type: "", text: "not linked", href: "", title: LINK_NOT_LINKED_TIP };
  }
  return {
    linked: true,
    type: linkType(link),
    text: linkLabel(link),
    href: url,
    title: linkFacts(link, sharedCount) + " " + LINK_READ_ONLY_TIP
  };
}

/*
 * Whether a record holds a link at all, which is what the row's `Unlink` acts
 * on. It is deliberately not `linkRow(...).linked`: that one is false also when
 * the plan's mapping is gone, and unlinking is a plan change rather than a
 * call, so a link that no address can be built for is exactly the kind that
 * most needs removing.
 */
export function hasLink(link) {
  return Number(link && link.workItemId) > 0;
}

/*
 * Whether a record wears the ADO mark on the Plan page: it carries a link, and
 * the saved setting is on. The test is `hasLink`, not `linkRow(...).linked`: a
 * plan whose mapping was removed still holds its links, and the record came
 * from a work item whether or not an address can be built for it.
 */
export function showsAdoMark(link, enabled) {
  return enabled === true && hasLink(link);
}

/*
 * The work item as a mark's hover names it: the link's own type and id, as in
 * `User Story 1234`. A link that recorded no type still names the work item
 * rather than showing the bare id.
 */
export function workItemName(link) {
  const id = Number(link && link.workItemId);
  if (!(id > 0)) return "";
  const type = linkType(link);
  return (type === "" ? "Work item" : type) + " " + id;
}

/*
 * Every linked record the plan holds, grouped under the Project it sits on, in
 * the plan's own order: the Projects as the plan lists them, and inside each one
 * the Project's own link first and then its Assignments in the order the plan
 * holds them. The Project's link is always its own root row and Assignments are
 * grouped by their work item among themselves only, so an Assignment linked to
 * the Project's own work item is a flat row beneath the root rather than being
 * absorbed into it. The operations panel's list is drawn from this answer rather
 * than from a query of its own, so "which items are linked, and where does each
 * sit" has one reply.
 *
 * The plan handed in is the store's whole plan, archived records included: a
 * link on an archived record still needs a way off it, and the list is the one
 * place that offers it. An Assignment whose Project is not in the plan is left
 * out, because the list is grouped by Project and such a record has no group to
 * sit in - a state a plan cannot reach through the app, since deleting a Project
 * takes its Assignments with it.
 *
 * A row carries the link's identity only - the item, the revision read from its
 * shared baseline, and the type and assumed marker the row's hover title reads -
 * and none of the agreed title: the list needs to say which item a record is,
 * and the agreed values are the sync's business rather than the panel's.
 */
export function linkGroups(plan) {
  const source = plan || {};
  const projects = Array.isArray(source.projects) ? source.projects : [];
  const assignments = Array.isArray(source.assignments) ? source.assignments : [];
  const groups = [];
  const rowsOf = new Map();
  const byItemOf = new Map();
  projects.forEach(function (project) {
    if (!project || !project.id) return;
    const rows = [];
    rowsOf.set(project.id, rows);
    byItemOf.set(project.id, new Map());
    groups.push({ projectId: project.id, project: project.name || "", rows: rows });
  });
  const baselines = baselinesOf(source);
  const people = new Map();
  (Array.isArray(source.people) ? source.people : []).forEach(function (person) {
    if (person) people.set(person.id, person);
  });
  const addProject = function (project) {
    const rows = rowsOf.get(project.id);
    if (!rows) return;
    const entry = linkedRecordOf("project", project, baselines, people);
    rows.push({
      workItemId: entry.link.workItemId,
      link: entry.link,
      records: [entry],
      kind: entry.kind,
      recordId: entry.recordId,
      name: entry.name,
      archived: entry.archived,
      person: entry.person
    });
  };
  const addAssignment = function (projectId, record) {
    const rows = rowsOf.get(projectId);
    const byItem = byItemOf.get(projectId);
    if (!rows || !byItem) return;
    const entry = linkedRecordOf("assignment", record, baselines, people);
    const id = entry.link.workItemId;
    let row = byItem.get(id);
    if (!row) {
      row = {
        workItemId: id,
        link: entry.link,
        records: [],
        kind: entry.kind,
        recordId: entry.recordId,
        name: entry.name,
        archived: entry.archived,
        person: entry.person
      };
      byItem.set(id, row);
      rows.push(row);
    }
    row.records.push(entry);
    if (row.records.length === 1) {
      row.kind = entry.kind;
      row.recordId = entry.recordId;
      row.name = entry.name;
      row.archived = entry.archived;
      row.person = entry.person;
    } else {
      // Several Assignments on one work item share one row: the per-record
      // fields belong to its records, not to the row.
      row.kind = "";
      row.recordId = "";
      row.name = "";
      row.archived = false;
      row.person = "";
    }
  };
  projects.forEach(function (project) {
    if (project && project.id && project.link) addProject(project);
  });
  assignments.forEach(function (assignment) {
    if (!assignment || !assignment.link) return;
    addAssignment(assignment.projectId, assignment);
  });
  return groups.filter(function (group) { return group.rows.length > 0; });
}

function baselinesOf(plan) {
  const baselines = plan && plan.adoBaselines;
  return baselines && typeof baselines === "object" && !Array.isArray(baselines) ? baselines : {};
}

// One record of that list: what the record is, the Person it sits on and the
// link's identity alone. The revision is read from the shared baseline where
// the plan has one, and from a legacy link's own copy otherwise.
function linkedRecordOf(kind, record, baselines, people) {
  const link = record.link || {};
  const baseline = (baselines || {})[String(Number(link.workItemId))];
  const rev = baseline && Number.isInteger(baseline.rev) ? baseline.rev : (Number(link.rev) || 0);
  const person = kind === "assignment" && people ? people.get(record.personId) : null;
  return {
    kind: kind,
    recordId: record.id,
    name: typeof record.name === "string" ? record.name : "",
    person: person ? person.name : "",
    archived: record.archived === true,
    link: {
      workItemId: Number(link.workItemId) || 0,
      rev: rev,
      workItemType: typeof link.workItemType === "string" ? link.workItemType : "",
      datesAssumed: link.datesAssumed === true
    }
  };
}

/*
 * The linked-items disclosure's summary: the work item count as the headline,
 * and the Assignment count only when several Assignments share or follow the
 * work items, so a one-to-one plan does not say the same number twice.
 */
export function linkedHeadline(count) {
  const items = Number(count) || 0;
  return "Linked items (" + items + ")";
}

export function linkedAssignmentNote(count, assignments) {
  const items = Number(count) || 0;
  const linked = Number(assignments) || 0;
  if (linked <= items) return "";
  return linked + (linked === 1 ? " Assignment" : " Assignments");
}

/*
 * The terse badges on the summary: a title conflict a run found in this session,
 * work items gone from Azure DevOps, and archived records still listed so a
 * stale link has a way off it. Each badge is its own count and noun, as in
 * "1 conflict", "2 conflicts", "1 gone" and "1 archived", and is absent when
 * nothing of that kind is on the list.
 */
export function linkedBadges(conflicts, gone, archived) {
  const marked = Number(conflicts) || 0;
  const missing = Number(gone) || 0;
  const old = Number(archived) || 0;
  const badges = [];
  if (marked > 0) badges.push({ key: "conflict", text: marked + (marked === 1 ? " conflict" : " conflicts") });
  if (missing > 0) badges.push({ key: "gone", text: missing + " gone" });
  if (old > 0) badges.push({ key: "archived", text: old + " archived" });
  return badges;
}

// The record as a line names it - the unlink's notice, and the two sentences a
// sync's preview carries: its own name where it has one, and the Person and
// Project it sits on where it does not, because an Assignment's name is
// optional and an unnamed one still has to be recognised.
function recordWords(facts) {
  const f = facts || {};
  const name = String(f.name || "").trim();
  if (f.place === "project") {
    return name === "" ? "the Project" : "\"" + name + "\"";
  }
  const person = String(f.person || "").trim();
  const project = String(f.project || "").trim();
  const on = person !== "" && project !== "" ? " (" + person + " on " + project + ")" : "";
  return (name === "" ? "the Assignment" : "\"" + name + "\"") + on;
}

// The one sentence every `Unlink` explains itself with, whatever draws the press:
// the link and its baseline go, every other field stays, and one Undo brings it
// back - which is what makes a confirmation dialog unnecessary.
export const UNLINK_TIP = "Unlink this record from its Azure DevOps work item: the link and its " +
  "baseline go, everything else stays as it is. One Undo brings it back.";

/*
 * What a finished unlink reads as. It names the work item that was unlinked and
 * the record it came off, and says what stayed, because the one doubt a person
 * has about an unlink is whether it took the dates with it: it did not, and the
 * sentence says so rather than leaving it to be checked.
 */
export function unlinkLine(facts) {
  const f = facts || {};
  const type = String(f.workItemType || "").trim();
  const item = (type === "" ? "work item" : type) + " #" + f.workItemId;
  const kept = f.place === "project"
    ? "Unlinked " + item + " from " + recordWords(f) +
      ": its name, colour, tags and notes are unchanged, and its Assignments stay where they are."
    : "Unlinked " + item + " from " + recordWords(f) +
      ": its dates, share, tags and note are unchanged.";
  const remaining = Number(f.remaining) || 0;
  if (remaining <= 0) return kept;
  const assignments = f.remainingAssignments === undefined
    ? remaining
    : Math.max(0, Number(f.remainingAssignments) || 0);
  const projects = f.remainingProjects === undefined
    ? 0
    : Math.max(0, Number(f.remainingProjects) || 0);
  let what;
  if (assignments > 0 && projects > 0) {
    what = assignments + " other Assignment" + (assignments === 1 ? "" : "s") + " and " +
      projects + " Project" + (projects === 1 ? "" : "s") + " stay linked to";
  } else if (projects > 0) {
    what = projects + " Project" + (projects === 1 ? " stays" : "s stay") + " linked to";
  } else {
    what = assignments + " other Assignment" + (assignments === 1 ? " stays" : "s stay") +
      " linked to";
  }
  return kept + " " + what + " " + item + ".";
}

/*
 * What a batch unlink reads as: one sentence for the whole group, naming how
 * many records came off and how many of each kind, and saying what stayed so
 * the toast carries the same promise a single unlink makes. One Undo brings the
 * whole group back, because the batch is one plan write.
 */
export function unlinkBatchLine(facts) {
  const f = facts || {};
  const count = Number(f.count) || 0;
  const projects = Number(f.projects) || 0;
  const assignments = Number(f.assignments) || 0;
  const parts = [];
  if (projects > 0) parts.push(projects + (projects === 1 ? " Project" : " Projects"));
  if (assignments > 0) parts.push(assignments + (assignments === 1 ? " Assignment" : " Assignments"));
  const kinds = parts.length > 1 ? parts.join(" and ") : (parts[0] || "records");
  return "Unlinked " + count + " record" + (count === 1 ? "" : "s") + " from Azure DevOps (" + kinds +
    "): every other field stays as it is, and one Undo brings " + (count === 1 ? "it" : "them") + " back.";
}

/*
 * --- writing one Assignment back -------------------------------------------
 *
 * The first write PACT makes to Azure DevOps, and the whole of it: an
 * Assignment's allocation as one comment, and the iteration of the sprint the
 * Assignment starts in. Nothing a team reports on is written, and nothing is
 * read back.
 *
 * Each rule lives here because each is a judgement rather than a call: what may
 * be published, which iteration a day falls in, what the comment says, and the
 * words a refusal uses. lib/ado.mjs makes the calls and asks these, so the panel
 * and a later agent command share one set of answers.
 */

/*
 * The comment's own first line is the marker. A stored comment whose text begins
 * with it is PACT's and is edited in place; anything else is somebody's and is
 * never touched, and a second PACT comment is never posted. It is visible text
 * rather than an HTML comment, because a reader should be able to see which
 * comment PACT maintains by reading it.
 */
export const WRITE_BACK_MARKER = "**Allocation, from PACT**";

// A figure as the app writes one: one decimal, rounded, and a value too small to
// read as a middot rather than a row of zeros - the report's own convention.
export function commentFigure(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "-";
  if (Math.abs(n) < 0.05) return "\u00b7";
  return (Math.round(n * 10) / 10).toFixed(1);
}

// A table cell's text: a pipe would end the cell and break the table, so it is
// the one character a name may not carry through.
function cellText(value) {
  return String(value === undefined || value === null ? "" : value).trim().replace(/\|/g, "\\|");
}

/*
 * The comment: the heading, then one row - who, how much, from when to when, and
 * the FTE-days that share is worth over those dates - and nothing after it. The
 * figures are the caller's, computed by the plan's own arithmetic rather than
 * here: a comment that added its own maths could disagree with the grid.
 */
export function allocationComment(facts) {
  const f = facts || {};
  const share = Number(f.share);
  return [
    WRITE_BACK_MARKER + " _(maintained automatically)_",
    "",
    "| Person | Share | From | To | FTE-days |",
    "| --- | --- | --- | --- | --- |",
    "| " + cellText(f.personName) + " | " + (Number.isFinite(share) ? share : 0) + "% | " +
      cellText(f.start) + " | " + cellText(f.end) + " | " + commentFigure(f.fteDays) + " |"
  ].join("\n");
}

/*
 * The iteration windows a project's classification-node tree holds: one entry per
 * node that has both dates, with the path a work item is written with and its
 * two ends as dates. The tree is nested, so it is walked rather than read at one
 * depth.
 *
 * The two kinds of path are not the same one. A classification node's own path
 * carries the project's `Iteration` segment - `\PACT\Iteration\Sprint 01` -
 * while a work item's `System.IterationPath` is the project's name and the node
 * names below it, `PACT\Sprint 01`. Writing the first would be refused as an
 * invalid tree name, so the paths built here are the work item's, from the
 * project the root node names.
 */
export function iterationWindows(node) {
  const windows = [];
  if (!node || typeof node !== "object") return windows;
  const project = String(node.path || "").trim().split("\\").filter(Boolean)[0] || "";
  const walk = function (entry, parent) {
    if (!entry || typeof entry !== "object") return;
    const name = String(entry.name || "").trim();
    const path = name === "" ? parent : (parent === "" ? project : parent + "\\" + name);
    const attributes = entry.attributes || {};
    const start = datePart(attributes.startDate);
    const end = datePart(attributes.finishDate);
    if (path !== "" && start !== "" && end !== "") windows.push({ path: path, start: start, end: end });
    (Array.isArray(entry.children) ? entry.children : []).forEach(function (child) {
      walk(child, path);
    });
  };
  // Walked from the root's children, so the root's own `Iteration` segment never
  // becomes part of a path, and the root itself is never a window: the project's
  // iteration root is the fallback the write must not make.
  (Array.isArray(node.children) ? node.children : []).forEach(function (child) {
    walk(child, project);
  });
  return windows;
}

/*
 * The one iteration whose dates contain a day, with both ends inclusive and read
 * in UTC - the arithmetic the import already uses, so the sprint a block was
 * placed by is the sprint it is written back to.
 *
 * `covers` is how many iterations contain the day, which is what the refusal is
 * decided on: one is an answer, none is a day no sprint holds, and two is an
 * overlap PACT will not resolve by name or by ordinal.
 */
export function iterationForDate(iterations, date) {
  const iso = datePart(date);
  const covering = iso === "" ? [] : (iterations || []).filter(function (window) {
    return window && typeof window.start === "string" && typeof window.end === "string" &&
      window.start <= iso && iso <= window.end;
  });
  return {
    date: iso,
    path: covering.length === 1 ? covering[0].path : "",
    covers: covering.length
  };
}

// The refusal an iteration that is not exactly one says, naming the day it could
// not place: a day no sprint holds is a sprint-dates problem, and a day two hold
// is an overlap, so they are two sentences rather than one hedge.
export function iterationRefusal(facts) {
  const f = facts || {};
  const project = String(f.project || "the mapped project").trim();
  const date = String(f.date || "").trim();
  const covers = Number(f.covers) || 0;
  if (date === "") {
    return "The Assignment's start is not a date, so PACT cannot tell which sprint it starts in. " +
      "Set its dates and write back again.";
  }
  if (covers === 0) {
    return "No Azure DevOps iteration in " + project + " covers " + date + ", the day this Assignment " +
      "starts, so there is no path to write. PACT will not fall back to the project's root: give that " +
      "sprint its dates in Azure DevOps, then write back again.";
  }
  return covers + " Azure DevOps iterations in " + project + " cover " + date + ", the day this Assignment " +
    "starts, so PACT cannot tell which one to write. Fix the overlapping sprint dates in Azure DevOps, " +
    "then write back again.";
}

/*
 * Whether a linked Assignment may be written back, and the words that say why
 * not when it may not - the panel's button is drawn from this, so the reason is
 * a rule rather than a sentence in the markup.
 *
 * Two things stop it, and each keeps a promise: an Assignment with no work item
 * has nothing to publish to, and an assumed date is PACT's guess, which is never
 * published as though a person had decided it.
 */
export function writeBackState(link) {
  const id = Number(link && link.workItemId);
  if (!hasLink(link)) {
    return {
      enabled: false,
      reason: "unlinked",
      title: "Nothing to write back: this Assignment has no Azure DevOps work item behind it. " +
        "An import or a Link establishes the link, and PACT publishes only to a linked work item."
    };
  }
  if (link.datesAssumed) {
    return {
      enabled: false,
      reason: "assumed",
      title: "The dates are assumed, and PACT never publishes a guess. Set this Assignment's own dates, " +
        "then write back."
    };
  }
  return {
    enabled: true,
    reason: "",
    title: "Publish this Assignment as a comment on work item #" + id + ", and its iteration as the " +
      "sprint it starts in."
  };
}

// What a finished write back reads as: the item, whether its comment was posted
// or edited in place, and the iteration it now sits in. Both halves are named,
// because they are two calls and a person should see both landed.
export function writeBackLine(facts) {
  const f = facts || {};
  const type = String(f.workItemType || "").trim();
  const item = (type === "" ? "work item" : type) + " #" + f.workItemId;
  const comment = f.comment === "edited" ? "its comment was updated in place" : "its comment was posted";
  return "Wrote back to " + item + ": " + comment + ", and its iteration is now " + f.iterationPath + ".";
}

/*
 * --- the two edges a sync meets on a linked record -------------------------
 *
 * A linked work item can stop being what it was when it was imported: somebody
 * moves it to another parent in ADO, or deletes it. Both are decided here, so
 * that whatever reads a sync's answer - the panel now, a command later - asks one
 * source, and `node --test` can check the judgement without a browser or an
 * instance.
 */

/*
 * Where a linked record's work item sits now, decided from the parent chain a
 * read carries and the mapping that turns a chain into a Project.
 *
 * The chain resolves through the mapping's project levels to the nearest one
 * that is a live Project on the plan - the very walk an import places a block
 * by, so the two cannot disagree. The plan is walked afresh at every sync rather
 * than recorded at import time, which is why nothing about a skipped level is
 * stored: the day the Epic between the item and its Project becomes a Project,
 * this offer names it by itself. Three answers:
 *
 * - `null`: the record is already where the chain says, or the chain reaches no
 *   project level at all. A chain that lost its project level moves nothing: the
 *   plan already says where the work is, and moving a block to nowhere would be
 *   inventing a Project.
 * - `move`: another live Project is the nearest one the chain resolves to, so the
 *   offer names both ends and the press - never the sync on its own - moves the
 *   Assignment.
 * - `missing`: the plan has no Project at any level above the record. The offer
 *   says so and moves nothing; naming the Project is the honest outcome, and
 *   creating it as a side effect of a sync would be an invention the plan did
 *   not ask for.
 */
export function reparentOffer(facts) {
  const f = facts || {};
  // A Project is a container, and PACT's Projects do not nest: the level above a
  // Project's own item is context rather than a place it could move to, so a
  // Project's link is never re-parented.
  if (f.place === "project") return null;
  const ancestor = projectFromChain(f.chain, f.projectLevels, f.projects);
  // No ancestor at a project level at all: there is no Project to name, so the
  // plan's own word stands and the sync says nothing.
  if (ancestor.type === "") return null;
  const current = String(f.project || "").trim();
  const target = ancestor.project;
  if (!target) {
    const under = ancestor.type + " \"" + ancestor.title + "\"";
    return {
      kind: "missing",
      label: "moved to " + ancestor.title,
      from: current,
      to: ancestor.title,
      workItemId: f.workItemId,
      message: "Work item #" + f.workItemId + " now sits under " + under + ", and the plan has no Project " +
        "of that name at any level above it, so " + recordWords(f) + " stays on " +
        (current === "" ? "its Project" : current) +
        " and nothing is moved. Add that Project, or rename one to match, then sync again: a sync never " +
        "invents a Project."
    };
  }
  if (target.id === f.projectId) return null;
  return {
    kind: "move",
    // The row reads the words the rule decided, so the preview and the tests
    // cannot word one move two ways.
    label: "moved from " + current + " to " + target.name,
    from: current,
    to: target.name,
    projectId: target.id,
    workItemId: f.workItemId,
    message: "Work item #" + f.workItemId + " now sits under a parent the mapping places in " + target.name +
      ", so " + recordWords(f) + " can move there from " + (current === "" ? "its Project" : current) +
      ". It moves only when the sync is applied, and its dates, share, tags and note go with it unchanged."
  };
}

/*
 * A linked item that answered 404 is gone: deleted in Azure DevOps, or moved to
 * a project this account cannot see. It is flagged rather than treated as a
 * refusal that stops the run, and the flag carries the press that ends it - the
 * unlink, which is a plan write and calls nothing, so it works for exactly this
 * case. The record is not touched, its baseline above all: a read that failed
 * must never be able to erase the record of what both sides agreed.
 */
export function goneOffer(facts) {
  const f = facts || {};
  const type = String(f.workItemType || "").trim();
  const item = (type === "" ? "work item" : type) + " #" + f.workItemId;
  return {
    kind: "gone",
    // The row's one press is the unlink's own, so the preview draws the action
    // the panel draws and the notice afterwards is the same sentence.
    label: "Unlink",
    place: f.place === "project" ? "project" : "assignment",
    recordId: f.recordId,
    workItemId: f.workItemId,
    message: item + " is not in Azure DevOps any more: it answered 404, so there is nothing to compare " +
      recordWords(f) + " with. Nothing about the record has changed - its dates are its own and its " +
      "baseline is exactly as it was - and Unlink removes the link and leaves everything else in place."
  };
}

/*
 * --- syncing a plan with Azure DevOps --------------------------------------
 *
 * The two-way, as rules rather than as calls: which fields a linked record and
 * its work item are compared on, which side moved each one, and what a person
 * is asked when both did.
 *
 * The comparison is against the baseline, never against a timestamp: the link
 * already records what both sides last agreed in each field, so that record is
 * the whole history and PACT keeps no field-level log of its own. A field
 * neither side moved is not mentioned at all.
 */

/*
 * The fields a sync compares: the title, and nothing else. The captain's rule is
 * that sync stays simple enough to understand what it does and does not sync -
 * start and end dates and the iteration path are never compared, conflicted or
 * written, and the owner's email is not stored on the link at all. The shared
 * baseline holds the revision and the one agreed title.
 */
export const SYNC_FIELDS = Object.freeze(["title"]);

const SYNC_LABELS = Object.freeze({
  title: "Title"
});

// A field as a person reads it in the conflict ask, and as the press's own
// words: one name per field, so the data and the words cannot drift.
export function syncFieldLabel(field) {
  return SYNC_LABELS[field] || String(field || "");
}

/*
 * A title as both sides are compared: trimmed text, and null for nothing at
 * all, so `""` and `null` never read as two different answers.
 */
export function syncValue(value) {
  const text = String(value === undefined || value === null ? "" : value).trim();
  return text === "" ? null : text;
}

/*
 * PACT's own title opinion for a work item: the common non-empty trimmed name
 * when every active linked Assignment agrees on one, and null (no opinion) when
 * they differ or any is unnamed. For one Assignment this is today's title rule;
 * for several it stops one person's local label from renaming the ADO item.
 */
export function agreedTitle(names) {
  const list = Array.isArray(names) ? names : [];
  if (list.length === 0) return null;
  const values = list.map(function (name) {
    return String(name === undefined || name === null ? "" : name).trim();
  });
  if (values.some(function (value) { return value === ""; })) return null;
  return values.every(function (value) { return value === values[0]; }) ? values[0] : null;
}

/*
 * One work item's per-field diff: what each side holds, which side moved it
 * since the shared baseline, and therefore what to do about it.
 *
 * Three outcomes and a silence. `ado` only ADO moved, so its value is taken;
 * `pact` only PACT moved, so PACT's value is written back; `conflict` both
 * moved, so a person is asked and the sync never chooses. A field neither side
 * moved is absent from the answer rather than reported as agreed, because a
 * list of everything that did not change is not a diff. An unnamed PACT record
 * has no title opinion, so its blank value can neither move nor conflict.
 */
export function diffLink(baseline, pactValues, adoFields, fields) {
  const before = baseline || {};
  const pact = pactValues || {};
  const ado = adoFields || {};
  const results = [];
  (fields || SYNC_FIELDS).forEach((field) => {
    const agreed = syncValue(before[field]);
    const pactValue = syncValue(pact[field]);
    const adoValue = syncValue(ado[field]);
    const adoMoved = adoValue !== agreed;
    const pactMoved = pactValue !== null && pactValue !== agreed;
    if (!adoMoved && !pactMoved) return;
    results.push({
      field: field,
      outcome: adoMoved && pactMoved ? "conflict" : (adoMoved ? "ado" : "pact"),
      baseline: agreed,
      pact: pactValue,
      ado: adoValue
    });
  });
  return results;
}

/*
 * The conditional write a sync makes, as one JSON Patch per item: the test
 * against the revision both sides agreed, then the fields PACT's own values
 * move. The test op is the condition - `If-Match` is silently ignored by this
 * API - so an item somebody else changed answers 412 and is reported rather
 * than overwritten with the newest revision.
 */
export function syncPatch(rev, changes) {
  const patch = [{ op: "test", path: "/rev", value: rev }];
  (changes || []).forEach((change) => {
    patch.push({ op: "add", path: "/fields/" + change.field, value: change.value });
  });
  return patch;
}

/*
 * The preview's figures: how many fields arrive from ADO, how many go back,
 * and how many need a person. Counted from the same diff the preview shows, so
 * the line and the list cannot disagree.
 *
 * The issue's example also counts what would be *added* - links the plan does
 * not have, such as new children or newly linked items. Nothing in this slice
 * creates a link, so that figure would be invented, and it is left out.
 */
export function syncCounts(items) {
  const counts = { fromAdo: 0, toAdo: 0, conflicts: 0 };
  (items || []).forEach((item) => {
    ((item && item.fields) || []).forEach((field) => {
      if (field.outcome === "ado") counts.fromAdo++;
      else if (field.outcome === "pact") counts.toAdo++;
      else if (field.outcome === "conflict") counts.conflicts++;
    });
  });
  return counts;
}

// What the preview says before anything is applied: the three figures, a move or
// two, or that there is nothing to do at all. A move is a row of its own rather
// than a field, so it is counted apart - and a preview that has only a move to
// offer must not say the plan agrees with itself, which is why the count is a
// parameter here rather than a fourth field of `counts`.
export function syncPreviewLine(counts, moves) {
  const c = counts || {};
  const fromAdo = Number(c.fromAdo) || 0;
  const toAdo = Number(c.toAdo) || 0;
  const conflicts = Number(c.conflicts) || 0;
  const moving = Number(moves) || 0;
  if (fromAdo + toAdo + conflicts === 0 && moving === 0) {
    return "Nothing to sync: every linked item agrees with its baseline.";
  }
  if (fromAdo + toAdo + conflicts === 0) {
    return "Nothing to change in any field, but " + moving +
      (moving === 1 ? " Assignment can move." : " Assignments can move.");
  }
  let text = fromAdo + " from ADO, " + toAdo + " to ADO, " +
    conflicts + (conflicts === 1 ? " conflict" : " conflicts");
  if (moving > 0) text += ", " + moving + (moving === 1 ? " move" : " moves");
  return text + ".";
}

// What a finished sync reads as, after the plan and ADO have both moved: the
// fields that landed each way, a record that moved to another Project, and what
// was left. An unanswered conflict and a refused work item are counted apart,
// because one is waiting for a person and the other for somebody to fix a cause.
export function syncResultLine(facts) {
  const f = facts || {};
  const applied = f.applied || {};
  const fromAdo = Number(applied.fromAdo) || 0;
  const toAdo = Number(applied.toAdo) || 0;
  const moved = Number(applied.moved) || 0;
  const unresolved = (f.unresolved || []).length;
  const refused = (f.refused || []).length;
  const missing = (f.missing || []).length;
  const gone = (f.gone || []).length;
  let text = "Synced: " + fromAdo + " from ADO, " + toAdo + " to ADO";
  if (moved) text += ", " + moved + (moved === 1 ? " record moved" : " records moved");
  if (unresolved) text += ", " + unresolved + (unresolved === 1 ? " conflict left" : " conflicts left");
  if (refused) text += ", " + refused + (refused === 1 ? " work item refused" : " work items refused");
  if (missing) text += ", " + missing + (missing === 1 ? " move not made" : " moves not made");
  if (gone) text += ", " + gone + (gone === 1 ? " work item gone" : " work items gone");
  return text + ".";
}

/*
 * When the whole plan last synced, said as an age: `Last full sync: 12 minutes
 * ago`. It is the plan's `adoSync.at`, which only a whole-plan run that applied
 * something moves - a single record's sync leaves it alone, because the instant
 * is a claim about every link rather than about the one somebody pressed.
 *
 * `now` is passed in rather than read here, so the same instant can be measured
 * twice in one test. A plan that has never had a full run says so, and no
 * address, count or second line is invented for it.
 */
export function syncAgeLine(at, now) {
  const instant = Date.parse(at === undefined || at === null ? "" : String(at));
  const current = Number(now);
  if (!Number.isFinite(instant) || !Number.isFinite(current)) return "Last full sync: never";
  const minutes = Math.floor((current - instant) / 60000);
  if (minutes < 1) return "Last full sync: just now";
  if (minutes === 1) return "Last full sync: 1 minute ago";
  if (minutes < 60) return "Last full sync: " + minutes + " minutes ago";
  const hours = Math.floor(minutes / 60);
  if (hours === 1) return "Last full sync: 1 hour ago";
  if (hours < 24) return "Last full sync: " + hours + " hours ago";
  const days = Math.floor(hours / 24);
  return days === 1 ? "Last full sync: 1 day ago" : "Last full sync: " + days + " days ago";
}

// A title as the conflict's own words name it: the trimmed text, and `not set`
// for a blank that would otherwise read as a missing value.
export function syncValueText(value) {
  const held = syncValue(value);
  return held !== null ? held : "not set";
}

// The one sentence a conflict is asked with: which field, what PACT has and
// what ADO has, and that nothing is chosen for the person. The presses below it
// are the two answers; there is deliberately no default.
export function syncConflictQuestion(conflict) {
  const c = conflict || {};
  return syncFieldLabel(c.field) + ": PACT has " + syncValueText(c.pact) +
    ", Azure DevOps has " + syncValueText(c.ado) + ".";
}
