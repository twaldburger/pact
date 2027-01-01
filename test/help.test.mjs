/*
 * The in-app help: the documents it may serve, the route that serves them, the
 * rule that ranks a search, and the proof that the renderer draws every
 * construct those documents actually contain.
 *
 * The documents are read here from the repository itself rather than from
 * fixtures, because the point of the help is that it shows the documentation
 * that ships. A construct added to `docs/features.md`, a feature leaf page
 * under `docs/features/`, `GLOSSARY.md` or `docs/agent-tooling.md` that the
 * subset renderer does not draw turns this file red, which is the whole reason
 * the subset is a list (`MARKDOWN_CONSTRUCTS`) instead of a promise. So does a
 * link between the documents pointing at a heading that is not there.
 *
 * What this cannot do is read the panel: that the menu's `Help...` entry opens
 * it, that Escape closes it and focus goes back, that the grid has not moved,
 * and that a press
 * on a switch marks it and moves the document, that the switches are reachable
 * by keyboard, and that a query survives the switch are checked in a browser,
 * not here. What is checked here is the material the panel is built from - the
 * documents, the search and the HTML - and the script and stylesheet the panel
 * is drawn by, read as the text they are.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { MARKDOWN_CONSTRUCTS, resolveHelpTarget, slugFor, termOf } from "../public/lib/markdown.mjs";
import {
  HELP_DOCUMENTS,
  HELP_DOCUMENT_DEFAULT,
  HELP_RESULT_LIMIT,
  HELP_TREE,
  helpAnchors,
  helpDocument,
  helpSections,
  renderHelpDocument,
  searchHelp
} from "../public/lib/help.mjs";
import { reportDisabledControlIds, topbarMarkup } from "../public/lib/topbar.mjs";
import { QUIET_VARIABLE } from "../lib/log.mjs";
import { helpItem, optionDividerKeys, optionGroups, optionsItems, reportDisabledOptionKeys } from "../public/lib/options.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const PUBLIC = path.join(ROOT, "public");
const APP = fs.readFileSync(path.join(PUBLIC, "app.js"), "utf8");
const STYLE = fs.readFileSync(path.join(PUBLIC, "style.css"), "utf8");

function read(key) {
  return fs.readFileSync(path.join(ROOT, helpDocument(key).path), "utf8");
}

// The two documents as the panel fetches them, in the allowlist's own order.
function documents() {
  return HELP_DOCUMENTS.map(function (entry) {
    return { key: entry.key, label: entry.label, markdown: read(entry.key) };
  });
}

const FEATURES = read("features");
const TOP_BAR = read("top-bar");
const SAVE_STATUS = read("save-status");
const PANELS = read("panels-and-drawer");
const GLOSSARY = read("glossary");
const AGENT_TOOLING = read("agent-tooling");

/* --- the allowlist -------------------------------------------------------- */

test("the help may read exactly six documents, by name", () => {
  assert.deepEqual(HELP_DOCUMENTS.map((entry) => entry.key),
    ["features", "top-bar", "save-status", "panels-and-drawer", "glossary", "agent-tooling"]);
  assert.deepEqual(HELP_DOCUMENTS.map((entry) => entry.path),
    ["docs/features.md", "docs/features/top-bar.md", "docs/features/save-status.md",
      "docs/features/panels-and-drawer.md", "GLOSSARY.md", "docs/agent-tooling.md"]);
  assert.equal(HELP_DOCUMENT_DEFAULT, "top-bar", "a first visit starts on the Top bar leaf");
  assert.equal(helpDocument("top-bar").label, "Top bar");
  assert.equal(helpDocument("save-status").label, "Save status");
  assert.equal(helpDocument("panels-and-drawer").label, "Panels and drawer");
  assert.equal(helpDocument("agent-tooling").label, "Command line");
});

test("the tree manifest keeps the approved groups and populates only the pages that exist", () => {
  assert.deepEqual(HELP_TREE.map((group) => group.title),
    ["Start here", "Plan board", "Settings and schedules", "Reports", "Azure DevOps", "Reference"]);
  const populated = HELP_TREE.filter((group) => group.pages.length > 0)
    .map((group) => [group.title, [...group.pages]]);
  assert.deepEqual(populated, [
    ["Plan board", ["top-bar", "save-status", "panels-and-drawer"]],
    ["Reference", ["features", "glossary", "agent-tooling"]]
  ]);
  for (const group of HELP_TREE) {
    for (const key of group.pages) {
      assert.ok(helpDocument(key), "the tree names a document the allowlist does not carry: " + key);
    }
  }
});

test("a name that is not on the allowlist resolves to nothing", () => {
  const refused = [
    "",
    "readme",
    "docs/features.md",
    "../README.md",
    "../GLOSSARY.md",
    "../../etc/passwd",
    "features/../../README.md",
    "docs/agent-tooling.md",
    "agent-tooling.md",
    "agent tooling",
    "top-bar-and-panels",
    "top-bar-and-panels.md",
    "top-bar.md",
    "features/top-bar.md",
    "docs/features/top-bar.md",
    "TOP-BAR",
    null,
    undefined,
    42
  ];
  for (const name of refused) {
    assert.equal(helpDocument(name), null, String(name));
  }
  assert.equal(helpDocument("features").label, "Feature reference");
  assert.equal(helpDocument("top-bar").label, "Top bar");
  assert.equal(helpDocument("save-status").label, "Save status");
  assert.equal(helpDocument("panels-and-drawer").label, "Panels and drawer");
  assert.equal(helpDocument("glossary").label, "Glossary");
});

/* --- the route ------------------------------------------------------------ */

const tempDir = scratch("help");
const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

function startServer(publicDir) {
  const store = createStore(path.join(tempDir(), "pact.json"));
  const server = createServer(store, publicDir ? { publicDir: publicDir } : undefined);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      servers.push(server);
      resolve("http://127.0.0.1:" + server.address().port);
    });
  });
}

async function get(base, urlPath, method) {
  const chosen = method || "GET";
  const headers = chosen === "GET" ? {} : { "content-type": "application/json" };
  const res = await fetch(base + urlPath, { method: chosen, headers: headers });
  let body = null;
  try {
    body = await res.json();
  } catch (_) {
    body = null;
  }
  return { status: res.status, body };
}

test("the route serves each allowed document, and the file as it stands now", async () => {
  const base = await startServer();
  for (const entry of HELP_DOCUMENTS) {
    const res = await get(base, "/api/help/" + entry.key);
    assert.equal(res.status, 200);
    assert.equal(res.body.key, entry.key);
    assert.equal(res.body.label, entry.label);
    assert.equal(res.body.path, entry.path);
    // Read at request time: the answer is the file on disk, not a copy of it.
    assert.equal(res.body.markdown, fs.readFileSync(path.join(ROOT, entry.path), "utf8"));
  }
});

test("the three feature leaves and the command line are served by their own names, the way the panel asks for them", async () => {
  const base = await startServer();
  const tooling = await get(base, "/api/help/agent-tooling");
  assert.equal(tooling.status, 200);
  assert.equal(tooling.body.key, "agent-tooling");
  assert.equal(tooling.body.label, "Command line");
  assert.equal(tooling.body.markdown, fs.readFileSync(path.join(ROOT, "docs", "agent-tooling.md"), "utf8"));
  for (const [key, label, file] of [
    ["top-bar", "Top bar", "top-bar.md"],
    ["save-status", "Save status", "save-status.md"],
    ["panels-and-drawer", "Panels and drawer", "panels-and-drawer.md"]
  ]) {
    const res = await get(base, "/api/help/" + key);
    assert.equal(res.status, 200, key);
    assert.equal(res.body.key, key);
    assert.equal(res.body.label, label);
    assert.equal(res.body.markdown,
      fs.readFileSync(path.join(ROOT, "docs", "features", file), "utf8"));
  }
});

test("the route refuses every name the allowlist does not carry", async () => {
  const base = await startServer();
  const refused = [
    "/api/help",
    "/api/help/",
    "/api/help/readme",
    "/api/help/docs/features.md",
    "/api/help/../README.md",
    "/api/help/..%2F..%2Fetc%2Fpasswd",
    "/api/help/features%2F..%2F..%2FREADME.md",
    "/api/help/FEATURES",
    "/api/help/docs/agent-tooling.md",
    "/api/help/agent-tooling.md",
    "/api/help/AGENT-TOOLING",
    "/api/help/top-bar-and-panels",
    "/api/help/top-bar-and-panels.md",
    "/api/help/docs/features/top-bar.md",
    "/api/help/features/top-bar.md",
    "/api/help/TOP-BAR"
  ];
  for (const urlPath of refused) {
    const res = await get(base, urlPath);
    assert.equal(res.status, 404, urlPath);
    assert.equal(typeof res.body.error, "string", urlPath);
    assert.equal(res.body.markdown, undefined, urlPath);
  }
});

test("the help route answers GET and nothing else, and never writes", async () => {
  const base = await startServer();
  for (const method of ["POST", "PATCH", "DELETE", "PUT"]) {
    const res = await get(base, "/api/help/features", method);
    assert.equal(res.status, 405, method);
  }
});

/* --- sections ------------------------------------------------------------- */

test("the feature reference sections at its own headings, its opening first", () => {
  const sections = helpSections(FEATURES);
  const headings = [...FEATURES.matchAll(/^##\s+(.+)$/gm)].map((m) => m[1].trim());
  assert.deepEqual(sections.slice(1).map((section) => section.title), headings);
  assert.equal(sections[0].title, "PACT feature reference", "the opening is named by the document's title");
  assert.equal(sections[0].anchor, "pact-feature-reference");
});

test("the three feature leaves section at the page standard headings", () => {
  for (const [name, markdown] of [["Top bar", TOP_BAR], ["Save status", SAVE_STATUS], ["Panels and drawer", PANELS]]) {
    const titles = helpSections(markdown).map((section) => section.title);
    for (const title of ["Short read", "Using it", "Good to know"]) {
      assert.ok(titles.includes(title), name + " has no " + title + " section");
    }
  }
  assert.ok(helpSections(TOP_BAR).some((section) => section.title === "The top bar"),
    "Top bar has no The top bar detail section");
  assert.ok(helpSections(PANELS).some((section) => section.title === "The settings drawer"));
  assert.ok(helpSections(PANELS).some((section) => section.title === "The Azure DevOps operations panel"));
});

test("the search finds each leaf under its own page and indexes the collapsed Good to know text", () => {
  const save = searchHelp(documents(), "Not saved");
  assert.ok(save.some((hit) => hit.doc === "save-status"),
    "searching for Not saved does not find the Save status page");
  const drawer = searchHelp(documents(), "settings drawer");
  assert.ok(drawer.some((hit) => hit.doc === "panels-and-drawer"),
    "searching for settings drawer does not find the Panels and drawer page");
  const surfaces = searchHelp(documents(), "two-layer ink shadow");
  assert.ok(surfaces.some((hit) => hit.doc === "panels-and-drawer" && hit.matched === "body"),
    "a phrase inside the collapsed Good to know section is not searchable");
  const collapse = searchHelp(documents(), "aria-modal");
  assert.ok(collapse.some((hit) => hit.doc === "panels-and-drawer"),
    "the collapsed Good to know accessibility rules are not indexed");
});

test("the glossary sections at its terms, and its group heading is not a term", () => {
  const sections = helpSections(GLOSSARY);
  const terms = GLOSSARY.split("\n").map((line) => termOf(line)).filter(Boolean);
  assert.deepEqual(sections.slice(1).map((section) => section.title), terms);
  assert.equal(sections[0].title, "PACT", "the opening is named by the document's title");
  assert.equal(sections.every((section) => section.anchor === slugFor(section.title)), true);
  assert.equal(sections.filter((section) => section.title === "Language").length, 0,
    "the glossary's ## Language heading carries nothing of its own");
});

test("the glossary names Saved setting, Report setting and Report, and the help finds them", () => {
  const anchors = helpAnchors(GLOSSARY);
  for (const anchor of ["saved-setting", "report-setting", "report", "report-page", "plan-page"]) {
    assert.ok(anchors.includes(anchor), "the glossary has no #" + anchor + " term");
  }
  for (const [query, title] of [["saved setting", "Saved setting"],
    ["report setting", "Report setting"], ["report", "Report"]]) {
    const hit = searchHelp(documents(), query).find((result) =>
      result.doc === "glossary" && result.title === title && result.matched === "title");
    assert.ok(hit, "searching for " + JSON.stringify(query) + " does not find the " + title + " term");
  }
  // The retired glossary terms are gone from the section titles.
  const titles = helpSections(GLOSSARY).map((section) => section.title);
  assert.equal(titles.includes("View setting"), false, "the glossary still has a View setting term");
  assert.equal(titles.includes("Report view"), false, "the glossary still has a Report view term");
});

test("the feature reference documents the reports under their Reports heading", () => {
  const sections = helpSections(FEATURES);
  const reports = sections.find((section) => section.title === "The reports");
  assert.ok(reports, "the feature reference has no The reports section");
  assert.equal(reports.anchor, "the-reports");
  const text = reports.lines.join("\n");
  for (const label of ["By project", "By person", "By tag",
    "Utilisation", "Tag catalog", "Tag matrix"]) {
    assert.ok(text.includes(label), "the reports section does not name " + label);
  }
  for (const control of ["Measure", "Display", "Level", "Rows"]) {
    assert.ok(text.includes(control), "the reports section does not name the " + control + " control");
  }
});

test("the help documents the Utilisation stats, People filter and readout", () => {
  const sections = helpSections(FEATURES);
  const reports = sections.find((section) => section.title === "The reports");
  const reportsText = reports.lines.join("\n");
  assert.match(reportsText, /four-stat\s+headline strip/);
  assert.match(reportsText, /People-tag choice/);
  assert.match(reportsText, /signal hatch/);
  const chart = sections.find((section) => section.title === "The chart and its ruler");
  assert.ok(chart, "the feature reference has no The chart and its ruler section");
  const chartText = chart.lines.join("\n").replace(/\s+/g, " ");
  for (const phrase of ["Allocated", "Offered capacity", "Utilisation", "Headroom",
    "No people tags in this report.", "Nothing is selected yet - tick the tags the people should match.",
    "No people match the selected tags.", "51.6 FTE-days free", "12.0 FTE-days over",
    "no capacity", "Absences are left out."]) {
    assert.ok(chartText.includes(phrase), "the chart section does not mention " + phrase);
  }
  // The glossary's Ruler and Tag split carry the report's own readings.
  const ruler = helpSections(GLOSSARY).find((section) => section.title === "Ruler");
  assert.ok(ruler && ruler.lines.join("\n").includes("FTE-days free") &&
    ruler.lines.join("\n").includes("FTE-days over") &&
    ruler.lines.join("\n").includes("no capacity"), "the Ruler term does not state the allocation readout");
  const split = helpSections(GLOSSARY).find((section) => section.title === "Tag split");
  assert.ok(split && split.lines.join("\n").includes("Utilisation") &&
    split.lines.join("\n").includes("No people tags in this report."),
    "the Tag split term does not state the allocation report's People-tag choice");
});

test("no two sections of one document claim the same anchor", () => {
  for (const entry of HELP_DOCUMENTS) {
    const anchors = helpAnchors(read(entry.key));
    assert.deepEqual([...new Set(anchors)], anchors, entry.key);
  }
});

/* --- the search and its ranking ------------------------------------------- */

test("a heading's own match ranks above a section that only mentions the term", () => {
  const results = searchHelp(documents(), "assignment");
  assert.ok(results.length > 0, "assignment matches nothing");
  const firstBody = results.findIndex((result) => result.matched === "body");
  const lastTitle = results.map((result) => result.matched).lastIndexOf("title");
  assert.ok(lastTitle !== -1, "no heading matched assignment");
  if (firstBody !== -1) assert.ok(lastTitle < firstBody, "a body match ranked with the heading matches");
  // The issue's own two examples, both found by their own title.
  const titles = results.filter((result) => result.matched === "title").map((result) => result.title);
  assert.ok(titles.includes("Assignments"), titles.join(", "));
  assert.ok(titles.includes("Assignment"), titles.join(", "));
});

test("the search finds a section by its heading, and a glossary term by its own name", () => {
  const tagHits = searchHelp(documents(), "tags");
  assert.ok(tagHits.some((hit) => hit.doc === "features" && hit.title === "Tags, typed tags and colour by key"));
  assert.ok(tagHits.every((hit, index) => index === 0 || hit.rank >= tagHits[index - 1].rank));
  // `ruler` names a section of the reference and a glossary term, and both are
  // found by their own title rather than by a mention.
  const ruler = searchHelp(documents(), "ruler");
  const titles = ruler.map((hit) => hit.doc + ": " + hit.title);
  const byTitle = ruler.filter((hit) => hit.matched === "title").map((hit) => hit.doc + ": " + hit.title);
  assert.ok(titles.includes("features: The chart and its ruler"), titles.join(", "));
  assert.ok(titles.includes("glossary: Ruler"), titles.join(", "));
  // Both are found by their own title, while the reports section that
  // explains the by-tag area charts mentions the ruler in prose.
  assert.ok(byTitle.includes("features: The chart and its ruler"), byTitle.join(", "));
  assert.ok(byTitle.includes("glossary: Ruler"), byTitle.join(", "));
});

test("a search for settings finds the Settings menu and the Settings drawer", () => {
  const results = searchHelp(documents(), "settings");
  assert.ok(results.some((hit) => hit.doc === "features" && hit.title === "The Settings menu" && hit.matched === "title"),
    "searching for settings does not find the Settings menu section");
  assert.ok(results.some((hit) => hit.doc === "glossary" && hit.title === "Settings drawer" && hit.matched === "title"),
    "searching for settings does not find the Settings drawer term");
});

test("a search of the command line finds its sections by the question they answer", () => {
  // The page is ordered by task, so its headings are what a reader searches
  // for. `capacity` is the plan's own question, and the page names a section
  // for it rather than mentioning it in passing.
  const results = searchHelp(documents(), "capacity");
  const tooling = results.filter((hit) => hit.doc === "agent-tooling");
  assert.ok(tooling.length > 0, "the command line page is not searched at all");
  const byTitle = tooling.filter((hit) => hit.matched === "title").map((hit) => hit.title);
  assert.ok(byTitle.includes("Capacity, and who is over it"), byTitle.join(", "));
  // The page's sections come back rank first - a heading match before a mention
  // - and in the page's own reading order within each rank.
  const page = helpSections(AGENT_TOOLING).map((section) => section.title);
  const order = tooling.map((hit) => hit.rank * 1000 + page.indexOf(hit.title));
  assert.deepEqual(order, order.slice().sort((a, b) => a - b));
});

test("the search is case-insensitive and reads the body, not only the headings", () => {
  const lower = searchHelp(documents(), "minimap");
  const upper = searchHelp(documents(), "TIMELINE");
  const mixed = searchHelp(documents(), "Timeline");
  assert.deepEqual(upper, mixed);
  assert.ok(lower.some((hit) => hit.matched === "body"), "a body-only match is missing");
});

test("one result per section, carrying the line that matched", () => {
  const results = searchHelp(documents(), "the");
  const keys = results.map((hit) => hit.doc + "#" + hit.anchor);
  assert.deepEqual([...new Set(keys)], keys, "a section produced two results");
  for (const hit of results.filter((entry) => entry.matched === "body")) {
    assert.match(hit.line.toLowerCase(), /the/, hit.title);
    assert.ok(hit.line.length <= 160, "a result's line is short enough for one row: " + hit.line.length);
  }
  for (const hit of results.filter((entry) => entry.matched === "title")) {
    assert.equal(hit.line, hit.title, "a heading match quotes the heading it matched in");
  }
});

test("a quoted line is the words it reads as, not the Markdown it was written in", () => {
  const body = searchHelp(documents(), "assignment").filter((hit) => hit.matched === "body");
  assert.ok(body.length > 0, "no body match for assignment");
  for (const hit of body) {
    assert.match(hit.line.toLowerCase(), /assignment/, hit.line);
    assert.doesNotMatch(hit.line, /\*\*|`|\]\(/, hit.line);
  }
  // A code span reads as its words, so a control's own name is quoted plainly.
  const reset = searchHelp(documents(), "reset view").find((hit) => hit.matched === "body");
  assert.ok(reset, "no body match for reset view");
  assert.match(reset.line, /Reset view/);
  assert.doesNotMatch(reset.line, /`/);
});

test("results stay in reading order within each rank, the reference first", () => {
  const results = searchHelp(documents(), "the");
  const order = results.map((hit) => hit.rank * 1000 + HELP_DOCUMENTS.findIndex((entry) => entry.key === hit.doc));
  assert.deepEqual(order, order.slice().sort((a, b) => a - b));
});

test("an empty or blank search returns nothing rather than everything", () => {
  assert.deepEqual(searchHelp(documents(), ""), []);
  assert.deepEqual(searchHelp(documents(), "   "), []);
  assert.deepEqual(searchHelp(documents(), null), []);
});

test("a search with no match returns no result", () => {
  assert.deepEqual(searchHelp(documents(), "zzqq-nothing-matches-this"), []);
});

test("the panel lists at most the stated number of results", () => {
  assert.equal(HELP_RESULT_LIMIT, 40);
  assert.ok(searchHelp(documents(), "the").length > 0);
});

/* --- logging is its own section, findable as one --------------------------
 *
 * The terminal log used to be three paragraphs inside the sync section, so
 * searching the panel for it answered "1 section - Syncing a plan with Azure
 * DevOps", which is not where a reader looks. A section is the panel's own
 * unit, so `## Logging` is what makes it addressable; these hold that it stays
 * one section, that a search for its variable lands in it, and that the
 * commands that start PACT at each level are in it rather than elsewhere.
 */

const LOGGING = helpSections(FEATURES).filter((section) => section.title.toLowerCase() === "logging");

test("the feature reference has one Logging section, and the panel can name it", () => {
  assert.equal(LOGGING.length, 1, "docs/features.md has no single ## Logging section for the panel to name");
  assert.equal(LOGGING[0].anchor, "logging");
  assert.ok(LOGGING[0].lines.length > 0, "the Logging section has no body to show");
});

test("a search for the log's variable answers with the Logging section", () => {
  const results = searchHelp(documents(), QUIET_VARIABLE);
  assert.ok(results.length > 0, "searching for " + QUIET_VARIABLE + " finds nothing");
  assert.equal(results[0].doc, "features");
  assert.equal(results[0].title, "Logging", "a search for the log's variable does not answer with its own section");
});

test("a search for Server logs still finds the updated Logging section and its glossary term", () => {
  const results = searchHelp(documents(), "server logs");
  assert.ok(results.some((hit) => hit.doc === "features" && hit.title === "Logging"),
    "searching for Server logs does not find the Logging section");
  assert.ok(results.some((hit) => hit.doc === "glossary" && hit.title === "Server logs"),
    "the glossary has no searchable Server logs term");
  const logging = LOGGING[0].lines.join("\n").toLowerCase();
  assert.ok(logging.includes("server logs..."), "the Logging section does not name the Settings entry");
  assert.ok(logging.includes("role=\"log\""), "the Logging section does not document the log viewport role");
});

/* --- Keyboard shortcuts is one searchable, tabulated section --------------
 *
 * The shortcut reference is looked up by any of the words people use for it,
 * and it draws as real tables through the same Markdown subset the panel uses
 * for the rest of the documents.
 */

const SHORTCUTS = helpSections(FEATURES).filter((section) => section.title.toLowerCase() === "keyboard shortcuts");

test("the feature reference has one Keyboard shortcuts section, and the panel can name it", () => {
  assert.equal(SHORTCUTS.length, 1, "docs/features.md has no single ## Keyboard shortcuts section");
  assert.equal(SHORTCUTS[0].anchor, "keyboard-shortcuts");
  assert.ok(SHORTCUTS[0].lines.length > 0, "the Keyboard shortcuts section has no body to show");
});

test("a search for any keyboard-shortcut synonym answers with the Keyboard shortcuts section", () => {
  const queries = ["shortcut", "shortcuts", "key binding", "key bindings", "keybinding", "keybindings", "hotkeys"];
  for (const query of queries) {
    const results = searchHelp(documents(), query);
    const hit = results.find((result) => result.doc === "features" && result.title === "Keyboard shortcuts");
    assert.ok(hit, "searching for " + JSON.stringify(query) + " does not find Keyboard shortcuts");
    assert.equal(hit.anchor, "keyboard-shortcuts");
  }
});

function shortcutsMarkdown() {
  const start = FEATURES.indexOf("## Keyboard shortcuts\n");
  assert.notEqual(start, -1, "docs/features.md has no ## Keyboard shortcuts section");
  const rest = FEATURES.slice(start);
  const next = rest.indexOf("\n## ", 1);
  return next === -1 ? rest : rest.slice(0, next + 1);
}

test("the Keyboard shortcuts tables render through the markdown table renderer", () => {
  const markdown = shortcutsMarkdown();
  const html = renderHelpDocument(helpDocument("features"), markdown, null, "help-");
  assert.match(html, /<h2 class="md-h md-h2" id="help-keyboard-shortcuts">Keyboard shortcuts<\/h2>/);
  const lines = markdown.split("\n");
  let tables = 0;
  let bodyRows = 0;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim().startsWith("|")) continue;
    if (i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      tables += 1;
      i += 1;
      continue;
    }
    if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) bodyRows += 1;
  }
  assert.ok(tables >= 6, "expected grouped tables, got " + tables);
  assert.equal((html.match(/<table class="md-table">/g) || []).length, tables, "a table did not render");
  assert.equal((html.match(/<thead><tr><th>Context<\/th><th>Keys<\/th><th>Action<\/th><th>Notes<\/th><\/tr><\/thead>/g) || []).length,
    tables, "a table is missing the Context, Keys, Action and Notes header");
  assert.equal((html.match(/<tr><td>/g) || []).length, bodyRows, "a table row did not render");
  assert.doesNotMatch(html, /^\s*\|/m, "a table row was left as raw pipes");
  assert.match(html, /<code class="md-code">Ctrl\+C<\/code> or <code class="md-code">Cmd\+C<\/code>/);
  assert.match(html, /<code class="md-code">ArrowLeft<\/code>, <code class="md-code">ArrowRight<\/code>/);
});

/* --- Azure CLI sign-in troubleshooting is one grouped section -------------
 *
 * The sign-in findings belong together in the feature reference, so the help
 * returns them as one section and the README's pointer has a stable anchor.
 * The examples stay generic: placeholders for the tenant, organisation and
 * identity, never a real identifier.
 */

const AZURE_CLI_TROUBLESHOOTING = helpSections(FEATURES)
  .filter((section) => section.title.toLowerCase() === "azure cli sign-in troubleshooting");

test("the feature reference has one Azure CLI sign-in troubleshooting section, and the panel can name it", () => {
  assert.equal(AZURE_CLI_TROUBLESHOOTING.length, 1,
    "docs/features.md has no single ## Azure CLI sign-in troubleshooting section");
  assert.equal(AZURE_CLI_TROUBLESHOOTING[0].anchor, "azure-cli-sign-in-troubleshooting");
  assert.ok(AZURE_CLI_TROUBLESHOOTING[0].lines.length > 0,
    "the troubleshooting section has no body to show");
});

test("a search for the sign-in troubleshooting answers with that one section", () => {
  const results = searchHelp(documents(), "troubleshooting");
  assert.ok(results.length > 0, "searching for troubleshooting finds nothing");
  assert.equal(results[0].doc, "features");
  assert.equal(results[0].title, "Azure CLI sign-in troubleshooting");
  assert.equal(results[0].matched, "title");
});

test("the troubleshooting section keeps its examples generic, with placeholders and no real identifiers", () => {
  const body = AZURE_CLI_TROUBLESHOOTING[0].lines.join("\n");
  for (const placeholder of ["<tenant-id>", "<organization>", "<id>"]) {
    assert.ok(body.includes(placeholder), "the troubleshooting section does not use " + placeholder);
  }
  assert.doesNotMatch(body, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
    "the troubleshooting section carries a real identifier instead of a placeholder");
});

/* --- links between the documents ------------------------------------------ */

function linksIn(markdown) {
  return [...markdown.matchAll(/\[[^\]\n]*\]\(([^)\s]+)\)/g)].map((match) => match[1]);
}

// A link the help can follow is one that names a help document; anything else is
// drawn as plain text and checked against the file on disk by
// test/docs.test.mjs, which is the rule a page under docs/ lives by.
function helpLinksIn(markdown, docPath) {
  return linksIn(markdown).filter(function (target) {
    return resolveHelpTarget(target, { path: docPath, documents: HELP_DOCUMENTS }) !== null;
  });
}

test("every link between the help documents resolves to a section the help can open", () => {
  const anchors = {};
  for (const entry of HELP_DOCUMENTS) {
    anchors[entry.key] = helpAnchors(read(entry.key));
  }
  const unresolved = [];
  for (const entry of HELP_DOCUMENTS) {
    for (const target of helpLinksIn(read(entry.key), entry.path)) {
      const resolved = resolveHelpTarget(target, { path: entry.path, documents: HELP_DOCUMENTS });
      if (resolved.anchor && !anchors[resolved.doc].includes(resolved.anchor)) {
        unresolved.push(entry.key + ": " + target + " (no such heading)");
      }
    }
  }
  assert.deepEqual(unresolved, [], "these links would be dead ends in the panel");
});

test("a link between the documents is drawn as a control, and a link away as text", () => {
  for (const entry of HELP_DOCUMENTS) {
    const markdown = read(entry.key);
    const html = renderHelpDocument(helpDocument(entry.key), markdown, null, "help-");
    assert.equal((html.match(/class="md-link"/g) || []).length,
      helpLinksIn(markdown, entry.path).length, entry.key + " drew a link away as a control");
    assert.equal((html.match(/class="md-plainlink"/g) || []).length,
      linksIn(markdown).length - helpLinksIn(markdown, entry.path).length,
      entry.key + " dropped a link it cannot follow instead of drawing it as text");
  }
  // The reference, its leaves and the glossary only ever link within the help,
  // so nothing there is plain text; the command line page points at the
  // appearance guide, which is documentation rather than a help document, and so
  // is plain text.
  for (const key of ["features", "top-bar", "save-status", "panels-and-drawer", "glossary"]) {
    assert.doesNotMatch(renderHelpDocument(helpDocument(key), read(key), null, "help-"),
      /class="md-plainlink"/, key);
  }
  assert.match(renderHelpDocument(helpDocument("agent-tooling"), AGENT_TOOLING, null, "help-"),
    /class="md-plainlink">Checking how PACT looks</);
});

/* --- the renderer against the real documents ------------------------------ */

// The constructs a document actually contains, so a construct the subset does
// not list fails here rather than shipping as a run of asterisks.
function constructsIn(markdown) {
  const found = new Set(["paragraph"]);
  if (/^---\n/.test(markdown)) found.add("frontmatter");
  if (/^---\n[\s\S]*?\nscope:\s*\S/m.test(markdown)) found.add("scope");
  if (/^##\s+Short read\s*$/m.test(markdown)) found.add("short-read");
  if (/^##\s+Good to know\s*$/m.test(markdown)) found.add("disclosure");
  for (const line of markdown.split("\n")) {
    if (/^#{1,6}\s/.test(line)) found.add("heading");
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) found.add("rule");
    if (/^\s*[-*+]\s+\S/.test(line)) found.add("unordered-list");
    if (/^\s*\d+[.)]\s+\S/.test(line)) found.add("ordered-list");
    if (/^\s*\|/.test(line)) found.add("table");
    if (/`[^`\n]+`/.test(line)) found.add("code");
    if (/\*\*[^*\n]+\*\*/.test(line) || /(^|\s)_[^_\n]+_/.test(line)) found.add("emphasis");
    if (/\[[^\]\n]*\]\([^)\s]+\)/.test(line)) found.add("link");
    if (/<!--/.test(line)) found.add("comment");
  }
  return [...found].sort();
}

test("the documents use only constructs the subset names", () => {
  for (const entry of HELP_DOCUMENTS) {
    const used = constructsIn(read(entry.key));
    const unsupported = used.filter((construct) => !MARKDOWN_CONSTRUCTS.includes(construct));
    assert.deepEqual(unsupported, [], entry.key + " uses a construct the renderer does not draw");
  }
});

test("the documents really do use the constructs worth checking", () => {
  // Guards the check above from passing because the documents happen to be
  // plain prose today.
  const used = HELP_DOCUMENTS.flatMap((entry) => constructsIn(read(entry.key)));
  for (const construct of ["frontmatter", "scope", "heading", "short-read", "disclosure",
    "paragraph", "unordered-list", "link", "emphasis", "code", "table", "comment"]) {
    assert.ok(used.includes(construct), "no " + construct + " found in the documents");
  }
});

test("the renderer draws every construct the documents contain", () => {
  for (const entry of HELP_DOCUMENTS) {
    const markdown = read(entry.key);
    const html = renderHelpDocument(helpDocument(entry.key), markdown, null, "help-");

    // Headings: each one, at its own rank, with the anchor its links use. The
    // page standard's Short read kicker and Good to know summary are checked
    // below instead, since the renderer draws them as the card and disclosure.
    for (const match of markdown.matchAll(/^(#{1,6})\s+(.+)$/gm)) {
      const rank = match[1].length;
      const slug = slugFor(match[2]);
      if (rank === 2 && (slug === "short-read" || slug === "good-to-know")) continue;
      assert.match(html, new RegExp('<h' + rank + ' class="md-h md-h' + rank + '" id="help-' +
        slug + '">'), entry.key + ": " + match[2]);
    }

    // Paragraphs, code spans, emphasis and lists.
    assert.ok((html.match(/<p[ >]/g) || []).length > 0, entry.key + " drew no paragraph");
    assert.ok((html.match(/<code class="md-code">/g) || []).length >= (markdown.match(/`[^`\n]+`/g) || []).length,
      entry.key + " lost a code span");
    assert.ok((html.match(/<strong>/g) || []).length >= (markdown.match(/\*\*[^*\n]+\*\*/g) || []).length,
      entry.key + " lost an emphasis");
    const items = markdown.split("\n").filter((line) => /^\s*[-*+]\s+\S/.test(line)).length;
    assert.equal((html.match(/<li>/g) || []).length, items, entry.key + " lost a list item");

    // Nothing is left as raw markup for a reader to trip over.
    assert.doesNotMatch(html, /\*\*/, entry.key + " left ** on screen");
    assert.doesNotMatch(html, /\]\(/, entry.key + " left a link's own syntax on screen");
    assert.doesNotMatch(html, /`/, entry.key + " left a backtick on screen");
    assert.doesNotMatch(html, /_Avoid_/, entry.key + " left the italic's underscores on screen");
    assert.doesNotMatch(html, /<!--/, entry.key + " drew a comment's markers");
    assert.doesNotMatch(html, /command-table:/, entry.key + " drew a command table marker");
    assert.doesNotMatch(html, /^(---|##)/m, entry.key + " drew a heading or a rule as text");
  }
});

test("the three feature leaves render the scope line, Short read card and collapsed Good to know", () => {
  for (const key of ["top-bar", "save-status", "panels-and-drawer"]) {
    const markdown = read(key);
    const html = renderHelpDocument(helpDocument(key), markdown, null, "help-");
    assert.match(html, /<p class="md-scope">/, key + " drew no scope line");
    assert.match(html, /<section class="md-shortread" aria-labelledby="help-short-read"><h2 class="md-h md-h2 md-shortread__kicker" id="help-short-read">Short read<\/h2>/,
      key + " drew no Short read card with its kicker");
    assert.match(html, /<details class="md-details" id="help-good-to-know"><summary class="md-details__summary">Good to know<\/summary>/,
      key + " drew no Good to know disclosure");
    assert.doesNotMatch(html, /<details[^>]*\bopen\b/, key + " opened Good to know by default");
    // The hidden Good to know prose is still in the rendered document.
    const detail = {
      "top-bar": "16rem",
      "save-status": "polite live region",
      "panels-and-drawer": "two-layer ink shadow"
    }[key];
    assert.ok(html.includes(detail), key + " dropped its Good to know prose");
  }
});

test("the glossary's avoid lines read as their own lines", () => {
  const html = renderHelpDocument(helpDocument("glossary"), GLOSSARY, null, "help-");
  const avoidLines = GLOSSARY.split("\n").filter((line) => /^_Avoid_:/.test(line.trim())).length;
  assert.ok(avoidLines > 20, "the glossary has its _Avoid_ lines");
  assert.equal((html.match(/<p class="md-avoid">/g) || []).length, avoidLines);
});

/* --- the entrance --------------------------------------------------------- */

test("the bar carries no help control: the glyph is gone from both pages", () => {
  // One bar, one source: neither page's bar has the `?` that used to open the
  // help, and nothing is left over where it stood.
  ["plan", "report"].forEach((view) => {
    const bar = topbarMarkup(view);
    assert.equal(bar.includes("help-btn"), false, view + " still carries a help control");
    assert.equal(bar.includes("help__btn"), false, view + " still carries the help button's class");
    assert.doesNotMatch(bar, />\s*\?\s*</, view + " still draws a `?` glyph");
    assert.equal(reportDisabledControlIds().includes("help-btn"), false);
  });
  // Nor do the styles it needed, since nothing draws it any more.
  assert.doesNotMatch(STYLE, /\.help__btn/);
  assert.doesNotMatch(STYLE, /\.help__glyph/);
  assert.doesNotMatch(APP, /help-btn/);
});

test("Help is the Settings menu's first entry, one divider below it and none above", () => {
  const items = optionsItems(false, false, true, false, false);
  const groups = optionGroups(items);
  assert.deepEqual(groups[0], ["help"]);
  const dividers = optionDividerKeys(items);
  // Its line falls on the row after it, and Help itself carries none.
  assert.equal(dividers.includes("help"), false);
  assert.equal(dividers[0], groups[1][0]);
  assert.equal(dividers.filter((key) => key === groups[1][0]).length, 1);
  assert.match(helpItem().label, /\.\.\.$/);
  // Live on a report: a report's own vocabulary needs the reference too.
  assert.equal(reportDisabledOptionKeys().includes("help"), false);
});

test("the menu's first row is built as an action that opens the panel over the board", () => {
  // Built in buildOptionsMenu ahead of every toggle, from helpItem, as the
  // Sprints, Holidays, Tags and Milestones entries are.
  assert.match(APP, /function buildOptionsMenu\(\) \{[\s\S]{0,600}optionGroupDividers = optionDividerKeys\(items\);[\s\S]{0,200}optionsMenu\.appendChild\(buildHelpItem\(\)\);/);
  assert.match(APP, /function buildHelpItem\(\) \{[\s\S]{0,400}openOptions\(false\);\s*openHelpPanel\(btn\);/);
  assert.match(APP, /btn\.id = "option-help";/);
  // An action row is a native button, not a menu item.
  const help = APP.slice(APP.indexOf("function buildHelpItem() {"), APP.indexOf("/* The Sprints entry"));
  assert.doesNotMatch(help, /role", "menuitem/);
  // And the row it opens is the same panel shell as any other panel's.
  assert.match(APP, /function openHelpPanel\(trigger\) \{\n\s+var node = panelShell\("Help"/);
  // Opened in the settings drawer: the panel goes into the shared panel layer,
  // which is what Escape closes and what returns focus to the trigger.
  assert.match(APP, /if \(e\.key === "Escape" && panel\) closePanel\(true\);/);
});

test("Help is the wider Option A drawer with independent tree and article scrolling", () => {
  assert.match(STYLE, /\.panel--help\s*\{[^}]*width:\s*60rem/);
  assert.match(STYLE, /\.panel--help\s*\{[^}]*overflow:\s*hidden/);
  assert.match(STYLE, /\.panel--help\s*\{[^}]*height:\s*calc\(100vh - var\(--bar-h\) - 2 \* var\(--drawer-inset\)\)/);
  // The header keeps the title, close control and search still; below it the
  // split holds the tree and the scrolling article.
  assert.match(STYLE, /\.help__head\s*\{[^}]*flex:\s*0 0 auto/);
  assert.match(STYLE, /\.help__split\s*\{[^}]*display:\s*grid/);
  assert.match(STYLE, /\.help__split\s*\{[^}]*grid-template-columns:\s*13rem minmax\(0, 1fr\)/);
  assert.match(STYLE, /\.help__tree\s*\{[^}]*overflow-y:\s*auto/);
  assert.match(STYLE, /\.help__body\s*\{[^}]*overflow-y:\s*auto/);
  assert.match(STYLE, /\.help__results\s*\{[^}]*overflow-y:\s*auto/);
  assert.match(STYLE, /\.help__result\s*\{[^}]*display:\s*grid/);
  assert.match(STYLE, /\.md-table\s*\{/);
  // The active page is filled the app's own way, and the Short read card and
  // Good to know disclosure have their own rules.
  assert.match(STYLE, /\.help__tree-item\[aria-current="page"\]\s*\{[^}]*background:\s*var\(--ink\)/);
  assert.match(STYLE, /\.md-shortread\s*\{/);
  assert.match(STYLE, /\.md-details__summary\s*\{/);
  assert.doesNotMatch(STYLE, /\.help__switch/);
});

/* --- the document tree, global search and page standard ------------------- */

// The help panel as the script writes it, and one function of it, so a test
// reads what a press really does rather than a summary of it.
function helpPanel() {
  const at = APP.indexOf("function openHelpPanel(trigger)");
  assert.ok(at !== -1, "the help panel is gone");
  const end = APP.indexOf("\n/* The Colour palette disclosure", at);
  assert.ok(end !== -1, "the help panel does not end where the next panel begins");
  return APP.slice(at, end);
}

function helpFunction(source, name, next) {
  const at = source.indexOf("function " + name);
  assert.ok(at !== -1, name + " is gone");
  const end = source.indexOf(next, at);
  assert.ok(end !== -1, next + " is gone after " + name);
  return source.slice(at, end);
}

test("the panel builds its tree from the manifest, not from a flat row of switches", () => {
  const panel = helpPanel();
  // The panel no longer passes a static subtitle, and the old switch is gone.
  assert.doesNotMatch(APP, /panelShell\("Help",/);
  assert.doesNotMatch(panel, /help__switch/);
  // The tree is a navigation region named by an aria-label, drawn from
  // HELP_TREE's groups and pages.
  assert.match(panel, /var tree = el\("nav", "help__tree"\);/);
  assert.match(panel, /tree\.setAttribute\("aria-label", "Help pages"\);/);
  assert.match(panel, /HELP_TREE\.forEach\(function \(group\) \{/);
  assert.match(panel, /var button = el\("button", "help__tree-item"\);/);
  assert.match(panel, /button\.textContent = entry\.label;/);
  assert.match(panel, /button\.setAttribute\("data-help-doc", entry\.key\);/);
  // Each group is a native disclosure button with aria-expanded and
  // aria-controls, and its pages live in a list that collapses.
  assert.match(panel, /var toggle = el\("button", "help__tree-group-btn"\);/);
  assert.match(panel, /toggle\.setAttribute\("aria-expanded", "true"\);/);
  assert.match(panel, /toggle\.setAttribute\("aria-controls", listId\);/);
  assert.match(panel, /var list = el\("ul", "help__tree-list"\);/);
  assert.match(panel, /list\.hidden = expanded;/);
  // The header holds title, close control and search, and the tree sits in the
  // split beside the pane, not above the search.
  assert.match(panel, /var head = el\("header", "help__head"\);/);
  assert.match(panel, /head\.appendChild\(title\);/);
  assert.match(panel, /head\.appendChild\(close\);/);
  assert.match(panel, /head\.appendChild\(search\);/);
  assert.ok(panel.indexOf("split.appendChild(tree)") < panel.indexOf("split.appendChild(pane)"));
});

test("the open page is marked aria-current=page and its group is opened to show it", () => {
  const panel = helpPanel();
  const mark = helpFunction(panel, "markOpen()", "markOpen\(\);\n");
  assert.match(mark, /if \(entry\.key === openKey\) \{/);
  assert.match(mark, /button\.setAttribute\("aria-current", "page"\);/);
  assert.match(mark, /button\.removeAttribute\("aria-current"\);/);
  assert.match(mark, /if \(group && group\.list\.hidden\) \{/);
  assert.match(mark, /group\.toggle\.setAttribute\("aria-expanded", "true"\);/);
  // A first visit marks the default page from the start.
  assert.match(panel, /var openKey = HELP_DOCUMENT_DEFAULT;/);
  assert.match(panel, /\n  markOpen\(\);\n/);
  // Choosing a tree page or following a link moves the marking with the article.
  const show = helpFunction(panel, "showDocument(key, anchorId)", "function resultButton");
  assert.match(show, /openKey = key;\n\s+markOpen\(\);/);
  // Tree items and group toggles are real buttons, so the keyboard reaches them.
  assert.match(panel, /var button = el\("button", "help__tree-item"\);\n\s+button\.type = "button";/);
  assert.match(panel, /var toggle = el\("button", "help__tree-group-btn"\);\n\s+toggle\.type = "button";/);
});

test("search is global across all help pages, with the page named on each result", () => {
  const panel = helpPanel();
  const searchField = panel.slice(panel.indexOf("var search = document.createElement"), panel.indexOf("head.appendChild(search)"));
  assert.match(searchField, /search\.setAttribute\("aria-label", "Search all help"\);/);
  assert.match(searchField, /search\.setAttribute\("placeholder", "Search all help\\u2026"\);/);
  const update = helpFunction(panel, "updateSearch()", "search.addEventListener\(\"input\"");
  // Every allowed document is searched, not only the open one.
  assert.match(update, /var hits = searchHelp\(documents, query\);/);
  assert.doesNotMatch(update, /doc\.key === openKey/, "the search still filters to the open document");
  assert.match(update, /var shown = hits\.slice\(0, HELP_RESULT_LIMIT\);/);
  assert.match(panel, /where\.textContent = hit\.docLabel;/);
  // A result empties the box and opens its page at its anchor.
  const show = helpFunction(panel, "showDocument(key, anchorId)", "function resultButton");
  assert.match(show, /search\.value = "";/);
  assert.match(show, /renderBody\(anchorId\);/);
  // Opening a result inside the collapsed Good to know disclosure expands it.
  const scroll = helpFunction(panel, "scrollToAnchor(anchorId)", "function renderBody");
  assert.match(scroll, /var details = target\.closest\("details"\);/);
  assert.match(scroll, /if \(details\) details\.open = true;/);
});

test("the panel search reaches every leaf page and the hidden Good to know text", () => {
  const save = searchHelp(documents(), "Saving...")
    .find((hit) => hit.doc === "save-status");
  assert.ok(save, "the global search does not find Save status by its own word");
  assert.equal(save.docLabel, "Save status");
  const hidden = searchHelp(documents(), "16rem")
    .find((hit) => hit.doc === "top-bar");
  assert.ok(hidden, "the global search does not index Top bar's Good to know text");
  const otherPage = searchHelp(documents(), "46rem")
    .find((hit) => hit.doc === "panels-and-drawer");
  assert.ok(otherPage, "the global search does not reach Panels and drawer from another page");
});

test("the panel still closes on Escape and gives focus back to the glyph", () => {
  // The tree and search add controls inside the panel and nothing to the
  // layer's own key handling, so the existing close and focus return hold.
  assert.match(APP, /if \(e\.key === "Escape" && panel\) closePanel\(true\);/);
  assert.match(APP, /function closePanel\(restoreFocus\)[\s\S]{0,600}restorePanelFocus\(returnTo\)/);
  assert.match(APP, /function panelReturnIdentity\(trigger\)[\s\S]{0,300}optionsMenu\.contains\(trigger\)\) return \{ id: "options-btn" \};/);
  // A details summary in the article is a focus stop, so Tab stays trapped
  // inside the panel even while the disclosure is open.
  assert.match(APP, /'a\[href\], button, input, select, textarea, summary, \[tabindex\]'/);
});
