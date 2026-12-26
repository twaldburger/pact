import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createStore, validatePlan, ValidationError } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { reportContent } from "../public/lib/report-content.mjs";
import * as query from "../lib/query.mjs";
import { VIEW_DEFAULTS, normalizeView } from "../public/lib/view.mjs";
import { COST_PROJECT_PARTIAL_TITLE, formatCompactCost, formatCost, formatCostAmount, stackCostTitle, currencyRefusal, dailyRateRefusal, normalizeCurrency, normalizeDailyRate } from "../public/lib/cost.mjs";
import { plotExportWording, plotMeasureAxisLabel, buildPlotExportSvg } from "../public/lib/plot-export.mjs";
import { scratch } from "../test-support/scratch.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.join(HERE, "..", "bin", "pact.mjs");
const tempDir = scratch("cost");

function runCli(args, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN].concat(args), {
      env: Object.assign({}, process.env, env || {})
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (status) => resolve({ status: status, stdout: stdout, stderr: stderr }));
  });
}

function planWithRates() {
  return {
    range: { start: "2027-01-01", end: "2027-01-31" },
    step: 10,
    currency: "CHF",
    people: [
      { id: "anna", name: "Anna", availability: 100, location: "Berlin", dailyRate: 800,
        tags: ["team:a", "skill:x:50", "skill:y:50"], note: "" },
      { id: "ben", name: "Ben", availability: 100, location: "Berlin", tags: ["team:b"], note: "" }
    ],
    projects: [
      { id: "p1", name: "P1", colour: 0, tags: ["api:A:60", "api:B:40"], notes: "" },
      { id: "p2", name: "P2", colour: 1, tags: [], notes: "" }
    ],
    assignments: [
      { id: "a1", projectId: "p1", personId: "anna", start: "2027-01-01", end: "2027-01-31", share: 50, tags: [], note: "" },
      { id: "a2", projectId: "p1", personId: "ben", start: "2027-01-01", end: "2027-01-31", share: 50, tags: [], note: "" },
      { id: "a3", projectId: "p2", personId: "ben", start: "2027-01-01", end: "2027-01-31", share: 100, tags: [], note: "" }
    ]
  };
}

test("currency and daily-rate rules normalise and refuse as settled", () => {
  assert.equal(normalizeCurrency(undefined), "USD");
  assert.equal(normalizeCurrency("CHF"), "CHF");
  assert.equal(normalizeCurrency("GBP"), "USD");
  assert.equal(currencyRefusal("EUR"), null);
  assert.match(currencyRefusal("GBP"), /USD, CHF, EUR/);
  assert.equal(normalizeDailyRate(850), 850);
  assert.equal(normalizeDailyRate(0), null);
  assert.equal(normalizeDailyRate(null), null);
  assert.equal(dailyRateRefusal(1), null);
  assert.equal(dailyRateRefusal(9999), null);
  [0, -1, 1.5, 10000, "850"].forEach((bad) => assert.match(dailyRateRefusal(bad), /whole number from 1 to 9999/));
  assert.equal(formatCost(12345.4, "USD"), "USD 12\u2019345");
  assert.equal(formatCost(2500, "CHF"), "CHF 2\u2019500");
  assert.equal(formatCost(840, "EUR"), "EUR 840");
  // Report cells and ticks print grouped whole numbers without a Currency code.
  assert.equal(formatCostAmount(57932), "57\u2019932");
  assert.equal(formatCostAmount(886351.4), "886\u2019351");
  assert.equal(formatCostAmount(399814), "399\u2019814");
  assert.equal(formatCostAmount(Number.NaN), "-");
  // The stack's compact form uses symbol/code and whole thousands from 1000.
  assert.equal(formatCompactCost(399814, "USD"), "$400k");
  assert.equal(formatCompactCost(396447, "USD"), "$396k");
  assert.equal(formatCompactCost(270774, "CHF"), "CHF 271k");
  assert.equal(formatCompactCost(340000, "EUR"), "\u20ac340k");
  assert.equal(formatCompactCost(850, "USD"), "$850");
  assert.equal(formatCompactCost(850, "EUR"), "\u20ac850");
  assert.equal(formatCompactCost(850, "CHF"), "CHF 850");
  assert.equal(formatCompactCost(999, "USD"), "$999");
  // Hover text keeps the exact ISO amount and the partial-work explanation.
  assert.equal(stackCostTitle(399814, "CHF", false), "CHF 399\u2019814");
  assert.equal(stackCostTitle(399814, "CHF", true),
    "CHF 399\u2019814. " + COST_PROJECT_PARTIAL_TITLE);
});

test("the plan validates, stores, updates and clears a rate and its Currency", () => {
  const dir = tempDir();
  const file = path.join(dir, "plan.json");
  fs.writeFileSync(file, JSON.stringify(planWithRates(), null, 2) + "\n");
  const store = createStore(file);
  assert.equal(store.get().currency, "CHF");
  const created = store.createPerson({ name: "Cara", availability: 100, dailyRate: 9999 });
  assert.equal(created.dailyRate, 9999);
  const cleared = store.updatePerson(created.id, { dailyRate: null });
  assert.equal("dailyRate" in cleared, false);
  assert.throws(() => store.updatePerson(created.id, { dailyRate: 0 }), ValidationError);
  assert.throws(() => store.createPerson({ name: "Bad", availability: 100, dailyRate: 10000 }), ValidationError);
  assert.throws(() => store.setCurrency({ currency: "GBP" }), ValidationError);
  assert.equal(store.setCurrency({ currency: "EUR" }).currency, "EUR");
  assert.equal(store.get().currency, "EUR");
  // A plan with no currency still validates and reads as USD.
  const bare = planWithRates();
  delete bare.currency;
  assert.deepEqual(validatePlan(bare), []);
  assert.throws(() => store.setCurrency({ currency: null }), ValidationError);
});

test("Cost is computed in By project, By person and both By tag levels", () => {
  const plan = planWithRates();
  const view = { people: plan.people, projects: plan.projects, assignments: plan.assignments };
  const m = reportContent(view, plan, { zoom: "month" });
  // January 2027 has 21 working days: Anna at 50% is 10.5 days at 800 = 8400.
  assert.equal(m.currency, "CHF");
  assert.equal(m.cost.total, 8400);
  assert.equal(m.cost.partial, true);
  const p1 = m.byProject.rows.find((r) => r.id === "p1");
  const p2 = m.byProject.rows.find((r) => r.id === "p2");
  assert.equal(p1.costTotal, 8400);
  assert.equal(p1.costRated, true);
  assert.equal(p1.costPartial, true);
  assert.equal(p2.costTotal, 0);
  assert.equal(p2.costRated, false);
  assert.equal(p2.costUnrated, true);
  assert.equal(p1.costShare, 1);
  const anna = m.byPerson.rows.find((r) => r.id === "anna");
  const ben = m.byPerson.rows.find((r) => r.id === "ben");
  assert.equal(anna.costTotal, 8400);
  assert.equal(anna.costOffer, 0.5);
  assert.equal(ben.costTotal, 0);
  assert.equal(ben.costRated, false);
  assert.equal(ben.costOffer, null);
  const total = m.byPerson.total;
  assert.equal(total.costTotal, 8400);
  assert.equal(total.costPartial, true);
  assert.equal(total.costShare, 1);
  assert.equal(total.costOffer, 0.5);
  // By tag Projects splits the Project's rated Cost by the Project's weights.
  const api = m.byTagSplit.blocks.find((b) => b.key === "api");
  const a = api.rows.find((r) => r.tag === "api:A");
  const b = api.rows.find((r) => r.tag === "api:B");
  assert.equal(a.costTotal, 5040);
  assert.equal(b.costTotal, 3360);
  assert.equal(a.costPartial, true);
  assert.equal(api.total.costTotal, 8400);
  assert.equal(api.total.costShare, 1);
  // By tag People splits by the absolute weights; a key needs no residual here.
  const team = m.byTagPeopleSplit.blocks.find((bl) => bl.key === "team");
  assert.equal(team.rows.find((r) => r.tag === "team:a").costTotal, 8400);
  assert.equal(team.rows.find((r) => r.tag === "team:b").costRated, false);
  const skill = m.byTagPeopleSplit.blocks.find((bl) => bl.key === "skill");
  assert.equal(skill.rows.find((r) => r.tag === "skill:x").costTotal, 4200);
  assert.equal(skill.rows.find((r) => r.tag === "skill:y").costTotal, 4200);
});

test("a weighted People key's Unattributed row carries its Cost share", () => {
  const plan = {
    range: { start: "2027-01-01", end: "2027-01-31" },
    currency: "USD",
    people: [{ id: "a", name: "A", availability: 100, location: "Berlin", dailyRate: 500,
      tags: ["skill:x:40"], note: "" }],
    projects: [{ id: "p", name: "P", colour: 0, tags: [], notes: "" }],
    assignments: [{ id: "as", projectId: "p", personId: "a", start: "2027-01-01", end: "2027-01-31",
      share: 100, tags: [], note: "" }]
  };
  const m = reportContent({ people: plan.people, projects: plan.projects, assignments: plan.assignments },
    plan, { zoom: "month" });
  // 21 days at 500 = 10500; skill:x weight 40/100 takes 4200, residual 6300.
  const block = m.byTagPeopleSplit.blocks.find((bl) => bl.key === "skill");
  assert.equal(block.rows.find((r) => r.tag === "skill:x").costTotal, 4200);
  const residual = block.rows.find((r) => r.unattributed === true);
  assert.ok(residual);
  assert.ok(Math.abs(residual.costTotal - 6300) < 1e-9);
  assert.ok(Math.abs(block.total.costTotal - 10500) < 1e-9);
});

function filterFixture() {
  return {
    range: { start: "2027-01-01", end: "2027-01-31" },
    step: 10,
    currency: "USD",
    people: [
      { id: "anna", name: "Anna", availability: 100, location: "Berlin", dailyRate: 1000,
        tags: ["team:a"], note: "" },
      { id: "ben", name: "Ben", availability: 100, location: "Berlin", dailyRate: 500,
        tags: ["team:b"], note: "" }
    ],
    projects: [
      { id: "p1", name: "P1", colour: 0, tags: ["api:A:60", "api:B:40"], notes: "" },
      { id: "p2", name: "P2", colour: 1, tags: ["api:B"], notes: "" },
      { id: "p3", name: "P3", colour: 2, tags: [], notes: "" }
    ],
    assignments: [
      // Jan 2027 has 21 working days: P1 21 days * 1000 = 21000, P2 10.5
      // days * 500 = 5250, P3 10.5 days * 1000 = 10500, plan total 36750.
      { id: "a1", projectId: "p1", personId: "anna", start: "2027-01-01", end: "2027-01-31",
        share: 100, tags: [], note: "" },
      { id: "a2", projectId: "p2", personId: "ben", start: "2027-01-01", end: "2027-01-31",
        share: 50, tags: [], note: "" },
      { id: "a3", projectId: "p3", personId: "anna", start: "2027-01-01", end: "2027-01-31",
        share: 50, tags: [], note: "" }
    ]
  };
}

function reportOf(plan) {
  return reportContent({ people: plan.people, projects: plan.projects, assignments: plan.assignments },
    plan, { zoom: "month" });
}

test("filtered Cost totals cover matching rows while Of plan keeps the plan denominator", () => {
  const plan = filterFixture();
  const whole = reportOf(plan);
  assert.equal(whole.cost.total, 36750);
  assert.equal(whole.cost.partial, false);

  // By project: api:B switched off leaves P1 (api:A) alone; untagged P3 drops
  // out with the active filter, while Of plan still divides by 36750.
  plan.tagSplit = { off: ["api:B"] };
  const project = reportOf(plan);
  assert.deepEqual(project.byProject.rows.map((r) => r.id), ["p1"]);
  assert.equal(project.byProject.rows[0].costTotal, 21000);
  assert.ok(Math.abs(project.byProject.rows[0].costShare - 21000 / 36750) < 1e-9);
  assert.equal(project.byProject.total.costTotal, 21000);
  assert.ok(Math.abs(project.byProject.total.costShare - 21000 / 36750) < 1e-9);
  assert.equal(project.cost.total, 36750);

  // By person: team:b switched off leaves Anna out of Ben's share; the
  // filtered total is Anna's 31500 and Of plan keeps 36750 as its denominator.
  plan.tagSplit = { off: ["team:b"] };
  const person = reportOf(plan);
  assert.deepEqual(person.byPerson.rows.map((r) => r.id), ["anna"]);
  assert.equal(person.byPerson.rows[0].costTotal, 31500);
  assert.ok(Math.abs(person.byPerson.rows[0].costShare - 31500 / 36750) < 1e-9);
  assert.equal(person.byPerson.total.costTotal, 31500);
  assert.ok(Math.abs(person.byPerson.total.costShare - 31500 / 36750) < 1e-9);
  assert.equal(person.byPerson.total.costOffer, 31500 / 21000);

  // By tag, Projects level: api:A alone is P1's 60% share of 21000 = 12600,
  // over the same whole-plan denominator.
  plan.tagSplit = { off: ["api:B"] };
  const tags = reportOf(plan);
  const api = tags.byTagSplit.blocks.find((b) => b.key === "api");
  assert.deepEqual(api.rows.map((r) => r.tag), ["api:A"]);
  assert.equal(api.rows[0].costTotal, 12600);
  assert.ok(Math.abs(api.rows[0].costShare - 12600 / 36750) < 1e-9);
  assert.equal(api.total.costTotal, 12600);
  assert.ok(Math.abs(api.total.costShare - 12600 / 36750) < 1e-9);
  assert.equal(tags.byTagSplit.total.costTotal, 36750);

  // By tag, People level: its own off list keeps team:a alone, so Anna's
  // 31500 is the block and total while Of plan divides by 36750.
  plan.tagSplit = { off: [], byTagPeopleOff: ["team:b"] };
  const peopleTags = reportOf(plan);
  const team = peopleTags.byTagPeopleSplit.blocks.find((b) => b.key === "team");
  assert.deepEqual(team.rows.map((r) => r.tag), ["team:a"]);
  assert.equal(team.rows[0].costTotal, 31500);
  assert.equal(team.total.costTotal, 31500);
  assert.ok(Math.abs(team.total.costShare - 31500 / 36750) < 1e-9);
  assert.equal(peopleTags.byTagPeopleSplit.total.costTotal, 36750);
});

test("the API reads and writes Currency and a Person's Daily rate", async () => {
  const dir = tempDir();
  const file = path.join(dir, "api-plan.json");
  fs.writeFileSync(file, JSON.stringify(planWithRates(), null, 2) + "\n");
  const store = createStore(file);
  const server = createServer(store, { configPath: path.join(dir, "config.json") });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  const call = async (method, route, body) => {
    const res = await fetch(base + route, {
      method, headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, body: await res.json() };
  };
  try {
    assert.equal((await call("GET", "/api/plan")).body.currency, "CHF");
    assert.equal((await call("PATCH", "/api/plan", { currency: "EUR" })).status, 200);
    assert.equal((await call("GET", "/api/plan")).body.currency, "EUR");
    assert.equal((await call("PATCH", "/api/plan", { currency: "GBP" })).status, 400);
    const made = await call("POST", "/api/people", { name: "Dora", availability: 100, dailyRate: 700 });
    assert.equal(made.status, 201);
    assert.equal(made.body.dailyRate, 700);
    const cleared = await call("PATCH", "/api/people/" + made.body.id, { dailyRate: null });
    assert.equal(cleared.status, 200);
    assert.equal("dailyRate" in cleared.body, false);
    assert.equal((await call("PATCH", "/api/people/" + made.body.id, { dailyRate: 10000 })).status, 400);
  } finally {
    await new Promise((done) => server.close(done));
  }
});

test("a Person copy and the CLI carry the Daily rate, and the CLI writes Currency", () => {
  const plan = planWithRates();
  const copied = query.copy(plan, { kind: "person", subject: "Anna" });
  assert.equal(copied.create.dailyRate, 800);
  const cleared = query.personEdit(plan, { subject: "Anna", rate: "none" });
  assert.equal(cleared.after.dailyRate, null);
  assert.equal(cleared.change.dailyRate, null);
  assert.equal(query.viewSet(null, "stackValue", "cost").after, "cost");
  assert.equal(query.viewSet(null, "reportProjectMeasure", "cost").after, "cost");
  assert.equal(normalizeView({ stackValue: "cost" }).stackValue, "cost");
  assert.equal(VIEW_DEFAULTS.stackValue, "fte");
  assert.equal(query.planCurrency(plan, { currency: "usd" }).after, "USD");
  const dir = tempDir();
  const file = path.join(dir, "cli-plan.json");
  fs.writeFileSync(file, JSON.stringify(plan, null, 2) + "\n");
  const result = spawnSync(process.execPath, [BIN, "plan", "currency", "USD", "--plan", file, "--json"],
    { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const data = JSON.parse(result.stdout);
  assert.equal(data.before, "CHF");
  assert.equal(data.after, "USD");
});

test("the tool writes a Daily rate, copies it and sets Stack value and Cost measures", async () => {
  const dir = tempDir();
  const file = path.join(dir, "cli-write-plan.json");
  const config = path.join(dir, "cli-write-config.json");
  fs.writeFileSync(file, JSON.stringify(planWithRates(), null, 2) + "\n");
  const store = createStore(file);
  const server = createServer(store, { configPath: config });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const env = { PACT_URL: "http://127.0.0.1:" + server.address().port };
  try {
    // A bad rate is refused before any write; the valid add, edit and copy
    // preview first and land with --apply.
    const bad = await runCli(["person", "add", "Rita", "--daily-rate", "0", "--plan", file], env);
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr, /whole number from 1 to 9999/);
    const preview = await runCli(["person", "add", "Rita", "--daily-rate", "850", "--plan", file], env);
    assert.equal(preview.status, 0, preview.stderr);
    assert.match(preview.stdout, /Daily rate: 850/);
    assert.match(preview.stdout, /Nothing written/);
    assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).people.some((p) => p.name === "Rita"), false);
    const added = await runCli(["person", "add", "Rita", "--daily-rate", "850", "--plan", file, "--apply"], env);
    assert.equal(added.status, 0, added.stderr);
    assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).people.find((p) => p.name === "Rita").dailyRate, 850);
    const edited = await runCli(["person", "edit", "Rita", "--rate", "900", "--plan", file, "--apply"], env);
    assert.equal(edited.status, 0, edited.stderr);
    assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).people.find((p) => p.name === "Rita").dailyRate, 900);
    const copied = await runCli(["person", "copy", "Anna", "--plan", file, "--apply"], env);
    assert.equal(copied.status, 0, copied.stderr);
    assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).people.find((p) => p.name === "Anna (copy)").dailyRate, 800);
    const cleared = await runCli(["person", "edit", "Rita", "--rate", "none", "--plan", file, "--apply"], env);
    assert.equal(cleared.status, 0, cleared.stderr);
    assert.equal("dailyRate" in JSON.parse(fs.readFileSync(file, "utf8")).people.find((p) => p.name === "Rita"), false);

    // Currency and the three Cost measures are written through the app.
    const currency = await runCli(["plan", "currency", "EUR", "--plan", file, "--apply"], env);
    assert.equal(currency.status, 0, currency.stderr);
    assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).currency, "EUR");
    for (const [key, value] of [["stackValue", "cost"], ["reportProjectMeasure", "cost"],
      ["reportPersonMeasure", "cost"], ["reportTagMeasure", "cost"]]) {
      const set = await runCli(["view", "set", key, value, "--apply"], env);
      assert.equal(set.status, 0, set.stderr);
    }
    const stored = JSON.parse(fs.readFileSync(config, "utf8"));
    assert.equal(stored.view.stackValue, "cost");
    assert.equal(stored.view.reportProjectMeasure, "cost");
    assert.equal(stored.view.reportPersonMeasure, "cost");
    assert.equal(stored.view.reportTagMeasure, "cost");
  } finally {
    await new Promise((done) => server.close(done));
  }
});

test("a plot exported under Cost carries Cost wording, axes and Currency ticks", () => {
  const plan = planWithRates();
  const m = reportContent({ people: plan.people, projects: plan.projects, assignments: plan.assignments },
    plan, { zoom: "month" });
  const wording = plotExportWording({
    report: "by-tag", level: "projects", measure: "cost", key: "api",
    zoom: "month", range: plan.range, currency: "CHF"
  });
  assert.equal(wording.title, "Project cost by API tags (CHF)");
  assert.equal(wording.yLabel, "Cost");
  assert.equal(plotMeasureAxisLabel("cost"), "Cost");
  assert.equal(plotExportWording({
    report: "by-project", measure: "cost", zoom: "month", range: plan.range, currency: "CHF"
  }).title, "Cost by project (CHF)");
  const block = m.byTagSplit.blocks.find((b) => b.key === "api");
  const out = buildPlotExportSvg({
    kind: "stacked", wording, measure: "cost", currency: "CHF",
    buckets: m.buckets, block, palette: "paired", milestones: { on: false, marks: [] }
  });
  assert.ok(out.svg.includes(">Cost<"));
  assert.ok(out.svg.includes(">Project cost by API tags (CHF)<"), "the Cost title does not carry the currency");
  assert.ok(out.svg.includes(">10\u2019000<"), "Cost ticks are not grouped whole numbers");
  assert.equal(out.svg.includes(">CHF "), false, "the y ticks still repeat the currency code");
});
