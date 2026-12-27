import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { readConfig } from "../lib/config.mjs";
import { VIEW_DEFAULTS } from "../public/lib/view.mjs";
import { scratch } from "../test-support/scratch.mjs";

const tempDir = scratch("view-api");

// One server over a temp data directory, with the plan file and its config
// where the real app keeps them - the two settings that share the one file.
function startServer() {
  const dir = tempDir();
  const planFile = path.join(dir, "default.pact.json");
  const configFile = path.join(dir, "config.json");
  const store = createStore(planFile);
  const server = createServer(store, { configPath: configFile });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        dir: dir,
        planFile: planFile,
        configFile: configFile,
        base: "http://127.0.0.1:" + server.address().port,
        server: server,
        store: store
      });
    });
  });
}

function api(base, method, urlPath, body) {
  const options = { method: method, headers: {} };
  if (method !== "GET" || body !== undefined) options.headers["content-type"] = "application/json";
  if (body !== undefined) {
    options.body = JSON.stringify(body);
  }
  return fetch(base + urlPath, options).then(async (res) => {
    let payload = null;
    try {
      payload = await res.json();
    } catch (_) {
      payload = null;
    }
    return { status: res.status, body: payload };
  });
}

const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

async function server() {
  const started = await startServer();
  servers.push(started.server);
  return started;
}

test("with no stored view the API reads the app's defaults", async () => {
  const { base } = await server();
  const res = await api(base, "GET", "/api/view");
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, VIEW_DEFAULTS);
});

test("a changed view is stored and read back", async () => {
  const { base, configFile } = await server();
  const sent = {
    zoom: "week",
    reportZoom: "week",
    reportView: "allocation",
    reportTagMeasure: "allocation",
    reportTagMode: "area",
    reportTagLevel: "people",
    reportProjectMeasure: "allocation",
    reportProjectMode: "area",
    reportPersonMeasure: "allocation",
    reportCatalogMode: "record",
    reportCatalogLevel: "assignments",
    reportMatrixLevel: "assignments",
    rowHeight: 64,
    gridSpacing: { day: 30, week: 20, sprint: 10, month: 6 },
    weekends: true,
    holidays: true,
    milestones: true,
    availabilityLines: false,
    assignments: false,
    dividers: false,
    minimap: true,
    marker: false,
    adoMarks: false,
    palette: "set3",
    blockLabel: "both",
    stackCollapsed: true,
    stackValue: "fte",
    sort: {
      projects: { key: "fte", direction: "asc" },
      people: { key: "free", direction: "asc" }
    },
    adoStackRanks: { atlas: 1250.5 }
  };
  const written = await api(base, "POST", "/api/view", sent);
  assert.equal(written.status, 200);
  assert.deepEqual(written.body, sent);

  const read = await api(base, "GET", "/api/view");
  assert.deepEqual(read.body, sent);
  // It lives in the config file as JSON, so a restart reads the same view.
  assert.deepEqual(JSON.parse(fs.readFileSync(configFile, "utf8")).view, sent);
});

test("a malformed value falls back for that key alone", async () => {
  const { base } = await server();
  await api(base, "POST", "/api/view", { zoom: "week", palette: "set3", blockLabel: "assignment", minimap: true, marker: false, availabilityLines: true, assignments: false });

  const written = await api(base, "POST", "/api/view", { zoom: "year", rowHeight: "tall", marker: "no", availabilityLines: "yes", assignments: "no" });
  assert.equal(written.status, 200);
  // The bad keys fall back; the good ones already stored are kept.
  assert.equal(written.body.zoom, "month");
  assert.equal(written.body.rowHeight, 48);
  assert.equal(written.body.palette, "set3");
  assert.equal(written.body.minimap, true);
  // Block label is a stored setting like the palette beside it, so a value the
  // store does not take falls back to the default of Both.
  assert.equal(written.body.blockLabel, "assignment");
  assert.equal((await api(base, "POST", "/api/view", { blockLabel: "none" })).body.blockLabel, "none");
  assert.equal((await api(base, "POST", "/api/view", { blockLabel: "title" })).body.blockLabel, "both");
  // The Marker's visibility is a stored setting like the rest: only a boolean
  // is one, so a malformed value reads as the default of drawn.
  assert.equal(written.body.marker, true);
  // The availability lines fall back to hidden, and the assignment blocks to
  // drawn, the same way.
  assert.equal(written.body.availabilityLines, false);
  assert.equal(written.body.assignments, true);
  // The ADO marks are on by default too, and a malformed value falls back to on.
  assert.equal(written.body.adoMarks, true);
  // Both sort lists default to Name ascending, and a malformed sort falls back
  // to that default.
  assert.deepEqual(written.body.sort, {
    projects: { key: "name", direction: "asc" },
    people: { key: "name", direction: "asc" }
  });
  const malformedSort = await api(base, "POST", "/api/view", {
    sort: { projects: { key: "nonsense" }, people: null }
  });
  assert.deepEqual(malformedSort.body.sort.projects, { key: "name", direction: "asc" });
  assert.equal(malformedSort.body.sort.people, null);
  // A whole write hides all three, and the read brings them back hidden.
  const hidden = await api(base, "POST", "/api/view", { marker: false, availabilityLines: false, assignments: false });
  assert.equal(hidden.body.marker, false);
  assert.equal(hidden.body.availabilityLines, false);
  assert.equal(hidden.body.assignments, false);
  assert.equal(hidden.body.palette, "set3");

  const read = await api(base, "GET", "/api/view");
  assert.deepEqual(read.body, hidden.body);
  assert.equal(read.body.marker, false);
  assert.equal(read.body.availabilityLines, false);
  assert.equal(read.body.assignments, false);
});

test("a malformed view already in the config does not break the read", async () => {
  const { base, configFile } = await server();
  fs.writeFileSync(configFile, JSON.stringify({
    planFile: "/somewhere/else.pact.json",
    view: { zoom: "year", palette: "set3", weekends: 1 }
  }));
  const read = await api(base, "GET", "/api/view");
  assert.equal(read.status, 200);
  assert.equal(read.body.zoom, "month");
  assert.equal(read.body.weekends, false);
  assert.equal(read.body.palette, "set3");
});

test("Reset view restores every default and leaves the plan path alone", async () => {
  const { base, configFile } = await server();
  // A config that already names a plan file, the way #40 left it.
  const planPath = "/home/user/plans/work.pact.json";
  fs.writeFileSync(configFile, JSON.stringify({ planFile: planPath }));
  await api(base, "POST", "/api/view", {
    zoom: "day",
    rowHeight: 120,
    gridSpacing: { day: 44, week: 16, sprint: 8, month: 5 },
    weekends: true,
    holidays: true,
    milestones: true,
    availabilityLines: false,
    assignments: false,
    dividers: false,
    minimap: true,
    marker: false,
    palette: "set3",
    stackCollapsed: true,
    stackValue: "fte",
    sort: { projects: { key: "name", direction: "desc" }, people: { key: "name", direction: "desc" } }
  });

  // The Reset view action: the whole default view in one write.
  const reset = await api(base, "POST", "/api/view", VIEW_DEFAULTS);
  assert.equal(reset.status, 200);
  assert.deepEqual(reset.body, VIEW_DEFAULTS);
  assert.deepEqual((await api(base, "GET", "/api/view")).body, VIEW_DEFAULTS);
  // The plan path is a different setting and is left exactly as it was.
  assert.equal(readConfig(configFile).config.planFile, planPath);
});

test("switching the plan file keeps the view, and a view write keeps the path", async () => {
  const { base, dir, configFile } = await server();
  const other = path.join(dir, "other.pact.json");
  createStore(other).setRange({ start: "2030-01-01", end: "2030-12-31" });

  await api(base, "POST", "/api/view", { zoom: "sprint", palette: "set3" });
  await api(base, "POST", "/api/plan-file/open", { path: other });
  // Opening the file rewrote the config; the view survived it.
  assert.equal((await api(base, "GET", "/api/view")).body.zoom, "sprint");
  assert.equal(readConfig(configFile).config.planFile, other);
  assert.equal(readConfig(configFile).config.view.palette, "set3");

  // And a later view write leaves the path exactly where the switch put it.
  await api(base, "POST", "/api/view", { minimap: true });
  assert.equal(readConfig(configFile).config.planFile, other);
  assert.equal(readConfig(configFile).config.view.minimap, true);
});

test("each zoom keeps its own spacing across a switch", async () => {
  const { base, configFile } = await server();
  // Day is set to 30 while Week and the others stay at their defaults.
  const day = await api(base, "POST", "/api/view", { gridSpacing: { day: 30 } });
  assert.deepEqual(day.body.gridSpacing, { day: 30, week: 16, sprint: 8, month: 5 });
  // Switching to Week returns Week's own spacing, not Day's; switching back
  // returns 30, because a zoom's spacing is never reset on re-entry.
  const week = await api(base, "POST", "/api/view", { zoom: "week" });
  assert.equal(week.body.gridSpacing.week, 16);
  assert.equal(week.body.gridSpacing.day, 30);
  const back = await api(base, "POST", "/api/view", { zoom: "day" });
  assert.equal(back.body.gridSpacing.day, 30);
  assert.deepEqual(readConfig(configFile).config.view.gridSpacing,
    { day: 30, week: 16, sprint: 8, month: 5 });
});

test("a malformed spacing falls back for that zoom alone", async () => {
  const { base, configFile } = await server();
  await api(base, "POST", "/api/view", { gridSpacing: { day: 30, week: 20 } });
  const written = await api(base, "POST", "/api/view", {
    gridSpacing: { day: "wide", week: 20, sprint: 2, month: 48 }
  });
  assert.equal(written.status, 200);
  assert.deepEqual(written.body.gridSpacing, { day: 44, week: 20, sprint: 2, month: 48 });
  assert.deepEqual(readConfig(configFile).config.view.gridSpacing, written.body.gridSpacing);
});

test("Reset view restores all four spacings", async () => {
  const { base } = await server();
  await api(base, "POST", "/api/view", { gridSpacing: { day: 2, week: 48, sprint: 40, month: 46 } });
  const reset = await api(base, "POST", "/api/view", VIEW_DEFAULTS);
  assert.deepEqual(reset.body.gridSpacing, { day: 44, week: 16, sprint: 8, month: 5 });
  assert.deepEqual((await api(base, "GET", "/api/view")).body.gridSpacing,
    { day: 44, week: 16, sprint: 8, month: 5 });
});

test("the view route refuses anything but GET and POST", async () => {
  const { base } = await server();
  const deleted = await api(base, "DELETE", "/api/view");
  assert.equal(deleted.status, 405);
});

test("a stored old allocation-by-tag view opens the merged By tag page in Allocation measure", async () => {
  const { base, configFile } = await server();
  fs.writeFileSync(configFile, JSON.stringify({ view: { reportView: "allocation-by-tag" } }, null, 2) + "\n");
  const read = await api(base, "GET", "/api/view");
  assert.equal(read.body.reportView, "by-tag");
  assert.equal(read.body.reportTagMeasure, "allocation");
  // The old separate Allocation by project view opens By project in Allocation
  // measure and leaves By tag's measure alone.
  fs.writeFileSync(configFile, JSON.stringify({ view: { reportView: "allocation-by-project" } }, null, 2) + "\n");
  const project = await api(base, "GET", "/api/view");
  assert.equal(project.body.reportView, "by-project");
  assert.equal(project.body.reportProjectMeasure, "allocation");
  assert.equal(project.body.reportTagMeasure, "fte");
  // The old Allocation by person view opens By person in Allocation measure
  // and leaves the other two merged views' measures alone.
  fs.writeFileSync(configFile, JSON.stringify({ view: { reportView: "allocation-by-person" } }, null, 2) + "\n");
  const person = await api(base, "GET", "/api/view");
  assert.equal(person.body.reportView, "by-person");
  assert.equal(person.body.reportPersonMeasure, "allocation");
  assert.equal(person.body.reportProjectMeasure, "fte");
  assert.equal(person.body.reportTagMeasure, "fte");
});

test("the by-tag measure is stored and defaulted like its display mode", async () => {
  const { base } = await server();
  const stored = await api(base, "POST", "/api/view", { reportTagMeasure: "allocation" });
  assert.equal(stored.body.reportTagMeasure, "allocation");
  const unknown = await api(base, "POST", "/api/view", { reportTagMeasure: "percent" });
  assert.equal(unknown.body.reportTagMeasure, "fte");
  assert.equal(unknown.body.reportTagMode, "table");
});

test("the By person measure is stored independently of the other merged views'", async () => {
  const { base } = await server();
  await api(base, "POST", "/api/view", { reportTagMeasure: "allocation", reportProjectMeasure: "allocation" });
  const stored = await api(base, "POST", "/api/view", { reportPersonMeasure: "allocation" });
  assert.equal(stored.body.reportPersonMeasure, "allocation");
  assert.equal(stored.body.reportProjectMeasure, "allocation");
  assert.equal(stored.body.reportTagMeasure, "allocation");
  const unknown = await api(base, "POST", "/api/view", { reportPersonMeasure: "percent" });
  assert.equal(unknown.body.reportPersonMeasure, "fte");
  // By person is Table-only: reportPersonMode is not part of the stored view.
  assert.equal("reportPersonMode" in unknown.body, false);
});

test("the By tag level is stored independently of the other view settings", async () => {
  const { base } = await server();
  await api(base, "POST", "/api/view", { reportTagMeasure: "allocation", reportTagMode: "area" });
  const stored = await api(base, "POST", "/api/view", { reportTagLevel: "people" });
  assert.equal(stored.body.reportTagLevel, "people");
  assert.equal(stored.body.reportTagMeasure, "allocation");
  assert.equal(stored.body.reportTagMode, "area");
  const unknown = await api(base, "POST", "/api/view", { reportTagLevel: "teams" });
  assert.equal(unknown.body.reportTagLevel, "projects");
  assert.equal(unknown.body.reportTagMeasure, "allocation");
  assert.equal(unknown.body.reportTagMode, "area");
});

test("the Tag catalog mode is stored independently of the other view settings", async () => {
  const { base } = await server();
  await api(base, "POST", "/api/view", { reportTagMode: "area", reportProjectMode: "area" });
  const stored = await api(base, "POST", "/api/view", { reportCatalogMode: "record" });
  assert.equal(stored.body.reportCatalogMode, "record");
  assert.equal(stored.body.reportTagMode, "area");
  assert.equal(stored.body.reportProjectMode, "area");
  const unknown = await api(base, "POST", "/api/view", { reportCatalogMode: "counts" });
  assert.equal(unknown.body.reportCatalogMode, "tag");
  assert.equal(unknown.body.reportTagMode, "area");
  assert.equal(unknown.body.reportProjectMode, "area");
});

test("the Tag catalog level is stored independently of the other view settings", async () => {
  const { base } = await server();
  await api(base, "POST", "/api/view", { reportTagMode: "area", reportCatalogMode: "record", reportMatrixLevel: "projects" });
  const stored = await api(base, "POST", "/api/view", { reportCatalogLevel: "assignments" });
  assert.equal(stored.body.reportCatalogLevel, "assignments");
  assert.equal(stored.body.reportCatalogMode, "record");
  assert.equal(stored.body.reportMatrixLevel, "projects");
  assert.equal(stored.body.reportTagMode, "area");
  const unknown = await api(base, "POST", "/api/view", { reportCatalogLevel: "teams" });
  assert.equal(unknown.body.reportCatalogLevel, "people");
  assert.equal(unknown.body.reportCatalogMode, "record");
  assert.equal(unknown.body.reportMatrixLevel, "projects");
  assert.equal(unknown.body.reportTagMode, "area");
});

test("the Tag matrix level is stored independently of the other view settings", async () => {
  const { base } = await server();
  await api(base, "POST", "/api/view", { reportTagMode: "area", reportCatalogMode: "record" });
  const stored = await api(base, "POST", "/api/view", { reportMatrixLevel: "projects" });
  assert.equal(stored.body.reportMatrixLevel, "projects");
  assert.equal(stored.body.reportTagMode, "area");
  assert.equal(stored.body.reportCatalogMode, "record");
  const unknown = await api(base, "POST", "/api/view", { reportMatrixLevel: "teams" });
  assert.equal(unknown.body.reportMatrixLevel, "people");
  assert.equal(unknown.body.reportTagMode, "area");
  assert.equal(unknown.body.reportCatalogMode, "record");
});

test("a stored old Tags by person view opens the Tag matrix", async () => {
  const { base, configFile } = await server();
  fs.writeFileSync(configFile, JSON.stringify({ view: { reportView: "tags-by-person" } }, null, 2) + "\n");
  const read = await api(base, "GET", "/api/view");
  assert.equal(read.body.reportView, "tag-matrix");
  assert.equal(read.body.reportMatrixLevel, "people");
});

test("the By project measure and mode are stored independently of By tag's", async () => {
  const { base } = await server();
  await api(base, "POST", "/api/view", { reportTagMeasure: "allocation", reportTagMode: "area" });
  const stored = await api(base, "POST", "/api/view", { reportProjectMeasure: "allocation", reportProjectMode: "area" });
  assert.equal(stored.body.reportProjectMeasure, "allocation");
  assert.equal(stored.body.reportProjectMode, "area");
  // By tag's remembered choices survive the project write unchanged.
  assert.equal(stored.body.reportTagMeasure, "allocation");
  assert.equal(stored.body.reportTagMode, "area");
  const unknown = await api(base, "POST", "/api/view", { reportProjectMeasure: "percent", reportProjectMode: "chart" });
  assert.equal(unknown.body.reportProjectMeasure, "fte");
  assert.equal(unknown.body.reportProjectMode, "table");
  assert.equal(unknown.body.reportTagMeasure, "allocation");
});
