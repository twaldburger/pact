/*
 * The Azure DevOps connection's rules: the mapping a plan carries, the ranks its
 * slots are checked by, the settings entry, the operations gating and the panel
 * lines.
 *
 * No test here calls Azure DevOps: the backlog payloads are the shapes the API
 * records, and the server's calls are covered in ado-api.test.mjs and
 * ado-auth.test.mjs.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore, seedPlan, validatePlan, ValidationError } from "../lib/plan.mjs";
import { adoState, transportMessage } from "../lib/ado.mjs";
import {
  ADO_AUTH_NOTE,
  ADO_CONNECT_FIRST,
  adoMappingInPlan,
  adoOperationState,
  adoRefusals,
  authenticationNoteLine,
  connectionLine,
  extraCertificatesLine,
  mappingRefusal,
  normalizeAdo,
  reportedTypes,
  typeRanks
} from "../public/lib/ado.mjs";
import { adoItem, optionGroups, optionsItems } from "../public/lib/options.mjs";
import { scratch } from "../test-support/scratch.mjs";

const tempDir = scratch("ado");
const tempFile = () => path.join(tempDir(), "pact.json");

/* --- the plan's block ---------------------------------------------------- */

const MAPPING = {
  organizationUrl: "https://dev.azure.com/example",
  project: "PACT",
  projectLevels: ["Initiative", "Epic"],
  assignmentLevels: ["Feature", "User Story"]
};

test("a plan without an ADO block is valid, exactly as it was", () => {
  assert.deepEqual(validatePlan(seedPlan()), []);
  assert.equal("ado" in seedPlan(), false);
});

test("a plan accepts an ADO block of two addresses and two lists of type names", () => {
  const plan = Object.assign(seedPlan(), { ado: MAPPING });
  assert.deepEqual(validatePlan(plan), []);
  // One type in a list is a list like any other.
  const single = Object.assign(seedPlan(), {
    ado: Object.assign({}, MAPPING, { projectLevels: ["Epic"], assignmentLevels: ["Feature"] })
  });
  assert.deepEqual(validatePlan(single), []);
});

test("a plan written before the lists is read as one-item lists, without a migration", () => {
  const legacy = Object.assign(seedPlan(), {
    ado: {
      organizationUrl: MAPPING.organizationUrl,
      project: "PACT",
      projectLevel: "Epic",
      assignmentLevel: "Feature",
      tagLevel: "User Story"
    }
  });
  // It loads: the singular keys are accepted as the lists of one they mean, and
  // the tag level is accepted rather than merely tolerated.
  assert.deepEqual(validatePlan(legacy), []);
  assert.deepEqual(normalizeAdo(legacy.ado), {
    organizationUrl: MAPPING.organizationUrl,
    project: "PACT",
    projectLevels: ["Epic"],
    assignmentLevels: ["Feature"]
  });
  // Read through the store, the plan carries the new shape and the tag level is
  // gone; the file itself still holds what it held until the plan is next
  // written, and that write stores the new shape.
  const file = tempFile();
  fs.writeFileSync(file, JSON.stringify(legacy, null, 2) + "\n");
  const store = createStore(file);
  assert.deepEqual(store.get().ado, normalizeAdo(legacy.ado));
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).ado.tagLevel, "User Story");
  // A no-op save writes nothing, so make a real change and check that the
  // next write stores the mapping in the new shape.
  store.setStep({ step: 5 });
  assert.equal("tagLevel" in JSON.parse(fs.readFileSync(file, "utf8")).ado, false);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).ado.projectLevels, ["Epic"]);
});

test("the plan refuses a credential-shaped key inside its ADO block", () => {
  ["token", "pat", "password", "personalAccessToken"].forEach((key) => {
    const block = Object.assign({}, MAPPING, { [key]: "a-secret" });
    const errors = validatePlan(Object.assign(seedPlan(), { ado: block }));
    assert.equal(errors.length, 1, key + " was accepted inside the plan");
    assert.match(errors[0], new RegExp("remove ado\\." + key));
    assert.match(errors[0], /PACT never stores a credential in the plan/);
  });
});

test("the block's shape is checked: the address pair, a non-empty list for each role, no stray key", () => {
  assert.match(adoRefusals(null)[0], /must be an object/);
  assert.match(adoRefusals({}).join(" "), /organisation address is required/);
  assert.match(adoRefusals(Object.assign({}, MAPPING, { organizationUrl: "dev.azure.com/x" })).join(" "), /start https:\/\//);
  assert.match(adoRefusals(Object.assign({}, MAPPING, { owner: "tim" })).join(" "), /unknown field 'owner'/);
  // Both lists are required, on a block that carries an address.
  const addressed = { organizationUrl: MAPPING.organizationUrl, project: "PACT" };
  assert.match(adoRefusals(addressed).join(" "), /projectLevels must name at least one work-item type/);
  assert.match(adoRefusals(addressed).join(" "), /assignmentLevels must name at least one work-item type/);
  // And an empty list is refused for what it is for, not for being empty.
  const emptyProject = Object.assign({}, MAPPING, { projectLevels: [] });
  assert.match(adoRefusals(emptyProject).join(" "), /the ADO types whose items become PACT Projects/);
  const emptyAssignment = Object.assign({}, MAPPING, { assignmentLevels: [] });
  assert.match(adoRefusals(emptyAssignment).join(" "), /the ADO types whose items become PACT Assignments/);
  // A list is a list: a bare name is refused in the plural key, and so is a
  // blank entry.
  assert.match(adoRefusals(Object.assign({}, MAPPING, { projectLevels: "Epic" })).join(" "),
    /ado\.projectLevels must be a list of work-item type names/);
  assert.match(adoRefusals(Object.assign({}, MAPPING, { assignmentLevels: ["Feature", "  "] })).join(" "),
    /must hold work-item type names, and nothing blank/);
  // A tag level is no longer part of the mapping: it is accepted, whatever it
  // holds, and left out of what is stored.
  assert.deepEqual(adoRefusals(Object.assign({}, MAPPING, { tagLevel: "  " })), []);
  assert.deepEqual(adoRefusals(Object.assign({}, MAPPING, { tagLevel: 42 })), []);
  assert.equal("tagLevel" in normalizeAdo(Object.assign({}, MAPPING, { tagLevel: "User Story" })), false);
});

test("the block is stored trimmed, with a trailing slash off the address, and a repeated name once", () => {
  assert.deepEqual(normalizeAdo({
    organizationUrl: " https://dev.azure.com/example/ ",
    project: " PACT ",
    projectLevels: [" Epic ", "Initiative", "Epic"],
    assignmentLevels: ["Feature"],
    tagLevel: null
  }), {
    organizationUrl: "https://dev.azure.com/example",
    project: "PACT",
    projectLevels: ["Epic", "Initiative"],
    assignmentLevels: ["Feature"]
  });
});

test("a plan file carrying a credential inside its block refuses to load", () => {
  const file = tempFile();
  fs.writeFileSync(file, JSON.stringify(Object.assign(seedPlan(), {
    ado: Object.assign({}, MAPPING, { token: "a-secret" })
  })));
  assert.throws(() => createStore(file), /ado must never carry a credential/);
});

test("a plan file whose mapping address is not an allowed https ADO address refuses to load", () => {
  const bad = [
    "https://evil.example/example",
    "http://dev.azure.com/example",
    "https://user@dev.azure.com/example",
    "https://dev.azure.com:8443/example",
    "https://dev.azure.com/example?x=1",
    "https://dev.azure.com/example/PACT/evil"
  ];
  bad.forEach((organizationUrl) => {
    const file = tempFile();
    fs.writeFileSync(file, JSON.stringify(Object.assign(seedPlan(), {
      ado: Object.assign({}, MAPPING, { organizationUrl: organizationUrl })
    })));
    assert.throws(() => createStore(file), /not a valid plan/, organizationUrl);
    const store = createStore(tempFile());
    assert.throws(() => store.setAdo({
      ado: Object.assign({}, MAPPING, { organizationUrl: organizationUrl })
    }), ValidationError, organizationUrl);
    assert.equal(store.get().ado, undefined, organizationUrl);
  });
});

/* --- the ranks ----------------------------------------------------------- */

// The backlog levels the spike read from the owner's instance: one number per
// type, higher meaning a higher level.
const BACKLOGS = {
  count: 4,
  value: [
    { id: "Microsoft.TaskCategory", name: "Tasks", rank: 1, workItemTypes: [{ name: "Task" }, { name: "Bug" }] },
    { id: "Microsoft.RequirementCategory", name: "Stories", rank: 2, workItemTypes: [{ name: "User Story" }] },
    { id: "Microsoft.FeatureCategory", name: "Features", rank: 3, workItemTypes: [{ name: "Feature" }] },
    { id: "Microsoft.EpicCategory", name: "Epics", rank: 4, workItemTypes: [{ name: "Epic" }] }
  ]
};

const TYPES = {
  count: 5,
  value: [{ name: "Bug" }, { name: "Epic" }, { name: "Feature" }, { name: "Task" }, { name: "User Story" }]
};

test("the instance's backlog levels become one rank per type, highest first", () => {
  assert.deepEqual(typeRanks(BACKLOGS), [
    { name: "Epic", rank: 4 },
    { name: "Feature", rank: 3 },
    { name: "User Story", rank: 2 },
    { name: "Bug", rank: 1 },
    { name: "Task", rank: 1 }
  ]);
  assert.deepEqual(typeRanks(null), []);
  assert.deepEqual(reportedTypes(TYPES), ["Bug", "Epic", "Feature", "Task", "User Story"]);
});

const INSTANCE = { ranks: typeRanks(BACKLOGS), reported: reportedTypes(TYPES) };

test("two project levels and two assignment levels pass when every assignment ranks below every project", () => {
  assert.equal(mappingRefusal({ projectLevels: ["Epic"], assignmentLevels: ["Feature"] }, INSTANCE), null);
  assert.equal(mappingRefusal({ projectLevels: ["Epic"], assignmentLevels: ["User Story"] }, INSTANCE), null);
  assert.equal(mappingRefusal({ projectLevels: ["Epic", "Feature"], assignmentLevels: ["User Story"], }, INSTANCE), null);
  // A singular block is the same one-item list, so it is checked the same way.
  assert.equal(mappingRefusal({ projectLevel: "Epic", assignmentLevel: "Feature" }, INSTANCE), null);
});

test("an equal or inverted pair refuses, naming both ranks", () => {
  const equal = mappingRefusal({ projectLevels: ["Feature"], assignmentLevels: ["Feature"] }, INSTANCE);
  assert.match(equal, /'Feature' \(rank 3\)/);
  assert.equal((equal.match(/rank 3/g) || []).length, 2);

  const inverted = mappingRefusal({ projectLevels: ["Feature"], assignmentLevels: ["Epic"] }, INSTANCE);
  assert.match(inverted, /'Feature' \(rank 3\)/);
  assert.match(inverted, /'Epic' \(rank 4\)/);
  assert.match(inverted, /must be a higher level/);

  // One list is only as good as its worst pair: the lowest project type against
  // the highest assignment type is the pair that collides.
  const overlapping = mappingRefusal({
    projectLevels: ["Epic", "Feature"],
    assignmentLevels: ["User Story", "Feature"]
  }, INSTANCE);
  assert.match(overlapping, /The project type 'Feature' \(rank 3\)/);
  assert.match(overlapping, /the assignment type 'Feature' \(rank 3\)/);
  assert.match(overlapping, /every assignment type has to rank below every project type/);
});

test("a type with no backlog level cannot sit in either list", () => {
  const noRank = { ranks: typeRanks(BACKLOGS), reported: reportedTypes(TYPES).concat("Test Case") };
  assert.match(mappingRefusal({ projectLevels: ["Test Case"], assignmentLevels: ["Feature"] }, noRank),
    /no backlog level to the project type 'Test Case'/);
  assert.match(mappingRefusal({ projectLevels: ["Epic", "Test Case"], assignmentLevels: ["Feature"] }, noRank),
    /no backlog level to the project type 'Test Case'/);
  assert.match(mappingRefusal({ projectLevels: ["Epic"], assignmentLevels: ["Test Case"] }, noRank),
    /no backlog level to the assignment type 'Test Case'/);
});

/* --- the menu's entry ---------------------------------------------------- */

test("the settings are always an entry in the Settings menu's last group, after Plan file", () => {
  const groups = optionGroups(optionsItems());
  const last = groups[groups.length - 1];
  assert.deepEqual(last, ["plan-file", "ado", "server-logs"]);
  // Titled for what it configures, with the ellipsis every panel-opener here
  // carries: opening it is the settings and nothing else.
  assert.equal(adoItem(null).label, "Azure DevOps...");
  assert.equal(adoItem(undefined).detail, "Not configured");
  assert.equal(adoItem({ project: "PACT" }).detail, "PACT");
  assert.equal(adoItem({ project: "" }).detail, "Not configured");
});

/* --- the two doors ------------------------------------------------------- */

// The settings hold configuration and the operations hold the import, and the
// top bar's button is the second door. Whether that button may be opened is one
// of the rules: a mapping in the plan, and Azure CLI sign-in surfaces on the
// press rather than withholding the door.

const COMPLETE = {
  organizationUrl: "https://dev.azure.com/example",
  project: "PACT",
  projectLevels: ["Epic"],
  assignmentLevels: ["Feature"]
};

test("a mapping is in the plan only when both of its lists and its address are", () => {
  assert.equal(adoMappingInPlan(null), false);
  assert.equal(adoMappingInPlan({}), false);
  assert.equal(adoMappingInPlan(COMPLETE), true);
  // A list with nothing in it produces no record, so it is not a mapping.
  assert.equal(adoMappingInPlan(Object.assign({}, COMPLETE, { projectLevels: [] })), false);
  assert.equal(adoMappingInPlan(Object.assign({}, COMPLETE, { assignmentLevels: [] })), false);
  // A half-made mapping is not one: an operation reading it would fail.
  ["organizationUrl", "project", "projectLevels", "assignmentLevels"].forEach((key) => {
    const short = Object.assign({}, COMPLETE);
    delete short[key];
    assert.equal(adoMappingInPlan(short), false, key);
  });
  // A tag level is no longer part of the mapping, so it does not stop one being
  // recognised; a credential-shaped key still does.
  assert.equal(adoMappingInPlan(Object.assign({ tagLevel: "Initiative" }, COMPLETE)), true);
  assert.equal(adoMappingInPlan(Object.assign({ pat: "a-secret" }, COMPLETE)), false);
});

test("no mapping: the button is withheld and says where to go", () => {
  const state = adoOperationState(null);
  assert.equal(state.enabled, false);
  assert.equal(state.missing, "mapping");
  assert.equal(state.title, "Connect PACT to Azure DevOps first: Settings then Azure DevOps\u2026");
  assert.equal(ADO_CONNECT_FIRST, state.title);
});

test("a mapping in the plan enables the operations; Azure CLI sign-in surfaces on the press", () => {
  const state = adoOperationState(COMPLETE);
  assert.equal(state.enabled, true);
  assert.equal(state.missing, "");
  assert.equal(state.title, "Import a work item from Azure DevOps");
  // There is no separate token state that could withhold the door.
  assert.equal(adoOperationState(COMPLETE, false).enabled, true);
});

test("the store refuses a credential-shaped key on a direct write too", () => {
  const store = createStore(tempFile());
  assert.throws(() => store.setAdo({ ado: Object.assign({}, MAPPING, { pat: "a-secret" }) }), ValidationError);
  assert.equal(store.get().ado, undefined);
  // And nothing was recorded as an undo step by the refusal.
  assert.equal(store.canUndo(), false);
});

test("the mapping round-trips through the store as one undo step", () => {
  const file = tempFile();
  const store = createStore(file);

  const saved = store.setAdo({ ado: MAPPING });
  assert.deepEqual(saved.ado, MAPPING);
  assert.deepEqual(store.get().ado, MAPPING);
  // It is plan data, so it is written to the plan file and reloads with it.
  const reloaded = createStore(file);
  assert.deepEqual(reloaded.get().ado, MAPPING);

  store.undo();
  assert.equal(store.get().ado, undefined);
  assert.deepEqual(createStore(file).get().ado, undefined);

  store.redo();
  assert.deepEqual(store.get().ado, MAPPING);

  // Clearing is its own write and its own undo step.
  store.setAdo({ ado: null });
  assert.equal(store.get().ado, undefined);
  store.undo();
  assert.deepEqual(store.get().ado, MAPPING);
});

test("the connection state reports the mapping and no token field", () => {
  const dir = tempDir();
  const store = createStore(path.join(dir, "plan.json"));
  store.setAdo({ ado: MAPPING });
  const state = adoState(store, { runtime: { platform: "linux", env: {} } });
  assert.deepEqual(state.mapping, MAPPING);
  assert.equal("token" in state, false);
  assert.equal(JSON.stringify(state).includes("a-real-token"), false);
});

test("the connection state carries NODE_EXTRA_CA_CERTS from the server environment, trimmed", () => {
  const dir = tempDir();
  const store = createStore(path.join(dir, "plan.json"));
  const extraCertificates = (env) => adoState(store, {
    configPath: null,
    home: dir,
    runtime: { platform: "linux", env }
  }).extraCertificates;
  assert.equal(extraCertificates({ NODE_EXTRA_CA_CERTS: "/etc/pact/corp.pem" }), "/etc/pact/corp.pem");
  assert.equal(extraCertificates({ NODE_EXTRA_CA_CERTS: "  /etc/pact/corp.pem \n" }), "/etc/pact/corp.pem");
  assert.equal(extraCertificates({ NODE_EXTRA_CA_CERTS: "" }), "");
  assert.equal(extraCertificates({ NODE_EXTRA_CA_CERTS: "   " }), "");
  assert.equal(extraCertificates({}), "");
});

/* --- transport failures --------------------------------------------------- */

const CERTIFICATE_CODES = [
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "DEPTH_ZERO_SELF_SIGNED_CERT"
];

test("a certificate trust failure names the certificate, the origin, the code and NODE_EXTRA_CA_CERTS", () => {
  const url = "https://dev.azure.com/example/_apis/projects/PACT?api-version=7.1";
  CERTIFICATE_CODES.forEach((code) => {
    const message = transportMessage(code, url);
    assert.match(message, /certificate for https:\/\/dev\.azure\.com is not trusted/);
    assert.ok(message.includes("(" + code + ")"), message);
    assert.match(message, /TLS-inspecting proxy/);
    assert.match(message, /root CA in NODE_EXTRA_CA_CERTS before PACT starts/);
    // No request address or path from the call leaks into the sentence.
    assert.equal(message.includes("_apis"), false);
    assert.equal(message.includes("api-version"), false);
  });
});

test("every other transport failure keeps the generic unreachable sentence", () => {
  const url = "https://dev.azure.com/example/_apis/projects/PACT?api-version=7.1";
  ["ENOTFOUND", "ECONNRESET", "TimeoutError", "error"].forEach((code) => {
    assert.equal(transportMessage(code, url),
      "PACT could not reach Azure DevOps - no answer from https://dev.azure.com. " +
      "Check the organisation address and this machine's connection.");
  });
});

/* --- the panel's status lines -------------------------------------------- */

// The panel draws a read-only authentication note always, and the connection's
// only once a test has run. Each state is worded here rather than in the
// browser, so the class that colours a good one green is held with the sentence
// it colours.

test("the authentication note is neutral and states Azure CLI sign-in", () => {
  const note = authenticationNoteLine();
  assert.equal(note.text, ADO_AUTH_NOTE);
  assert.match(note.text, /PACT uses Azure CLI authentication/);
  assert.match(note.text, /az login in the terminal that starts PACT/);
  assert.match(note.text, /Test connection/);
  assert.match(note.className, /^panel__sub ado__line ado__authnote$/);
  assert.equal(/\bis-(ok|failed)\b/.test(note.className), false, note.className);
});

test("there is no connection line until a test has run", () => {
  assert.equal(connectionLine(null), null);
});

test("the extra certificates line is drawn only when a path is set, in the neutral style", () => {
  assert.equal(extraCertificatesLine(""), null);
  assert.equal(extraCertificatesLine("   "), null);
  assert.equal(extraCertificatesLine(undefined), null);
  const line = extraCertificatesLine(" /etc/pact/corp.pem ");
  assert.equal(line.text, "Extra certificates loaded from /etc/pact/corp.pem.");
  assert.equal(line.title, "");
  assert.match(line.className, /^panel__sub ado__line ado__certificates$/);
  assert.equal(/\bis-ok\b|\bis-failed\b/.test(line.className), false, line.className);
  // The same neutral style the authentication note uses.
  const neutral = authenticationNoteLine();
  assert.equal(neutral.className.includes("is-"), false);
  assert.equal(line.className.split(" ").slice(0, 2).join(" "),
    neutral.className.split(" ").slice(0, 2).join(" "));
});

test("a successful test names the project, the team and every rank, green, with its status in the title", () => {
  const line = connectionLine({
    ok: true,
    project: "PACT",
    team: "PACT Team",
    types: [
      { name: "Epic", rank: 4 },
      { name: "Feature", rank: 3 },
      { name: "User Story", rank: 2 },
      { name: "Bug", rank: 1 },
      { name: "Task", rank: 1 }
    ],
    status: 203
  });
  // The line names what the mapping rows are chosen from; the URL is already
  // visible in the field above it, so it is not repeated here.
  assert.equal(line.text, "Connected to PACT (PACT Team): Epic 4, Feature 3, User Story 2, Bug 1, Task 1.");
  assert.match(line.className, /\bis-ok\b/);
  assert.equal(line.className.includes("is-failed"), false);
  // The status code is the reader's clue if they are debugging a proxy, and
  // nobody else's business: it is the title, never the words.
  assert.match(line.title, /203/);
  assert.equal(line.text.includes("203"), false);
});

test("a failed test keeps its own message, in the danger treatment", () => {
  const line = connectionLine({ ok: false, message: "Azure DevOps rejected the signed-in Azure CLI account (401)." });
  assert.equal(line.text, "Azure DevOps rejected the signed-in Azure CLI account (401).");
  assert.match(line.className, /\bis-failed\b/);
  assert.equal(line.className.includes("is-ok"), false);
  assert.equal(line.title, "");
});
