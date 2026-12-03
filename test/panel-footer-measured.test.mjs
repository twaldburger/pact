/*
 * The footers, measured in a browser: one row, one baseline, one press tall.
 *
 * The complaint this answers is visual - `Copy`, `Unlink`, `Archive` and
 * `Delete` on one line with `Save` dropped underneath them - so the assertion
 * is geometry read back from the running app, not a rule read from the
 * stylesheet: at a normal viewport every press in a dialog's footer shares one
 * `offsetTop`, the footer's content is one press tall, and the last press ends
 * at the footer's right edge. Both normal viewports are checked because a
 * footer that fits at one width and not at another is not fixed.
 *
 * This is one of two tests that need a browser. It launches the Chrome or
 * Chromium already on `PATH` against a scratch profile that it removes
 * afterwards, and it skips - saying which piece is missing, never passing on
 * nothing - when the machine has no Chrome or Chromium, or a Node without a
 * WebSocket client. The launch, the page and the waiting for it to draw live in
 * `test-support/browser.mjs`, so the Tags Catalog's measured width uses the
 * same browser rather than a second copy of it.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createStore } from "../lib/plan.mjs";
import { createServer } from "../server.mjs";
import { scratch } from "../test-support/scratch.mjs";
import { SKIP, launch, openApp, until } from "../test-support/browser.mjs";

const tempDir = scratch("panel-footer-browser");

// The presses a footer carries, in the order it draws them.
const PROJECT_FOOTER = ["Copy", "Unlink", "Archive", "Delete", "Save"];
const ASSIGNMENT_FOOTER = PROJECT_FOOTER;
const PERSON_FOOTER = ["Copy", "Archive", "Delete", "Save"];
const ARCHIVED_FOOTER = ["Unlink", "Restore", "Delete", "Save"];

/* --- the app, with a link on a Project and on an Assignment -------------- */

const LINK_VALUES = {
  title: "Work on the plan",
  project: "Plan",
  start: null,
  end: null,
  iterationPath: null
};

function projectLink(id) {
  return {
    workItemId: id,
    rev: 1,
    datesAssumed: false,
    workItemType: "User Story",
    values: Object.assign({}, LINK_VALUES)
  };
}

function assignmentLink(id, email) {
  return {
    workItemId: id,
    rev: 1,
    datesAssumed: true,
    workItemType: "Task",
    values: Object.assign({}, LINK_VALUES, { personEmail: email })
  };
}

async function api(base, method, urlPath, body) {
  const options = { method: method, headers: {} };
  if (body !== undefined) {
    options.headers["content-type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const res = await fetch(base + urlPath, options);
  const payload = await res.json().catch(() => null);
  assert.ok(res.status < 400, method + " " + urlPath + " answered " + res.status + ": " + JSON.stringify(payload));
  return payload;
}

const servers = [];
after(() => Promise.all(servers.map((s) => new Promise((done) => s.close(done)))));

// A plan carrying everything the four footer shapes need: a linked Project, a
// linked Assignment, and a second linked Assignment taken off the plan so an
// archived record's own foot can be measured.
async function startApp() {
  const store = createStore(path.join(tempDir(), "pact.json"));
  const server = createServer(store);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  const base = "http://127.0.0.1:" + server.address().port;

  const plan = await api(base, "GET", "/api/plan");
  const project = plan.projects[0];
  const assignment = plan.assignments[0];
  const person = plan.people.find((p) => p.id === assignment.personId);
  // A link holds the work item's owner email, so the record it sits on needs one.
  if (!person.email) await api(base, "PATCH", "/api/people/" + encodeURIComponent(person.id), { email: person.id + "@example.com" });
  const email = person.email || person.id + "@example.com";
  await api(base, "PATCH", "/api/projects/" + encodeURIComponent(project.id), { link: projectLink(101) });
  await api(base, "PATCH", "/api/assignments/" + encodeURIComponent(assignment.id), { link: assignmentLink(102, email) });

  // The archived foot is the same rule with different labels, so it is measured
  // too: an Assignment inside the plan's period, linked, then archived.
  const archived = await api(base, "POST", "/api/assignments", {
    projectId: assignment.projectId,
    personId: assignment.personId,
    start: assignment.start,
    end: assignment.end,
    share: 20
  });
  await api(base, "PATCH", "/api/assignments/" + encodeURIComponent(archived.id),
    { link: assignmentLink(103, email) });
  await api(base, "DELETE", "/api/assignments/" + encodeURIComponent(archived.id));

  return {
    base: base,
    projectId: project.id,
    projectName: project.name,
    assignmentId: assignment.id,
    archivedId: archived.id
  };
}

/* --- the browser --------------------------------------------------------- */

const browsers = [];
after(() => Promise.all(browsers.map((kill) => kill())));

const MEASURE = `(function () {
  var foot = document.querySelector('.panel .panel__foot');
  if (!foot) return null;
  var presses = [].slice.call(foot.querySelectorAll('button'));
  var box = function (el) { var r = el.getBoundingClientRect(); return { left: r.left, right: r.right, height: r.height }; };
  var style = getComputedStyle(foot);
  return {
    labels: presses.map(function (b) { return b.textContent; }),
    tops: presses.map(function (b) { return b.offsetTop; }),
    heights: presses.map(function (b) { return b.offsetHeight; }),
    content: +(foot.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)).toFixed(2),
    footRight: box(foot).right,
    lastRight: presses.length ? box(presses[presses.length - 1]).right : null
  };
})()`;

function assertOneRow(measured, labels, where) {
  assert.ok(measured, where + ": no footer opened");
  assert.deepEqual(measured.labels, labels, where + ": the footer's presses are not the ones expected");
  assert.equal(new Set(measured.tops).size, 1,
    where + ": the presses fall on " + new Set(measured.tops).size + " lines, at tops " + measured.tops.join(", "));
  // One press tall: the footer's content is the tallest press and nothing more,
  // which a wrapped line would double.
  assert.ok(Math.abs(measured.content - (measured.heights[0] || 0)) <= 1,
    where + ": the footer's content is " + measured.content + "px tall, not the " + measured.heights[0] + "px of one press");
  // The primary action keeps the right edge, whichever line it lands on.
  assert.ok(Math.abs(measured.lastRight - measured.footRight) <= 1,
    where + ": the last press ends at " + measured.lastRight + ", not the footer's right edge at " + measured.footRight);
}

/* --- the shapes, at both normal viewports -------------------------------- */

test("every press in a dialog's footer shares one line at a normal viewport", { skip: SKIP }, async (t) => {
  const app = await startApp();
  const browser = await launch(path.join(tempDir(), "profile"));
  browsers.push(browser.kill);

  // Each shape is opened the way a person opens it: a rail item, a block, a row
  // header - and the archived block from the Options menu that draws it.
  const cases = [
    { name: "a Project's footer", labels: PROJECT_FOOTER,
      open: "document.querySelector('.stack__item[data-project=\"" + app.projectId + "\"]').click()" },
    { name: "an Assignment's footer", labels: ASSIGNMENT_FOOTER,
      open: "document.querySelector('.blk[data-assignment=\"" + app.assignmentId + "\"]').click()" },
    { name: "a Person's footer", labels: PERSON_FOOTER,
      open: "document.querySelector('.rowhead').click()" },
    { name: "an archived Assignment's footer", labels: ARCHIVED_FOOTER,
      open: [
        "document.getElementById('options-btn').click()",
        "document.getElementById('option-archived').click()"
      ],
      waitFor: "!!document.querySelector('.blk.is-archived[data-assignment=\"" + app.archivedId + "\"]')",
      then: "document.querySelector('.blk.is-archived[data-assignment=\"" + app.archivedId + "\"]').click()" }
  ];

  try {
    for (const [width, height] of [[1280, 800], [1024, 768]]) {
      await openApp(browser, app.base, width, height, ".blk");
      for (const one of cases) {
        await t.test(one.name + " at " + width + "x" + height, async () => {
          if (Array.isArray(one.open)) for (const step of one.open) await browser.evaluate(step);
          else await browser.evaluate(one.open);
          if (one.waitFor) {
            await until(browser, one.waitFor, "the archived block was never drawn");
            await browser.evaluate(one.then);
          }
          await until(browser, "!!document.querySelector('.panel .panel__foot')", "no footer opened");
          assertOneRow(await browser.evaluate(MEASURE), one.labels, one.name + " at " + width + "x" + height);
          await browser.evaluate("(function () { var c = document.querySelector('.panel__close'); if (c) c.click(); return true; })()");
        });
      }
    }
  } finally {
    await browser.kill();
  }
});
