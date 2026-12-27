/*
 * The one URL field in the Azure DevOps settings: what a pasted URL is read as,
 * and what the panel does with the reading.
 *
 * The reading itself is a pure function, so every accepted shape, the dropped
 * tail and the refusals are asserted here directly. So is the pair a press
 * sends, and what the three mapping rows offer by default - neither is a DOM
 * question, so neither needs one. What the panel draws - one URL and no other
 * address field, the three rows named after PACT's things, each explaining
 * itself as a title - is checked by reading the script the browser is handed,
 * the way the other panel tests read one.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ADO_PROJECT_IN_URL,
  ADO_ROW_TIPS,
  ADO_URL_SHAPES,
  addressFromUrl,
  addressRefusals,
  adoRefusals,
  adoUrlFor,
  mappingRefusal,
  normalizeAdo,
  readAdoAddress,
  readAdoUrl,
  typeRanks
} from "../public/lib/ado.mjs";

const APP = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const FEATURES = readFileSync(new URL("../docs/features.md", import.meta.url), "utf8");

/* --- every shape the issue lists ------------------------------------------ */

// The five forms, each read to the same pair: an organisation address and a
// project name, whichever way round the URL spells them.
const SAME_PAIR = [
  ["the project on dev.azure.com", "https://dev.azure.com/example/PACT"],
  ["a work item deep link", "https://dev.azure.com/example/PACT/_workitems/edit/12345"],
  ["a board link", "https://dev.azure.com/example/PACT/_boards/board/t/PACT Team/Boards"],
  ["the project on visualstudio.com", "https://example.visualstudio.com/PACT"],
  ["the project under DefaultCollection",
    "https://example.visualstudio.com/DefaultCollection/PACT"],
  ["a work item under DefaultCollection",
    "https://example.visualstudio.com/DefaultCollection/PACT/_workitems/edit/7"]
];

SAME_PAIR.forEach(([what, url]) => {
  test(what + " reads the same organisation and project", () => {
    assert.deepEqual(readAdoUrl(url), {
      organizationUrl: url.includes("visualstudio.com")
        ? "https://example.visualstudio.com"
        : "https://dev.azure.com/example",
      organization: "example",
      project: "PACT",
      refusal: ""
    });
  });
});

/* --- what is dropped, and what is decoded -------------------------------- */

test("a trailing slash is dropped", () => {
  assert.equal(readAdoUrl("https://dev.azure.com/example/PACT/").organizationUrl,
    "https://dev.azure.com/example");
  assert.equal(readAdoUrl("https://dev.azure.com/example/PACT/").project, "PACT");
  assert.equal(readAdoUrl("https://dev.azure.com/example/").organization, "example");
});

test("a query string and a fragment are refused, not dropped", () => {
  [
    "https://dev.azure.com/example/PACT?foo=bar&baz=1",
    "https://dev.azure.com/example/PACT?foo=bar&baz=1#anchor",
    "https://dev.azure.com/example/PACT#anchor",
    "https://dev.azure.com/example?foo=bar",
    "https://example.visualstudio.com/PACT?workitem=12345"
  ].forEach((url) => {
    const reading = readAdoUrl(url);
    assert.equal(reading.organizationUrl, "", url);
    assert.equal(reading.project, "", url);
    assert.match(reading.refusal, /query string or a fragment/, url);
    assert.ok(reading.refusal.includes(ADO_URL_SHAPES), url);
  });
});

test("percent-encoded names are decoded", () => {
  assert.equal(readAdoUrl("https://dev.azure.com/example/PACT%20Lab").project, "PACT Lab");
  assert.equal(readAdoUrl("https://dev.azure.com/example/PACT%2BLab").project, "PACT+Lab");
});

test("the scheme may be left off, and is stored as https", () => {
  assert.deepEqual(readAdoUrl("dev.azure.com/example/PACT"),
    readAdoUrl("https://dev.azure.com/example/PACT"));
  assert.equal(readAdoUrl("dev.azure.com/example/PACT").organizationUrl,
    "https://dev.azure.com/example");
});

test("plaintext http is refused", () => {
  [
    "http://dev.azure.com/example/PACT",
    "http://example.visualstudio.com/PACT",
    "ftp://dev.azure.com/example/PACT",
    "http://dev.azure.com/example/PACT/_workitems/edit/12345"
  ].forEach((url) => {
    const reading = readAdoUrl(url);
    assert.equal(reading.organizationUrl, "", url);
    assert.equal(reading.project, "", url);
    assert.match(reading.refusal, /https:\/\/ only/, url);
    assert.ok(reading.refusal.includes(ADO_URL_SHAPES), url);
  });
});

test("user info and ports are refused", () => {
  const userInfo = [
    "https://user@dev.azure.com/example/PACT",
    "https://user:password@dev.azure.com/example/PACT",
    "https://@dev.azure.com/example/PACT",
    "https://user@example.visualstudio.com/PACT"
  ];
  userInfo.forEach((url) => {
    const reading = readAdoUrl(url);
    assert.equal(reading.organizationUrl, "", url);
    assert.match(reading.refusal, /user name or password/, url);
    assert.ok(reading.refusal.includes(ADO_URL_SHAPES), url);
  });
  const ports = [
    "https://dev.azure.com:8443/example/PACT",
    "https://dev.azure.com:443/example/PACT",
    "https://example.visualstudio.com:443/PACT"
  ];
  ports.forEach((url) => {
    const reading = readAdoUrl(url);
    assert.equal(reading.organizationUrl, "", url);
    assert.match(reading.refusal, /port/, url);
    assert.ok(reading.refusal.includes(ADO_URL_SHAPES), url);
  });
});

test("an arbitrary path below the project is refused", () => {
  [
    "https://dev.azure.com/example/PACT/evil",
    "https://dev.azure.com/example/PACT/anything/else",
    "https://dev.azure.com/example/PACT/_evil",
    "https://dev.azure.com/example/PACT/_workitems-extra",
    "https://example.visualstudio.com/PACT/evil",
    "https://example.visualstudio.com/DefaultCollection/PACT/anything",
    "https://dev.azure.com/example/_workitems/edit/12345"
  ].forEach((url) => {
    const reading = readAdoUrl(url);
    assert.equal(reading.organizationUrl, "", url);
    assert.equal(reading.project, "", url);
    assert.ok(reading.refusal.includes(ADO_URL_SHAPES), url);
  });
});

test("an attacker host that merely looks like ADO is refused", () => {
  [
    "https://dev.azure.com.evil.example/example/PACT",
    "https://evil-dev.azure.com/example/PACT",
    "https://example.visualstudio.com.evil.example/PACT",
    "https://evilvisualstudio.com/PACT",
    "https://dev.azure.com@evil.example/example/PACT",
    "https://dev.azure.com%2eevil.example/example/PACT"
  ].forEach((url) => {
    const reading = readAdoUrl(url);
    assert.equal(reading.organizationUrl, "", url);
    assert.equal(reading.project, "", url);
    assert.notEqual(reading.refusal, "", url);
    assert.ok(reading.refusal.includes(ADO_URL_SHAPES), url);
  });
});

test("equivalent accepted spellings canonicalise to one pair", () => {
  const dev = readAdoUrl("https://DEV.AZURE.COM/Example/PACT/");
  const vs = readAdoUrl("https://Example.VisualStudio.com/DefaultCollection/PACT/");
  assert.deepEqual(dev, {
    organizationUrl: "https://dev.azure.com/example",
    organization: "example",
    project: "PACT",
    refusal: ""
  });
  assert.equal(vs.organization, "example");
  assert.equal(vs.project, "PACT");
  assert.equal(vs.organizationUrl, "https://example.visualstudio.com");
  assert.deepEqual(readAdoAddress({ organizationUrl: "https://DEV.AZURE.COM/Example/", project: " PACT " }), {
    organizationUrl: "https://dev.azure.com/example",
    organization: "example",
    project: "PACT",
    refusal: ""
  });
});

/* --- a URL with no project is not an error ------------------------------- */

test("a bare organisation URL reads the organisation and leaves the project empty", () => {
  assert.deepEqual(readAdoUrl("https://dev.azure.com/example"), {
    organizationUrl: "https://dev.azure.com/example",
    organization: "example",
    project: "",
    refusal: ""
  });
  assert.deepEqual(readAdoUrl("https://example.visualstudio.com/DefaultCollection"), {
    organizationUrl: "https://example.visualstudio.com",
    organization: "example",
    project: "",
    refusal: ""
  });
});

/* --- refusals ------------------------------------------------------------ */

test("a host that is neither dev.azure.com nor visualstudio.com is refused, not coerced", () => {
  [
    "https://example.com/example/PACT",
    "https://dev.azure.com.example.com/example/PACT",
    "https://example.visualstudio.example.com/PACT",
    "https://x.y.visualstudio.com/PACT"
  ].forEach((url) => {
    const reading = readAdoUrl(url);
    assert.equal(reading.organizationUrl, "", url);
    assert.equal(reading.project, "", url);
    assert.match(reading.refusal, /dev\.azure\.com/, url);
    assert.match(reading.refusal, /visualstudio\.com/, url);
  });
});

test("prose that is not a URL at all is refused", () => {
  ["my project is called PACT", "PACT Lab", "not a url at all.", "https://"].forEach((text) => {
    const reading = readAdoUrl(text);
    assert.equal(reading.organizationUrl, "", text);
    assert.match(reading.refusal, /^That is not a URL\./, text);
  });
});

test("an empty field is refused with what to paste", () => {
  assert.match(readAdoUrl("").refusal, /Enter the URL/);
  assert.ok(readAdoUrl("").refusal.includes(ADO_URL_SHAPES));
  assert.ok(readAdoUrl("   ").refusal.includes(ADO_URL_SHAPES));
});

test("a dev.azure.com address with no organisation is refused", () => {
  ["https://dev.azure.com", "https://dev.azure.com/", "https://dev.azure.com/_apis/projects"].forEach((url) => {
    const reading = readAdoUrl(url);
    assert.equal(reading.organizationUrl, "", url);
    assert.ok(reading.refusal.includes(ADO_URL_SHAPES), url);
  });
});

test("every refusal names the shapes it accepts", () => {
  ["https://example.com/x/y", "prose", "", "https://dev.azure.com"].forEach((url) => {
    assert.ok(readAdoUrl(url).refusal.includes(ADO_URL_SHAPES), url);
  });
});

/* --- the stored mapping's address pair ----------------------------------- */

test("a stored mapping's address is held to the same strict allowlist", () => {
  const bad = [
    "https://evil.example/example",
    "http://dev.azure.com/example",
    "https://user@dev.azure.com/example",
    "https://dev.azure.com:8443/example",
    "https://dev.azure.com/example?x=1",
    "https://dev.azure.com/example#frag",
    "https://dev.azure.com/example/PACT",
    "https://dev.azure.com/example/PACT/evil",
    "dev.azure.com/example"
  ];
  bad.forEach((organizationUrl) => {
    const refusals = addressRefusals({ organizationUrl: organizationUrl, project: "PACT" });
    assert.equal(refusals.length, 1, organizationUrl);
    const blockRefusals = adoRefusals({
      organizationUrl: organizationUrl,
      project: "PACT",
      projectLevels: ["Epic"],
      assignmentLevels: ["Feature"]
    });
    assert.deepEqual(blockRefusals, refusals, organizationUrl);
  });
});

test("a valid stored mapping canonicalises its address and keeps its project", () => {
  const saved = normalizeAdo({
    organizationUrl: "https://DEV.AZURE.COM/Example/",
    project: " PACT ",
    projectLevels: ["Epic"],
    assignmentLevels: ["Feature"]
  });
  assert.equal(saved.organizationUrl, "https://dev.azure.com/example");
  assert.equal(saved.project, "PACT");
  assert.deepEqual(addressRefusals(saved), []);
  assert.deepEqual(adoRefusals(saved), []);
});

/* --- the pair a press sends ---------------------------------------------- */

test("a URL naming the project is the whole address a press needs", () => {
  assert.deepEqual(addressFromUrl("https://dev.azure.com/example/PACT"), {
    organizationUrl: "https://dev.azure.com/example",
    organization: "example",
    project: "PACT",
    refusal: ""
  });
  assert.deepEqual(addressFromUrl("https://example.visualstudio.com/DefaultCollection/PACT"), {
    organizationUrl: "https://example.visualstudio.com",
    organization: "example",
    project: "PACT",
    refusal: ""
  });
});

test("a URL naming no project is refused rather than sent without one", () => {
  const reading = addressFromUrl("https://dev.azure.com/example");
  assert.equal(reading.organizationUrl, "https://dev.azure.com/example");
  assert.equal(reading.project, "");
  assert.equal(reading.refusal, ADO_PROJECT_IN_URL);
  assert.match(reading.refusal, /https:\/\/dev\.azure\.com\/<organisation>\/<project>/);
});

test("the parser's refusal is passed through, worded once", () => {
  assert.equal(addressFromUrl("prose").refusal, readAdoUrl("prose").refusal);
  assert.equal(addressFromUrl("https://example.com/x/y").refusal,
    readAdoUrl("https://example.com/x/y").refusal);
  assert.equal(addressFromUrl("").refusal, readAdoUrl("").refusal);
});

/* --- the two lists: a list per role, not a picker ------------------------ */

const RANKS = typeRanks({
  value: [
    { rank: 4, workItemTypes: [{ name: "Initiative" }] },
    { rank: 3, workItemTypes: [{ name: "Epic" }] },
    { rank: 2, workItemTypes: [{ name: "Feature" }] },
    { rank: 1, workItemTypes: [{ name: "User Story" }] }
  ]
});

test("a mapping may name two project types and two assignment types at once", () => {
  // The rule is a pair of sets, not a pair of names: every assignment type
  // ranks below every project type, which two levels on each side still does.
  assert.equal(mappingRefusal({
    projectLevels: ["Initiative", "Epic"],
    assignmentLevels: ["Feature", "User Story"]
  }, { ranks: RANKS }), null);
  // And the lists are read the same whether one name is in them or two.
  assert.equal(mappingRefusal({ projectLevels: ["Epic"], assignmentLevels: ["Feature"] }, { ranks: RANKS }), null);
});

/* --- the pair as one URL -------------------------------------------------- */

test("a stored pair reads back as the URL whose reading is that pair", () => {
  [
    { organizationUrl: "https://dev.azure.com/example", project: "PACT" },
    { organizationUrl: "https://dev.azure.com/example", project: "PACT Lab" },
    { organizationUrl: "https://example.visualstudio.com", project: "Atlas/Platform" }
  ].forEach((mapping) => {
    const url = adoUrlFor(mapping);
    const reading = readAdoUrl(url);
    assert.equal(reading.organizationUrl, mapping.organizationUrl, url);
    assert.equal(reading.project, mapping.project, url);
  });
});

test("a pair with no address is no URL", () => {
  assert.equal(adoUrlFor({ project: "PACT" }), "");
  assert.equal(adoUrlFor({ organizationUrl: "https://dev.azure.com/example" }),
    "https://dev.azure.com/example");
});

/* --- the panel ------------------------------------------------------------ */

// The settings panel's source, from its opening function to the operations
// panel that follows it, read the way the other panel tests read one.
const PANEL = (() => {
  const start = APP.indexOf("function openAdoSettingsPanel(");
  assert.ok(start >= 0, "the Azure DevOps settings panel is not in the script");
  const end = APP.indexOf("\n/* --- the Azure DevOps operations panel", start);
  assert.ok(end > start, "the settings panel does not end where the operations panel begins");
  return APP.slice(start, end);
})();

// The form row the panel's labels are built from, where a label's explanation
// is attached.
const FORM_ROW = (() => {
  const start = APP.indexOf("function formRow(");
  assert.ok(start >= 0, "the form row is not in the script");
  const end = APP.indexOf("\nfunction input(", start);
  assert.ok(end > start, "the form row does not end where the next helper begins");
  return APP.slice(start, end);
})();

// The mapping list's control, where the two dropdowns come from.
const FILL = (() => {
  const start = APP.indexOf("function levelPicker(");
  assert.ok(start >= 0, "the mapping list's control is not in the script");
  const end = APP.indexOf("\n/* --- the help panel", start);
  assert.ok(end > start, "the list control does not end where the help panel begins");
  return APP.slice(start, end);
})();

test("the panel asks for the URL and for nothing else about the address", () => {
  assert.match(PANEL, /var urlInput = input\(adoUrlFor\(mapping\)\);/);
  assert.match(PANEL, /form\.appendChild\(formRow\("URL", urlInput\)\);/);
  // One address field: no organisation input, no project input, and no line
  // saying what the URL was read as.
  const ids = [...PANEL.matchAll(/\.id = "(ado-[a-z-]+)";/g)].map((m) => m[1]);
  assert.deepEqual(ids.filter((id) => /^ado-(url|org|project)$/.test(id)), ["ado-url"]);
  assert.doesNotMatch(PANEL, /ado-org|ado-project"|orgInput|projectInput/);
  assert.doesNotMatch(PANEL, /readLine|adoReadingLine|ado__read/);
});

test("the pair a press sends is read from that URL, by the shared rules", () => {
  assert.match(PANEL, /function address\(\) \{\s*return addressFromUrl\(urlInput\.value\);\s*\}/);
  assert.match(PANEL, /api\("POST", "\/api\/ado\/test", \{\s*organizationUrl: reading\.organizationUrl,\s*project: reading\.project\s*\}\)/);
  assert.match(PANEL, /organizationUrl: reading\.organizationUrl,\s*project: reading\.project,\s*projectLevels:/);
  // The refusal is the shared rules' own, so the panel cannot word a second set
  // of accepted shapes that drifts from the ones the reading accepts.
  assert.match(PANEL, /var reading = address\(\);\s*if \(reading\.refusal\) \{/);
  assert.doesNotMatch(PANEL, /dev\.azure\.com\/ needs|visualstudio\.com' addresses/);
});

test("the two rows are named after PACT's things, with no lead-in and no 'type'", () => {
  assert.match(PANEL, /form\.appendChild\(formRow\("Project", projectLevels\.node, ADO_ROW_TIPS\.project\)\);/);
  assert.match(PANEL, /form\.appendChild\(formRow\("Assignment", assignmentLevels\.node, ADO_ROW_TIPS\.assignment\)\);/);
  assert.doesNotMatch(PANEL, /formRow\("(Project|Assignment|Tag) type/);
  assert.doesNotMatch(PANEL, /type"\s*,/);
  // The tag row is gone entirely: no control, no id, no explanation, and no
  // word for it anywhere in the panel.
  assert.doesNotMatch(PANEL, /tagLevel|tag-level|"Tag"|ADO_ROW_TIPS\.tag/i);
});

test("each row's explanation rides on the row's label, not only on the select", () => {
  assert.match(FORM_ROW, /if \(tip\) span\.setAttribute\("title", tip\);/);
  assert.match(FORM_ROW, /span\.textContent = label;/);
  assert.match(FORM_ROW, /row\.appendChild\(span\);/);
  // The native title is the app's existing way: a block's own explanation is
  // set the same way, and nothing new is drawn for it.
  assert.match(APP, /b\.setAttribute\("title", full\);/);
});

test("the two explanations are one sentence each, in the app's voice", () => {
  assert.equal(Object.keys(ADO_ROW_TIPS).join(","), "project,assignment");
  assert.match(ADO_ROW_TIPS.project, /^The ADO work-item types that become PACT Projects/);
  assert.match(ADO_ROW_TIPS.assignment, /^The ADO work-item types that become PACT Assignments/);
  // The Project row's explanation still states the rank rule, in the plural.
  assert.match(ADO_ROW_TIPS.project, /must rank above every type on the Assignment row/);
  Object.values(ADO_ROW_TIPS).forEach((tip) => {
    assert.ok(tip.trim() !== "");
    assert.match(tip, /\.$/, tip);
    // One sentence: the only full stop is the one that ends it.
    assert.equal(tip.split(". ").length, 1, tip);
  });
});

test("the two lists are chosen from the instance's types, and nothing is pre-chosen", () => {
  // The two fields are the tick list over the instance's ranked types, opening
  // with the plan's stored lists - so two names on each side is a plan the
  // panel can open and a save it can send.
  assert.match(PANEL, /var projectLevels = levelPicker\("Project work-item types"\);/);
  assert.match(PANEL, /projectLevels\.fill\(\[\], mapping\.projectLevels \|\| \[\]\);/);
  assert.match(PANEL, /var assignmentLevels = levelPicker\("Assignment work-item types"\);/);
  assert.match(PANEL, /assignmentLevels\.fill\(\[\], mapping\.assignmentLevels \|\| \[\]\);/);
  assert.match(PANEL, /projectLevels\.fill\(ranked, currentOr\(projectLevels, mapping\.projectLevels\)\);/);
  assert.match(PANEL, /assignmentLevels\.fill\(ranked, currentOr\(assignmentLevels, mapping\.assignmentLevels\)\);/);
  // What a save sends is the two lists, and the shared rules refuse an empty
  // one before the request is made.
  assert.match(PANEL, /projectLevels: projectLevels\.chosen\(\),\s*assignmentLevels: assignmentLevels\.chosen\(\)/);
  assert.match(PANEL, /var refusals = adoRefusals\(payload\);/);
  // A list is a list: the control offers every type as a row to tick, not as
  // the one value of a select, and the rows come from the shared rules.
  assert.match(FILL, /suggest: function \(\) \{ return choiceRows\(vocabulary, levels\); \}/);
  assert.match(FILL, /seeded: function \(\) \{ return levels; \}/);
  // A stored name the instance did not report stays listed and ticked, so the
  // panel shows what the plan holds rather than dropping it. The rule is
  // choiceRows, held in tag-picker.test.mjs; what is checked here is that the
  // panel uses it and keeps its own copy of the list.
  assert.match(FILL, /function \(names, selected\) \{\s*vocabulary = \(names \|\| \[\]\)\.slice\(\);/);
  // Nothing is chosen on the panel's own initiative: an empty list stays empty
  // and the rank rule, not a default, decides what may be saved.
  assert.doesNotMatch(PANEL, /syncAssignment|assignmentLevelBelow/);
});

test("a stored mapping opens as the one URL it is", () => {
  assert.match(PANEL, /var urlInput = input\(adoUrlFor\(mapping\)\);/);
});

/* --- the feature reference ------------------------------------------------ */

function adoSection() {
  const start = FEATURES.indexOf("## The Azure DevOps settings");
  assert.ok(start >= 0, "the Azure DevOps settings have no section in the feature reference");
  const end = FEATURES.indexOf("\n## ", start + 1);
  return FEATURES.slice(start, end === -1 ? FEATURES.length : end);
}

test("the reference describes the simpler panel, not the reading line", () => {
  const section = adoSection();
  assert.doesNotMatch(section, /organisation: example/);
  assert.doesNotMatch(section, /states what it read/);
  assert.match(section, /`Project` and `Assignment`/);
  // The reference says the mapping is two lists, and that the rank rule is one
  // rule over both of them - not a tag row that has gone.
  assert.match(section, /two lists of work-item type names/);
  assert.match(section, /every assignment type must rank below every\s+project type/);
  assert.doesNotMatch(section, /`Tag` row|tag slot, when set/);
  assert.match(section, /title/);
  assert.match(section, /Test connection/, "a mis-paste is caught at Test connection");
});

test("the settings section says where its controls are, and that no import is among them", () => {
  const section = adoSection();
  assert.match(section, /Where the controls are/);
  assert.match(section, /`Settings` then `Azure DevOps\.\.\.`/);
  assert.match(section, /`Test connection` and `Save mapping`/);
  assert.match(section, /no import control/);
});
