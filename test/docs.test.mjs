/*
 * PACT's documentation, held to the capabilities the code itself enumerates.
 *
 * A feature reference rots the moment a capability is added and nobody writes
 * it up, because nothing fails when that happens. What is checked here is that
 * every capability listed in `public/lib/options.mjs` and every report listed
 * in `public/lib/report-views.mjs` names a section of the feature reference
 * (`docs/features.md` and `docs/features/`); that `docs/index.md` lists every
 * page under `docs/` and resolves; and that every
 * page carries the frontmatter the standard requires (`type`, `title` and
 * `description`).
 *
 * The README is held to the same rule one step out: every relative link in it
 * has to name a file that exists and, where it carries a fragment, an anchor
 * that document defines. So is `docs/agent-tooling.md`, the one page whose
 * links are followed from inside the app as well as from the repository. The
 * README is the front door, so a link that goes nowhere is the one failure a
 * reader is certain to meet.
 *
 * What this cannot do is grade the prose. A section that exists may still be
 * told in the wrong words, and a green run says the section is there, not that
 * it is any good. What the guards at the end of this file do is hold the
 * prose's enumerable half back to the code: the Settings menu's rows by label,
 * the help's own document list, the figures the constants own, every field a
 * panel holds, and every code-owned string the reference quotes. That is where
 * a document stops being merely present and starts being true.
 *
 * Nor can it see a capability the code does not
 * enumerate: the checklist is the Settings menu's own label rules and the
 * report list, so a surface stated only in prose, or only in
 * `public/app.js`, is invisible here - the rail's fold is one. A capability
 * added to one of those enumerations is caught; one added outside them is not,
 * and no check here will ever notice it.
 *
 * Matching is on a label naming a section's heading, so a new row with no
 * section turns the suite red. Where the interface and the document genuinely
 * use different words, ALIASES below declares the mapping, so every exception
 * is visible here rather than hidden inside a loosened rule.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  optionsItems,
  optionGroups,
  paletteControl,
  blockLabelControl,
  currencyControl,
  stackValueControl,
  rangeControl,
  stepControl,
  helpItem,
  sprintsItem,
  holidaysItem,
  tagsItem,
  milestonesItem,
  adoItem,
  serverLogsItem
} from "../public/lib/options.mjs";
import { REPORT_VIEWS } from "../public/lib/report-views.mjs";
import { HELP_DOCUMENTS, helpAnchors } from "../public/lib/help.mjs";
import {
  ROW_HEIGHT_MIN,
  ROW_HEIGHT_MAX,
  ROW_HEIGHT_STEP,
  ROW_HEIGHT_DEFAULT,
  GRID_SPACING_MIN,
  GRID_SPACING_MAX,
  GRID_SPACING_STEP,
  GRID_SPACING_DEFAULTS
} from "../public/lib/timeline.mjs";
import { DEFAULT_STEP, STEP_MIN, STEP_MAX } from "../public/lib/panels.mjs";
import { SPRINT_LENGTH_MIN, SPRINT_LENGTH_MAX } from "../public/lib/sprints.mjs";
import { HISTORY_LIMIT } from "../lib/plan.mjs";
import { IMPORTED_SHARE } from "../lib/ado.mjs";
import { BODY_LIMIT, DEFAULT_LEVEL, LEVELS, QUIET_VARIABLE, levelFrom } from "../lib/log.mjs";
import {
  ADO_AUTH_NOTE,
  ADO_CONNECT_FIRST,
  ADO_EGRESS_ACTIONS,
  connectionLine,
  unlinkLine,
  existingProjectOffer,
  linkAnotherOffer,
  linkExistingLine,
  linkRow,
  noPeopleRefusal,
  skippedProjectLevelLine
} from "../public/lib/ado.mjs";
import { deletionNotice } from "../public/lib/delete.mjs";
import { PERSON, PROJECT } from "../public/lib/clipboard.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const README = path.join(ROOT, "README.md");
const DOCS = path.join(ROOT, "docs");
const FEATURES = path.join(DOCS, "features.md");
const INDEX = path.join(DOCS, "index.md");

/*
 * The exceptions, by the interface's label: the document's own wording for the
 * section that carries the capability. Each is a real difference in words, not
 * a way to let a missing section pass - the aliased label still has to appear
 * in the section it names.
 */
const ALIASES = new Map([
  // The Holidays toggle draws the holiday band, and the section is named for
  // what the toggle draws rather than for the menu row that draws it.
  ["Holidays", "the holiday band"],
  // The Plan file panel and the plan's own file are one section, named for the
  // file and the panel together.
  ["Plan file...", "the plan and its file"],
  // The reports are documented together, in one section that lists them
  // all, rather than one section each; the label still has to be listed in that
  // section's own text.
  ...REPORT_VIEWS.map((report) => [report.label, "the reports"]),
  // The dock sits in the Logging section, whose heading names the feature
  // rather than repeating the menu row's words.
  ["Server logs...", "logging"]
]);

// A label as the document would write it: the menu's trailing ellipsis says the
// row opens a panel, not that the capability's name ends in dots.
function words(label) {
  return label.replace(/\.\.\.$/, "").trim().toLowerCase();
}

// The menu's rows whose label comes from a rule in `public/lib/options.mjs`.
function menuCapabilities() {
  return [
    ...optionsItems(),
    paletteControl(),
    blockLabelControl(),
    currencyControl(),
    stackValueControl(),
    rangeControl(),
    stepControl(),
    helpItem(),
    sprintsItem(),
    holidaysItem(),
    tagsItem(),
    milestonesItem(),
    adoItem(),
    serverLogsItem()
  ].map((item) => ({ key: item.key, label: item.label }));
}

// The two rows `public/app.js` writes inline, with no rule to read a label
// from: their names are stated here because there is nowhere else to read them.
const INLINE_ROWS = [
  { key: "plan-file", label: "Plan file..." },
  { key: "reset-view", label: "Reset view" }
];

// Everything that must be sectioned in the reference: the whole Settings menu,
// row by row, and the six reports.
function capabilities() {
  return [
    ...menuCapabilities(),
    ...INLINE_ROWS,
    ...REPORT_VIEWS.map((report) => ({ key: report.key, label: report.label }))
  ];
}

/*
 * The reference as its sections: an `##` or `###` heading and the text under
 * it, both lowercased once. Sectioning at the headings is what makes a missing
 * section fail even when another section happens to mention the same word.
 */
function sections(markdown) {
  const found = [];
  let current = null;
  for (const line of markdown.split("\n")) {
    const heading = /^#{2,3}\s+(.+)$/.exec(line);
    if (heading) {
      current = { heading: heading[1].trim().toLowerCase(), text: line.toLowerCase() };
      found.push(current);
    } else if (current) {
      current.text += "\n" + line.toLowerCase();
    }
  }
  return found;
}

function pagesUnder(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(function (entry) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return pagesUnder(full);
    if (!entry.name.endsWith(".md")) return [];
    return [path.relative(DOCS, full).split(path.sep).join("/")];
  });
}

const DOC_PAGES = pagesUnder(DOCS).sort();
const FEATURE_PAGES = DOC_PAGES.filter((page) => page === "features.md" || page.startsWith("features/"));
const FEATURE_TEXT = FEATURE_PAGES.map((page) => pageText(page)).join("\n");
const FEATURE_SECTIONS = sections(FEATURE_TEXT);

// A capability is documented when a section's heading names it - directly, or
// by its declared alias - and that section's text carries the label the
// interface actually wears.
function documented(capability) {
  const name = words(capability.label);
  const phrase = words(ALIASES.get(capability.label) ?? capability.label);
  return FEATURE_SECTIONS.some(function (section) {
    return section.heading.includes(phrase) && section.text.includes(name);
  });
}

// The local paths `docs/index.md` links to, as written in it, without anchors.
function indexLinks(markdown) {
  return [...markdown.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)]
    .map((match) => match[1])
    .filter((target) => !/^[a-z][a-z0-9+.-]*:/i.test(target) && !target.startsWith("#"))
    .map((target) => target.split("#")[0])
    .filter(Boolean);
}

const INDEX_LINKS = indexLinks(fs.readFileSync(INDEX, "utf8"));

// A page as the index would refer to it, from the docs/ directory.
function asPage(link) {
  return path.relative(DOCS, path.resolve(DOCS, link)).split(path.sep).join("/");
}

const LINKED_PAGES = INDEX_LINKS.map(asPage);

// The frontmatter block's fields, or null when the page does not open with one.
function frontmatter(markdown) {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(markdown);
  if (!block) return null;
  const fields = {};
  for (const line of block[1].split("\n")) {
    const field = /^([A-Za-z-]+):\s*(.*)$/.exec(line);
    if (field) fields[field[1]] = field[2].trim();
  }
  return fields;
}

const REQUIRED_FIELDS = ["type", "title", "description"];

function pageText(page) {
  return fs.readFileSync(path.join(DOCS, page), "utf8");
}

test("every capability the code enumerates has a section in the feature reference", () => {
  const missing = capabilities()
    .filter((capability) => !documented(capability))
    .map((capability) => capability.label);
  assert.deepEqual(missing, [], "these are enumerated in the code and not sectioned in docs/features.md");
});

test("the checklist covers every row of the Settings menu, and only those rows", () => {
  const menu = [...new Set(optionGroups(optionsItems()).flat())].sort();
  const checked = [...menuCapabilities(), ...INLINE_ROWS].map((row) => row.key);
  assert.deepEqual([...new Set(checked)].sort(), menu);
});

test("every alias names a capability, so an exception cannot outlive its row", () => {
  const labels = capabilities().map((capability) => capability.label);
  assert.deepEqual([...ALIASES.keys()].filter((label) => !labels.includes(label)), []);
});

test("the index lists every page under docs/", () => {
  assert.deepEqual(DOC_PAGES.filter((page) => !LINKED_PAGES.includes(page)), [],
    "these pages are not listed in docs/index.md");
});

test("the feature reference covers every feature page, including the three top-bar leaves", () => {
  for (const page of ["features/top-bar.md", "features/save-status.md", "features/panels-and-drawer.md"]) {
    assert.ok(FEATURE_PAGES.includes(page), page + " is not part of the feature reference");
  }
  assert.equal(FEATURE_PAGES.includes("features/top-bar-and-panels.md"), false,
    "the retired combined top-bar page is still part of the feature reference");
  const headings = FEATURE_SECTIONS.map((section) => section.heading);
  for (const heading of ["the top bar", "the settings drawer", "the azure devops operations panel"]) {
    assert.ok(headings.includes(heading), "the feature reference has no section named " + heading);
  }
});

test("the three feature leaf pages follow the page standard and its front matter", () => {
  const required = ["short read", "using it", "good to know"];
  for (const page of ["features/top-bar.md", "features/save-status.md", "features/panels-and-drawer.md"]) {
    const markdown = pageText(page);
    const fields = frontmatter(markdown);
    assert.ok(fields, page + " has no frontmatter");
    for (const field of REQUIRED_FIELDS.concat("scope")) {
      assert.ok(fields[field], page + " is missing frontmatter field " + field);
    }
    const headings = [...markdown.matchAll(/^##\s+(.+)$/gm)].map((m) => m[1].trim().toLowerCase());
    assert.deepEqual(headings, required, page + " does not use the Short read, Using it, Good to know headings");
    const shortRead = markdown.slice(markdown.indexOf("## Short read"), markdown.indexOf("## Using it"));
    const paragraphs = shortRead.split("\n").map((line) => line.trim()).filter(Boolean)
      .filter((line) => !line.startsWith("#"));
    assert.equal(paragraphs.length, 1, page + " Short read must be one paragraph");
  }
  // The remaining docs keep their own conventions rather than gaining a scope.
  for (const page of ["features.md", "agent-tooling.md", "checking-appearance.md"]) {
    const fields = frontmatter(pageText(page));
    assert.ok(fields, page + " has no frontmatter");
    assert.equal(fields.scope, undefined, page + " gained a scope field it does not use");
  }
});

test("every index entry points at a file that exists", () => {
  const missing = INDEX_LINKS.filter((link) => !fs.existsSync(path.resolve(DOCS, link)));
  assert.deepEqual(missing, [], "these docs/index.md entries point at nothing");
});

test("every page under docs/ carries type, title and description", () => {
  const missing = [];
  for (const page of DOC_PAGES) {
    const fields = frontmatter(pageText(page));
    if (!fields) {
      missing.push(page + " (no frontmatter)");
      continue;
    }
    const absent = REQUIRED_FIELDS.filter((key) => !fields[key]);
    if (absent.length) missing.push(page + " (" + absent.join(", ") + ")");
  }
  assert.deepEqual(missing, [], "these pages lack required frontmatter");
});

/* --- the README's own links, and the one section that is an offer ---------- */

// The local paths a document links to, as written in it, anchors included.
function localLinks(markdown) {
  return [...markdown.matchAll(/\[[^\]\n]*\]\(([^)\s]+)\)/g)]
    .map((match) => match[1])
    .filter((target) => !/^[a-z][a-z0-9+.-]*:/i.test(target) && !target.startsWith("#"));
}

// Every relative link in a document resolved from the directory it sits in:
// the file it names, and the heading or glossary term its fragment names, by
// the app's own anchor rule.
function deadLinks(markdown, directory) {
  const dead = [];
  for (const target of localLinks(markdown)) {
    const [file, anchor] = target.split("#");
    const full = path.join(directory, file);
    if (!fs.existsSync(full)) {
      dead.push(target + " (no such file)");
    } else if (anchor && file.endsWith(".md") &&
      !helpAnchors(fs.readFileSync(full, "utf8")).includes(anchor)) {
      dead.push(target + " (no such heading or term)");
    }
  }
  return dead;
}

test("every relative link in README.md names a file, and an anchor, that exists", () => {
  assert.deepEqual(deadLinks(fs.readFileSync(README, "utf8"), ROOT), [],
    "these README.md links are dead ends");
});

test("every relative link in docs/agent-tooling.md names a file, and an anchor, that exists", () => {
  assert.deepEqual(deadLinks(pageText("agent-tooling.md"), DOCS), [],
    "these docs/agent-tooling.md links are dead ends");
});

test("every relative link in the feature pages names a file, and an anchor, that exists", () => {
  const dead = [];
  for (const page of FEATURE_PAGES) {
    const full = path.join(DOCS, page);
    for (const target of deadLinks(fs.readFileSync(full, "utf8"), path.dirname(full))) {
      dead.push(page + ": " + target);
    }
  }
  assert.deepEqual(dead, [], "these feature-reference links are dead ends");
});

// A section of the README, by its heading, with its body as its own lines.
function readmeSection(title) {
  const part = fs.readFileSync(README, "utf8").split(/^## /m)
    .find((section) => section.startsWith(title + "\n"));
  return part ? part.slice(title.length + 1).replace(/\n+$/, "").split("\n") : null;
}

test("the README's Key features section lists the capabilities", () => {
  const section = readmeSection("Key features");
  assert.ok(section, "README.md has no Key features section");
  const bullets = section.filter((line) => line.startsWith("- "));
  assert.ok(bullets.length >= 8, "the README lists " + bullets.length + " key features");
  assert.ok(section.length <= 60, "the section is " + section.length + " lines");
});

/* --- the detail the prose states, held to the code ------------------------
 *
 * The guards above ask whether a section exists. These ask whether what it
 * says is the code's own: the menu map lists the menu's rows, the help names
 * the documents the panel serves, the figures are the constants' values, a
 * panel's fields are all in its section, and a quoted string is quoted
 * verbatim. Each one names the finding it would have caught - the documentation
 * drift audit's six wrong statements, and the classes behind them.
 */

// One `##` section of the reference, its sub-headings included, as it is
// written. Whitespace-normalised by callers that match across a line wrap.
function featureSection(heading) {
  const lines = FEATURE_TEXT.split("\n");
  const start = lines.findIndex((line) => line.trim().toLowerCase() === "## " + heading.toLowerCase());
  assert.notEqual(start, -1, "the feature reference has no ## " + heading + " section");
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) {
      end = i;
      break;
    }
  }
  return lines.slice(start + 1, end).join("\n");
}

// A section as one line, so a match is never defeated by where the prose wraps.
function oneLine(markdown) {
  return markdown.replace(/\s+/g, " ");
}

/* Guard 1: the Settings menu map lists every row, by label, in menu order.

   Would have caught S1, the map missing the `Azure DevOps...` row, and catches
   any rename or reorder the capability test cannot see because it only asks a
   row for a section somewhere.

   The rows come from the same builders the checklist reads them from, in the
   order `optionGroups` puts them. A key the menu uses twice - the `Holidays`
   toggle and the `Holidays...` panel entry, likewise `Milestones` - takes the
   next unused label of its own, so neither instance has to be named here. */

function menuRowLabels() {
  const available = new Map();
  for (const row of [...menuCapabilities(), ...INLINE_ROWS]) {
    const queue = available.get(row.key) || [];
    queue.push(row.label);
    available.set(row.key, queue);
  }
  return optionGroups(optionsItems()).flat().map(function (key) {
    const queue = available.get(key);
    assert.ok(queue && queue.length, "the menu has a row " + key + " that no builder names");
    return queue.shift();
  });
}

// The map's own list: the bullet block that opens the section, before the prose
// that follows it. That is the part that claims to be a map.
function menuMapList() {
  const kept = [];
  let started = false;
  for (const line of featureSection("The Settings menu").split("\n")) {
    if (line.startsWith("- ")) {
      started = true;
      kept.push(line);
    } else if (started && line.trim() !== "") {
      kept.push(line);
    } else if (started) {
      break;
    }
  }
  return oneLine(kept.join("\n"));
}

// Where a label is written as its own row, not as the start of a longer one:
// `Holidays` is not the `Holidays...` panel entry.
function labelPositions(text, label) {
  const found = [];
  let at = text.indexOf(label);
  while (at !== -1) {
    const after = text.charAt(at + label.length);
    if (label.endsWith("...") || after !== ".") found.push(at);
    at = text.indexOf(label, at + 1);
  }
  return found;
}

test("the Settings menu map lists every row, by label, once, in the menu's order", () => {
  const list = menuMapList();
  const labels = menuRowLabels();
  const wrong = labels.filter((label) => labelPositions(list, label).length !== 1);
  assert.deepEqual(wrong, [],
    "these Settings menu rows are missing from the map in docs/features.md, or listed twice");
  const positions = labels.map((label) => labelPositions(list, label)[0]);
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b),
    "the map lists the rows out of the order the menu draws them in");
});

/* Guard 2: the help section names every document the panel serves.

   Would have caught W2, the section calling two documents where the panel, the
   server and the README all have three. A count word the list contradicts is
   the same finding in another dress, so it is caught too. */

test("the In-app help section names every document the panel serves, and no wrong count", () => {
  const section = featureSection("In-app help");
  const missing = HELP_DOCUMENTS.map((doc) => doc.label).filter((label) => !section.includes(label));
  assert.deepEqual(missing, [],
    "the help panel serves these documents and docs/features.md does not name them");
  const counts = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
  const stated = [...section.matchAll(/\b(one|two|three|four|five)\s+documents\b/gi)]
    .map((match) => counts[match[1].toLowerCase()]);
  assert.deepEqual(stated.filter((count) => count !== HELP_DOCUMENTS.length), [],
    "the section states a document count the panel's own list contradicts");
});

/* Guard 3: the prose's numbers come from the constants that own them.

   One entry per owning section, each phrase built from the constant rather
   than restated here. True today, so it catches nothing existing: it closes the
   class that rots next, when a default moves and its sentence does not. */

const PROSE_NUMBERS = [
  {
    section: "Row height",
    owner: "ROW_HEIGHT_* in public/lib/timeline.mjs",
    phrases: [
      ROW_HEIGHT_MIN + " to " + ROW_HEIGHT_MAX + " in " + ROW_HEIGHT_STEP + "px steps, defaulting to " + ROW_HEIGHT_DEFAULT
    ]
  },
  {
    section: "Grid spacing",
    owner: "GRID_SPACING_* in public/lib/timeline.mjs",
    phrases: [
      GRID_SPACING_MIN + " to " + GRID_SPACING_MAX + " in " + GRID_SPACING_STEP + "px steps",
      "Day " + GRID_SPACING_DEFAULTS.day + ", Week " + GRID_SPACING_DEFAULTS.week +
        ", Sprint " + GRID_SPACING_DEFAULTS.sprint + " and Month " + GRID_SPACING_DEFAULTS.month
    ]
  },
  {
    section: "Percentage step",
    owner: "STEP_MIN, STEP_MAX and DEFAULT_STEP in public/lib/panels.mjs",
    phrases: [STEP_MIN + " to " + STEP_MAX + ", defaulting to " + DEFAULT_STEP]
  },
  {
    section: "Sprints",
    owner: "SPRINT_LENGTH_MIN and SPRINT_LENGTH_MAX in public/lib/sprints.mjs",
    phrases: ["a default length of " + SPRINT_LENGTH_MIN + " to " + SPRINT_LENGTH_MAX + " days"]
  },
  {
    section: "Undo and redo",
    owner: "HISTORY_LIMIT in lib/plan.mjs",
    phrases: ["the last " + HISTORY_LIMIT + " changes"]
  },
  {
    section: "Importing a work item",
    owner: "IMPORTED_SHARE in lib/ado.mjs",
    phrases: [IMPORTED_SHARE + "% as its Share"]
  },
  {
    section: "Logging",
    owner: "BODY_LIMIT in lib/log.mjs",
    phrases: ["longer than " + BODY_LIMIT + " characters"]
  }
];

test("the reference's numbers are the constants that own them", () => {
  const wrong = [];
  for (const entry of PROSE_NUMBERS) {
    const section = oneLine(featureSection(entry.section));
    for (const phrase of entry.phrases) {
      if (!section.includes(phrase)) wrong.push(entry.section + ': "' + phrase + '" (' + entry.owner + ")");
    }
  }
  assert.deepEqual(wrong, [], "these figures in docs/features.md have drifted from their constants");
});

/* Guard 4: every field a panel holds is named in that panel's own section.

   The labels are read out of the panel builders in public/app.js, so the next
   field added to a panel turns this red rather than joining a list nobody
   remembers to update. Would have caught W4, the People section that called
   itself everything a Person is and omitted the Email field. */

const APP_JS = fs.readFileSync(path.join(ROOT, "public", "app.js"), "utf8");

// The `formRow("Label", ...)` labels inside one builder, up to the next
// top-level function.
function panelLabels(builder) {
  const start = APP_JS.indexOf("function " + builder + "(");
  assert.notEqual(start, -1, "public/app.js has no " + builder);
  let end = APP_JS.length;
  for (let i = start + 1; i < APP_JS.length; i++) {
    if (APP_JS.startsWith("\nfunction ", i)) {
      end = i;
      break;
    }
  }
  return [...APP_JS.slice(start, end).matchAll(/formRow\("([^"]+)"/g)].map((match) => match[1]);
}

const PANELS = [
  { builders: ["openPersonPanel"], section: "People" },
  { builders: ["openProjectPanel"], section: "Projects" },
  { builders: ["openAssignmentPanel", "openNewAssignmentPanel"], section: "Assignments" },
  { builders: ["openMilestonePanel"], section: "Milestones" }
];

test("the reference describes anchored editors and the settings drawer, surface and veil", () => {
  const prose = oneLine(FEATURE_TEXT);
  for (const phrase of [
    "anchored editors",
    "settings drawer",
    "--panel-surface",
    "#FFFFFF",
    "--rule-strong",
    "two-layer ink shadow",
    "30%",
    "--drawer-inset",
    "24rem",
    "30rem",
    "26rem",
    "60rem",
    "46rem",
    "height follows its content",
    "clicking outside the panel or pressing `Esc` closes",
    "the grid cannot be clicked"
  ]) {
    assert.ok(prose.includes(phrase), "the feature reference does not describe " + JSON.stringify(phrase));
  }
  assert.match(prose, /Small menus and popovers/i,
    "the reference does not say the small menus keep their own surface");
  assert.doesNotMatch(prose, /never docked/i,
    "the reference still says the help is never docked");
});

test("the reference describes the centred operations panel and its flat linked-items list", () => {
  const prose = oneLine(FEATURE_TEXT);
  // The operations panel is centred below the bar rather than in the drawer,
  // and the linked list is a disclosure holding the expandable Project root
  // rows and their flat Assignment rows with `n/m` and row menus.
  for (const phrase of [
    "centred horizontally over the grid",
    "46rem",
    "collapsed on every fresh panel open",
    "Linked items (N)",
    "16rem-bounded",
    "linked-items list",
    "no column-header row",
    "one expandable root row per Project",
    "one flat Assignment row per linked Assignment record",
    "no work-item rows and no nested Assignment rows",
    "N work items · M Assignments",
    "`1/1` for a single Assignment, `1/3`, `2/3`, `3/3` for several",
    "Project rows use three columns",
    "Assignment rows use four",
    "Sync work item #N",
    "Sync work item #N and all its children",
    "Unlink this Project",
    "Unlink this Project and all its children",
    "Sync its linked children (N work items)",
    "Unlink all its children (N work items)",
    "Unlink this Assignment",
    "one batch of explicit `records`"
  ]) {
    assert.ok(prose.includes(phrase), "the feature reference does not describe " + JSON.stringify(phrase));
  }
  // The stale claims are gone: the operations panel no longer opens in the
  // drawer, the list is no longer a grouped table with a sticky header, a
  // nested tree or inline buttons on every row, and a work item no longer has
  // its own row or per-work-item bulk actions.
  assert.doesNotMatch(prose, /Azure DevOps operations panel opens in the settings drawer/);
  assert.doesNotMatch(prose, /A count\s+line above the list/);
  assert.doesNotMatch(prose, /each row's\s+own `Sync` and `Unlink`/);
  assert.doesNotMatch(prose, /grouped table|sticky column header|Record \/ Assignment|five columns/);
  assert.doesNotMatch(prose, /linked-items tree|expandable tree|multi-Assignment|Unlink all N Assignments|one indent deeper|quiet `Assignment` label/);
  const glossary = oneLine(fs.readFileSync(path.join(ROOT, "GLOSSARY.md"), "utf8"));
  assert.match(glossary, /The operations panel opens centred over the grid below the top bar rather than in the settings drawer/);
  assert.match(glossary, /flat linked-items list/);
  assert.match(glossary, /n\/m/);
  assert.doesNotMatch(glossary, /Settings drawer.*Azure DevOps operations, Plan file/);
  assert.doesNotMatch(glossary, /grouped table by Project|per-record lines/);
  assert.doesNotMatch(glossary, /expandable tree|multi-Assignment|Unlink all N Assignments/);
});

test("the reference describes project-level Assignment links, drag auto-link and the shared-item list", () => {
  const prose = oneLine(FEATURE_TEXT);
  for (const phrase of [
    "Dragging a linked Project creates the Assignment already linked to that",
    "Project's linked work item",
    "with the Project's name copied into the new Assignment's name",
    "dragging an unlinked Project",
    "creates an unlinked Assignment with an empty name",
    "A project-level work item may be linked to an Assignment only when it is the work item the Assignment's own Project already links",
    "another project-level work item, or a project-level work item on an unlinked Project, is refused",
    "Several Assignments on that Project may link the same project-level work item alongside the Project's own link",
    "One work item may therefore be linked by its Project and by one or more Assignments on that same Project",
    "an Assignment from another Project",
    "unlinking the Project removes only its link",
    "leaves the Assignment links",
    "unlinking an Assignment leaves the Project link",
    "the Project's own record stays the single root row",
    "Assignment linked to the Project's own project-level work item",
    "distinct work items linked by those Assignment records, including the Project's own work item when Assignments link it, and 0 when none",
    "the Project record makes no ordinal",
    "drawn once per work item",
    "dedupes the shared work item id",
    "sets the `name` of every active linked record on the work item"
  ]) {
    assert.ok(prose.includes(phrase), "the feature reference does not describe " + JSON.stringify(phrase));
  }
  // Stale claims are gone: a Project link may share its item with its own
  // Project's Assignments, a project-level item is no longer refused outright,
  // and the old refusal sentence no longer appears.
  assert.doesNotMatch(prose, /a live Project link never shares its item with live Assignments/);
  assert.doesNotMatch(prose, /a live Project link must not share its item with live Assignment links/);
  assert.doesNotMatch(prose, /cannot be linked to an Assignment/);
  assert.doesNotMatch(prose, /mix a Project with Assignments/);
  assert.doesNotMatch(prose, /or add an\s+Assignment beside a live Project link/);
  assert.doesNotMatch(prose, /linked by both the Project/);
  const glossary = oneLine(fs.readFileSync(path.join(ROOT, "GLOSSARY.md"), "utf8"));
  for (const phrase of [
    "Dragging a linked Project from the Projects rail onto the grid creates an Assignment already linked",
    "with the Project's name copied",
    "An Assignment may link to its own Project's linked project-level work item alongside the Project's own link",
    "when a live Project links that item every live Assignment on it must belong to that Project",
    "another project-level item or one on an unlinked Project is refused",
    "M all linked Assignment records under the Project, archived included; N distinct work items linked by those Assignment records, including the Project's own work item when Assignments link it, and 0 when none",
    "unlinking the Project removes only its link",
    "unlinking an Assignment leaves the Project link",
    "sets the name of every active linked record on the item"
  ]) {
    assert.ok(glossary.includes(phrase), "GLOSSARY.md does not describe " + JSON.stringify(phrase));
  }
  assert.doesNotMatch(glossary, /a live Project link never shares its item with live Assignments/);
  assert.doesNotMatch(glossary, /mix a Project link with Assignments/);
});

test("every field a panel holds is named in that panel's section of the reference", () => {
  const missing = [];
  for (const panel of PANELS) {
    const section = oneLine(featureSection(panel.section)).toLowerCase();
    for (const builder of panel.builders) {
      const labels = panelLabels(builder);
      assert.ok(labels.length, builder + " draws no form rows, so this guard is looking in the wrong place");
      for (const label of labels) {
        if (!section.includes(label.toLowerCase())) {
          missing.push(label + " (" + builder + ", missing from ## " + panel.section + ")");
        }
      }
    }
  }
  assert.deepEqual(missing, [], "these panel fields are drawn by the app and absent from the reference");
});

/* Guard 5: the strings the reference quotes are the code's own, verbatim.

   Each is taken from the module that decides it - called, not retyped - so a
   rewording in code turns the test red instead of leaving a quotation behind.
   Would have caught R2, the refusal quoted with three full stops where the
   code ends in one ellipsis character. */

const QUOTED_STRINGS = [
  { what: "the withheld ADO button's reason", text: ADO_CONNECT_FIRST },
  { what: "the authentication note", text: ADO_AUTH_NOTE },
  {
    what: "the connection's line",
    text: connectionLine({
      ok: true,
      project: "PACT",
      team: "PACT Team",
      types: [
        { name: "Epic", rank: 4 },
        { name: "Feature", rank: 3 },
        { name: "User Story", rank: 2 },
        { name: "Bug", rank: 1 },
        { name: "Task", rank: 1 }
      ]
    }).text
  },
  { what: "a record with no work item", text: linkRow({}, undefined).text },
  { what: "the offer to import another Assignment", text: linkAnotherOffer({
    workItemId: 1234, title: "PDF export",
    records: [{ kind: "assignment", workItemId: 1234, name: "PDF export", person: "Anna Meier", project: "Invoices" }]
  }).label },
  { what: "the refusal when no live Person can be chosen", text: noPeopleRefusal({ workItemId: 1234, title: "PDF export" }) },
  { what: "the notice for linking an existing Assignment", text: linkExistingLine({
    place: "assignment", workItemId: 1234, workItemType: "Feature",
    name: "PDF export", person: "Anna Meier", project: "Invoices"
  }) },
  {
    what: "the notice for an unlinked record",
    text: unlinkLine({
      place: "assignment",
      workItemId: 17,
      workItemType: "User Story",
      name: "Invite a colleague by email",
      person: "Anna Meier",
      project: "Atlas"
    })
  },
  { what: "the offer to use an existing Project", text: existingProjectOffer({ name: "<name>" }, "<name> (copy)").label },
  { what: "the offer to import as a copy", text: existingProjectOffer({ name: "<name>" }, "<name> (copy)").altLabel },
  {
    what: "the line an import that walked over a project level says",
    text: skippedProjectLevelLine([{ id: 950, type: "Epic", title: "Checkout" }])
  },
  { what: "the notice for a deleted Person", text: deletionNotice(PERSON, "Anna Meier", 3) },
  { what: "the notice for a deleted Project", text: deletionNotice(PROJECT, "Atlas", 3) },
  { what: "the notice for a level that does not exist", text: levelFrom({ PACT_LOG: "verbose" }).notice }
];

test("the strings the reference quotes are the code's own, verbatim", () => {
  const prose = oneLine(FEATURE_TEXT);
  const wrong = QUOTED_STRINGS.filter((entry) => !prose.includes(entry.text))
    .map((entry) => entry.what + ': "' + entry.text + '"');
  assert.deepEqual(wrong, [], "these code-owned strings are not quoted verbatim in docs/features.md");
});

/* Guard 5's other half: the one list of presses that reach Azure DevOps.

   The list is `ADO_EGRESS_ACTIONS` in public/lib/ado.mjs, quoted by the README,
   the glossary and the reference rather than described three ways. */

const EGRESS_DOCUMENTS = [
  { name: "README.md", text: fs.readFileSync(README, "utf8") },
  { name: "GLOSSARY.md", text: fs.readFileSync(path.join(ROOT, "GLOSSARY.md"), "utf8") },
  { name: "the feature reference", text: FEATURE_TEXT }
];

test("every document quotes the one list of presses that reach Azure DevOps", () => {
  const wrong = [];
  for (const doc of EGRESS_DOCUMENTS) {
    const prose = oneLine(doc.text);
    for (const action of ADO_EGRESS_ACTIONS) {
      if (!prose.includes(action)) wrong.push(doc.name + ': "' + action + '" is not quoted');
    }
    // The removed token route was a file on this machine and reached nothing;
    // no document may call it a press that reaches Azure DevOps.
    if (/\btoken action\b/.test(prose)) wrong.push(doc.name + ": lists a token action among the presses that reach ADO");
  }
  assert.deepEqual(wrong, []);
});

test("the reference names the multi-Assignment ways in and carries no create-Person offer", () => {
  const prose = oneLine(FEATURE_TEXT);
  for (const needed of ["Import another Assignment", "Link...", "assignee dropdown", "dates are now decided rather than assumed"]) {
    assert.ok(prose.includes(needed), "docs/features.md does not name " + JSON.stringify(needed));
  }
  assert.doesNotMatch(FEATURE_TEXT, /offer to create (a|the) Person|--create-person|create-person/,
    "the reference still offers the removed create-Person path");
  const tooling = fs.readFileSync(path.join(DOCS, "agent-tooling.md"), "utf8");
  assert.doesNotMatch(tooling, /--create-person|create-person/,
    "docs/agent-tooling.md still documents the removed create-Person flag");
  assert.match(tooling, /--another/);
  assert.match(tooling, /--person/);
});

/* Guard 6: the commands that start PACT at each level are the levels the code
   owns, spelled with the variable the code reads.

   Each command is built from `QUIET_VARIABLE`, `LEVELS` and `DEFAULT_LEVEL` in
   lib/log.mjs, so a renamed variable or a fourth level leaves the reference
   quoting a command that starts nothing rather than passing quietly. Written
   out in full on purpose: `PACT_LOG=debug` alone is not a command, and the
   whole line is what a reader copies. */

// One command as the reference spells it: inline, so it reads as something to
// run rather than as prose about running it.
function logCommand(level) {
  return "`" + QUIET_VARIABLE + "=" + level + " node server.mjs`";
}

test("the Logging section carries the command that starts PACT at every level", () => {
  const section = oneLine(featureSection("Logging"));
  const missing = LEVELS.map(logCommand).filter((command) => !section.includes(command));
  assert.deepEqual(missing, [],
    "these logging commands are absent from the feature reference's ## Logging section");

  // The bare command is the default, so its row has to name the level that is.
  const bare = FEATURE_TEXT.split("\n").find((line) => line.startsWith("| `node server.mjs` "));
  assert.ok(bare, "the Logging section does not spell the bare `node server.mjs` command");
  assert.ok(bare.includes("`" + DEFAULT_LEVEL + "`"),
    "the bare command's row does not name the default level lib/log.mjs sets");
});

test("the Logging section says the variable goes before the command", () => {
  const section = oneLine(featureSection("Logging"));
  assert.ok(section.includes("`node server.mjs " + QUIET_VARIABLE + "="),
    "the reference does not show the variable written after the command, so the wrong spelling is never named");
  assert.match(section, /before the command/i);
});

/* Guard 8: the PowerShell form of the same command. PowerShell has no
   `VAR=value` prefix, so a Windows reader needs the session assignment spelled
   out with the variable the code owns; written in one helper as guard 6 does, so
   a future edit cannot drop the Windows readers again. */

function powershellLogCommand(level) {
  return '$env:' + QUIET_VARIABLE + ' = "' + level + '"; node server.mjs';
}

test("the Logging section carries the PowerShell form of the command", () => {
  const section = oneLine(featureSection("Logging"));
  assert.match(section, /PowerShell/i,
    "the Logging section never names PowerShell, so a Windows reader is left to guess");
  const command = powershellLogCommand("debug");
  assert.ok(section.includes("`" + command + "`"),
    "the Logging section does not spell the PowerShell form: " + command);
});
