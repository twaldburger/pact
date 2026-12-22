import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  CONFIG_FILENAME,
  DEFAULT_PLAN_FILENAME,
  LEGACY_PLAN_FILENAME,
  readConfig,
  writeConfig,
  readView,
  writeView,
  writePlanFile,
  migrateDefaultPlan,
  resolvePlanFile
} from "../lib/config.mjs";
import { VIEW_DEFAULTS } from "../public/lib/view.mjs";
import { scratch } from "../test-support/scratch.mjs";

const tempDir = scratch("config");

/* --- the settings file ---------------------------------------------------- */

test("an absent config is no config and no problem", () => {
  const dir = tempDir();
  assert.deepEqual(readConfig(path.join(dir, CONFIG_FILENAME)), { config: null, problem: "" });
});

test("the config is written and read back beside the app", () => {
  const dir = tempDir();
  const file = path.join(dir, CONFIG_FILENAME);
  writeConfig(file, { planFile: "/home/user/plans/work.pact.json" });
  assert.deepEqual(readConfig(file), {
    config: { planFile: "/home/user/plans/work.pact.json" },
    problem: ""
  });
  // Written as a plain JSON object, not some bespoke encoding.
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), {
    planFile: "/home/user/plans/work.pact.json"
  });
});

test("a config that exists but cannot be understood is reported, not thrown", () => {
  const dir = tempDir();
  const malformed = path.join(dir, "malformed.json");
  fs.writeFileSync(malformed, "{ broken");
  assert.equal(readConfig(malformed).config, null);
  assert.match(readConfig(malformed).problem, /not valid JSON/);

  const notObject = path.join(dir, "array.json");
  fs.writeFileSync(notObject, "[1, 2, 3]");
  assert.match(readConfig(notObject).problem, /not a settings object/);

  const badField = path.join(dir, "bad-field.json");
  fs.writeFileSync(badField, JSON.stringify({ planFile: 42 }));
  assert.match(readConfig(badField).problem, /planFile that is not a path/);
});

/* --- the default file's move ---------------------------------------------- */

test("the old default name is moved to the new one once", () => {
  const dir = tempDir();
  const oldPath = path.join(dir, LEGACY_PLAN_FILENAME);
  const newPath = path.join(dir, DEFAULT_PLAN_FILENAME);
  fs.writeFileSync(oldPath, "PLAN");

  const moved = migrateDefaultPlan(oldPath, newPath);
  assert.deepEqual(moved, { from: oldPath, to: newPath });
  assert.equal(fs.existsSync(oldPath), false);
  assert.equal(fs.readFileSync(newPath, "utf8"), "PLAN");
  // A second call finds nothing to move.
  assert.equal(migrateDefaultPlan(oldPath, newPath), null);
});

test("the move never writes over an existing default", () => {
  const dir = tempDir();
  const oldPath = path.join(dir, LEGACY_PLAN_FILENAME);
  const newPath = path.join(dir, DEFAULT_PLAN_FILENAME);
  fs.writeFileSync(oldPath, "OLD");
  fs.writeFileSync(newPath, "KEEP");

  assert.equal(migrateDefaultPlan(oldPath, newPath), null);
  assert.equal(fs.readFileSync(oldPath, "utf8"), "OLD");
  assert.equal(fs.readFileSync(newPath, "utf8"), "KEEP");
});

/* --- which plan file the server runs against ------------------------------ */

test("with nothing set, the default plan file is used", () => {
  const dataDir = tempDir();
  const resolved = resolvePlanFile({ dataDir: dataDir });
  assert.equal(resolved.path, path.join(dataDir, DEFAULT_PLAN_FILENAME));
  assert.equal(resolved.source, "default");
  assert.equal(resolved.notice, "");
});

test("PACT_DATA wins over a config, being the per-run choice", () => {
  const dataDir = tempDir();
  writeConfig(path.join(dataDir, CONFIG_FILENAME), { planFile: "/somewhere/from-config.pact.json" });
  const resolved = resolvePlanFile({ dataDir: dataDir, env: "/somewhere/from-env.pact.json" });
  assert.equal(resolved.path, path.resolve("/somewhere/from-env.pact.json"));
  assert.equal(resolved.source, "env");
});

test("the config names the plan file when PACT_DATA is unset", () => {
  const dataDir = tempDir();
  writeConfig(path.join(dataDir, CONFIG_FILENAME), { planFile: "/somewhere/from-config.pact.json" });
  const resolved = resolvePlanFile({ dataDir: dataDir });
  assert.equal(resolved.path, path.resolve("/somewhere/from-config.pact.json"));
  assert.equal(resolved.source, "config");
  assert.equal(resolved.notice, "");
});

test("with no config, the old default is moved and the move is reported", () => {
  const dataDir = tempDir();
  fs.writeFileSync(path.join(dataDir, LEGACY_PLAN_FILENAME), "PLAN");
  const resolved = resolvePlanFile({ dataDir: dataDir });
  assert.equal(resolved.path, path.join(dataDir, DEFAULT_PLAN_FILENAME));
  assert.equal(resolved.source, "default");
  assert.match(resolved.notice, /Moved .*pact\.json to .*default\.pact\.json/);
  assert.equal(fs.existsSync(path.join(dataDir, LEGACY_PLAN_FILENAME)), false);
  assert.equal(fs.readFileSync(path.join(dataDir, DEFAULT_PLAN_FILENAME), "utf8"), "PLAN");
});

test("a broken config falls back to the default and says why", () => {
  const dataDir = tempDir();
  fs.writeFileSync(path.join(dataDir, CONFIG_FILENAME), "{ broken");
  const resolved = resolvePlanFile({ dataDir: dataDir });
  assert.equal(resolved.path, path.join(dataDir, DEFAULT_PLAN_FILENAME));
  assert.equal(resolved.source, "default");
  assert.match(resolved.notice, /not valid JSON/);
});

/* --- the view settings ---------------------------------------------------- */

test("an absent config or one with no view reads as every default", () => {
  const dir = tempDir();
  const file = path.join(dir, CONFIG_FILENAME);
  assert.deepEqual(readView(file), VIEW_DEFAULTS);
  writeConfig(file, { planFile: "/home/user/plans/work.pact.json" });
  assert.deepEqual(readView(file), VIEW_DEFAULTS);
  // A file that cannot be read at all is the defaults too, never a throw.
  fs.writeFileSync(file, "{ broken");
  assert.deepEqual(readView(file), VIEW_DEFAULTS);
});

test("a stored view round-trips through the config", () => {
  const dir = tempDir();
  const file = path.join(dir, CONFIG_FILENAME);
  writeView(file, { zoom: "week", rowHeight: 64, palette: "set3" });
  const view = readView(file);
  assert.equal(view.zoom, "week");
  assert.equal(view.rowHeight, 64);
  assert.equal(view.palette, "set3");
  // The whole view is written, so the keys not named read as their defaults:
  // availability lines off, Block label Both and both lists Name ascending.
  assert.equal(view.weekends, false);
  assert.equal(view.availabilityLines, false);
  assert.equal(view.blockLabel, "both");
  assert.deepEqual(view.sort.projects, { key: "name", direction: "asc" });
  assert.deepEqual(view.sort.people, { key: "name", direction: "asc" });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).view, view);
});

test("the by-tag display mode round-trips through the config, and Reset view restores Table", () => {
  const dir = tempDir();
  const file = path.join(dir, CONFIG_FILENAME);
  writeView(file, { reportTagMode: "area" });
  assert.equal(readView(file).reportTagMode, "area");
  // An unknown stored mode falls back to Table rather than breaking the view.
  writeView(file, { reportTagMode: "area" });
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  raw.view.reportTagMode = "chart";
  fs.writeFileSync(file, JSON.stringify(raw, null, 2) + "\n");
  assert.equal(readView(file).reportTagMode, "table");
  // Reset view writes the defaults whole, putting the mode back to Table.
  writeView(file, { reportTagMode: "area" });
  assert.equal(writeView(file, VIEW_DEFAULTS).reportTagMode, "table");
});

test("the By tag level round-trips through the config, and Reset view restores Projects", () => {
  const dir = tempDir();
  const file = path.join(dir, CONFIG_FILENAME);
  writeView(file, { reportTagLevel: "people" });
  assert.equal(readView(file).reportTagLevel, "people");
  // An unknown stored level falls back to Projects rather than breaking the view.
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  raw.view.reportTagLevel = "teams";
  fs.writeFileSync(file, JSON.stringify(raw, null, 2) + "\n");
  assert.equal(readView(file).reportTagLevel, "projects");
  // Reset view writes the defaults whole, putting the level back to Projects.
  writeView(file, { reportTagLevel: "people" });
  assert.equal(writeView(file, VIEW_DEFAULTS).reportTagLevel, "projects");
  // It is stored independently of the other report view settings.
  writeView(file, { reportTagLevel: "people", reportTagMeasure: "allocation", reportTagMode: "area" });
  const apart = readView(file);
  assert.equal(apart.reportTagLevel, "people");
  assert.equal(apart.reportTagMeasure, "allocation");
  assert.equal(apart.reportTagMode, "area");
});

test("the Tag catalog mode round-trips through the config, and Reset view restores By tag", () => {
  const dir = tempDir();
  const file = path.join(dir, CONFIG_FILENAME);
  writeView(file, { reportCatalogMode: "record" });
  assert.equal(readView(file).reportCatalogMode, "record");
  // An unknown stored mode falls back to By tag rather than breaking the view.
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  raw.view.reportCatalogMode = "counts";
  fs.writeFileSync(file, JSON.stringify(raw, null, 2) + "\n");
  assert.equal(readView(file).reportCatalogMode, "tag");
  // Reset view writes the defaults whole, putting the mode back to By tag.
  writeView(file, { reportCatalogMode: "record" });
  assert.equal(writeView(file, VIEW_DEFAULTS).reportCatalogMode, "tag");
  // It is stored independently of the other report view settings.
  writeView(file, { reportCatalogMode: "record", reportTagMode: "area", reportProjectMode: "area" });
  const apart = readView(file);
  assert.equal(apart.reportCatalogMode, "record");
  assert.equal(apart.reportTagMode, "area");
  assert.equal(apart.reportProjectMode, "area");
});

test("the Tag catalog level round-trips through the config, and Reset view restores People", () => {
  const dir = tempDir();
  const file = path.join(dir, CONFIG_FILENAME);
  writeView(file, { reportCatalogLevel: "assignments" });
  assert.equal(readView(file).reportCatalogLevel, "assignments");
  // An unknown stored level falls back to People rather than breaking the view.
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  raw.view.reportCatalogLevel = "teams";
  fs.writeFileSync(file, JSON.stringify(raw, null, 2) + "\n");
  assert.equal(readView(file).reportCatalogLevel, "people");
  // Reset view writes the defaults whole, putting the level back to People.
  writeView(file, { reportCatalogLevel: "projects" });
  assert.equal(writeView(file, VIEW_DEFAULTS).reportCatalogLevel, "people");
  // It is stored independently of the other report view settings.
  writeView(file, { reportCatalogLevel: "assignments", reportCatalogMode: "record", reportMatrixLevel: "projects", reportTagMode: "area" });
  const apart = readView(file);
  assert.equal(apart.reportCatalogLevel, "assignments");
  assert.equal(apart.reportCatalogMode, "record");
  assert.equal(apart.reportMatrixLevel, "projects");
  assert.equal(apart.reportTagMode, "area");
  // A stored old view with no level opens on People.
  fs.writeFileSync(file, JSON.stringify({ view: { reportCatalogMode: "record" } }, null, 2) + "\n");
  assert.equal(readView(file).reportCatalogLevel, "people");
});

test("the Tag matrix level round-trips through the config, and Reset view restores People", () => {
  const dir = tempDir();
  const file = path.join(dir, CONFIG_FILENAME);
  writeView(file, { reportMatrixLevel: "assignments" });
  assert.equal(readView(file).reportMatrixLevel, "assignments");
  // An unknown stored level falls back to People rather than breaking the view.
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  raw.view.reportMatrixLevel = "teams";
  fs.writeFileSync(file, JSON.stringify(raw, null, 2) + "\n");
  assert.equal(readView(file).reportMatrixLevel, "people");
  // Reset view writes the defaults whole, putting the level back to People.
  writeView(file, { reportMatrixLevel: "projects" });
  assert.equal(writeView(file, VIEW_DEFAULTS).reportMatrixLevel, "people");
  // It is stored independently of the other report view settings, and a stored
  // old Tags by person view selection opens the Tag matrix.
  writeView(file, { reportMatrixLevel: "projects", reportCatalogMode: "record", reportTagMode: "area" });
  const apart = readView(file);
  assert.equal(apart.reportMatrixLevel, "projects");
  assert.equal(apart.reportCatalogMode, "record");
  assert.equal(apart.reportTagMode, "area");
  fs.writeFileSync(file, JSON.stringify({ view: { reportView: "tags-by-person" } }, null, 2) + "\n");
  assert.equal(readView(file).reportView, "tag-matrix");
});

test("the by-tag measure round-trips through the config, and Reset view restores FTE-days", () => {
  const dir = tempDir();
  const file = path.join(dir, CONFIG_FILENAME);
  writeView(file, { reportTagMeasure: "allocation" });
  assert.equal(readView(file).reportTagMeasure, "allocation");
  // An unknown stored measure falls back to FTE-days.
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  raw.view.reportTagMeasure = "percent";
  fs.writeFileSync(file, JSON.stringify(raw, null, 2) + "\n");
  assert.equal(readView(file).reportTagMeasure, "fte");
  // Reset view writes the defaults whole, putting the measure back to FTE-days.
  writeView(file, { reportTagMeasure: "allocation" });
  assert.equal(writeView(file, VIEW_DEFAULTS).reportTagMeasure, "fte");
  // A config written with the old separate Allocation by tag view migrates to
  // the merged page in Allocation measure.
  fs.writeFileSync(file, JSON.stringify({ view: { reportView: "allocation-by-tag" } }, null, 2) + "\n");
  const migrated = readView(file);
  assert.equal(migrated.reportView, "by-tag");
  assert.equal(migrated.reportTagMeasure, "allocation");
});

test("the By project measure and display mode round-trip apart from By tag's", () => {
  const dir = tempDir();
  const file = path.join(dir, CONFIG_FILENAME);
  writeView(file, { reportProjectMeasure: "allocation", reportProjectMode: "area", reportTagMeasure: "fte", reportTagMode: "table" });
  const read = readView(file);
  assert.equal(read.reportProjectMeasure, "allocation");
  assert.equal(read.reportProjectMode, "area");
  assert.equal(read.reportTagMeasure, "fte");
  assert.equal(read.reportTagMode, "table");
  // Unknown values fall back on their own key.
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  raw.view.reportProjectMeasure = "percent";
  raw.view.reportProjectMode = "chart";
  fs.writeFileSync(file, JSON.stringify(raw, null, 2) + "\n");
  const fallen = readView(file);
  assert.equal(fallen.reportProjectMeasure, "fte");
  assert.equal(fallen.reportProjectMode, "table");
  assert.equal(fallen.reportTagMeasure, "fte");
  // Reset view puts both back to their defaults.
  writeView(file, { reportProjectMeasure: "allocation", reportProjectMode: "area" });
  const reset = writeView(file, VIEW_DEFAULTS);
  assert.equal(reset.reportProjectMeasure, "fte");
  assert.equal(reset.reportProjectMode, "table");
  // A config naming the old separate Allocation by project view opens the
  // merged By project page in Allocation measure, leaving By tag's measure be.
  fs.writeFileSync(file, JSON.stringify({ view: { reportView: "allocation-by-project" } }, null, 2) + "\n");
  const migrated = readView(file);
  assert.equal(migrated.reportView, "by-project");
  assert.equal(migrated.reportProjectMeasure, "allocation");
  assert.equal(migrated.reportTagMeasure, "fte");
});

test("the Block label round-trips through the config, and Reset view restores it", () => {
  const dir = tempDir();
  const file = path.join(dir, CONFIG_FILENAME);
  ["project", "assignment", "both", "none"].forEach((name) => {
    writeView(file, { blockLabel: name });
    assert.equal(readConfig(file).config.view.blockLabel, name);
    assert.equal(readView(file).blockLabel, name);
  });
  // A value the store does not take falls back to the default of Both.
  writeView(file, { blockLabel: "title" });
  assert.equal(readView(file).blockLabel, "both");
  // Reset view is the defaults written whole, so it puts the setting back.
  writeView(file, { blockLabel: "project" });
  assert.equal(writeView(file, VIEW_DEFAULTS).blockLabel, "both");
  assert.equal(readView(file).blockLabel, "both");
});

test("the sort defaults to Name ascending and keeps an explicit plan order", () => {
  const dir = tempDir();
  const file = path.join(dir, CONFIG_FILENAME);
  const defaults = readView(file);
  assert.deepEqual(defaults.sort, {
    projects: { key: "name", direction: "asc" },
    people: { key: "name", direction: "asc" }
  });
  // A malformed stored sort falls back to Name ascending.
  fs.writeFileSync(file, JSON.stringify({
    view: { sort: { projects: { key: "nonsense" }, people: "name" } }
  }, null, 2) + "\n");
  assert.deepEqual(readView(file).sort, {
    projects: { key: "name", direction: "asc" },
    people: { key: "name", direction: "asc" }
  });
  // An explicit null on a well-formed sort stays the plan's own order.
  writeView(file, { sort: { projects: null, people: { key: "free", direction: "desc" } } });
  assert.equal(readView(file).sort.projects, null);
  assert.deepEqual(readView(file).sort.people, { key: "free", direction: "desc" });
  // Reset view writes both lists back to Name ascending.
  const reset = writeView(file, VIEW_DEFAULTS);
  assert.deepEqual(reset.sort, defaults.sort);
});

test("a view write keeps the plan path and every other field", () => {
  const dir = tempDir();
  const file = path.join(dir, CONFIG_FILENAME);
  writeConfig(file, { planFile: "/home/user/plans/work.pact.json", future: "kept" });
  writeView(file, { palette: "set3" });
  const stored = readConfig(file);
  assert.equal(stored.problem, "");
  assert.equal(stored.config.planFile, "/home/user/plans/work.pact.json");
  assert.equal(stored.config.future, "kept");
  assert.equal(stored.config.view.palette, "set3");
});

test("a malformed stored value falls back for that key alone", () => {
  const dir = tempDir();
  const file = path.join(dir, CONFIG_FILENAME);
  fs.writeFileSync(file, JSON.stringify({
    planFile: "/home/user/plans/work.pact.json",
    view: { zoom: "year", palette: "set3", minimap: "yes" }
  }));
  const view = readView(file);
  assert.equal(view.zoom, "month");
  assert.equal(view.minimap, false);
  assert.equal(view.palette, "set3");
});

test("remembering the plan path keeps the view", () => {
  const dir = tempDir();
  const file = path.join(dir, CONFIG_FILENAME);
  writeView(file, { zoom: "day", dividers: false });
  writePlanFile(file, "/home/user/plans/other.pact.json");
  const stored = readConfig(file);
  assert.equal(stored.config.planFile, "/home/user/plans/other.pact.json");
  assert.equal(stored.config.view.zoom, "day");
  assert.equal(stored.config.view.dividers, false);
});

test("Reset view restores every default and leaves the plan path alone", () => {
  const dir = tempDir();
  const file = path.join(dir, CONFIG_FILENAME);
  writeConfig(file, { planFile: "/home/user/plans/work.pact.json" });
  writeView(file, {
    zoom: "day",
    rowHeight: 120,
    weekends: true,
    dividers: false,
    minimap: true,
    palette: "set3",
    stackCollapsed: true,
    sort: { projects: { key: "fte", direction: "asc" }, people: { key: "name", direction: "desc" } }
  });
  const view = writeView(file, VIEW_DEFAULTS);
  assert.deepEqual(view, VIEW_DEFAULTS);
  assert.deepEqual(readView(file), VIEW_DEFAULTS);
  // The plan path is a different setting and is left exactly as it was.
  assert.equal(readConfig(file).config.planFile, "/home/user/plans/work.pact.json");
});
