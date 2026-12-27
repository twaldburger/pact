#!/usr/bin/env node
/*
 * PACT's tool: answer a question about a plan from a checkout, with no server
 * and no browser, and change a plan through the running app.
 *
 * This file is the front end only: it parses argv, resolves the plan file,
 * hands the plan and the period to `lib/query.mjs`, and renders the one object
 * that comes back as text (the default) or as JSON. It does no plan arithmetic
 * and no plan traversal of its own; every figure is the query module's, which
 * is the report's own. Reads never touch the network - except `view`, which
 * reads the app's Saved settings and the plan it is showing, because neither
 * exists anywhere else. The twenty-one writes -
 * `person add --apply`, `project add --apply`, `person copy --apply`,
 * `project copy --apply`, `person edit --apply`,
 * `project edit --apply`, `assignment move --apply`, `assignment add --apply`,
 * `assignment copy --apply`,
 * archive and restore for each of the three collections,
 * `holiday add --apply` and `holiday remove --apply`, and
 * `milestone add --apply` and `milestone edit --apply`, and `ado import --apply`
 * and `ado sync --apply` - send the query
 * module's body, patch or archive to the app's own
 * POST /api/people, POST /api/projects, PATCH /api/people/<id>,
 * PATCH /api/projects/<id>, PATCH /api/assignments/<id>,
 * POST /api/assignments, DELETE /api/<collection>/<id> (the archive, as it has
 * always been), PATCH /api/<collection>/<id> with `archived: false` (the
 * restore), PATCH /api/plan with the whole rebuilt holiday list (the app's
 * one holiday write) and POST /api/milestones and PATCH /api/milestones/<id>
 * (the app's two Milestone writes) - the routes and bodies the interface
 * itself uses - so the validation, the atomic write and the changed-underneath
 * guard are the app's, and the change is one step back with its Undo control.
 * A copy is a creation on its own collection's POST, so it is one Undo step too.
 * An edit sends only the fields its diff named, so a field nobody asked about is
 * never written back from a stale read.
 * Nothing here deletes a record: the tool has no route to the app's
 * destruction, no such command, and no flag that reaches one. `holiday remove`
 * takes a holiday date out of one plan setting, which is not a record and is
 * restorable by adding the date back, and a Milestone is created and edited but
 * never removed, because it has no archived state; see Deleting in the help.
 *
 * One command is neither a plan read nor a plan write: `view` reads how the app
 * is displaying the plan, and `view set` changes one Saved setting, both
 * through the running app's own GET and POST /api/view. It writes the display
 * store only - never the plan, never the plan's period, Step, cadence or tag
 * selections - so it is not one of the twenty-one above and it reaches nothing
 * that deletes.
 *
 * The three `ado` commands are the other exception to "reads never touch the
 * network": they work a Connection through the app's own POST /api/ado/import
 * and POST /api/ado/sync, so the access token, the Mapping, the level rules,
 * the diff and every refusal stay the server's and are never a second copy here. The
 * import route's `preview` is what makes `ado workitem` a read: the same import,
 * every rule run, nothing written.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";
import { validatePlan } from "../lib/plan.mjs";
import { normalizeHolidays } from "../public/lib/holidays.mjs";
import * as query from "../lib/query.mjs";
import {
  importLine,
  importPreviewLine,
  projectImportLine,
  projectImportPreviewLine,
  readWorkItemId,
  syncConflictQuestion,
  syncFieldLabel,
  syncValueText
} from "../public/lib/ado.mjs";
import { reportViewLabel } from "../public/lib/report-views.mjs";
import { directionLabel, findSortKey } from "../public/lib/sort.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);

// The options that narrow a list: `people` takes every one of them, `projects`
// the two a Project is known by, and a read of one subject none, because it is
// already one. An option a command does not take is refused, never ignored.
const ALL_NARROWS = ["location", "tags", "over", "under", "top"];
const PROJECT_NARROWS = ["tags", "top"];

// Each read carries the one line the command table prints beside it, because a
// table written anywhere else would describe commands this file no longer has.
// `usage` is the row's own spelling of the command; it is derived from the key
// and the spec otherwise, and stated only where a subject is not a name.
const COMMANDS = {
  plan: {
    period: true,
    subject: false,
    narrows: [],
    about: "the plan period, Step, counts and totals",
    run: function (plan, period) { return query.planSummary(plan, period); }
  },
  people: {
    period: true,
    subject: false,
    narrows: ALL_NARROWS,
    about: "each Person: Capacity, Allocated, Remaining, of offer",
    run: function (plan, period, narrow) { return query.people(plan, period, narrow); }
  },
  person: {
    period: true,
    subject: true,
    narrows: [],
    about: "one Person, and the Assignments meeting the period",
    run: function (plan, period, name) { return query.person(plan, period, name); }
  },
  projects: {
    period: true,
    subject: false,
    narrows: PROJECT_NARROWS,
    about: "each Project: Allocated, of plan, of capacity",
    run: function (plan, period, narrow) { return query.projects(plan, period, narrow); }
  },
  project: {
    period: true,
    subject: true,
    narrows: [],
    about: "one Project, and the Assignments meeting the period",
    run: function (plan, period, name) { return query.project(plan, period, name); }
  },
  tags: {
    period: true,
    subject: false,
    narrows: [],
    about: "each tag with its FTE-days",
    run: function (plan, period) { return query.tags(plan, period); }
  },
  tag: {
    period: true,
    subject: true,
    usage: "tag <tag>",
    narrows: [],
    about: "one tag by name, or every tag under a tag key",
    run: function (plan, period, key) { return query.tag(plan, period, key); }
  },
  capacity: {
    period: true,
    subject: false,
    narrows: [],
    about: "Capacity offered against Allocated, per time bucket",
    run: function (plan, period) { return query.capacity(plan, period); }
  },
  holidays: {
    period: false,
    subject: false,
    narrows: [],
    about: "the holidays as stored, by Location",
    run: function (plan) { return query.holidays(plan); }
  },
  milestones: {
    period: false,
    subject: false,
    narrows: [],
    about: "the Milestones as stored",
    run: function (plan) { return query.milestones(plan); }
  }
};

/*
 * The commands that are not reads - the ones that change a plan through the
 * running app, and the two about how the app draws it. They are a list here
 * because the dispatch for each is its own branch: `person add` and
 * `person archive` are two rows over one command word, so the command table
 * has to name them one by one. `needs` is the column the page's prose rests on:
 * a read works from the plan file with no app running, a write goes through the
 * app, and `view` reads the app and writes nothing.
 */
const WRITE_ROWS = [
  ["person add <name>", "create one Person"],
  ["project add <name>", "create one Project"],
  ["person copy <name>", "copy one Person, with no Assignments"],
  ["project copy <name>", "copy one Project, with no Assignments"],
  ["person edit <name>", "change one Person's fields"],
  ["project edit <name>", "change one Project's fields"],
  ["assignment add <project>", "create one Assignment"],
  ["assignment move <project>", "reschedule or resize one Assignment"],
  ["assignment copy <project>", "duplicate one Assignment"],
  ["person archive <name>", "archive one Person"],
  ["person restore <name>", "restore an archived Person"],
  ["project archive <name>", "archive one Project"],
  ["project restore <name>", "restore an archived Project"],
  ["assignment archive <project>", "archive one Assignment"],
  ["assignment restore <project>", "restore an archived Assignment"],
  ["holiday add <location> <date>", "add one holiday date for one Location"],
  ["holiday remove <location> <date>", "remove one holiday date for one Location"],
  ["plan currency <code>", "set the plan's Currency"],
  ["milestone add <name>", "create one Milestone"],
  ["milestone edit <name>", "move or change one Milestone"]
];

const VIEW_ROWS = [
  ["view", "how the app is displaying the plan, and where it serves", "the app, reading only"],
  ["view set <key> <value>", "change one Saved setting", "the app"]
];

/*
 * The three commands that work Azure DevOps through the app. They are their own
 * group in the table because they need what no other row needs - a connection,
 * and a work item's id - and because the two that write do not write a record's
 * fields: they place work an item describes, and compare what is already placed.
 */
const ADO_ROWS = [
  ["ado workitem <id>", "what ADO holds, and what an import would do", "the app and ADO, reading only"],
  ["ado import <id>...", "import work items, one at a time", "the app and ADO"],
  ["ado sync", "compare every linked work item, and apply what agrees", "the app and ADO"]
];

const TABLE_BEGIN = "<!-- command-table:begin (generated by node bin/pact.mjs --help table; " +
  "edit the tool, not this block) -->";
const TABLE_END = "<!-- command-table:end -->";

/*
 * The command table, as `--help table` prints it and as docs/agent-tooling.md
 * carries it between the two markers above. One row per command, in one stated
 * order: the reads that answer a question first (the order COMMANDS declares
 * them in), then the writes that change a plan, then the two about the view.
 * Nothing here is read from the disk, the clock or a path, so two runs print the
 * same bytes and the page can be compared with the output.
 */
function commandTable() {
  const rows = Object.keys(COMMANDS).map(function (key) {
    const spec = COMMANDS[key];
    const usage = spec.usage || (spec.subject ? key + " <name>" : key);
    return [usage, spec.about, "the plan file"];
  }).concat(WRITE_ROWS.map(function (row) {
    return [row[0], row[1], "the app"];
  })).concat(ADO_ROWS).concat(VIEW_ROWS);
  const header = ["Command", "What it does", "Needs"];
  const width = header.map(function (name, column) {
    return Math.max.apply(null, [name.length].concat(rows.map(function (row) {
      return row[column].length;
    })));
  });
  const line = function (cells) {
    return "| " + cells.map(function (cell, column) {
      return cell.padEnd(width[column]);
    }).join(" | ") + " |";
  };
  return [TABLE_BEGIN, line(header), "| " + width.map(function (size) {
    return "-".repeat(size);
  }).join(" | ") + " |"].concat(rows.map(function (row) {
    return line(["`" + row[0] + "`", row[1], row[2]]);
  })).concat([TABLE_END]).join("\n") + "\n";
}

const HELP = `PACT tool

Answer a question about a plan from a checkout, with no server and no browser.
Twenty-two commands change a plan: person add, project add, assignment add and
assignment move create and change work, person copy, project copy and
assignment copy create a second record from one that already exists, person edit
and project edit change a record that already exists, person, project and
assignment each take archive and restore, holiday add and holiday remove each
write one holiday date for one Location, plan currency sets the plan's Currency,
milestone add and milestone edit
create a Milestone and change one, and ado import and ado sync place the work a
work item describes and compare what is already placed. All of them write
through the running app, so the change is one step back with its Undo control.
The figures are computed
by the report's own modules over the period you ask for, so they are the report
page's numbers, and the two list reads can be narrowed to the rows a question is
about: see Narrowing a list below. Two more commands are about neither the plan
nor its figures but how the app draws it - view reads the Saved settings, and
view set changes one - and they are not plan writes: see The view, and how it
looks below. Three commands work Azure DevOps through the app, and the first of
them writes nothing: see Importing and syncing from Azure DevOps below. The tool
never deletes anything; see Deleting below.

Usage
  node bin/pact.mjs --help
  node bin/pact.mjs --help table   the commands as one Markdown table
  node bin/pact.mjs <command> [name] [options]

Commands
  plan                 [--period]  the plan period, Step, Currency, counts and totals
      node bin/pact.mjs plan --period 2026-11
  people               [--period]  each Person: Capacity, Allocated, Remaining, of offer
      node bin/pact.mjs people --period 2026-11
      node bin/pact.mjs people --location Berlin --over --period 2026-11
  person <name>        [--period]  one Person, and the Assignments meeting the period
      node bin/pact.mjs person "Anna Meier" --period 2026-11
  projects             [--period]  each Project: Allocated, of plan, of capacity
      node bin/pact.mjs projects --period 2026-11
      node bin/pact.mjs projects --tag api --top 3 --period 2026-11
  project <name>       [--period]  one Project, and the Assignments meeting the period
      node bin/pact.mjs project Atlas --period 2026-11
  tags                 [--period]  each tag with its FTE-days
      node bin/pact.mjs tags --period 2026-11
  tag <tag|key>        [--period]  one tag by name, or every tag under a tag key
      node bin/pact.mjs tag api --period 2026-11
  capacity             [--period]  Capacity offered against Allocated, per time bucket
      node bin/pact.mjs capacity --period 2026-11
  holidays                         the holidays as stored, by Location
      node bin/pact.mjs holidays
  milestones                       the Milestones as stored
      node bin/pact.mjs milestones
  view                             how the app is displaying the plan, and where it serves
      node bin/pact.mjs view
  view set <key> <value>           change one Saved setting, through the app
      node bin/pact.mjs view set zoom week
      node bin/pact.mjs view set zoom week --apply
      node bin/pact.mjs view set reportView Utilisation
  ado workitem <id>                what ADO holds for one work item, and what an import would do
      node bin/pact.mjs ado workitem 1234
  ado import <id>...               import work items, one at a time, through the app
      node bin/pact.mjs ado import 1234 1250 1301
      node bin/pact.mjs ado import 1234 1250 --apply
      node bin/pact.mjs ado import 1301 --anyway --apply
  ado sync                         compare every linked work item, and apply what agrees
      node bin/pact.mjs ado sync
      node bin/pact.mjs ado sync --apply
  person add <name>                create one Person, through the app
      node bin/pact.mjs person add "Clara Nowak" --location Berlin \\
          --availability 80 --daily-rate 850 --tag "skill:frontend" --tag "team:atlas"
  project add <name>               create one Project, through the app
      node bin/pact.mjs project add Northwind --tag "api:Northwind"
  person edit <name>               change one Person's fields, through the app
      node bin/pact.mjs person edit "Anna Meier" --availability 80
      node bin/pact.mjs person edit "Anna Meier" --tag team:atlas --note "leads design"
  project edit <name>              change one Project's fields, through the app
      node bin/pact.mjs project edit Atlas --absence on
      node bin/pact.mjs project edit Atlas --untag "api:Solar" --colour 3
  person copy <name>               copy one Person, with no Assignments, through the app
      node bin/pact.mjs person copy "Anna Meier"
  project copy <name>              copy one Project, with no Assignments, through the app
      node bin/pact.mjs project copy Atlas
  assignment add <project>         create one Assignment, through the app
      node bin/pact.mjs assignment add Atlas --person "Anna Meier" \\
          --from 2026-11-23 --to 2026-12-04 --share 60
  assignment move <project>        reschedule or resize one Assignment, through the app
      node bin/pact.mjs assignment move Atlas --person "Anna Meier" \\
          --from 2026-11-02 --to 2026-11-20
  assignment copy <project>        duplicate one Assignment, through the app
      node bin/pact.mjs assignment copy Atlas --person "Anna Meier"
  person archive <name>            archive one Person, through the app
      node bin/pact.mjs person archive "Anna Meier"
  person restore <name>            restore an archived Person, through the app
      node bin/pact.mjs person restore "Anna Meier"
  project archive <name>           archive one Project, through the app
      node bin/pact.mjs project archive Atlas
  project restore <name>           restore an archived Project, through the app
      node bin/pact.mjs project restore Atlas
  assignment archive <project>     archive one Assignment, through the app
      node bin/pact.mjs assignment archive Atlas --person "Anna Meier"
  assignment restore <project>     restore an archived Assignment, through the app
      node bin/pact.mjs assignment restore Atlas --person "Anna Meier"
  holiday add <location> <date>    add one holiday date for one Location, through the app
      node bin/pact.mjs holiday add Berlin 2026-12-24
  holiday remove <location> <date> remove one holiday date for one Location, through the app
      node bin/pact.mjs holiday remove Berlin 2026-12-24
  plan currency <code>             set the plan's Currency, USD, CHF or EUR, through the app
      node bin/pact.mjs plan currency CHF --apply
  milestone add <name>             create one Milestone, through the app
      node bin/pact.mjs milestone add "API launch" --date 2026-12-04 \\
          --project Atlas --tag "delivery:phase-2"
  milestone edit <name>            move or change one Milestone, through the app
      node bin/pact.mjs milestone edit "API launch" --date 2026-12-11

Options
  --period <period>    the stretch to count; without it, the plan's own period
                       month:   2026-11
                       sprint:  "Sprint 24", or sprint 24 for its ordinal
                       range:   2026-11-01..2026-11-30
  --plan <path>        the plan file; a relative path is from this directory,
                       and a leading ~ is expanded
  --json               the same data as JSON; see JSON below
  -h, --help           this text; --help works before or after a command
  --period=<period> and --plan=<path> also work.

people takes these as well
  --location <location>  a Person's own Location, matched case-insensitively
  --over                 Allocated above Capacity
  --under                Allocated below Capacity, so a Person at exactly their
                       Capacity is in neither; --over and --under together are
                       refused

people and projects take these as well
  --tag <tag>          a tag of the subject's own vocabulary, repeated to
                       require every one of them: --tag team:atlas --tag lead.
                       A term that names one of its tags matches that tag, and
                       a term that names a tag key matches every tag under that
                       key, case-insensitively - exactly as tag <key> resolves
                       one
  --top <n>            the n largest by the FTE-days column, highest first

  No other read takes any of these five, and one it is given is refused rather
  than ignored: person <name> and project <name> are already one subject, so
  there is nothing there to narrow.

assignment add and assignment move take these as well
  --person <name>      the Person the Assignment is on; required
  --from <date>        add: the start date, as 2026-11-23; required
                       move: the new start date, as 2026-11-02
  --to <date>          add: the end date, as 2026-12-04; required
                       move: the new end date, as 2026-11-20
  --share <percent>    the Allocation, a whole number from 1 to 100
                       add: 100 when left out
                       move: the new Allocation, kept when left out
  --apply              write it; without this, and with --dry-run, nothing is written
  --dry-run            the preview, and nothing written: the same as the default

person add and project add take these as well
  --tag <tag>          a tag, repeated once per tag: --tag a --tag b. Tags are the
                       record's own vocabulary, so a Person's tags and a
                       Project's are separate lists, and a typed tag such as
                       skill:frontend is stored exactly as typed
  --note <text>        free text; it lands in the Person's note, or the
                       Project's notes
  --apply              write it; without this, and with --dry-run, nothing is written
  --dry-run            the preview, and nothing written: the same as the default

person copy, project copy and assignment copy take these as well
  --apply              write it; without this, and with --dry-run, nothing is written
  --dry-run            the preview, and nothing written: the same as the default
  --person <name>      assignment copy only: the Person the Assignment is on;
                       required, as it is for assignment move and archive
                       A copy takes nothing else: it carries the record's own
                       fields. A Person's or a Project's copy takes the copy
                       rule's name, not one of yours to set; an Assignment's
                       copy keeps the Assignment's own name, since a copy is
                       the same work in one more band. There is no --period
                       either, because a copy counts no figure.

person add takes these as well
  --location <name>    the Person's Location; its holidays are the ones taken out
                       of the Capacity the preview states
  --daily-rate <n>     the Person's Daily rate in the plan's Currency, a whole
                       number from 1 to 9999 per day; --rate is the same option.
                       Left out, the Person has no rate and carries no Cost
  --availability <pct> the Availability, a whole percentage; 100 when left out.
                       The app validates the range and its refusal is printed as
                       the app wrote it

project add takes these as well
  --colour <slot>      the Project's colour slot, 0 to 9; without it the app takes
                       the least-used slot among every Project on the plan,
                       archived ones included, and the preview names the one it
                       expects to be taken

person edit and project edit take these as well
  --name <name>        the record's new name. Reads find a Person or a Project by
                       name, so a name another live record already answers to is
                       refused, naming that record; renaming a record to its own
                       name is not a rename, and changes nothing
  --tag <tag>          add one tag, repeated once per tag. Tags are added and
                       removed, never replaced: --tag names one more tag, and a
                       tag the record already carries is a refusal. The preview
                       prints the resulting tag list in full, so a lost tag is
                       visible before the write
  --untag <tag>        remove one tag, repeated once per tag; a tag the record
                       does not carry is a refusal rather than a silent no-op
  --note <text>        free text; it lands in the Person's note, or the
                       Project's notes
  --period <period>    the stretch the figure is counted over; without it, the
                       plan's own period
  --apply              write it; without this, and with --dry-run, nothing is written
  --dry-run            the preview, and nothing written: the same as the default

person edit takes these as well
  --location <name>    the Person's new Location; its holidays are the ones taken
                       out of the Capacity the preview states, before and after
  --daily-rate <n>     the Person's new Daily rate, a whole number from 1 to
                       9999; --rate is the same option, and --rate none clears
                       the rate so the Person carries no Cost
  --availability <pct> the new Availability, a whole percentage. The preview
                       states the FTE-days it offers before and after, after the
                       Location's holidays; the app validates the range and its
                       refusal is printed as the app wrote it

project edit takes these as well
  --colour <slot>      the new colour slot, 0 to 9; an unknown slot is refused
  --absence on|off     whether the Project is an Absence Project. On, its
                       Assignments take their time out of Capacity; off, they add
                       that work to Allocated. Either way the preview states the
                       FTE-days that move and the plan's Capacity and Allocated
                       before and after

person archive, person restore, project archive, project restore,
assignment archive and assignment restore take these as well
  --person <name>      the two assignment ones: the Person the Assignment is on;
                       required, as it is for assignment move
  --apply              write it; without this, and with --dry-run, nothing is written
  --dry-run            the preview, and nothing written: the same as the default

holiday add takes this as well
  --kind full|half     a whole or a half day off; full when left out, as the
                       app's own default is

holiday add and holiday remove take these as well
  --apply              write it; without this, and with --dry-run, nothing is written
  --dry-run            the preview, and nothing written: the same as the default

milestone add takes these as well
  --date <date>        the Milestone's one date, as 2026-12-04; required
  --colour <slot>      the colour slot, 0 to 9; without it the app takes the
                       least-used slot among the Milestones, and the preview
                       names the one it expects to be taken
  --tag <tag>          a tag, repeated once per tag. A Milestone's tags are their
                       own vocabulary, separate from a Person's or a Project's
  --project <project>  a Project the Milestone relates to, repeated once per
                       Project, by the name the reads resolve
  --note <text>        free text; it lands in the Milestone's notes
  --apply              write it; without this, and with --dry-run, nothing is written
  --dry-run            the preview, and nothing written: the same as the default

milestone edit takes these as well
  --date <date>        the new date; the weekday of it is stated
  --colour <slot>      the new colour slot, 0 to 9
  --tag <tag>          the Milestone's new tags, replacing the ones it holds;
                       repeated once per tag
  --project <project>  the Projects it now relates to, replacing those it named;
                       repeated once per Project
  --note <text>        the new notes
  --apply              write it; without this, and with --dry-run, nothing is written
  --dry-run            the preview, and nothing written: the same as the default
                       A field left out keeps what the Milestone holds.

ado import takes these as well
  --apply              write the imports; without this, and with --dry-run, every
                       item is previewed and nothing is written
  --dry-run            the preview, and nothing written: the same as the default
  --anyway             accept the warning an item raises when a work item above or
                       below it is already on the plan as an Assignment: the same
                       work would be planned twice, and the report adds both
                       records' figures together
  --use-existing       answer a project-level item's title clash by storing its
                       link on the Project that already carries that name;
                       nothing is created
  --as-copy            answer the same clash the other way: import the item beside
                       that Project, under the app's own copy name, "X (copy)"
  --another            accept the offer an item raises when live records already
                       carry its link: import another Assignment on the same work
                       item, on the live Project the item resolves to, without
                       touching the existing shared baseline
  --person <name>      choose the Person an Assignment-level import lands on,
                       by name or id from the plan's live People; the server
                       checks they are live and exist. Without it ADO's assignee
                       is matched by email, and an item whose owner matches no
                       live Person (or is unassigned or a group) waits on this
                       choice rather than creating a Person
                       A flag answers the offer it names and no other, and answers
                       it for that item alone: a flag that does not answer the
                       offer that came back is an error, and an offer with no flag
                       is printed and writes nothing.

ado sync takes this as well
  --apply              apply what the comparison agreed; without this, and with
                       --dry-run, the diff is printed and nothing is written
                       anywhere. A title both sides moved is left untouched in
                       either case and printed with both values, because nothing
                       here chooses a side.

ado workitem takes no write flag: it reads ADO and the plan and writes nothing,
so it has no offer for a flag to answer. It takes --person <name> to preview the
import onto a chosen live Person.

Holidays, one date at a time
  holiday add and holiday remove write one holiday date for one Location. The
  app's only holiday write replaces every Location's dates at once, so the tool
  reads the plan, adds or removes that one date, and sends the whole list back
  rebuilt from that read - through the app's own PATCH /api/plan, so the
  validation, the atomic write, the changed-underneath guard and the undo step
  are the app's. The preview therefore prints the resulting holiday list for
  that Location in full, and says that the other Locations are untouched: a lost
  entry is visible before it is written. The read back then asks the app's plan
  for exactly the array that was sent - every Location's group and every date in
  it, in order - so a rebuild that lost or moved anything fails rather than
  reports success.

  The preview states what a reader cannot see: the weekday of the date, whether
  it falls on a weekend, how many People the Location affects, and the FTE-days
  the date takes off or puts back over --period - all of them the report's own
  figure for those People, before and after, so a weekend date and a half day
  say exactly what they change. A date outside the plan period is allowed and
  noted.

  It refuses a date that is already a holiday there, a date that is not one
  there, a Location no live Person is at (the holiday would change nothing), a
  --kind the app does not have, and a date the plan's format does not accept.
  The kind is the app's own list: full or half.

Creating a Person or a Project
  person add creates one Person and prints what it would create: their name,
  Location and Availability, their tags, and what that Availability is worth
  over the period - the report's own working days at that Availability, after
  their Location's holidays, with the days those holidays take out named when
  they take any. project add creates one Project and prints the colour slot it
  would take, that it starts with no Assignments, and its tags.

  A name the live plan already answers to is refused before anything is written,
  naming the record that holds it. Reads find a Person or a Project by name, so
  two live records of one name would make every later command ambiguous.

  --apply sends the create body through the app's own POST /api/people or
  POST /api/projects, so the server mints the id - and, for a Project with no
  --colour, takes its least-used colour slot among every Project on the plan,
  archived ones included. The tool then reads the plan back
  and confirms the record the app holds has the values it asked for; a creation
  the plan does not show exits non-zero and says it did not land.

Editing a Person or a Project
  person edit and project edit change a record that already exists, and print a
  diff of exactly the fields that change: the old and new name, Location,
  Availability, colour, absence flag, note or tags. A field left out keeps what
  the record holds, and everything else in the record is left exactly as the
  plan stores it. Nothing is written without --apply, and --apply sends only the
  fields the diff shows, through the app's own PATCH /api/people/<id> or
  PATCH /api/projects/<id>, then reads the plan back and confirms the record
  holds them; a write the plan does not show exits non-zero and says it did not
  land.

  The preview states what the change costs, which is why the command exists. An
  Availability or a Location change prints the FTE-days the Person offers over
  the period before and after, after their Location's holidays and their own
  absences: the report's own Capacity, so the preview and the report cannot
  disagree. Switching a Project's --absence prints the FTE-days its Assignments
  are worth, whether they now take that time out of Capacity or add that work to
  Allocated, and the plan's Capacity and Allocated either side of the switch. A
  rename and a note move no figure, so neither prints one.

  Tags are added and removed, never replaced: --tag adds one and --untag removes
  one, and the preview prints the resulting tag list in full, so a tag lost by a
  write would be visible before it happened. Adding a tag the record already
  carries, or removing one it does not, is a refusal with the record and the tag
  named, rather than a no-op that reads as a change made. There is deliberately
  no --tags to replace the list: that is how an agent silently drops a tag
  somebody else added.

  A rename refuses a name another live record already answers to, by the rule a
  creation uses: reads resolve by name, so two live records of one name would
  make every later command ambiguous. Renaming a record to its own name is not a
  rename. The other refusals are an unknown colour, an --absence that is neither
  on nor off, an Availability the app will not take (its own words, printed as
  it wrote them), and an edit that would change nothing at all - refused rather
  than printed as a diff of no lines.

Creating an Assignment
  assignment add creates one Assignment on a Project and a Person, over --from
  and --to at --share, and prints what it would create: its dates and
  Allocation, its FTE-days, the Person's Allocated of their Capacity after it,
  the Project's new total, and every Assignment the Person already holds on
  those dates, named one by one. Over-allocation is allowed, never refused, so a
  new Assignment can put a Person over their Capacity; the preview states it
  before it is made rather than after.

  --apply sends the create body through the app's own POST /api/assignments, so
  the server mints the id, and its validation, its atomic write and its guard
  against a file changed underneath all apply. The tool then reads the plan back
  and confirms the Assignment the app holds has the Project, Person, dates and
  Allocation it asked for; a creation the plan does not show exits non-zero and
  says it did not land.

Rescheduling or resizing an Assignment
  assignment move identifies one Assignment by a Project and a Person, and sets
  its dates and its Allocation: --from and --to are the dates, --share the
  Allocation, and a field left out keeps what the Assignment holds.

  It prints a diff and writes nothing - the old and new dates, the old and new
  FTE-days, and the Person's Allocated of their Capacity before and after, so an
  over-allocation is visible before it is made rather than after. --apply sends
  exactly the fields the diff shows, through the app's own
  PATCH /api/assignments/<id>, then reads the plan back and confirms the
  Assignment holds them; a write that did not land exits non-zero.

  A Person may hold several Assignments of one Project. More than one match is
  an error naming the candidates, never a guess. As with assignment add, the
  resulting dates must fall inside the plan's period, and a move outside it is
  refused before anything is shown or written.

  The app must be the one holding this plan file: the tool reads the app's
  /api/plan-file and refuses rather than change a different plan. Where the app
  is: PACT_URL, else http://localhost:4173. Reads need no server.

  The change is one step back with the app's Undo control, because the app made
  it: nothing about the write bypasses the plan store.

Copying a Person, a Project or an Assignment
  person copy, project copy and assignment copy create one more record from one
  that already exists, and print what it would carry and the name it would take.
  What a copy carries is the app's own list, because a copy made here and a copy
  made from a panel have to be the same copy: a Project's colour, tags, notes
  and absence flag; a Person's Location, Availability, Person tags and note; an
  Assignment's Person, start and end dates, Share, tags, note and thin link. A
  copied Assignment's link joins the same work item and reuses the existing
  shared baseline without creating or overwriting one, keeping the source's
  dates-assumed marker; a copied Project or Person carries no link.

  No work follows a copy. A copied Project has no Assignments and no Milestone
  relation, a copied Person has no Assignments, and an Assignment's copy is a
  second band on the same Person over the same dates - one more Assignment,
  which the grid stacks by cumulative Share. The preview names the Assignments
  that stay on the source, so "no work copied" is a stated fact rather than an
  assumption, and the source itself is untouched: a copy writes a new record
  and changes nothing of the one it came from.

  A copy is named by the app's own rule, so the two roads cannot drift: the
  first copy is "X (copy)", and while a live record holds that name it numbers
  on - "X (copy 2)", "X (copy 3)" - compared case-insensitively and trimmed.
  Copying a copy numbers on from its base rather than stacking one suffix
  inside the next, so a copy of "X (copy 2)" is "X (copy 3)". An Assignment
  needs none of this, its name being its Project's and its Person's.

  The write is the app's own POST /api/people, POST /api/projects or
  POST /api/assignments - the route the Copy control itself sends - so the
  server mints the id, the validation and the atomic write apply, and the copy
  is one step back with the app's Undo control. The tool then reads the plan
  back and confirms the copy the app holds carries every field it claimed; a
  copy the plan does not show exits non-zero and says it did not land.

  Its subject is found the way the reads find one - case-insensitive, with an
  unknown or ambiguous name an error naming the nearest matches and an
  ambiguous Assignment refused with every candidate named. An archived record
  is not one of them, so copying one is refused and the refusal names the
  restore that brings it back; so is copying an Assignment whose Assignments
  between that Person and that Project are all archived, which is the grid's own
  rule for an archived block.

Creating a Milestone, and moving one
  milestone add creates one Milestone and prints what it would create: its name
  and date, the weekday that date falls on, the colour slot it would take, its
  tags, its notes, and whether it relates to Projects or to none. A Milestone
  related to Projects draws its rule only while one of them is in view; one
  related to none is plan-wide. The preview says which, because that is what the
  reader of the plan cannot see from a date alone, and adds the reminder that no
  total, share or over-allocation check counts a Milestone: it is an annotation.

  A new Milestone with no --colour takes the least-used slot among the plan's
  Milestones, and the server picks it: the preview names the slot it expects,
  but the create body carries no colour at all. A named --colour is honoured and
  the preview says it was named rather than predicted.

  milestone edit identifies one Milestone by name, and sets the fields it names:
  --date, --colour, --tag, --project and --note, with a field left out keeping
  what the Milestone holds. It prints a diff of exactly the fields that change
  and writes nothing; --apply sends exactly those fields, through the app's own
  PATCH /api/milestones/<id>, then reads the plan back and confirms the
  Milestone holds them. A write that did not land exits non-zero.

  It refuses a name a Milestone already answers to (the reads find a Milestone
  by name, so two of one name would make every later command ambiguous), a date
  the plan's format does not accept, an unknown or ambiguous Project, an unknown
  colour, and an edit that would change nothing. It never removes a Milestone:
  a Milestone has no archived state, so there is no action, option or route here
  to the app's deletion, which stays in the app where it can be seen.

Archiving and restoring
  person archive, project archive and assignment archive take a record out of
  the plan and destroy nothing: it is one flag in the plan file, written by the
  app's own DELETE on the record, which has always been the archive rather than
  a deletion. The preview states what leaves the plan - the record's own figure
  going to nothing, the FTE-days that leave the plan's total, and the
  Assignments that stay in the file and stop counting - and nothing is written
  without --apply.

  Archiving does not cascade. A Person's or a Project's Assignments stay in the
  file exactly as they were and stop counting, which is why the preview states
  them: nothing is lost, and the plan's totals simply no longer carry them. An
  archived Person or Project cannot take new work, and the app's Show archived
  draws whatever this tool has archived.

  person restore, project restore and assignment restore are the same move the
  other way: the app's own PATCH that sets archived back to false, with the
  record, the Assignments and the FTE-days it brings back stated before it is
  made. Every read leaves archived records out, so a restore cannot find its
  subject the way the other commands do: it looks past that rule, and where an
  archived record and a live one answer to one name it refuses and names both
  rather than choosing between them.

  Either way the read back is the proof: an archived record must be absent from
  the app's live plan and still in its file, marked archived; a restored one
  must be in the live plan again. Anything less exits non-zero.

The view, and how it looks
  view reads what decides how the app draws the plan, in the app's own words:
  the Saved settings - the Zoom and each zoom's Grid spacing, the Row height, the
  weekend band, the holiday band, the Milestone rules, the availability lines,
  the assignment blocks, the Grid dividers, the Minimap, whether the Marker is
  drawn, whether the ADO marks are drawn, the Colour palette, whether the Stack
  rail is folded, and the two sort orders - together with the report settings:
  the report's own
  zoom, which of its six reports is showing, each merged report's Measure
  and Display - By project's and By tag's stored separately, and By
  person's Measure stored apart from both, since it is Table-only - By tag's
  Level (Project tags or People tags), the Tags
  Catalog's Rows and Level, the Tag matrix's Level, and the plan-level settings
  a display rests on: the plan's period, its Step, its Currency and its sprint cadence. It also prints the URL the app serves on, so an agent that
  is about to check appearance knows where to open, and the house rule that
  governs that check is docs/checking-appearance.md. --json carries the same
  facts under the store's own keys.

  Both commands read the running app rather than the plan file: the display
  settings live in the app's config, and the plan-level rows are the app's own
  reading of the plan it has open, so what the tool prints is what the screen
  shows. view writes nothing at all.

  view set <key> <value> writes one Saved setting through the app's own
  POST /api/view, which stores only the keys it is sent over the stored view:
  the tool reads the current value, shows the change, and sends the one key. The
  keys it writes are zoom, reportZoom, reportView, reportTagMeasure,
  reportTagMode, reportTagLevel, reportProjectMeasure, reportProjectMode,
  reportPersonMeasure,
  reportCatalogMode, reportCatalogLevel, reportMatrixLevel,
  rowHeight,
  gridSpacing.day, gridSpacing.week, gridSpacing.sprint, gridSpacing.month,
  weekends, holidays,
  milestones, availabilityLines, assignments, dividers, minimap, marker,
  adoMarks, palette, blockLabel, stackValue, stackCollapsed, sort.projects and sort.people. A value is
  what you would type there: day, week, sprint or month for a zoom, on or off
  for a toggle, a whole number of pixels for the height and the spacing, paired
  or set3 for the palette, project, assignment, both or none for the Block
  label - an explicit value, never a cycle - a report's key or the label it
  wears, including Utilisation or its earlier name Allocation against capacity,
  fte, allocation or cost for the By tag, By project or By person Measure,
  fte or cost for the Stack value,
  table or area for the By tag or By project Display, projects or people for
  the By tag Level, tag or record for the
  Tag catalog Rows, people, projects or assignments for the Tag catalog Level
  and the Tag matrix Level, and a sort key by its
  name or label with an optional direction - or none. Both sort orders default
  to Name ascending, and none keeps that list in the plan's own order. An
  unknown key, or a value the app would refuse or silently store as something
  else, is an error naming what it does take.

  The preview comes first and nothing is written without --apply. The app's
  Undo covers the plan and not its display, so a view change is not an Undo
  step; the preview prints the command that puts the setting back.

  The plan-level settings are read-only here, and the refusal says where each is
  set: view set step 5, or the period, or the cadence or the currency, names the app's own
  control. The colour-by-key and by-tag selections are not here either: they
  travel with the plan, under Settings > Tags.

  Nothing here is one of the twenty-two commands above that change a plan: a
  view write touches no plan record, no figure, and nothing that deletes.

Importing and syncing from Azure DevOps
  Three commands work a connection through the app, and none of them reaches
  Azure DevOps itself: the server acquires the Azure CLI access token, reads the
  plan's Mapping and makes every call, and the tool asks its own routes -
  POST /api/ado/import and POST /api/ado/sync, the routes the operations panel's
  presses use - and prints what came back. So the level mapping, the nearest
  project level the plan has a Project for, the assumed month, the sprint by
  date, the baseline and the nesting warning are the app's own rules and not a
  second copy, and the access token is never read here, never printed and never
  in an answer.

  ado workitem <id> is the read that makes a batch plannable: what ADO holds for
  that work item - its type, its title, its owner, its iteration and its own
  dates - and what an import would make of it, which level it would land at,
  which Project it would attach to and which project level it walked over when
  the plan has no Project of that title, which sprint placed it, and any warning
  or offer it would raise. It writes nothing, needs no --apply, and says so. An
  item whose link is already on the plan says so, naming the linked records and
  offering another Assignment, rather than being reported as a fresh import.

  ado import <id>... takes one id or a list, previews each one and then applies
  it with --apply. Each id is its own import: one refusal does not abandon the
  ids after it, each outcome is reported as it happened - created, refused with
  its cause, or waiting on an offer - and each applied import is one plan write
  and one Undo step back, exactly as in the app. After writing, the tool reads
  the plan back and confirms every record it said it created, so a write the
  plan does not show exits non-zero.

  Offers can come back from an import, and each needs its own flag: an item
  whose ancestor or descendant is already on the plan as an Assignment raises
  the nesting warning, answered with --anyway; a project-level item whose title
  a live Project already carries raises the choice between --use-existing, which
  stores the link and creates nothing, and --as-copy, which imports the item
  beside it under the app's own copy name; and an item live records already
  carry raises the offer to import another Assignment on the same work item,
  answered with --another. Without the matching flag the item is refused and the
  offer is printed in words, because an agent must say which press it means. A
  flag that answers a different offer is an error, not a yes, and a flag with no
  offer in front of it is simply unused, so one batch can carry a flag that only
  some of its ids need. An id that raises two offers in turn is asked again
  after each answer, and each refusal names the offer that came back.

  An Assignment-level import whose ADO owner matches no live Person, or that is
  unassigned or assigned to a group, waits for a Person rather than refusing:
  it lists the live People and --person <name> continues the import on the one
  chosen. With no live People at all it refuses and says a Person must be added
  to PACT first. No import ever creates a Person.

  ado sync is the comparison the app makes, over every work item the plan links
  to, one work item at a time: it compares the title only - dates, iteration and
  owner are never compared, conflicted or written - and prints the counts (per
  work-item field), each item whose title moved and to which side, the moves a
  re-parented item offers, the items that are gone and the ones that could not
  be read. --apply applies what agreed - a title only one side moved, both ways
  - as one plan write, so the run is one Undo step back. A title both sides
  moved is a conflict keyed by work item id and field: it is left exactly as it
  is and printed with both values, for a human to settle in the app. There is
  deliberately no flag to resolve one, because nothing here may guess a side.

  A server that is not running is named as that and nothing else, and a record
  the signed-in account cannot read or write is reported with Azure DevOps' own
  refusal rather than skipped.

  What the three exit with: ado workitem exits zero when it read the item,
  refused or not, because a refusal is its answer; ado import exits non-zero
  when any id was refused or is waiting on an offer, even though the ones around
  it were imported; and ado sync exits non-zero when any record was refused. A
  server that is not running, or a plan the app is not holding, is an error for
  all three before any work item is read.

Deleting
  The tool never deletes anything. There is no command and no flag that
  destroys a Person, a Project, an Assignment or a Milestone, and no --force to
  reach one: what this tool can do to a plan is add a Person, add a Project or
  add an Assignment, copy a Person, a Project or an Assignment, edit a Person or
  a Project, move an Assignment, archive or restore a Person, a Project or an
  Assignment, add or remove one holiday date for one Location, and create or
  edit a Milestone, import a work item, and sync the records already linked,
  and nothing more. An edit changes fields and never removes
  the record it changes, and a copy adds a record rather than taking one away.
  That boundary is deliberate, and it is not a gap waiting to be filled.

  Archiving is how work leaves a plan reversibly: archive takes a record out of
  the plan and restore puts it back, and neither destroys anything. A deletion
  stays in the app, where it can be seen, and Undo takes it back.

  holiday remove is not a deletion either: a holiday date is one setting in the
  plan, not a record, so taking it out edits one entry and destroys nothing. It
  is restorable by adding the date back, it costs one Undo step, and the plan
  keeps every other date of that Location and every other Location's list.

  A Milestone has no archived state - it either exists or it is destroyed - so
  this tool cannot take one out of a plan at all. It creates one and it edits
  one, and deleting one stays in the app, where it can be seen and Undo takes it
  back.

The plan file
  --plan, else PACT_DATA, else data/default.pact.json beside this repository.
  Reads never write it. Its writes - the four that create and change work, the
  two that edit a Person or a Project, the three that copy a Person, a Project
  or an Assignment, the six that archive and restore, the two that add and
  remove a holiday date, the two that create and edit a Milestone, and the two
  that import a work item and sync the linked records - go through the running
  app's API,
  so validation, the atomic write and the guard against a file changed
  underneath are the app's, not a second copy here. It reads the live plan, so
  archived People, Projects and Assignments are left out, as on the default
  grid; a restore is the one command that looks past that rule.

Subjects
  A name or an id, case-insensitive: person anna and person "Anna Meier" find
  the same Person. An unknown or ambiguous name is an error naming the nearest
  matches, never a zero. A Milestone is found by name or id the same way, and so
  is a Project named by --project.

Narrowing a list
  people and projects print whole lists, which is the wrong size for one
  question: "who in Berlin is over capacity" wants the People it names, not
  every Person in the plan. The five options above answer that and nothing more.
  Each is a named term the tool applies itself: there is no expression, no
  operator and no text to parse, because a query language is where an answer
  goes subtly wrong with nobody checking it.

  A narrowed answer states the filter in plain words and how much of the list it
  kept - "Filter location: Berlin, over capacity" and "Matched 2 of 14 People" -
  because a partial list that does not say it is partial can be read as the
  whole plan. Its Total row is still the whole plan's, so it is headed Plan
  total there. A --top answer states its order too ("Order FTE-days, highest
  first") and, where the cut falls inside a tie, says how many rows share the
  boundary figure and that the plan's own order decided which of them are shown.

  An empty result is still an answer: it says no Person matched, names the
  filter, and exits zero.

  The options narrow and compute nothing. Every figure on a narrowed row is that
  row's own, over the same plan and the same period, exactly as the unfiltered
  list would print it: a filter can hide a number, never make one up.

What the figures mean, in the glossary's words
  Capacity is what a Person offers over the period, net of their Location's
  holidays and their absences. Allocated is the FTE-days their Assignments
  take; Remaining is the difference, and may be negative. Of offer is Allocated
  over Capacity; of plan is a row over the plan's own total; of capacity is a
  row over what the whole plan offers in the same stretch. A stretch offering
  no Capacity has no share and reads as "-". Absence Projects are left out of
  every figure, as in the report.

JSON
  --json prints the same data the text renders, with the same keys, plus
  "command", "planFile" and "planSource" ("--plan", "PACT_DATA" or "default").
  Every answer with a period carries "period" as
  {"kind","label","start","end","outsidePlan"}, and every answer with figures
  carries "units". Capacity, allocated and remaining are FTE-days; ofOffer,
  ofPlan and ofCapacity are fractions where 1.0 is 100%, or null when the
  denominator offers no Capacity. Numbers are not rounded.

    node bin/pact.mjs people --period 2026-11 --json
    {"command":"people","planFile":"...","planSource":"default","period":{...},
     "units":{...},"people":[{"id":"...","name":"...","capacity":16,
     "allocated":19.2,"remaining":-3.2,"ofOffer":1.2,"overAllocated":true,
     "buckets":[...]}],"totals":{...}}

  A narrowed people or projects answer carries one more key, "filter": the
  filter in plain words ("text"); the terms it was given ("location", "tags",
  "over", "under", "top"); the rows it kept ("matched") and the rows the list
  held ("total"); what it counted ("unit", "People" or "Projects"); "ordering"
  when --top set one; and "tie": { figure, tied, shown, unit } when the cut fell
  inside one. An unfiltered answer carries no "filter" at all, so a caller can
  tell a narrowed answer from a complete one.

  person add adds "action" and "applied" (false until it is written), and once
  written "server" and "readBack" (the id and values the app's plan holds
  afterwards). Its "create" is the body POST /api/people takes - no id, since
  the server mints one - and its "offered" is { availability, location,
  workingDays, holidayDays, fteDays, holidays } over the resolved period.

  person copy, project copy and assignment copy are one shape: "kind", "action"
  "copy" and "applied" (false until it is written), "subject" (the record the
  copy is made from, as stored) and "create" - the body POST /api/people, POST
  /api/projects or POST /api/assignments takes, with no id, since the server
  mints one. A Person's and a Project's answer carries "name" ({ from, to }: the
  source's name and the one the copy rule gave it) and "assignments", the
  source's own live Assignments, which are not copied. Once written it carries
  "server" and "readBack", the copy as the app's plan holds it afterwards. A
  copy has no "period" and no "units": it counts nothing.

  project add is the same shape. Its "create" is the body POST /api/projects
  takes, with no "colour" at all when none was named, and its "colour" is
  { slot, named }: the slot the app is expected to take, and whether the tool
  named it or the server chooses.

  assignment add adds "action" and "applied" (false until it is written), and
  once written "server" and "readBack" (the id and the dates, Project, Person
  and Allocation the app's plan holds afterwards). Its "assignment" is the one
  it would create, "create" the body POST /api/assignments takes - no id, since
  the server mints one - and "overlaps" the Assignments the Person already
  holds on those dates.

  assignment move adds "action" and "applied" (false until it is written), and
  once written "server" and "readBack" (the dates and Allocation the app's plan
  holds afterwards). Its "change" is the patch that was sent: only the fields
  that differ, in the shape the app's PATCH /api/assignments/<id> takes.

  holiday add and holiday remove add "action", "applied" (false until it is
  written) and, once written, "server" and "readBack" (the Location and the
  dates the app's plan holds afterwards). Its "location", "date", "kind",
  "weekday" and "weekend" are the date it writes; "before" and "after" are
  that Location's dates as stored and as they would be; "others" names the
  Locations whose holidays are untouched; "people" is each live Person there
  with the Capacity they offer before and after and the "fteDays" that moves,
  and "fteDays" is the signed sum of those - negative for capacity taken off,
  positive for capacity put back; "change" is the body PATCH /api/plan takes,
  the whole holiday list rebuilt.

  person archive and person restore are one shape, and so is each of the other
  two pairs: "kind", "action" and "applied" (false until it is written), then
  "subject" (the record as stored, with the archived state it had before the
  move), "assignments" (what the move takes with it or brings back, each with
  its Project's and Person's names), and "before" and "after". Each of the last
  two carries "plan" - the plan's "capacity" and "allocated" - and the figure
  the move changes: "person" for a Person or an Assignment, "project" for a
  Project. A figure the move takes out of the plan is null. An Assignment's
  answer carries "fteDays", its own size, and no "assignments" list, because it
  is the Assignment itself; once written it carries "server" and "readBack".

  milestone add adds "action" and "applied" (false until it is written), and
  once written "server" and "readBack" (the id and fields the app's plan holds
  afterwards). Its "create" is the body POST /api/milestones takes - no id,
  since the server mints one, and no "colour" at all when none was named - and
  its "colour" is { slot, named }: the slot the app is expected to take, and
  whether the tool named it or the server chooses. "weekday" is the day the
  date falls on, and "projects" the related Projects as { id, name }.

  milestone edit adds "action" and "applied" (false until it is written), and
  once written "server" and "readBack". Its "subject" is the Milestone as
  stored, its "after" the Milestone as the edit would leave it, both carrying
  their related "projects" as { id, name }; "change" is the patch that was
  sent - only the fields that differ, in the shape the app's
  PATCH /api/milestones/<id> takes - and "diff" is those fields as
  [{ field, before, after }] in the order the preview prints them.

  person edit and project edit are the same shape: "action" "edit" and
  "applied" (false until it is written), "subject" the record as stored and
  "after" the record as the edit would leave it, "change" the patch that was
  sent - only the fields that differ, in the shape the app's
  PATCH /api/people/<id> or PATCH /api/projects/<id> takes - and "diff" those
  fields as [{ field, before, after }] in the order the preview prints them.
  person edit adds "period" and "units", and "offered" - { before, after },
  each { availability, location, workingDays, holidayDays, fteDays, holidays } -
  when the Availability or the Location moves. project edit adds "period",
  "units" and, when the absence flag moves, "absence": { on, assignments,
  fteDays, plan: { before, after } }, where "assignments" are the live
  Assignments the Project holds, "fteDays" the Capacity the plan gains or loses
  by the switch (negative when the Assignments now take time out of Capacity,
  positive when they go back to adding work), and "plan" the plan's "capacity"
  and "allocated" either side. Once written both carry "server" and "readBack",
  the record as the app's plan holds it afterwards.

  view has no period of its own to choose and no units, because it computes no
  figure: it carries "planPeriod", "step", "cadence" ({ start, length,
  namePrefix, nameNumber }, or null when the plan defines none), "view" - the
  Saved settings with every key present, read through the app's own rules - and
  "open", the URL the app serves on. It reads the running app, so "planFile" is
  the app's active file and "planSource" is "default", "config" (chosen in the
  app) or "PACT_DATA".

  view set carries "key", "before", "after" and "change": the body the app's
  POST /api/view takes, holding only that one store key - and for gridSpacing
  and sort the whole object with the one part changed, because the store merges
  one level deep. Once written it carries "server" and "readBack", the view the
  app holds afterwards.

  ado workitem and ado import are one shape: "action" ("workitem" or "import"),
  "applied", "imported" (the imports that landed) and "items" - one entry per
  id, in the order given, each with "id" and "outcome". The outcome is
  "would-create", "created", "refused" or "waiting". An entry that got as far
  as an import carries "kind" ("assignment" or "project"), "facts" (the same
  facts the app's line is worded from: the item, its Person, its Project, its
  dates and which rule placed them, the sprint, and "skipped", the project
  levels the walk stepped over because the plan has no Project of that title -
  nearest first, each with its id, type and title, and an empty list when it
  stepped over none) and "record" (the Assignment or Project, with no id until
  it is written). A preview adds "item" - what ADO holds: its id, revision,
  type, title, assignedTo, start, end and iterationPath - and "linked", the plan
  record already carrying that work item's link or null. A refusal carries
  "message", and an entry waiting on an offer carries the offer as "offer" as
  well, with its kind, its label, its alternative label and its own sentence;
  an entry waiting on a Person carries the live People in the offer's "people".
  Nothing here carries an access token: the tool never reads or acquires one.

  ado sync nests the app's answer under "sync" exactly as the route returns it,
  so the counts (per work-item field), the per-work-item title diff, the moves,
  the missing, the gone, the refused and - once applied - the titles that landed
  each way are the app's own and cannot drift from its panel's. A conflict is
  keyed by work item id and field. "applied" says whether this run wrote.

  A refusal and the offer it carries are fields on the entry, so a caller answers
  an offer by reading "offer" - never by parsing its sentence - and knows the
  flag it needs from the offer's kind.

The command table
  --help table prints the commands as one Markdown table instead of this text,
  one row each, in one order: the reads that answer a question, then the writes
  that change a plan, then the three that work Azure DevOps through the app,
  then the two about how the app draws it. Each row says
  what it needs - the plan file, the running app, or the app and ADO - so a
  reader can tell a command that works from a checkout from one that needs the
  app open and its connection set up.

  docs/agent-tooling.md carries that table between two markers, and a test
  compares the page with this output, so neither the page nor this list of
  commands can change alone.

  If the tool is on your PATH as pact, "pact --help" and "pact help"
  print this too, and "pact --help table" prints the table.
`;

class CliError extends Error {
  constructor(message, code, exitCode, hint) {
    super(message);
    this.name = "CliError";
    this.code = code || "usage";
    this.exitCode = Number.isInteger(exitCode) ? exitCode : 2;
    this.hint = hint || "";
  }
}

function usage(message) {
  return new CliError(message, "usage", 2, "see --help for the commands and options");
}

/* --- argv ---------------------------------------------------------------- */

// The options that carry a value, by the name they are typed with.
const VALUE_OPTIONS = {
  "--plan": "plan",
  "--period": "period",
  "--person": "person",
  "--from": "from",
  "--to": "to",
  "--share": "share",
  "--name": "name",
  "--location": "location",
  "--availability": "availability",
  "--rate": "rate",
  "--daily-rate": "rate",
  "--colour": "colour",
  "--absence": "absence",
  "--note": "note",
  "--kind": "kind",
  "--date": "date",
  "--top": "top"
};

// The options that repeat, each value added to a list: one --tag per tag, since
// a tag is free text and cannot be split on a comma without being rewritten,
// one --untag per tag taken away, and one --project per Project a Milestone
// relates to.
const REPEATABLE_OPTIONS = { "--tag": "tags", "--untag": "untag", "--project": "projects" };

// The options that are a flag alone.
const FLAG_OPTIONS = {
  "--json": "json",
  "--apply": "apply",
  "--dry-run": "dryRun",
  "--over": "over",
  "--under": "under",
  // The four answers to the offers an import can raise. Each names what it
  // accepts rather than accepting whatever came back: a flag that does not
  // answer the offer in hand is an error, never a yes.
  "--anyway": "anyway",
  "--use-existing": "useExisting",
  "--as-copy": "asCopy",
  "--another": "another"
};

// The flags that answer an import's offers, in one list so the refusal that
// names a wrong one cannot miss a flag.
const ADO_ANSWER_FLAGS = ["anyway", "useExisting", "asCopy", "another"];

function parseArgs(argv) {
  const out = {
    command: null, subject: [], plan: undefined, period: undefined, person: undefined,
    from: undefined, to: undefined, share: undefined, name: undefined, location: undefined,
    availability: undefined, rate: undefined, colour: undefined, absence: undefined, note: undefined,
    kind: undefined, date: undefined, top: undefined, over: false, under: false,
    tags: [], untag: [], projects: [], json: false, apply: false, dryRun: false, help: false,
    anyway: false, useExisting: false, asCopy: false, another: false
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help" || (out.command === null && arg === "help")) {
      out.help = true;
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(FLAG_OPTIONS, arg)) {
      out[FLAG_OPTIONS[arg]] = true;
      continue;
    }
    const equals = arg.indexOf("=");
    const name = equals === -1 ? arg : arg.slice(0, equals);
    const repeatable = Object.prototype.hasOwnProperty.call(REPEATABLE_OPTIONS, name);
    if (repeatable || Object.prototype.hasOwnProperty.call(VALUE_OPTIONS, name)) {
      let value;
      if (equals === -1) {
        value = argv[i + 1];
        if (value === undefined || value.trim() === "" || value.startsWith("-")) {
          throw usage(name + " needs a value");
        }
        i += 1;
      } else {
        value = arg.slice(equals + 1);
        if (value.trim() === "") throw usage(name + " needs a value");
      }
      if (repeatable) out[REPEATABLE_OPTIONS[name]].push(value);
      else out[VALUE_OPTIONS[name]] = value;
      continue;
    }
    if (arg.startsWith("-")) {
      throw usage('unknown option "' + arg + '"');
    }
    if (out.command === null) out.command = arg;
    else out.subject.push(arg);
  }
  return out;
}

/* --- the plan file ------------------------------------------------------- */

function resolvePlanPath(value) {
  const raw = String(value).trim();
  if (raw === "") throw usage("--plan needs a path");
  if (/[\u0000-\u001f\u007f]/.test(raw)) throw usage("--plan needs a valid path");
  if (raw === "~") return os.homedir();
  if (raw.startsWith("~/")) return path.resolve(os.homedir(), raw.slice(2));
  return path.resolve(raw);
}

function resolvePlanFile(option) {
  if (option !== undefined) return { path: realPath(resolvePlanPath(option)), source: "--plan" };
  const env = process.env.PACT_DATA;
  if (typeof env === "string" && env.trim() !== "") {
    return { path: realPath(path.resolve(env.trim())), source: "PACT_DATA" };
  }
  return { path: realPath(path.join(ROOT, "data", "default.pact.json")), source: "default" };
}

function loadPlan(resolved) {
  let raw;
  try {
    raw = fs.readFileSync(resolved.path, "utf8");
  } catch (err) {
    const hint = resolved.source === "default" && err.code === "ENOENT"
      ? "run node server.mjs once to create the default plan (data/default.pact.json), or pass --plan <path>"
      : "";
    throw new CliError("the plan file could not be read", "plan-file", 1, hint);
  }
  let plan;
  try {
    plan = JSON.parse(raw);
  } catch (_) {
    // The parser's own sentence can quote the file's bytes, so never pass it on.
    throw new CliError("the plan file is not valid JSON", "plan-file", 1);
  }
  // A legacy plan carrying duplicate holiday Locations or dates is read as the
  // same deterministic merge the app loads, so the tool and the app agree on
  // what the plan holds and a write sends the merged list back.
  if (plan && typeof plan === "object" && !Array.isArray(plan) && plan.holidays !== undefined) {
    plan.holidays = normalizeHolidays(plan.holidays);
  }
  const errors = validatePlan(plan);
  if (errors.length > 0) {
    throw new CliError("the plan file is not a valid plan: " + errors.join("; "), "plan-file", 1);
  }
  return plan;
}

/* --- rendering: one object, two renderings ------------------------------- */

function figure(value) {
  if (value === null || value === undefined) return "-";
  const n = Number(value);
  if (!Number.isFinite(n)) return "-";
  const rounded = Math.round(n * 10) / 10;
  return (Object.is(rounded, -0) ? 0 : rounded).toFixed(1);
}

function percent(fraction) {
  if (fraction === null || fraction === undefined) return "-";
  const n = Number(fraction);
  if (!Number.isFinite(n)) return "-";
  return Math.round(n * 100) + "%";
}

function renderColumns(headers, rows, right) {
  const widths = headers.map(function (header, i) {
    return Math.max.apply(null, [header.length].concat(rows.map(function (row) {
      return String(row[i] === undefined || row[i] === null ? "" : row[i]).length;
    })));
  });
  function line(cells) {
    return cells.map(function (cell, i) {
      const text = String(cell === undefined || cell === null ? "" : cell);
      return right[i] ? text.padStart(widths[i]) : text.padEnd(widths[i]);
    }).join("  ").replace(/\s+$/, "");
  }
  return [line(headers)].concat(rows.map(line));
}

function renderPairs(pairs) {
  const width = Math.max.apply(null, pairs.map(function (pair) { return pair[0].length; }));
  return pairs.map(function (pair) {
    return pair[0].padEnd(width) + "  " + pair[1];
  });
}

function sourceText(data) {
  if (data.planSource === "PACT_DATA") return " (PACT_DATA)";
  if (data.planSource === "default") return " (default)";
  return "";
}

function header(data) {
  const pairs = [["Plan file", data.planFile + sourceText(data)]];
  if (data.period) {
    pairs.push(["Period", data.period.label + " (" + data.period.start + " to " + data.period.end + ")"]);
    if (data.period.outsidePlan) {
      pairs.push(["Note", "the period lies wholly outside the plan period"]);
    }
  }
  if (data.filter) pairs.push.apply(pairs, narrowLines(data.filter));
  return renderPairs(pairs);
}

// The narrowing as the header states it: the filter in plain words, the order
// --top set, how much of the list it kept, and the tie the cut fell inside. A
// partial list that does not say it is partial is the failure this prevents.
function narrowLines(filter) {
  const pairs = [["Filter", filter.text]];
  if (filter.ordering) pairs.push(["Order", filter.ordering]);
  pairs.push(["Matched", filter.matched + " of " + filter.total + " " + filter.unit]);
  if (filter.tie) {
    const tie = filter.tie;
    pairs.push(["Note", tie.shown + " of " + tie.tied + " " + tie.unit + " share " +
      (tie.figure === null ? "no figure" : figure(tie.figure) + " FTE-days") +
      " at the cut; the plan's own order decides which of them are shown"]);
  }
  return pairs;
}

// An empty narrowed answer is an answer: it says what was asked and that nothing
// matched, rather than printing an empty list.
function noMatchText(one, filter) {
  return "No " + one + " matched: " + filter.text + ".";
}

const ABSENCE_NOTE = "Absence Projects are left out of every figure.";

function renderPlan(data) {
  const lines = header(data);
  lines.push("");
  lines.push.apply(lines, renderPairs([
    ["Plan period", data.planPeriod.start + " to " + data.planPeriod.end],
    ["Step", data.step + "%"],
    ["Currency", data.currency || "USD"],
    ["People", String(data.counts.people)],
    ["Projects", String(data.counts.projects)],
    ["Assignments", String(data.counts.assignments)],
    ["Milestones", String(data.counts.milestones)],
    ["Capacity", figure(data.totals.capacity) + " FTE-days"],
    ["Allocated", figure(data.totals.allocated) + " FTE-days"],
    ["Remaining", figure(data.totals.remaining) + " FTE-days"],
    ["Of capacity", percent(data.totals.ofCapacity)]
  ]));
  lines.push("");
  lines.push("Counts are of the live plan; the figures are for the period above.");
  lines.push(ABSENCE_NOTE);
  return lines.join("\n") + "\n";
}

function renderPlanCurrency(data) {
  const lines = header(data).concat([""]);
  lines.push("Plan Currency");
  lines.push("  " + data.before + "  ->  " + data.after);
  lines.push("  Amounts are relabelled in the plan's Currency; no rate is converted.");
  lines.push("");
  if (!data.applied) {
    lines.push("Nothing written. Re-run with --apply.");
    return lines.join("\n") + "\n";
  }
  lines.push("Applied through " + data.server + "; read back from its plan: Currency " +
    (data.readBack && data.readBack.currency ? data.readBack.currency : data.after) + ".");
  lines.push("Undo: the change is one step back with the app's Undo control.");
  return lines.join("\n") + "\n";
}

function personState(row) {
  if (row.ofOffer === null) return "no Capacity offered";
  if (row.overAllocated) return "over-allocated";
  if (Math.abs(row.allocated - row.capacity) < 1e-9) return "at Capacity";
  return "within Capacity";
}

function renderAssignments(assignments, subject) {
  if (assignments.length === 0) return ["(no Assignments meet the period)"];
  const rows = assignments.map(function (assignment) {
    return [
      subject === "person" ? assignment.project : assignment.person,
      // The Assignment's own name: empty for one that has none, so a plan that
      // has never named an Assignment reads as it always did.
      assignment.name || "-",
      String(assignment.share) + "%",
      assignment.start,
      assignment.end,
      assignment.absence ? "yes" : "",
      assignment.tags.join(", ") || "-"
    ];
  });
  return renderColumns(
    [subject === "person" ? "Project" : "Person", "Name", "Allocation (%)", "Start", "End", "Absence", "Tags"],
    rows, [false, false, true, false, false, false, false]
  );
}

function renderPeople(data) {
  const lines = header(data);
  lines.push("");
  if (data.people.length === 0) {
    lines.push(data.filter ? noMatchText("Person", data.filter) : "(no People)");
  } else {
    const rows = data.people.map(function (person) {
      return [
        person.name,
        figure(person.capacity),
        figure(person.allocated),
        figure(person.remaining),
        percent(person.ofOffer),
        person.overAllocated ? "over-allocated" : ""
      ];
    });
    // A narrowed list's total is still the whole plan's, so it says so rather
    // than reading as the total of the rows above it.
    rows.push([
      data.filter ? "Plan total" : "Total",
      figure(data.totals.capacity),
      figure(data.totals.allocated),
      figure(data.totals.remaining),
      percent(data.totals.ofCapacity),
      ""
    ]);
    lines.push.apply(lines, renderColumns(
      ["Person", "Capacity (FTE-days)", "Allocated (FTE-days)", "Remaining (FTE-days)",
        "Of offer (%)", "State"],
      rows, [false, true, true, true, true, false]
    ));
  }
  lines.push("");
  lines.push(ABSENCE_NOTE);
  return lines.join("\n") + "\n";
}

function renderPerson(data) {
  const person = data.person;
  const lines = header(data);
  lines.push("");
  lines.push.apply(lines, renderPairs([
    ["Person", person.name],
    ["Id", person.id],
    ["Location", person.location || "-"],
    ["Availability", person.availability + "%"],
    ["Tags", person.tags.length > 0 ? person.tags.join(", ") : "-"],
    ["Note", person.note || "-"],
    ["Capacity", figure(person.capacity) + " FTE-days"],
    ["Allocated", figure(person.allocated) + " FTE-days"],
    ["Remaining", figure(person.remaining) + " FTE-days"],
    ["Of offer", percent(person.ofOffer)],
    ["State", personState(person)]
  ]));
  if (person.buckets.length > 1) {
    lines.push("");
    lines.push("By bucket");
    lines.push.apply(lines, renderColumns(
      ["Bucket", "Start", "End", "Capacity (FTE-days)", "Allocated (FTE-days)",
        "Remaining (FTE-days)", "Of offer (%)"],
      person.buckets.map(function (bucket) {
        return [bucket.label, bucket.start, bucket.end, figure(bucket.capacity),
          figure(bucket.allocated), figure(bucket.remaining), percent(bucket.ofOffer)];
      }),
      [false, false, false, true, true, true, true]
    ));
  }
  lines.push("");
  lines.push("Assignments (stored dates)");
  lines.push.apply(lines, renderAssignments(data.assignments, "person"));
  lines.push("");
  lines.push(ABSENCE_NOTE);
  return lines.join("\n") + "\n";
}

function renderProjects(data) {
  const lines = header(data);
  lines.push("");
  if (data.projects.length === 0) {
    lines.push(data.filter ? noMatchText("Project", data.filter) : "(no Projects)");
  } else {
    const rows = data.projects.map(function (project) {
      return [
        project.name + (project.absence ? " (absence)" : ""),
        figure(project.allocated),
        percent(project.ofPlan),
        percent(project.ofCapacity)
      ];
    });
    rows.push([
      data.filter ? "Plan total" : "Total",
      figure(data.totals.allocated),
      percent(data.totals.ofPlan),
      percent(data.totals.ofCapacity)
    ]);
    lines.push.apply(lines, renderColumns(
      ["Project", "Allocated (FTE-days)", "Of plan (%)", "Of capacity (%)"],
      rows, [false, true, true, true]
    ));
  }
  lines.push("");
  lines.push(ABSENCE_NOTE);
  return lines.join("\n") + "\n";
}

function renderProject(data) {
  const project = data.project;
  const lines = header(data);
  lines.push("");
  lines.push.apply(lines, renderPairs([
    ["Project", project.name],
    ["Id", project.id],
    ["Tags", project.tags.length > 0 ? project.tags.join(", ") : "-"],
    ["Notes", project.notes || "-"],
    ["Absence", project.absence ? "yes, so it contributes no FTE-days" : "no"],
    ["Allocated", figure(project.allocated) + " FTE-days"],
    ["Of plan", percent(project.ofPlan)],
    ["Of capacity", percent(project.ofCapacity)]
  ]));
  if (project.buckets.length > 1) {
    lines.push("");
    lines.push("By bucket");
    lines.push.apply(lines, renderColumns(
      ["Bucket", "Start", "End", "Allocated (FTE-days)", "Capacity (FTE-days)", "Of capacity (%)"],
      project.buckets.map(function (bucket) {
        return [bucket.label, bucket.start, bucket.end, figure(bucket.allocated),
          figure(bucket.capacity), percent(bucket.ofCapacity)];
      }),
      [false, false, false, true, true, true]
    ));
  }
  lines.push("");
  lines.push("Assignments (stored dates)");
  lines.push.apply(lines, renderAssignments(data.assignments, "project"));
  lines.push("");
  lines.push(ABSENCE_NOTE);
  return lines.join("\n") + "\n";
}

function tagTable(rows, showTotal, total) {
  const body = rows.map(function (row) {
    return [row.label, figure(row.allocated), percent(row.ofPlan), String(row.projects)];
  });
  if (showTotal) {
    body.push(["Total", figure(total.allocated), percent(total.ofPlan), ""]);
  }
  return renderColumns(["Tag", "FTE-days", "Of plan (%)", "Projects"], body, [false, true, true, true]);
}

function renderTags(data) {
  const lines = header(data);
  lines.push("");
  if (data.tags.length === 0) lines.push("(no tags on a Project)");
  else {
    lines.push.apply(lines, tagTable(data.tags, true, {
      allocated: data.totals.allocated,
      ofPlan: data.totals.ofPlan
    }));
  }
  lines.push("");
  lines.push(ABSENCE_NOTE);
  return lines.join("\n") + "\n";
}

function renderTag(data) {
  const lines = header(data);
  lines.push("");
  lines.push.apply(lines, renderPairs([[data.match === "key" ? "Tag key" : "Tag", data.key]]));
  lines.push("");
  if (data.tags.length === 0) lines.push("(no tags)");
  else {
    lines.push.apply(lines, tagTable(data.tags, data.tags.length > 1, {
      allocated: data.allocated,
      ofPlan: data.ofPlan
    }));
  }
  lines.push("");
  lines.push(ABSENCE_NOTE);
  return lines.join("\n") + "\n";
}

function renderCapacity(data) {
  const lines = header(data);
  lines.push("");
  lines.push.apply(lines, renderPairs([
    ["Capacity", figure(data.capacity) + " FTE-days"],
    ["Allocated", figure(data.allocated) + " FTE-days"],
    ["Remaining", figure(data.remaining) + " FTE-days"],
    ["Of capacity", percent(data.ofCapacity)]
  ]));
  if (data.buckets.length > 1) {
    lines.push("");
    lines.push("By bucket");
    lines.push.apply(lines, renderColumns(
      ["Bucket", "Start", "End", "Capacity (FTE-days)", "Allocated (FTE-days)",
        "Remaining (FTE-days)", "Of capacity (%)"],
      data.buckets.map(function (bucket) {
        return [bucket.label, bucket.start, bucket.end, figure(bucket.capacity),
          figure(bucket.allocated), figure(bucket.remaining), percent(bucket.ofCapacity)];
      }),
      [false, false, false, true, true, true, true]
    ));
  }
  lines.push("");
  lines.push(ABSENCE_NOTE);
  return lines.join("\n") + "\n";
}

function renderHolidays(data) {
  const lines = header(data);
  lines.push("");
  if (data.holidays.length === 0) lines.push("(no holidays configured)");
  else {
    const rows = [];
    data.holidays.forEach(function (group) {
      group.dates.forEach(function (day) {
        rows.push([group.location, day.date, day.kind]);
      });
    });
    if (rows.length === 0) lines.push("(no holidays configured)");
    else lines.push.apply(lines, renderColumns(["Location", "Date", "Kind"], rows, [false, false, false]));
  }
  return lines.join("\n") + "\n";
}

function renderMilestones(data) {
  const lines = header(data);
  lines.push("");
  if (data.milestones.length === 0) lines.push("(no Milestones)");
  else {
    lines.push.apply(lines, renderColumns(
      ["Date", "Milestone", "Projects", "Tags", "Note"],
      data.milestones.map(function (milestone) {
        return [
          milestone.date,
          milestone.name,
          milestone.projects.length > 0
            ? milestone.projects.map(function (project) { return project.name; }).join(", ")
            : "-",
          milestone.tags.length > 0 ? milestone.tags.join(", ") : "-",
          milestone.notes || "-"
        ];
      }),
      [false, false, false, false, false]
    ));
  }
  return lines.join("\n") + "\n";
}

/* --- one holiday date ---------------------------------------------------- */

// What the change is worth over the period, in the report's own FTE-days: taken
// off for a date that lands on a working day, put back for one removed, and
// named as no change at all where nothing moves - a weekend date is recorded
// and takes nothing off anyone, which must read as that rather than as a saving.
// How many People, in the glossary's own words: one Person, two People.
function peopleCount(count) {
  return count + (count === 1 ? " Person" : " People");
}

function holidayFigure(data) {
  const who = peopleCount(data.people.length) + " at " + data.location;
  if (Math.abs(data.fteDays) < 1e-9) {
    return "Affects " + who + ": no FTE-day changes over " + data.period.label + " figures";
  }
  return "Affects " + who + ": " + figure(Math.abs(data.fteDays)) + " FTE-days " +
    (data.fteDays < 0 ? "off" : "put back over") + " " + data.period.label + " figures";
}

// The command that puts a removed date back, so a removal is one line from
// being undone by hand as well as by the app's Undo.
function holidayAddCommand(data) {
  return "holiday add \"" + data.location + "\" " + data.date +
    (data.kind === "half" ? " --kind half" : "");
}

function renderHoliday(data) {
  const lines = header(data);
  lines.push("");
  lines.push("Holiday");
  lines.push("  " + data.location + ", " + data.date + ", a " + data.weekday + ", " +
    (data.kind === "half" ? "half day" : "full day"));
  lines.push("  " + holidayFigure(data));
  // The whole list, not the change: a lost entry has to be visible before the
  // write, and a list is only readable when all of it is there.
  lines.push("  " + data.location + "'s holidays after this: " + (data.after.length === 0
    ? "none"
    : data.after.map(function (day) {
      return day.date + (day.kind === "half" ? " (half)" : "");
    }).join(", ")));
  lines.push("  " + (data.others.length === 0
    ? "No other Location has holidays configured."
    : "Other Locations' holidays are untouched: " + data.others.join(", ") + "."));

  if (data.weekend) {
    lines.push("");
    lines.push("Note: " + data.date + " is a " + data.weekday + ", a weekend date. It changes");
    lines.push("no working day, so it takes nothing off anyone's Capacity: the plan records");
    lines.push("it and no figure moves.");
  }
  if (!data.inPeriod) {
    lines.push("");
    lines.push("Note: the date lies outside " + data.period.label + ", the period counted, so its");
    lines.push("FTE-days are not in the figure above.");
  }
  if (data.outsidePlan) {
    lines.push("");
    lines.push("Note: the date lies outside the plan period (" + data.planPeriod.start + " to " +
      data.planPeriod.end + "), so the app");
    lines.push("draws no holiday band for it; the plan still records it.");
  }

  lines.push("");
  if (!data.applied) {
    lines.push("Nothing written. Re-run with --apply.");
    return lines.join("\n") + "\n";
  }
  const back = data.readBack;
  lines.push("Applied through " + data.server + "; read back from its plan: " + back.location +
    " holds " + (back.dates.length === 0 ? "no dates" : countText(back.dates.length, "date")) +
    ", and every other");
  lines.push("Location's holidays are exactly as they were.");
  lines.push("Undo: the change is one step back with the app's Undo control.");
  if (data.action === "remove") {
    lines.push("");
    lines.push("Nothing else was touched: a holiday date is one plan setting, not a record,");
    lines.push("and nothing was destroyed. Put it back with: " + holidayAddCommand(data));
  }
  return lines.join("\n") + "\n";
}

const RENDERERS = {
  plan: renderPlan,
  people: renderPeople,
  person: renderPerson,
  projects: renderProjects,
  project: renderProject,
  tags: renderTags,
  tag: renderTag,
  capacity: renderCapacity,
  holidays: renderHolidays,
  milestones: renderMilestones
};

/* --- one Assignment's change --------------------------------------------- */

// "16.5 of 18.0": what a Person is Allocated of the Capacity they offer - the
// columns the people command prints - with the over-allocation named where there
// is one, so both ends of a move state it rather than leave it to be worked out.
function positionText(position) {
  return figure(position.allocated) + " of " + figure(position.capacity) +
    (position.overAllocated ? "  (over by " + figure(position.overBy) + ")" : "");
}

function renderAssignmentMove(data) {
  const lines = header(data);
  const before = data.before;
  const after = data.after;
  lines.push("");
  lines.push("Assignment " + data.assignment.project + " / " + data.assignment.person);
  const pairs = [
    [before.start + " to " + before.end, "->  " + after.start + " to " + after.end]
  ];
  // The Allocation is its own line only when it moves: the FTE-days already
  // show a resize, and a line that never changes is noise.
  if (before.share !== after.share) {
    pairs.push([before.share + "%", "->  " + after.share + "%"]);
  }
  pairs.push([figure(before.fteDays) + " FTE-days", "->  " + figure(after.fteDays) + " FTE-days"]);
  pairs.push([
    data.person.name + ": " + positionText(data.person.before),
    "->  " + positionText(data.person.after)
  ]);
  lines.push.apply(lines, renderPairs(pairs.map(function (pair) {
    return ["  " + pair[0], pair[1]];
  })));

  if (data.assignment.absence) {
    lines.push("");
    lines.push("Note: " + data.assignment.project + " is an Absence Project, so this");
    lines.push("Assignment is the Person's time away: it changes Capacity, not Allocated.");
  }
  if (after.outsidePlan && !before.outsidePlan) {
    lines.push("");
    lines.push("Note: the new dates lie outside the plan period, so the app draws no");
    lines.push("block for this Assignment.");
  }

  lines.push("");
  if (!data.applied) {
    lines.push("Nothing written. Re-run with --apply.");
    return lines.join("\n") + "\n";
  }
  const readBack = data.readBack;
  lines.push("Applied through " + data.server + "; read back from its plan: " +
    readBack.start + " to " + readBack.end + " at " + readBack.share + "%.");
  lines.push("Undo: the change is one step back with the app's Undo control.");
  return lines.join("\n") + "\n";
}

function renderAssignmentAdd(data) {
  const lines = header(data);
  const created = data.assignment;
  lines.push("");
  lines.push("New Assignment");
  lines.push("  " + created.project + " / " + created.person);
  lines.push("  " + created.start + " to " + created.end + ", " + created.share + "%");
  lines.push("  " + figure(data.fteDays) + " FTE-days");
  lines.push("");

  const pairs = [[
    data.person.name + ": " + positionText(data.person.before),
    "->  " + positionText(data.person.after)
  ]];
  // An Absence Project contributes no FTE-day, so it has no total to compare.
  if (!data.project.absence) {
    pairs.push([
      data.project.name + ": " + figure(data.project.before.allocated) + " FTE-days",
      "->  " + figure(data.project.after.allocated) + " FTE-days"
    ]);
  }
  lines.push.apply(lines, renderPairs(pairs.map(function (pair) {
    return ["  " + pair[0], pair[1]];
  })));

  if (data.project.absence) {
    lines.push("");
    lines.push("Note: " + created.project + " is an Absence Project, so this");
    lines.push("Assignment is the Person's time away: it changes Capacity, not Allocated.");
  }

  lines.push("");
  if (data.overlaps.length === 0) {
    lines.push("No other Assignment of " + created.person + " meets " + created.start +
      " to " + created.end + ".");
  } else {
    lines.push(created.person + " already holds " +
      (data.overlaps.length === 1 ? "an Assignment" : "Assignments") + " on those dates:");
    lines.push.apply(lines, renderColumns(
      ["Project", "Start", "End", "Allocation (%)", "Sharing"],
      data.overlaps.map(function (overlap) {
        return [overlap.project, overlap.start, overlap.end, String(overlap.share),
          overlap.overlapStart + " to " + overlap.overlapEnd];
      }),
      [false, false, false, true, false]
    ).map(function (line) { return "  " + line; }));
  }

  lines.push("");
  if (!data.applied) {
    lines.push("Nothing written. Re-run with --apply.");
    return lines.join("\n") + "\n";
  }
  const readBack = data.readBack;
  lines.push("Applied through " + data.server + "; read back from its plan: " + readBack.id + ",");
  lines.push("  " + readBack.project + " / " + readBack.person + "  " + readBack.start +
    " to " + readBack.end + " at " + readBack.share + "%.");
  lines.push("Undo: the creation is one step back with the app's Undo control.");
  return lines.join("\n") + "\n";
}

function renderPersonAdd(data) {
  const create = data.create;
  const offered = data.offered;
  const lines = header(data);
  lines.push("");
  lines.push("New Person");
  lines.push("  " + create.name + (create.location ? ", " + create.location : "") +
    ", available " + create.availability + "%");
  if (create.dailyRate !== undefined) lines.push("  Daily rate: " + create.dailyRate);
  lines.push("  Tags: " + (create.tags.length > 0 ? create.tags.join(", ") : "-"));
  if (create.note !== "") lines.push("  Note: " + create.note);
  // What the Availability is worth, which is the figure nobody can read off a
  // percentage: the report's own working days at that Availability, with the
  // days the Location's holidays take out of them named when there are any.
  lines.push("  " + data.period.label + ": " + figure(offered.fteDays) + " FTE-days offered (" +
    dayCount(offered.workingDays) + " working days at " + create.availability + "%)");
  if (offered.holidayDays > 0) {
    lines.push("  " + offered.location + " holidays take " + dayCount(offered.holidayDays) +
      (offered.holidayDays === 1 ? " working day" : " working days") + " out of it: " +
      offered.holidays.map(function (day) {
        return day.date + (day.kind === "half" ? " (half)" : "");
      }).join(", "));
  }

  lines.push("");
  if (!data.applied) {
    lines.push("Nothing written. Re-run with --apply.");
    return lines.join("\n") + "\n";
  }
  const readBack = data.readBack;
  lines.push("Applied through " + data.server + "; read back from its plan: " + readBack.id + ",");
  lines.push("  " + readBack.name + (readBack.location ? ", " + readBack.location : "") +
    ", available " + readBack.availability + "%.");
  lines.push("Undo: the creation is one step back with the app's Undo control.");
  return lines.join("\n") + "\n";
}

/* --- one Milestone, before it is written --------------------------------- */

// A Milestone's own sentence, in every preview: a deadline that nobody adds up
// is the one thing a reader of the plan could mistake for work.
const MILESTONE_ANNOTATION = "Milestones are annotations: no total, share or " +
  "over-allocation check counts them.";

// What the reader cannot see about where the rule is drawn: a Milestone related
// to Projects appears only while one of them is in view, and one related to no
// Project - or to Projects the plan no longer holds - is plan-wide.
function milestoneRelation(projects) {
  const names = projects.map(function (project) { return project.name; });
  if (names.length === 0) return "Related to no Project, so the rule is plan-wide";
  if (names.length === 1) {
    return "Related to " + names[0] + ", so the rule is drawn while " + names[0] + " is in view";
  }
  return "Related to " + names.join(", ") + ", so the rule is drawn while one of them is in view";
}

// One field as a diff line says it, in the plan's own words: a tag list and a
// related-Projects list read as "none" when empty, so an empty value is stated
// rather than left as a gap in the output.
function milestoneFieldText(field, value, projects) {
  if (field === "colour") return "colour slot " + value;
  if (field === "tags") return "Tags: " + (value.length === 0 ? "none" : value.join(", "));
  if (field === "notes") return "Notes: " + (value === "" ? "none" : value);
  if (field === "projectIds") {
    return projects.length === 0
      ? "Related to no Project"
      : "Related to " + projects.map(function (project) { return project.name; }).join(", ");
  }
  return String(value);
}

// What a read back holds, in one line: the fields the store keeps, in the order
// a reader meets them.
function milestoneReadBack(record) {
  return record.name + ", " + record.date + ", colour slot " + record.colour + ", " +
    (record.tags.length === 0 ? "no tags" : countText(record.tags.length, "tag")) + ", " +
    (record.projectIds.length === 0
      ? "related to no Project"
      : "related to " + countText(record.projectIds.length, "Project"));
}

function renderMilestoneAdd(data) {
  const create = data.create;
  const lines = header(data);
  lines.push("");
  lines.push("New Milestone");
  lines.push("  " + create.name + ", " + create.date + ", a " + data.weekday +
    ", colour slot " + data.colour.slot +
    (data.colour.named ? " (as named)" : " (the least used)"));
  lines.push("  Tags: " + (create.tags.length > 0 ? create.tags.join(", ") : "none"));
  if (create.notes !== "") lines.push("  Notes: " + create.notes);
  lines.push("  " + milestoneRelation(data.projects) + ".");
  lines.push("  " + MILESTONE_ANNOTATION);

  lines.push("");
  if (!data.applied) {
    lines.push("Nothing written. Re-run with --apply.");
    return lines.join("\n") + "\n";
  }
  const back = data.readBack;
  lines.push("Applied through " + data.server + "; read back from its plan: " + back.id + ",");
  lines.push("  " + milestoneReadBack(back) + ".");
  lines.push("Undo: the creation is one step back with the app's Undo control.");
  return lines.join("\n") + "\n";
}

function renderMilestoneEdit(data) {
  const lines = header(data);
  lines.push("");
  lines.push("Milestone " + data.subject.name);
  lines.push.apply(lines, renderPairs(data.diff.map(function (entry) {
    // The related-Projects list is ids in the patch and names here, so each side
    // of the diff is read through the Projects the plan resolved for it.
    const before = entry.field === "projectIds" ? data.subject.projects : data.projects;
    const after = entry.field === "projectIds" ? data.projects : data.subject.projects;
    return ["  " + milestoneFieldText(entry.field, entry.before, before),
      "->  " + milestoneFieldText(entry.field, entry.after, after)];
  })));
  lines.push("  " + data.after.date + " is a " + data.weekday + ".");
  lines.push("  " + milestoneRelation(data.projects) + ".");
  lines.push("  " + MILESTONE_ANNOTATION);

  lines.push("");
  if (!data.applied) {
    lines.push("Nothing written. Re-run with --apply.");
    return lines.join("\n") + "\n";
  }
  const back = data.readBack;
  lines.push("Applied through " + data.server + "; read back from its plan: " + back.id + ",");
  lines.push("  " + milestoneReadBack(back) + ".");
  lines.push("Undo: the change is one step back with the app's Undo control.");
  return lines.join("\n") + "\n";
}

function renderProjectAdd(data) {
  const create = data.create;
  const lines = header(data);
  lines.push("");
  lines.push("New Project");
  lines.push("  " + create.name + ", colour slot " + data.colour.slot +
    (data.colour.named ? " (as named)" : " (the least used)"));
  lines.push("  Tags: " + (create.tags.length > 0 ? create.tags.join(", ") : "-"));
  if (create.notes !== "") lines.push("  Notes: " + create.notes);
  lines.push("  No Assignments yet.");

  lines.push("");
  if (!data.applied) {
    lines.push("Nothing written. Re-run with --apply.");
    return lines.join("\n") + "\n";
  }
  const readBack = data.readBack;
  lines.push("Applied through " + data.server + "; read back from its plan: " + readBack.id + ",");
  lines.push("  " + readBack.name + ", colour slot " + readBack.colour + ", no Assignments.");
  lines.push("Undo: the creation is one step back with the app's Undo control.");
  return lines.join("\n") + "\n";
}

/* --- one copy, before it is written -------------------------------------- */

// What a read back holds, in one line: the fields the store keeps, in the order
// a reader meets them.
function copyReadBack(copy, record) {
  if (copy.kind === "person") {
    return record.name + (record.location === "" ? "" : ", " + record.location) +
      ", available " + record.availability + "%";
  }
  if (copy.kind === "project") {
    return record.name + ", colour slot " + record.colour + ", " +
      (record.absence ? "an Absence Project" : "not an Absence Project");
  }
  return copy.subject.project + " / " + copy.subject.person + "  " + record.start +
    " to " + record.end + " at " + record.share + "%";
}

// Where a copy's source keeps its work: a Person's or a Project's own
// Assignments stay on it, so what a copy does not carry is stated rather than
// left to be guessed at.
function workStaysText(count, sourceName) {
  if (count === 0) return "the source holds none to copy.";
  return (count === 1 ? "1 Assignment stays" : count + " Assignments stay") +
    " on \"" + sourceName + "\".";
}

// What a copy carries and what it does not: the fields it takes as the panel
// lists them, the name the rule gave it, the work that stays on the source, and
// that the source itself is untouched. A copy counts no figure, so no line here
// is one.
function renderCopy(data) {
  const create = data.create;
  const lines = header(data);
  lines.push("");
  if (data.kind === "person") {
    lines.push("Copy of Person \"" + data.name.from + "\"");
    lines.push("  Name: " + create.name);
    lines.push("  Location: " + (create.location === "" ? "-" : create.location) +
      ", available " + create.availability + "%");
    if (create.dailyRate !== undefined) lines.push("  Daily rate: " + create.dailyRate);
    lines.push("  Tags: " + (create.tags.length > 0 ? create.tags.join(", ") : "-"));
    if (create.note !== "") lines.push("  Note: " + create.note);
  } else if (data.kind === "project") {
    lines.push("Copy of Project \"" + data.name.from + "\"");
    lines.push("  Name: " + create.name);
    lines.push("  Colour slot " + create.colour);
    lines.push("  Tags: " + (create.tags.length > 0 ? create.tags.join(", ") : "-"));
    lines.push("  Notes: " + (create.notes === "" ? "-" : create.notes));
    lines.push("  Absence: " + (create.absence ? "yes" : "no"));
    lines.push("  No Milestone relation: a relation records what happened to one Project.");
  } else {
    lines.push("Copy of the Assignment");
    lines.push("  " + data.subject.project + " / " + data.subject.person);
    if (create.name !== "") lines.push("  Name: " + create.name);
    lines.push("  " + create.start + " to " + create.end + ", " + create.share + "%");
    lines.push("  Tags: " + (create.tags.length > 0 ? create.tags.join(", ") : "-"));
    if (create.note !== "") lines.push("  Note: " + create.note);
    if (create.link) {
      lines.push("  Link: " + (create.link.workItemType ? create.link.workItemType + " " : "work item ") +
        "#" + create.link.workItemId + (create.link.datesAssumed ? " (dates assumed)" : " (dates decided)") +
        "; the shared baseline stays as it is.");
    }
    // The band the copy draws as, which is the thing the grid shows and a
    // reader of the preview cannot see.
    lines.push("  The same Person over the same dates, so it draws as a second band");
    lines.push("  above the original.");
  }
  if (data.kind !== "assignment") {
    lines.push("  No Assignments copied: " + workStaysText(data.assignments.length, data.name.from));
  }
  lines.push("  The source is untouched: a copy is a creation, not a change.");

  if (data.kind === "assignment" && data.subject.absence) {
    lines.push("");
    lines.push("Note: " + data.subject.project + " is an Absence Project, so this");
    lines.push("Assignment is the Person's time away: it changes Capacity, not Allocated.");
  }

  lines.push("");
  if (!data.applied) {
    lines.push("Nothing written. Re-run with --apply.");
    return lines.join("\n") + "\n";
  }
  const back = data.readBack;
  lines.push("Applied through " + data.server + "; read back from its plan: " + back.id + ",");
  lines.push("  " + copyReadBack(data, back) + ".");
  lines.push("Undo: the creation is one step back with the app's Undo control.");
  return lines.join("\n") + "\n";
}

/* --- one record's diff, before it is written ----------------------------- */

// The fields each edit prints, in the order its options name them, and the words
// the reads use for them: a Person holds a note and a Project notes, and only a
// Project has a colour and an absence flag.
const EDIT_ORDERS = {
  person: ["name", "location", "dailyRate", "availability", "note", "tags"],
  project: ["name", "colour", "absence", "notes", "tags"]
};

const EDIT_LABELS = {
  name: "Name",
  location: "Location",
  dailyRate: "Daily rate",
  availability: "Availability",
  colour: "Colour",
  absence: "Absence",
  note: "Note",
  notes: "Notes",
  tags: "Tags"
};

// One field as a diff line says it: a percentage, a colour slot, a flag's yes or
// no, and a tag list in full - never a count of tags, because a tag that was
// lost has to be visible before the write.
function editFieldText(field, value) {
  if (field === "availability") return value + "%";
  if (field === "dailyRate") return value === null || value === undefined ? "none" : String(value);
  if (field === "colour") return "slot " + value;
  if (field === "absence") return value ? "yes" : "no";
  if (field === "tags") return value.length === 0 ? "none" : value.join(", ");
  if (value === "" || value === null || value === undefined) return "-";
  return String(value);
}

// What does not change, so a reader sees the whole record rather than only the
// line that moved: the tag list is here in full whenever the edit did not touch
// it, which is the same promise the diff's own tag line keeps.
function editStaysText(data) {
  const changed = data.diff.map(function (entry) { return entry.field; });
  const parts = EDIT_ORDERS[data.command].filter(function (field) {
    return changed.indexOf(field) === -1;
  }).map(function (field) {
    return EDIT_LABELS[field] + " " + editFieldText(field, data.after[field]);
  });
  return "Everything else stays: " + parts.join(", ") + ".";
}

// What the change costs, in the report's own figure: an Availability or a
// Location moves the Capacity the Person offers, so the FTE-days either side are
// stated with the working days they are counted over. The days are named once
// when the two sides share them, and twice when a Location's holidays differ.
function offeredText(offered, period) {
  const days = function (offer) { return dayCount(offer.workingDays) + " working days"; };
  const left = figure(offered.before.fteDays) + " FTE-days offered";
  const right = figure(offered.after.fteDays) + " FTE-days";
  const shift = offered.before.workingDays === offered.after.workingDays
    ? left + "  ->  " + right + "  (of " + days(offered.after) + ")"
    : left + " of " + days(offered.before) + "  ->  " + right + " of " + days(offered.after);
  return period.label + ": " + shift;
}

// What switching a Project's absence flag costs: its Assignments either take
// their time out of Capacity or add their work to Allocated, and the size of
// that figure is the plan's own Capacity moving, read either side. A Project
// with no Assignment moves nothing, and says so rather than printing a zero.
function absenceText(data) {
  const held = data.absence.assignments.length;
  if (held === 0) return "It holds no Assignment, so no figure moves either way.";
  const days = Math.abs(data.absence.fteDays);
  // An Assignment of it can lie wholly outside the period counted, and then the
  // switch moves no FTE-day here even though it has work.
  if (days < 1e-9) {
    return "None of its " + countText(held, "Assignment") + " meets " + data.period.label +
      ", so no FTE-day moves either way.";
  }
  const one = held === 1;
  return "Its " + countText(held, "Assignment") + (one ? " is" : " are") +
    " worth " + figure(days) + " FTE-days over " +
    data.period.label + ", and " + (one ? "it" : "they") +
    (data.absence.on
      ? " now " + (one ? "takes" : "take") + " that time out of Capacity rather than adding it to Allocated."
      : " now " + (one ? "adds" : "add") + " that work to Allocated rather than taking it out of Capacity.");
}

function absenceFiguresText(data) {
  const before = data.absence.plan.before;
  const after = data.absence.plan.after;
  return data.period.label + ": Capacity " + figure(before.capacity) + "  ->  " +
    figure(after.capacity) + " FTE-days, Allocated " + figure(before.allocated) + "  ->  " +
    figure(after.allocated) + " FTE-days";
}

function renderRecordEdit(data) {
  const lines = header(data);
  lines.push("");
  lines.push("Edit " + KIND_TITLES[data.command] + " " + data.subject.name);
  // One column for the labels a diff line carries, so the arrows line up and
  // the block reads as one change rather than as scattered lines.
  const width = Math.max.apply(null, data.diff.map(function (entry) {
    return EDIT_LABELS[entry.field].length;
  }));
  lines.push.apply(lines, renderPairs(data.diff.map(function (entry) {
    return ["  " + EDIT_LABELS[entry.field].padEnd(width) + "  " +
      editFieldText(entry.field, entry.before),
    "->  " + editFieldText(entry.field, entry.after)];
  })));
  lines.push("  " + editStaysText(data));
  if (data.offered) lines.push("  " + offeredText(data.offered, data.period));
  if (data.absence) {
    lines.push("  " + absenceText(data));
    lines.push("  " + absenceFiguresText(data));
  }

  lines.push("");
  if (!data.applied) {
    lines.push("Nothing written. Re-run with --apply.");
    return lines.join("\n") + "\n";
  }
  const back = data.readBack;
  lines.push("Applied through " + data.server + "; read back from its plan: " +
    data.diff.map(function (entry) {
      return EDIT_LABELS[entry.field] + " " + editFieldText(entry.field, back[entry.field]);
    }).join(", ") + ".");
  lines.push("Undo: the change is one step back with the app's Undo control.");
  return lines.join("\n") + "\n";
}

/* --- one record archived or restored ------------------------------------- */

// What each direction says: what the record does, what its Assignments do, and
// which way the FTE-days go. Both directions print the same layout, so the two
// cannot drift into different shapes.
const MOVE_WORDS = {
  archive: {
    title: "Archive",
    record: "leaves the plan",
    one: "stays in the file and stops counting",
    many: "stay in the file and stop counting",
    fte: "leave the plan",
    allocated: "leaves the plan with it"
  },
  restore: {
    title: "Restore",
    record: "returns to the plan",
    one: "comes back and counts again",
    many: "come back and count again",
    fte: "return to the plan",
    allocated: "returns to the plan with it"
  }
};

const KIND_TITLES = { person: "Person", project: "Project", assignment: "Assignment",
  milestone: "Milestone" };

function countText(count, noun) {
  return count + " " + noun + (count === 1 ? "" : "s");
}

// A Person's Allocated of their Capacity, as a bare pair of figures: the over
// clause says the rest. A Person the plan no longer holds reads as nothing at
// all, which is what an archive leaves behind.
function personAmount(position) {
  if (!position) return "0.0 of 0.0";
  return figure(position.allocated) + " of " + figure(position.capacity);
}

// A Project's Allocated as a figure, or "0.0" once the plan no longer holds
// the Project. An Absence Project has no such figure at all.
function projectAmount(project) {
  return project && !project.absence ? figure(project.allocated) : "0.0";
}

// Whether the Person is over their Capacity, and where that changed: an archive
// can take them out of over-allocation, a restore can put them back into it.
function overClause(move) {
  const before = move.before.person;
  const after = move.after.person;
  if (!after) return "";
  if (after.overAllocated) {
    return ", " + (before && before.overAllocated ? "still " : "") +
      "over-allocated by " + figure(after.overBy);
  }
  if (before && before.overAllocated) return ", no longer over-allocated";
  return "";
}

function moveSubjectLine(move) {
  const subject = move.subject;
  const words = MOVE_WORDS[move.action];
  if (move.kind === "assignment") {
    return subject.project + " / " + subject.person + ", " + subject.start + " to " +
      subject.end + " at " + subject.share + "%";
  }
  const parts = [];
  if (move.kind === "person") {
    parts.push("available " + subject.availability + "%");
    if (subject.location !== "") parts.push(subject.location);
  } else {
    parts.push("colour slot " + subject.colour);
    if (subject.absence) parts.push("an Absence Project");
  }
  if (subject.tags.length > 0) parts.push(countText(subject.tags.length, "tag"));
  return subject.name + " " + words.record + ": " + parts.join(", ");
}

// The command that undoes this one: an archive is only worth making if the way
// back is one line away.
function restoreCommand(move) {
  if (move.kind === "assignment") {
    return "assignment restore " + move.subject.project + " --person \"" +
      move.subject.person + "\"";
  }
  return move.kind + " restore \"" + move.subject.name + "\"";
}

function renderSubjectMove(data) {
  const words = MOVE_WORDS[data.action];
  const before = data.before;
  const after = data.after;
  const lines = header(data).concat([""]);
  lines.push(words.title + " " + KIND_TITLES[data.kind]);
  lines.push("  " + moveSubjectLine(data));

  if (data.kind === "assignment") {
    if (data.subject.absence) {
      lines.push("  " + data.subject.project + " is an Absence Project, so this Assignment is");
      lines.push("  the Person's time away: it contributes no FTE-day, and no Allocated");
      lines.push("  " + words.allocated + ".");
    } else {
      lines.push("  " + figure(data.fteDays) + " FTE-days " + words.fte + ".");
    }
    lines.push("  " + data.subject.person + ": " + personAmount(before.person) +
      " FTE-days  ->  " + personAmount(after.person) + overClause(data));
    lines.push("  " + data.period.label + ": plan total " + figure(before.plan.allocated) +
      " -> " + figure(after.plan.allocated));
  } else {
    // An Absence Project has no Allocated to lose, so there is no figure of its
    // own to state: the time away it was taking out of Capacity is the whole of
    // what it was doing in the plan.
    const absence = data.kind === "project" && data.subject.absence;
    if (absence) {
      lines.push("  An Absence Project contributes no FTE-day, so no Allocated " +
        words.allocated + ".");
    }
    const held = data.assignments.length;
    lines.push("  " + data.subject.name + "'s " + countText(held, "Assignment") + " " +
      (held === 1 ? words.one : words.many));
    if (data.kind === "person") {
      lines.push("  " + data.period.label + ": " + personAmount(before.person) +
        " FTE-days -> " + personAmount(after.person) + ", plan total " +
        figure(before.plan.allocated) + " -> " + figure(after.plan.allocated));
    } else if (!absence) {
      lines.push("  " + data.period.label + ": " + projectAmount(before.project) +
        " FTE-days -> " + projectAmount(after.project) + ", plan total " +
        figure(before.plan.allocated) + " -> " + figure(after.plan.allocated));
    }
  }

  // Capacity is the second figure, and only the one that moves is worth a line:
  // a Person takes their own capacity with them, and an Absence Project takes
  // the time away it was holding out of everyone's.
  if (Math.abs(before.plan.capacity - after.plan.capacity) > 1e-9) {
    lines.push("  Plan Capacity: " + figure(before.plan.capacity) + " -> " +
      figure(after.plan.capacity) + " FTE-days");
  }

  if (data.action === "archive") {
    lines.push("");
    lines.push("Further commands will not find this " + KIND_TITLES[data.kind] +
      " until it is restored.");
    lines.push("Bring it back with: " + restoreCommand(data) + ".");
  }

  lines.push("");
  if (!data.applied) {
    lines.push("Nothing written. Re-run with --apply.");
    return lines.join("\n") + "\n";
  }
  const back = data.readBack;
  lines.push("Applied through " + data.server + "; read back from its plan: " + back.name +
    " (" + back.id + ")" + (back.live
      ? " is in the live plan again."
      : " is out of the live plan and still in the file, archived."));
  lines.push("Undo: the " + data.action + " is one step back with the app's Undo control.");
  return lines.join("\n") + "\n";
}

// A count of working days: whole days read as whole, a half day as 0.5.
function dayCount(value) {
  const n = Math.round(Number(value) * 100) / 100;
  return Number.isFinite(n) ? String(n) : "-";
}

// The options one command does not take, refused before the plan is read: a
// read has no business with any of the write's options, and neither create
// takes the other's.
function taken(args, key) {
  if (key === "apply" || key === "dryRun") return args[key] === true;
  if (key === "over" || key === "under") return args[key] === true;
  if (ADO_ANSWER_FLAGS.indexOf(key) !== -1) return args[key] === true;
  if (key === "tags" || key === "untag" || key === "projects") return args[key].length > 0;
  return args[key] !== undefined;
}

function flagOf(key) {
  if (key === "tags") return "--tag";
  if (key === "projects") return "--project";
  if (key === "rate") return "--rate";
  if (key === "useExisting") return "--use-existing";
  if (key === "asCopy") return "--as-copy";
  if (key === "another") return "--another";
  return "--" + key;
}

function refuseOptions(args, keys, where) {
  keys.forEach(function (key) {
    if (!taken(args, key)) return;
    throw usage(args.command + " does not take " + flagOf(key) + "; " + where);
  });
}

// Where each narrow belongs, for the refusal that names it. A filter that
// cannot apply is refused rather than ignored: a silently ignored one answers
// a question nobody asked, and the answer looks complete while doing it.
const NARROW_WHERE = {
  location: "only the people command takes --location, a Person's own Location",
  tags: "only the people and projects commands take --tag, a subject's own tags",
  over: "only the people command takes --over: it reads Allocated against Capacity",
  under: "only the people command takes --under: it reads Allocated against Capacity",
  top: "only the people and projects commands take --top: a list has an order to cut, " +
    "one subject does not"
};

// A command as the refusal names it: `person add`, `projects`, `assignment move`.
function commandName(args) {
  return args.command + (args.subject.length > 0 ? " " + args.subject[0] : "");
}

// The read of one subject is already one thing, so it takes none of them, and
// says that rather than naming a command that would have taken the option.
const SUBJECT_ACTIONS = ["add", "copy", "archive", "restore"];

function narrowWhere(args, key) {
  const action = args.subject.length > 0 ? args.subject[0] : "";
  if ((args.command === "person" || args.command === "project") &&
      SUBJECT_ACTIONS.indexOf(action) === -1) {
    return "it is already one " + (args.command === "person" ? "Person" : "Project") +
      ", so there is nothing to narrow";
  }
  return NARROW_WHERE[key];
}

// --over, --under and --top cut a list, so only the two list reads take them. A
// write, a read of one subject, or the view - which reads settings rather than
// rows - refuses them before a plan is read or anything is written.
const CUT_OPTIONS = ["over", "under", "top"];
const WRITE_COMMANDS = ["assignment", "milestone", "holiday", "view", "ado"];

function refuseCut(args) {
  const takes = Object.prototype.hasOwnProperty.call(COMMANDS, args.command)
    ? COMMANDS[args.command].narrows
    : [];
  CUT_OPTIONS.forEach(function (key) {
    if (takes.indexOf(key) !== -1 || !taken(args, key)) return;
    throw usage(commandName(args) + " does not take " + flagOf(key) + "; " + narrowWhere(args, key));
  });
}

// The four flags that answer an import's offers belong to `ado import` alone: a
// plan write that took one would be a press nobody could connect to an offer.
function refuseAdoFlags(args) {
  if (args.command === "ado") return;
  ADO_ANSWER_FLAGS.forEach(function (key) {
    if (!taken(args, key)) return;
    throw usage(flagOf(key) + " answers an offer an import raises; only ado import takes it");
  });
}

// --location and --tag are a field of one write and a narrow of one read each,
// so a read that takes neither refuses them as well.
function refuseNarrowing(args, takes) {
  ["location", "tags"].forEach(function (key) {
    if (takes.indexOf(key) !== -1 || !taken(args, key)) return;
    throw usage(commandName(args) + " does not take " + flagOf(key) + "; " + narrowWhere(args, key));
  });
}

// The narrowing a read was asked for, or nothing at all when it was asked for
// none: an unfiltered answer then carries no filter and is unchanged.
function narrowRequest(args) {
  if (args.over && args.under) throw usage("--over and --under contradict each other; give one");
  const filter = {};
  if (args.location !== undefined) filter.location = args.location;
  if (args.tags.length > 0) filter.tags = args.tags.slice();
  if (args.over) filter.over = true;
  if (args.under) filter.under = true;
  if (args.top !== undefined) filter.top = topCount(args.top);
  return Object.keys(filter).length > 0 ? filter : undefined;
}

// --top is a whole number of rows from 1: a cut of nothing, or of half a Person,
// is a refusal rather than a quietly different answer.
function topCount(value) {
  const text = String(value).trim();
  if (!/^[0-9]+$/.test(text)) throw usage("--top needs a whole number, as in --top 3");
  const n = Number(text);
  if (n < 1) throw usage("--top needs a whole number of 1 or more");
  return n;
}

const READ_REFUSALS = ["person", "from", "to", "share", "name", "availability",
  "colour", "absence", "note", "kind", "date", "projects", "untag", "apply", "dryRun", "rate"];
const ASSIGNMENT_REFUSALS = ["name", "location", "availability", "rate", "colour", "absence", "note",
  "kind", "date", "tags", "untag", "projects"];
const PERSON_ADD_REFUSALS = ["person", "from", "to", "share", "name", "colour", "absence",
  "kind", "date", "untag", "projects"];
const PROJECT_ADD_REFUSALS = ["person", "from", "to", "share", "name", "location",
  "availability", "rate", "absence", "kind", "date", "untag", "projects"];
// A holiday is named by its Location, its date and its kind, and by nothing a
// Person, a Project or an Assignment is named by.
const HOLIDAY_REFUSALS = ["person", "from", "to", "share", "name", "location", "availability",
  "rate", "colour", "absence", "note", "tags", "untag", "projects"];
// A Milestone is named by its own name, and takes the six fields it has: a date,
// a colour, tags, a note and the Projects it relates to. Nothing a Person, an
// Assignment or a holiday is named by belongs here.
const MILESTONE_REFUSALS = ["person", "from", "to", "share", "name", "location", "availability",
  "rate", "kind", "absence", "untag"];
// A Person's edit takes the fields a Person holds, and a Project's the fields a
// Project holds: neither takes the other's, and neither renames by id.
const PERSON_EDIT_REFUSALS = ["person", "from", "to", "share", "colour", "absence", "kind",
  "date", "projects"];
// A Currency write names a code and nothing a record is named by.
const CURRENCY_REFUSALS = ["person", "from", "to", "share", "name", "location", "availability",
  "rate", "colour", "absence", "note", "tags", "untag", "projects", "kind", "date"];

function rejectForeignOptions(args) {
  refuseOptions(args, READ_REFUSALS, "the commands that change a plan do");
}

async function runAssignment(args) {
  const action = args.subject.length > 0 ? args.subject[0] : "";
  if (action === "") {
    throw usage("assignment needs an action; the actions are move, add, copy, " +
      "archive and restore: assignment move <project> --person <name>, or assignment add " +
      "<project> --person <name> --from <date> --to <date>");
  }
  if (action === "move") return runAssignmentMove(args);
  if (action === "add") return runAssignmentAdd(args);
  if (action === "copy") return runAssignmentCopy(args);
  if (action === "archive" || action === "restore") return runSubjectMove(args, action);
  throw usage('unknown assignment action "' + action + '"; the actions are move, add, ' +
    "copy, archive and restore");
}

async function runAssignmentMove(args) {
  const project = args.subject.slice(1).join(" ").trim();
  if (project === "") throw usage("assignment move needs a Project name");
  if (args.person === undefined) throw usage("assignment move needs --person <name>");
  if (args.apply && args.dryRun) throw usage("--apply and --dry-run contradict each other");
  refuseOptions(args, ASSIGNMENT_REFUSALS, "the commands that create a Person or a Project do");
  if (args.from === undefined && args.to === undefined && args.share === undefined) {
    throw usage("assignment move needs at least one of --from, --to or --share");
  }

  const resolved = resolvePlanFile(args.plan);
  const plan = loadPlan(resolved);
  const diff = query.assignmentMove(plan, {
    project: project,
    person: args.person,
    from: args.from,
    to: args.to,
    share: args.share,
    period: args.period
  });
  const data = Object.assign({
    command: "assignment",
    action: "move",
    planFile: resolved.path,
    planSource: resolved.source,
    applied: false
  }, diff);

  if (args.apply) {
    const base = serverBase();
    data.server = base;
    data.readBack = await applyMove(base, data, resolved.path);
    data.applied = true;
  }

  if (args.json) process.stdout.write(JSON.stringify(data, null, 2) + "\n");
  else process.stdout.write(renderAssignmentMove(data));
}

async function runAssignmentAdd(args) {
  const project = args.subject.slice(1).join(" ").trim();
  if (project === "") throw usage("assignment add needs a Project name");
  if (args.person === undefined) throw usage("assignment add needs --person <name>");
  if (args.from === undefined) throw usage("assignment add needs --from <date>");
  if (args.to === undefined) throw usage("assignment add needs --to <date>");
  if (args.apply && args.dryRun) throw usage("--apply and --dry-run contradict each other");
  refuseOptions(args, ASSIGNMENT_REFUSALS, "the commands that create a Person or a Project do");

  const resolved = resolvePlanFile(args.plan);
  const plan = loadPlan(resolved);
  const created = query.assignmentAdd(plan, {
    project: project,
    person: args.person,
    from: args.from,
    to: args.to,
    share: args.share,
    period: args.period
  });
  const data = Object.assign({
    command: "assignment",
    action: "add",
    planFile: resolved.path,
    planSource: resolved.source,
    applied: false
  }, created);

  if (args.apply) {
    const base = serverBase();
    data.server = base;
    data.readBack = await applyAdd(base, data, resolved.path);
    data.applied = true;
  }

  if (args.json) process.stdout.write(JSON.stringify(data, null, 2) + "\n");
  else process.stdout.write(renderAssignmentAdd(data));
}

/* --- one new Person and one new Project ---------------------------------- */

function rejectWriteFlags(args) {
  if (args.apply && args.dryRun) throw usage("--apply and --dry-run contradict each other");
}

async function runPersonAdd(args) {
  const name = args.subject.slice(1).join(" ").trim();
  if (name === "") throw usage("person add needs a name");
  rejectWriteFlags(args);
  refuseOptions(args, PERSON_ADD_REFUSALS, "the commands that create a Person or a Project do");

  const resolved = resolvePlanFile(args.plan);
  const plan = loadPlan(resolved);
  const created = query.personAdd(plan, {
    name: name,
    location: args.location,
    availability: args.availability,
    rate: args.rate,
    tags: args.tags,
    note: args.note,
    period: args.period
  });
  const data = Object.assign({
    command: "person",
    action: "add",
    planFile: resolved.path,
    planSource: resolved.source,
    applied: false
  }, created);

  if (args.apply) {
    const base = serverBase();
    data.server = base;
    data.readBack = await applyPersonAdd(base, data, resolved.path);
    data.applied = true;
  }

  if (args.json) process.stdout.write(JSON.stringify(data, null, 2) + "\n");
  else process.stdout.write(renderPersonAdd(data));
}

async function runProjectAdd(args) {
  const name = args.subject.slice(1).join(" ").trim();
  if (name === "") throw usage("project add needs a name");
  rejectWriteFlags(args);
  if (args.period !== undefined) {
    throw usage("project add does not take a period; a new Project starts with no Assignments");
  }
  refuseOptions(args, PROJECT_ADD_REFUSALS, "the commands that create a Person or a Project do");

  const resolved = resolvePlanFile(args.plan);
  const plan = loadPlan(resolved);
  const created = query.projectAdd(plan, {
    name: name,
    colour: args.colour,
    tags: args.tags,
    note: args.note
  });
  const data = Object.assign({
    command: "project",
    action: "add",
    planFile: resolved.path,
    planSource: resolved.source,
    applied: false
  }, created);

  if (args.apply) {
    const base = serverBase();
    data.server = base;
    data.readBack = await applyProjectAdd(base, data, resolved.path);
    data.applied = true;
  }

  if (args.json) process.stdout.write(JSON.stringify(data, null, 2) + "\n");
  else process.stdout.write(renderProjectAdd(data));
}

/* --- a copy of one Person, one Project or one Assignment ------------------ */

// What a copy does not take: every option that would set a field of the new
// record, and the period. A copy carries the record's own fields under the name
// the copy rule gives it, so there is nothing here to set differently, and
// nothing it counts.
const COPY_REFUSALS = ["period", "name", "location", "availability", "rate", "colour", "absence",
  "note", "kind", "date", "tags", "untag", "from", "to", "share", "projects"];
const RECORD_COPY_REFUSALS = ["person"].concat(COPY_REFUSALS);

const COPY_WHERE = "a copy carries the record's own fields and counts no figure";

// The preview and the write, for all three kinds: a copy is one shape, so a
// Person, a Project and an Assignment take the same road - the query module
// computes what would be created, and --apply sends that body to the app's own
// collection route and reads the plan back.
async function runCopy(args, request) {
  const resolved = resolvePlanFile(args.plan);
  const plan = loadPlan(resolved);
  const copied = query.copy(plan, request);
  const data = Object.assign({
    command: request.kind,
    action: "copy",
    planFile: resolved.path,
    planSource: resolved.source,
    applied: false
  }, copied);

  if (args.apply) {
    const base = serverBase();
    data.server = base;
    data.readBack = await applyCopy(base, data, resolved.path);
    data.applied = true;
  }

  if (args.json) process.stdout.write(JSON.stringify(data, null, 2) + "\n");
  else process.stdout.write(renderCopy(data));
}

async function runRecordCopy(args, kind) {
  const name = args.subject.slice(1).join(" ").trim();
  if (name === "") throw usage(kind + " copy needs a name");
  rejectWriteFlags(args);
  refuseOptions(args, RECORD_COPY_REFUSALS, COPY_WHERE);
  return runCopy(args, { kind: kind, subject: name });
}

async function runAssignmentCopy(args) {
  const project = args.subject.slice(1).join(" ").trim();
  if (project === "") throw usage("assignment copy needs a Project name");
  if (args.person === undefined) throw usage("assignment copy needs --person <name>");
  rejectWriteFlags(args);
  refuseOptions(args, COPY_REFUSALS, COPY_WHERE);
  return runCopy(args, { kind: "assignment", project: project, person: args.person });
}

/* --- one existing Person, and one existing Project, changed -------------- */

// The options an edit of a Person and of a Project each do not take: neither
// takes an Assignment's dates or Allocation, an archive's options or a
// holiday's kind, and a Person has no colour or absence flag to set while a
// Project has no Location and no Availability.
const PROJECT_EDIT_REFUSALS = ["person", "from", "to", "share", "location", "availability",
  "rate", "kind", "date", "projects"];

// Neither edit takes nothing at all: a command that names no field has no diff
// to show, and the refusal says which fields it does take.
function refuseEmptyEdit(args, flags) {
  const named = flags.some(function (key) { return taken(args, key); });
  if (!named) {
    throw usage(args.command + " edit needs at least one of " + flags.map(flagOf).join(", "));
  }
}

async function runRecordEdit(args, kind) {
  const name = args.subject.slice(1).join(" ").trim();
  if (name === "") throw usage(kind + " edit needs a name");
  rejectWriteFlags(args);
  const person = kind === "person";
  refuseOptions(args, person ? PERSON_EDIT_REFUSALS : PROJECT_EDIT_REFUSALS,
    person
      ? "a Person is a name, a Location, a Daily rate, an Availability, tags and a note"
      : "a Project is a name, a colour, an absence flag, tags and notes");
  refuseEmptyEdit(args, person
    ? ["name", "location", "availability", "rate", "note", "tags", "untag"]
    : ["name", "colour", "absence", "note", "tags", "untag"]);

  const resolved = resolvePlanFile(args.plan);
  const plan = loadPlan(resolved);
  const request = {
    subject: name,
    name: args.name,
    location: args.location,
    availability: args.availability,
    rate: args.rate,
    colour: args.colour,
    absence: args.absence,
    note: args.note,
    // A tag list that was not named is not the tool's to send: an empty list on
    // an edit would read as "no tags", which is the replacement --tag and
    // --untag exist to make impossible.
    tags: args.tags.length > 0 ? args.tags : undefined,
    untag: args.untag.length > 0 ? args.untag : undefined,
    period: args.period
  };
  const edit = person ? query.personEdit(plan, request) : query.projectEdit(plan, request);
  const data = Object.assign({
    command: kind,
    action: "edit",
    planFile: resolved.path,
    planSource: resolved.source,
    applied: false
  }, edit);

  if (args.apply) {
    const base = serverBase();
    data.server = base;
    data.readBack = person
      ? await applyPersonEdit(base, data, resolved.path)
      : await applyProjectEdit(base, data, resolved.path);
    data.applied = true;
  }

  if (args.json) process.stdout.write(JSON.stringify(data, null, 2) + "\n");
  else process.stdout.write(renderRecordEdit(data));
}

/* --- one new Milestone, and one edited ----------------------------------- */

// `milestone add` creates one and `milestone edit` moves one. There is no third
// action and no flag: a Milestone has no archived state, so a removal would be
// the app's own destruction route, and nothing here can reach it.
async function runMilestone(args) {
  const action = args.subject[0];
  const name = args.subject.slice(1).join(" ").trim();
  if (name === "") throw usage("milestone " + action + " needs a name");
  rejectWriteFlags(args);
  refuseOptions(args, MILESTONE_REFUSALS,
    "a Milestone is a name, a date, a colour, tags, a note and its Projects");
  if (args.period !== undefined) {
    throw usage("milestone " + action + " does not take a period; a Milestone is an annotation " +
      "and no figure counts it");
  }
  if (action === "add" && args.date === undefined) {
    throw usage("milestone add needs --date <date>");
  }
  if (action === "edit" && args.date === undefined && args.colour === undefined &&
      args.note === undefined && args.tags.length === 0 && args.projects.length === 0) {
    throw usage("milestone edit needs at least one of --date, --colour, --tag, --project or --note");
  }

  const resolved = resolvePlanFile(args.plan);
  const plan = loadPlan(resolved);
  // An edit that names no tag and no Project keeps the ones the Milestone
  // holds: an empty list here means "not named", which is why the parser's own
  // empty list is passed as nothing at all.
  const answer = action === "add"
    ? query.milestoneAdd(plan, {
      name: name,
      date: args.date,
      colour: args.colour,
      tags: args.tags,
      note: args.note,
      projects: args.projects
    })
    : query.milestoneEdit(plan, {
      subject: name,
      date: args.date,
      colour: args.colour,
      tags: args.tags.length > 0 ? args.tags : undefined,
      note: args.note,
      projects: args.projects.length > 0 ? args.projects : undefined
    });
  const data = Object.assign({
    command: "milestone",
    action: action,
    planFile: resolved.path,
    planSource: resolved.source,
    applied: false
  }, answer);

  if (args.apply) {
    const base = serverBase();
    data.server = base;
    data.readBack = action === "add"
      ? await applyMilestoneAdd(base, data, resolved.path)
      : await applyMilestoneEdit(base, data, resolved.path);
    data.applied = true;
  }

  if (args.json) process.stdout.write(JSON.stringify(data, null, 2) + "\n");
  else process.stdout.write(action === "add" ? renderMilestoneAdd(data) : renderMilestoneEdit(data));
}

/* --- archiving and restoring --------------------------------------------- */

// The options the archive and the restore do not take: an Assignment is named
// by its Project and --person, and neither direction changes a date or an
// Allocation. --apply and --dry-run are theirs, as they are every write's.
const ASSIGNMENT_ARCHIVE_REFUSALS = ASSIGNMENT_REFUSALS.concat(["from", "to", "share"]);
const RECORD_ARCHIVE_REFUSALS = ["person", "from", "to", "share", "name", "location",
  "availability", "rate", "colour", "absence", "note", "kind", "date", "tags", "untag", "projects"];

// The six commands are one command with two directions and three collections:
// the same preview-then-apply, the same refusals and the same read back.
async function runSubjectMove(args, action) {
  const kind = args.command;
  const name = args.subject.slice(1).join(" ").trim();
  if (kind === "assignment") {
    if (name === "") throw usage("assignment " + action + " needs a Project name");
    if (args.person === undefined) throw usage("assignment " + action + " needs --person <name>");
    refuseOptions(args, ASSIGNMENT_ARCHIVE_REFUSALS,
      "an archive or a restore changes no date and no Allocation");
  } else {
    if (name === "") throw usage(kind + " " + action + " needs a name");
    refuseOptions(args, RECORD_ARCHIVE_REFUSALS,
      "an archive or a restore changes nothing but which records are in the plan");
  }
  rejectWriteFlags(args);

  const resolved = resolvePlanFile(args.plan);
  const plan = loadPlan(resolved);
  const request = {
    kind: kind,
    subject: name,
    project: kind === "assignment" ? name : undefined,
    person: args.person,
    period: args.period
  };
  const answer = action === "archive" ? query.archive(plan, request) : query.restore(plan, request);
  const data = Object.assign({
    command: kind,
    action: action,
    planFile: resolved.path,
    planSource: resolved.source,
    applied: false
  }, answer);

  if (args.apply) {
    const base = serverBase();
    data.server = base;
    data.readBack = action === "archive"
      ? await applyArchive(base, data, resolved.path)
      : await applyRestore(base, data, resolved.path);
    data.applied = true;
  }

  if (args.json) process.stdout.write(JSON.stringify(data, null, 2) + "\n");
  else process.stdout.write(renderSubjectMove(data));
}

/* --- the plan's Currency ------------------------------------------------ */

async function runPlanCurrency(args) {
  const code = args.subject.slice(1).join(" ").trim();
  if (code === "") {
    throw usage("plan currency needs a code: USD, CHF or EUR");
  }
  rejectWriteFlags(args);
  refuseOptions(args, CURRENCY_REFUSALS,
    "a Currency write names one of USD, CHF and EUR, and nothing else");
  const resolved = resolvePlanFile(args.plan);
  const plan = loadPlan(resolved);
  const change = query.planCurrency(plan, { currency: code });
  const data = Object.assign({
    command: "plan",
    action: "currency",
    planFile: resolved.path,
    planSource: resolved.source,
    applied: false
  }, change);
  if (args.apply) {
    const base = serverBase();
    data.server = base;
    data.readBack = await applyPlanCurrency(base, data, resolved.path);
    data.applied = true;
  }
  if (args.json) process.stdout.write(JSON.stringify(data, null, 2) + "\n");
  else process.stdout.write(renderPlanCurrency(data));
}

/* --- one holiday date, added or removed ---------------------------------- */

// The Location is every word before the last one, so a Location with a space in
// it stays one Location and the date is always unambiguous.
async function runHoliday(args) {
  const action = args.subject[0];
  const words = args.subject.slice(1);
  if (words.length < 2) {
    throw usage("holiday " + action + " needs a Location and a date, as holiday " + action +
      " Berlin 2026-12-24");
  }
  const date = words[words.length - 1];
  const location = words.slice(0, -1).join(" ").trim();
  if (location === "") throw usage("holiday " + action + " needs a Location before the date");
  rejectWriteFlags(args);
  refuseOptions(args, HOLIDAY_REFUSALS,
    "a holiday is a Location, a date and a kind, and nothing else");
  if (action === "remove" && args.kind !== undefined) {
    throw usage("holiday remove does not take --kind: a holiday date is removed as it is " +
      "stored, and adding it again with --kind records it as that kind");
  }

  const resolved = resolvePlanFile(args.plan);
  const plan = loadPlan(resolved);
  const change = query.holidayChange(plan, {
    action: action,
    location: location,
    date: date,
    kind: args.kind,
    period: args.period
  });
  const data = Object.assign({
    command: "holiday",
    planFile: resolved.path,
    planSource: resolved.source,
    applied: false
  }, change);

  if (args.apply) {
    const base = serverBase();
    data.server = base;
    data.readBack = await applyHoliday(base, data, resolved.path);
    data.applied = true;
  }

  if (args.json) process.stdout.write(JSON.stringify(data, null, 2) + "\n");
  else process.stdout.write(renderHoliday(data));
}

/* --- the running app, for the one write ---------------------------------- */

const DEFAULT_SERVER = "http://localhost:4173";
const SERVER_TIMEOUT_MS = 5000;

// Where the app serves: PACT_URL when it is set, else the port the app prints.
function serverBase() {
  const env = process.env.PACT_URL;
  const raw = typeof env === "string" && env.trim() !== "" ? env.trim() : DEFAULT_SERVER;
  let url = null;
  try {
    url = new URL(raw);
  } catch (_) {
    url = null;
  }
  if (!url || (url.protocol !== "http:" && url.protocol !== "https:")) {
    throw new CliError('PACT_URL is not an http address: "' + raw + '"', "no-server", 1,
      "it is where the app serves, such as " + DEFAULT_SERVER);
  }
  return raw.replace(/\/+$/, "");
}

// Nothing answered, or nothing answered in time. A short, actionable error
// rather than the fetch failure: the fix is always to start the app.
function unreachable(base, err) {
  const code = err && err.cause && err.cause.code ? err.cause.code : "";
  const why = err && err.name === "TimeoutError"
    ? "it did not answer within " + SERVER_TIMEOUT_MS / 1000 + "s"
    : code === "ECONNREFUSED" ? "nothing is listening there"
      : "the request failed: " + (err && err.message ? err.message : String(err));
  return new CliError("no PACT server at " + base + " (" + why + ")", "no-server", 1,
    "the view is read there and --apply writes there: start it with node server.mjs, " +
    "or set PACT_URL to where it serves");
}

async function ask(base, method, route, body) {
  const options = { method: method, signal: AbortSignal.timeout(SERVER_TIMEOUT_MS) };
  // Every write declares JSON, even a bodyless one, because the server refuses
  // an API write that does not.
  if (method !== "GET" || body !== undefined) {
    options.headers = { "content-type": "application/json" };
  }
  if (body !== undefined) {
    options.body = JSON.stringify(body);
  }
  let response;
  let text;
  try {
    response = await fetch(base + route, options);
    text = await response.text();
  } catch (err) {
    throw unreachable(base, err);
  }
  let payload = null;
  try {
    payload = text.trim() === "" ? null : JSON.parse(text);
  } catch (_) {
    payload = null;
  }
  if (!response.ok) {
    const said = payload && typeof payload.error === "string" ? payload.error : "HTTP " + response.status;
    const error = new CliError("the app refused " + method + " " + route + ": " + said,
      "server-refused", 1);
    // The refusal's own body travels with the error, because an offer is a field
    // there and a caller that has to answer one must not parse it out of a
    // sentence.
    error.payload = payload;
    throw error;
  }
  return payload;
}

// Symlinks resolved when the path exists, so two spellings of one file compare
// equal; the resolved absolute path otherwise.
function realPath(filePath) {
  try {
    return fs.realpathSync(filePath);
  } catch (_) {
    return path.resolve(filePath);
  }
}

// The app has its own active plan file, and writing through it would change
// whichever plan it holds. This is the check that makes the write safe: prove
// the app has the file this command read, and refuse rather than guess.
async function requireSamePlan(base, planPath) {
  const state = await ask(base, "GET", "/api/plan-file");
  if (!state || typeof state.path !== "string" || state.path === "") {
    throw new CliError("the app at " + base + " did not say which plan it holds", "plan-mismatch", 1,
      "nothing was written");
  }
  const theirs = realPath(state.path);
  const mine = realPath(planPath);
  if (theirs !== mine) {
    throw new CliError("refusing to write: the app at " + base + " has a different plan open",
      "plan-mismatch", 1,
      "it holds " + theirs + ", this command read " + mine +
      "; pass --plan " + theirs + ", or open this plan in the app");
  }
}

// The write: the same route and body the interface sends for a drag or a panel
// save, then a read back of the app's plan. A write is done when the plan shows
// it, never when the request returned 200.
async function applyMove(base, diff, planPath) {
  await requireSamePlan(base, planPath);
  const route = "/api/assignments/" + encodeURIComponent(diff.assignment.id);
  await ask(base, "PATCH", route, diff.change);
  const plan = await ask(base, "GET", "/api/plan");
  const landed = ((plan && plan.assignments) || []).find(function (assignment) {
    return assignment.id === diff.assignment.id;
  });
  if (!landed) {
    throw new CliError("the write did not land: the app's plan holds no Assignment " +
      diff.assignment.id, "write-lost", 1,
      "the app is the authority here: read the Assignment there before trying again");
  }
  if (landed.start !== diff.after.start || landed.end !== diff.after.end ||
      landed.share !== diff.after.share) {
    throw new CliError("the write did not land: the app's plan holds " + landed.start + " to " +
      landed.end + " at " + landed.share + "%, not " + diff.after.start + " to " +
      diff.after.end + " at " + diff.after.share + "%", "write-lost", 1,
      "the app is the authority here: read the Assignment there before trying again");
  }
  return { start: landed.start, end: landed.end, share: landed.share };
}

// One record's edit: the app's own PATCH on the record with the fields the diff
// showed and nothing else, then a read back of the plan, which must hold every
// one of them. The record is found by id, so an edit can never write a second
// record by mistake. A Milestone, a Person and a Project are all verified by
// this one rule.
async function applyRecordEdit(base, edit, planPath, kind, holds, describe) {
  await requireSamePlan(base, planPath);
  const id = edit.subject.id;
  await ask(base, "PATCH", recordRoute(kind, id), edit.change);
  const plan = await ask(base, "GET", "/api/plan");
  const landed = findRecord(plan, kind, id);
  if (!landed) {
    throw new CliError("the write did not land: the app's plan holds no " + KIND_TITLES[kind] +
      " " + id, "write-lost", 1,
      "the app is the authority here: read the " + KIND_TITLES[kind] + " there before trying again");
  }
  if (!holds(landed, edit.change)) {
    throw new CliError("the write did not land: the app's plan holds " + describe(landed) +
      ", not " + describe(Object.assign({}, edit.subject, edit.change)), "write-lost", 1,
      "the app is the authority here: read the " + KIND_TITLES[kind] + " there before trying again");
  }
  return landed;
}

// A Person's and a Project's edit: one PATCH on the record's own route, and the
// plan read back holding every field the diff named.
async function applyPersonEdit(base, edit, planPath) {
  return personRecord(await applyRecordEdit(base, edit, planPath, "person", personHolds,
    personDescription));
}

async function applyProjectEdit(base, edit, planPath) {
  return projectRecord(await applyRecordEdit(base, edit, planPath, "project", projectHolds,
    projectDescription));
}

// The creation: the app's own POST, then a read back of its plan. The reply
// names the record the server minted; the write is done when that record is in
// the plan the tool reads, holding what was asked for, never when the request
// returned 201. One read back serves every creation, so a Person, a Project and
// an Assignment are all verified by the same rule - the one an edit is verified
// by, which is why it is handed the body the request carried.
async function readBackCreate(base, route, collection, create, cleanName, holds, describe) {
  const reply = await ask(base, "POST", route, create);
  const plan = await ask(base, "GET", "/api/plan");
  const landed = ((plan && plan[collection]) || []).find(function (record) {
    return record.id === reply.id;
  });
  if (!landed) {
    throw new CliError("the creation did not land: the app's plan holds no " + cleanName + " " +
      reply.id, "write-lost", 1,
      "the app is the authority here: read the plan there before trying again");
  }
  if (!holds(landed, create)) {
    throw new CliError("the creation did not land: the app's plan holds " + describe(landed) +
      ", not " + describe(create), "write-lost", 1,
      "the app is the authority here: read the plan there before trying again");
  }
  return landed;
}

// A creation's tags are a set: the store sorts them by its own rule, so what a
// read back compares is the tags asked for, not the order they came back in.
function sameTags(a, b) {
  const left = (Array.isArray(a) ? a : []).slice().sort();
  const right = (Array.isArray(b) ? b : []).slice().sort();
  return left.length === right.length && left.every(function (tag, i) { return tag === right[i]; });
}

function tagsText(tags) {
  return Array.isArray(tags) && tags.length > 0 ? tags.join(", ") : "no tags";
}

// Whether a Person in the app's plan holds every field this command named. A
// field left out is not the tool's to pin, which is what lets one rule verify a
// creation - whose body carries every field - and an edit - whose patch carries
// only the ones that differ. The tags are a set, because the store sorts them.
function rateOfRecord(record) {
  const value = record && record.dailyRate;
  return Number.isInteger(value) && value >= 1 && value <= 9999 ? value : null;
}

function personHolds(record, asked) {
  return (asked.name === undefined || record.name === asked.name) &&
    (asked.location === undefined || record.location === asked.location) &&
    (asked.availability === undefined || record.availability === asked.availability) &&
    (asked.dailyRate === undefined || rateOfRecord(record) === asked.dailyRate) &&
    (asked.note === undefined || String(record.note || "") === String(asked.note)) &&
    (asked.tags === undefined || sameTags(record.tags, asked.tags));
}

function personDescription(record) {
  const rate = rateOfRecord(record);
  return '"' + record.name + '" in ' + (record.location || "no Location") + " at " +
    record.availability + "% with " + tagsText(record.tags) +
    (rate === null ? " and no Daily rate" : " and a Daily rate of " + rate);
}

function personRecord(record) {
  return {
    id: record.id,
    name: record.name,
    location: record.location,
    availability: record.availability,
    dailyRate: rateOfRecord(record),
    tags: Array.isArray(record.tags) ? record.tags.slice() : [],
    note: typeof record.note === "string" ? record.note : ""
  };
}

// The same rule for a Project, whose notes and absence flag are its own: a
// colour the tool named must come back as named, and one the server chose is not
// the tool's to pin.
function projectHolds(record, asked) {
  return (asked.name === undefined || record.name === asked.name) &&
    (asked.notes === undefined || String(record.notes || "") === String(asked.notes)) &&
    (asked.colour === undefined || record.colour === asked.colour) &&
    (asked.absence === undefined || record.absence === asked.absence) &&
    (asked.tags === undefined || sameTags(record.tags, asked.tags));
}

function projectDescription(record) {
  return '"' + record.name + '" in colour slot ' +
    (record.colour === undefined ? "unset" : record.colour) + " with " + tagsText(record.tags);
}

function projectRecord(record) {
  return {
    id: record.id,
    name: record.name,
    colour: record.colour,
    notes: typeof record.notes === "string" ? record.notes : "",
    tags: Array.isArray(record.tags) ? record.tags.slice() : [],
    absence: record.absence === true
  };
}

async function applyAdd(base, add, planPath) {
  await requireSamePlan(base, planPath);
  const asked = add.create;
  const landed = await readBackCreate(base, "/api/assignments", "assignments", asked, "Assignment",
    assignmentHolds, assignmentDescription);
  return {
    id: landed.id,
    project: add.assignment.project,
    person: add.assignment.person,
    start: landed.start,
    end: landed.end,
    share: landed.share
  };
}

// Whether an Assignment in the app's plan holds every field a creation named. A
// field left out is not the tool's to pin, which is what lets one rule verify a
// creation and a copy whose body carries tags and a note as well as the dates.
function assignmentHolds(record, asked) {
  return (asked.projectId === undefined || record.projectId === asked.projectId) &&
    (asked.personId === undefined || record.personId === asked.personId) &&
    (asked.start === undefined || record.start === asked.start) &&
    (asked.end === undefined || record.end === asked.end) &&
    (asked.share === undefined || record.share === asked.share) &&
    (asked.note === undefined || String(record.note || "") === String(asked.note)) &&
    (asked.tags === undefined || sameTags(record.tags, asked.tags));
}

function assignmentDescription(record) {
  return record.projectId + " / " + record.personId + " from " + record.start +
    " to " + record.end + " at " + record.share + "%";
}

function assignmentRecord(record) {
  return {
    id: record.id,
    projectId: record.projectId,
    personId: record.personId,
    start: record.start,
    end: record.end,
    share: record.share,
    tags: Array.isArray(record.tags) ? record.tags.slice() : [],
    note: typeof record.note === "string" ? record.note : ""
  };
}

async function applyPersonAdd(base, add, planPath) {
  await requireSamePlan(base, planPath);
  const landed = await readBackCreate(base, "/api/people", "people", add.create, "Person",
    personHolds, personDescription);
  return personRecord(landed);
}

// Whether a Milestone in the app's plan holds every field this command named.
// A field left out is not the tool's to pin, so a colour the server chose and a
// note nobody changed are both passed over; the two lists are sets, because the
// store sorts tags and the related Projects are a set of ids.
function milestoneHolds(record, asked) {
  if (asked.name !== undefined && record.name !== asked.name) return false;
  if (asked.date !== undefined && record.date !== asked.date) return false;
  if (asked.colour !== undefined && record.colour !== asked.colour) return false;
  if (asked.notes !== undefined && String(record.notes || "") !== String(asked.notes)) return false;
  if (asked.tags !== undefined && !sameTags(record.tags, asked.tags)) return false;
  if (asked.projectIds !== undefined && !sameTags(record.projectIds, asked.projectIds)) return false;
  return true;
}

// What a read back or a refusal says a Milestone holds, so a lost write names
// the plan it found rather than only the plan it asked for.
function milestoneDescription(record) {
  const related = Array.isArray(record.projectIds) ? record.projectIds.length : 0;
  return '"' + record.name + '" on ' + record.date + " in colour slot " +
    (record.colour === undefined ? "unset" : record.colour) + " with " + tagsText(record.tags) +
    " and " + (related === 0 ? "no related Project" : countText(related, "related Project"));
}

function milestoneRecord(record) {
  return {
    id: record.id,
    name: record.name,
    date: record.date,
    colour: record.colour,
    tags: Array.isArray(record.tags) ? record.tags.slice() : [],
    notes: typeof record.notes === "string" ? record.notes : "",
    projectIds: Array.isArray(record.projectIds) ? record.projectIds.slice() : []
  };
}

// The creation: the app's own POST /api/milestones, then a read back of its
// plan. The reply names the Milestone the server minted, and the creation is
// done when the plan the tool reads holds that record with the name, the date,
// the tags, the note and the related Projects asked for - and the colour, only
// where one was named.
async function applyMilestoneAdd(base, add, planPath) {
  await requireSamePlan(base, planPath);
  const asked = add.create;
  const landed = await readBackCreate(base, "/api/milestones", "milestones", asked, "Milestone",
    function (record) { return milestoneHolds(record, asked); },
    milestoneDescription);
  return milestoneRecord(landed);
}

// The edit: the app's own PATCH /api/milestones/<id> with the fields the diff
// showed and nothing else, then a read back of the plan, which must hold every
// one of them.
async function applyMilestoneEdit(base, edit, planPath) {
  const landed = await applyRecordEdit(base, edit, planPath, "milestone", milestoneHolds,
    milestoneDescription);
  return milestoneRecord(landed);
}

async function applyProjectAdd(base, add, planPath) {
  await requireSamePlan(base, planPath);
  const landed = await readBackCreate(base, "/api/projects", "projects", add.create, "Project",
    projectHolds, projectDescription);
  return projectRecord(landed);
}

// A copy's write: the app's own POST on the copy's collection with the body the
// preview showed, then the plan read back and the new record found by the id the
// server minted, holding every field the preview claimed. The copy is a
// creation, so the record it came from is beside it in the plan, untouched - the
// proof of that is the plan's own, and nothing here writes to it.
async function applyCopy(base, copy, planPath) {
  await requireSamePlan(base, planPath);
  const kind = copy.kind;
  const collection = collectionOf(kind);
  const landed = await readBackCreate(base, "/api/" + collection, collection, copy.create,
    KIND_TITLES[kind],
    kind === "person" ? personHolds : kind === "project" ? projectHolds : assignmentHolds,
    kind === "person" ? personDescription
      : kind === "project" ? projectDescription : assignmentDescription);
  if (kind === "person") return personRecord(landed);
  if (kind === "project") return projectRecord(landed);
  return assignmentRecord(landed);
}

// The collection a kind of record lives in, in the API and in the plan alike.
function collectionOf(kind) {
  if (kind === "person") return "people";
  if (kind === "project") return "projects";
  if (kind === "milestone") return "milestones";
  return "assignments";
}

// The one record's route in the API: the collection route the interface itself
// writes for a Person, a Project and an Assignment.
function recordRoute(kind, id) {
  return "/api/" + collectionOf(kind) + "/" + encodeURIComponent(id);
}

// What a read back calls the record it went looking for: the Person's or the
// Project's name, or the Assignment's Project and Person.
function recordLabel(move) {
  if (move.kind === "assignment") return move.subject.project + " / " + move.subject.person;
  return move.subject.name;
}

function findRecord(plan, kind, id) {
  return ((plan && plan[collectionOf(kind)]) || []).find(function (record) {
    return record.id === id;
  }) || null;
}

// The archive: the app's own DELETE on the record, which has always been the
// archive rather than a deletion, so the bare DELETE is not the destruction
// route and this tool has no way to reach that one. The read back asks two
// questions, because "gone from the plan" alone cannot tell an archive from a
// deletion: the live plan must not hold the record any more, and the archive
// view must hold it, marked archived. A record answering neither was deleted.
async function applyArchive(base, move, planPath) {
  await requireSamePlan(base, planPath);
  const id = move.subject.id;
  await ask(base, "DELETE", recordRoute(move.kind, id));
  if (findRecord(await ask(base, "GET", "/api/plan"), move.kind, id)) {
    throw new CliError("the archive did not land: the app's live plan still holds " + id,
      "write-lost", 1,
      "the app is the authority here: read this record there before trying again");
  }
  const kept = findRecord(await ask(base, "GET", "/api/plan?archived=1"), move.kind, id);
  if (!kept || kept.archived !== true) {
    throw new CliError("the archive did not land: the app's file does not hold " + id +
      " as archived, so the record is gone from the plan rather than archived",
      "write-lost", 1, "read the plan in the app before doing anything else");
  }
  return { id: id, name: recordLabel(move), archived: true, live: false };
}

// The restore: the app's own PATCH that sets archived back to false, the same
// request the Restore control sends, then a read back of the live plan, which
// must hold the record again.
async function applyRestore(base, move, planPath) {
  await requireSamePlan(base, planPath);
  const id = move.subject.id;
  await ask(base, "PATCH", recordRoute(move.kind, id), { archived: false });
  const live = findRecord(await ask(base, "GET", "/api/plan"), move.kind, id);
  if (!live || live.archived === true) {
    throw new CliError("the restore did not land: the app's live plan does not hold " + id,
      "write-lost", 1,
      "the app is the authority here: read this record there before trying again");
  }
  return { id: id, name: recordLabel(move), archived: false, live: true };
}

// Which Locations the holidays the app holds and the ones this command sent
// disagree about, so a failed read back says where to look rather than only
// that something moved. The map is keyed by the Location's spelling, so two
// spellings of one Location read as two, which is what differs.
function holidayDiff(stored, expected) {
  const byLocation = function (list) {
    const map = new Map();
    (list || []).forEach(function (group) {
      const name = group && typeof group.location === "string" ? group.location : "";
      map.set(name, JSON.stringify(group));
    });
    return map;
  };
  const sent = byLocation(expected);
  const held = byLocation(stored);
  const names = new Set(Array.from(sent.keys()).concat(Array.from(held.keys())));
  const differ = Array.from(names).filter(function (name) {
    return sent.get(name) !== held.get(name);
  });
  if (differ.length === 0) return "the same Locations, but in a different order";
  return "the Locations that differ: " + differ.map(function (name) {
    return name === "" ? "(no Location)" : name;
  }).join(", ");
}

// The holiday write, and the proof of the rebuild. The app has one holiday
// write, setHolidays, which replaces every Location's dates at once, so this
// sends the whole list rebuilt from a read taken moments before - and then asks
// the app's plan for that exact array back: every group, every date, in order.
// Equal arrays are what make "exactly one date changed and no other Location
// was touched" a measured fact rather than a hope. The rest of the safety - the
// validation, the atomic write, the changed-underneath guard and the undo step -
// is the app's, because the route and the body are the app's own.
async function applyHoliday(base, change, planPath) {
  await requireSamePlan(base, planPath);
  await ask(base, "PATCH", "/api/plan", change.change);
  const plan = await ask(base, "GET", "/api/plan");
  const stored = (plan && plan.holidays) || [];
  const expected = change.change.holidays;
  if (JSON.stringify(stored) !== JSON.stringify(expected)) {
    throw new CliError("the write did not land: the app's plan holds different holidays from " +
      "the ones this command sent (" + holidayDiff(stored, expected) + ")", "write-lost", 1,
      "the app is the authority here: read the holidays in the app before trying again");
  }
  const kept = query.holidays(plan).holidays.find(function (group) {
    return group.location === change.location;
  });
  return { location: change.location, dates: kept ? kept.dates : [] };
}

async function applyPlanCurrency(base, change, planPath) {
  await requireSamePlan(base, planPath);
  await ask(base, "PATCH", "/api/plan", change.change);
  const plan = await ask(base, "GET", "/api/plan");
  const stored = plan && typeof plan.currency === "string" ? plan.currency : "";
  if (stored !== change.after) {
    throw new CliError("the write did not land: the app's plan holds Currency " +
      (stored || "(none)") + " rather than " + change.after, "write-lost", 1,
      "the app is the authority here: read the plan in the app before trying again");
  }
  return { currency: stored };
}

/* --- the view, and how it looks ------------------------------------------ */

// Where the app's plan file came from, said the way it was chosen. The app's
// own state names the source "env", "config" or "default"; a read that
// resolves its own path says "--plan" or "PACT_DATA". Either way the sentence
// is the same, so a reader is never told two words for one thing.
function viewSourceText(source) {
  if (source === "PACT_DATA" || source === "env") return " (PACT_DATA)";
  if (source === "config") return " (chosen in the app)";
  if (source === "default") return " (default)";
  return "";
}

// The app's plan-file state as the tool's own planSource speaks it.
function appPlanSource(source) {
  if (source === "env") return "PACT_DATA";
  return source === "config" ? "config" : "default";
}

function onOff(value) {
  return value ? "on" : "off";
}

// The four Grid spacings, in the Zooms' own order, because each is its own
// stored width and the read shows all four.
function spacingText(spacing) {
  return ["day", "week", "sprint", "month"].map(function (zoom) {
    return zoom + " " + spacing[zoom];
  }).join(" / ");
}

// The overlays, in the order the Settings menu lists them, so the read and the
// menu are read in one order.
function overlaysText(view) {
  return [
    "weekends " + onOff(view.weekends),
    "holidays " + onOff(view.holidays),
    "milestones " + onOff(view.milestones),
    "availability lines " + onOff(view.availabilityLines),
    "assignments " + onOff(view.assignments),
    "dividers " + onOff(view.dividers),
    "minimap " + onOff(view.minimap),
    "marker " + onOff(view.marker),
    "ADO marks " + onOff(view.adoMarks)
  ].join(", ");
}

// The cadence as the three rules it is: where its first sprint starts, how long
// the default length is, and what it names them - never the derived chain, which
// is a drawing rather than a setting.
function cadenceText(cadence) {
  if (!cadence) return "none: the plan defines no sprints, so the Sprint zoom names none";
  const firstName = cadence.namePrefix + cadence.nameNumber;
  return "first sprint " + firstName + " starts " + cadence.start + ", " + cadence.length +
    " days each, named \"" + firstName + "\", \"" + cadence.namePrefix +
    (Number(cadence.nameNumber) + 1) + "\", ...";
}

// One list's sort, in the menu's own words: the key's label and the direction.
function sortText(kind, sort) {
  if (!sort) return "none";
  const def = findSortKey(kind, sort.key);
  return (def ? def.label : sort.key) + ", " + directionLabel(sort.direction).toLowerCase();
}

// A labelled row whose value is longer than one line: the value wraps at a
// comma and the continuation lines up under the first word, so a list of
// overlays reads as a list rather than as a paragraph.
function wrappedPair(label, width, value, maxWidth) {
  const indent = " ".repeat(width + 2);
  const items = value.split(", ");
  const lines = [];
  let line = [];
  items.forEach(function (item) {
    if (line.length > 0 && indent.length + line.concat(item).join(", ").length > maxWidth) {
      lines.push(line.join(", ") + ",");
      line = [item];
    } else {
      line = line.concat(item);
    }
  });
  if (line.length > 0) lines.push(line.join(", "));
  return [label.padEnd(width) + "  " + lines[0]].concat(
    lines.slice(1).map(function (rest) { return indent + rest; }));
}

// A setting's value as a reader says it: the store's own word for a toggle, a
// sort in the menu's words, and the value itself for everything else.
function settingValueText(key, value) {
  if (key.indexOf("sort.") === 0) return sortText(key.slice(5), value);
  if (key === "reportView") return reportViewLabel(value);
  if (typeof value === "boolean") return onOff(value);
  if (value === null || value === undefined) return "none";
  return String(value);
}

// The value as the command that stores it spells it: a sort keeps its key and
// direction, which the read's label would not give back.
function settingToken(key, value) {
  if (key.indexOf("sort.") === 0) {
    return value === null ? "none" : value.key + " " + (value.direction === "desc" ? "desc" : "asc");
  }
  if (typeof value === "boolean") return onOff(value);
  return String(value);
}

function viewSetCommand(key, value) {
  return "node bin/pact.mjs view set " + key + " " + settingToken(key, value) + " --apply";
}

function renderView(data) {
  const view = data.view;
  const header = [
    ["Plan file", data.planFile + viewSourceText(data.planSource)],
    ["Open", data.open]
  ];
  const rows = [
    ["Plan", data.period.label + ", step " + data.step + "%"],
    ["Currency", data.currency || "USD"],
    ["Cadence", cadenceText(data.cadence)],
    ["Grid", "zoom " + view.zoom + ", row height " + view.rowHeight + ", spacing " +
      spacingText(view.gridSpacing)],
    ["Overlays", overlaysText(view)],
    ["Palette", view.palette],
    ["Block label", view.blockLabel],
    ["Stack value", view.stackValue],
    ["Report", "zoom " + view.reportZoom + ", " + reportViewLabel(view.reportView) +
      ", by-project " + view.reportProjectMeasure + ", " + view.reportProjectMode +
      ", by-person " + view.reportPersonMeasure +
      ", by-tag " + view.reportTagMeasure + ", " + view.reportTagMode +
      ", level " + view.reportTagLevel +
      ", catalog " + view.reportCatalogMode + ", catalog-level " + view.reportCatalogLevel +
      ", matrix " + view.reportMatrixLevel],
    ["Sort", "projects: " + sortText("projects", view.sort.projects) + ", people: " +
      sortText("people", view.sort.people)],
    ["Rail", view.stackCollapsed ? "folded away" : "open"]
  ];
  // One column for the whole block, header included, so a label and its value
  // line up whichever row a reader is on.
  const width = header.concat(rows).reduce(function (most, row) {
    return Math.max(most, row[0].length);
  }, 0);
  const lines = header.map(function (row) { return row[0].padEnd(width) + "  " + row[1]; });
  lines.push("");
  rows.forEach(function (row) {
    if (row[0] === "Overlays") lines.push.apply(lines, wrappedPair(row[0], width, row[1], 76));
    else lines.push(row[0].padEnd(width) + "  " + row[1]);
  });
  lines.push("");
  lines.push("These are the app's own Saved settings, kept in its Config beside the app");
  lines.push("rather than beside the plan file. The period, the Step, the Currency and the");
  lines.push("cadence are the plan's, and the only rows here that travel with it. The Filter and the Marker's");
  lines.push("date are session-only and are not stored at all. None of it changes a figure or");
  lines.push("a plan record.");
  return lines.join("\n") + "\n";
}

function renderViewSet(data) {
  // Where the app serves, spelled as the read spells it, and in its column.
  const lines = ["Open".padEnd(9) + "  " + data.open];
  lines.push("");
  lines.push("Saved setting");
  lines.push("  " + data.key + ": " + settingValueText(data.key, data.before) + " -> " +
    settingValueText(data.key, data.after));
  lines.push("");
  if (!data.applied) {
    lines.push("Only this setting is written: the app stores the keys it is sent over the");
    lines.push("stored view, so every other setting keeps exactly the value it has now.");
    lines.push("Nothing written. Re-run with --apply.");
    return lines.join("\n") + "\n";
  }
  lines.push("Applied through " + data.server + "; read back from its view: " + data.key +
    " is " + settingValueText(data.key, data.after) + ", and");
  lines.push("every other setting is exactly as it was.");
  lines.push("The view is not part of the plan, so this is not one of the app's Undo steps.");
  lines.push("Put it back with: " + viewSetCommand(data.key, data.before));
  return lines.join("\n") + "\n";
}

// The three things `view` reads, from the one app that decides them: its
// Saved settings, the plan it is showing, and which file that plan is. Nothing
// is read from a plan file here, because the display belongs to the app's plan
// whether or not this checkout can see it.
async function readAppView(base) {
  const stored = await ask(base, "GET", "/api/view");
  const plan = await ask(base, "GET", "/api/plan");
  const file = await ask(base, "GET", "/api/plan-file");
  return { stored: stored, plan: plan, file: file };
}

async function runView(args) {
  // The view is not a list of rows, so it takes no narrowing: a Filter would be
  // a query it cannot answer and a silently ignored one answers nothing.
  refuseNarrowing(args, []);
  const action = args.subject.length > 0 ? args.subject[0] : "";
  if (action === "set") return runViewSet(args);
  if (action !== "") {
    throw usage('unknown view action "' + action + '"; view reads how the app is showing the ' +
      "plan, and view set changes one setting: view set <key> <value>");
  }
  refuseOptions(args, VIEW_REFUSALS,
    "view reads the running app's own Saved settings and plan, so it takes neither");
  const base = serverBase();
  const read = await readAppView(base);
  const data = Object.assign({
    command: "view",
    planFile: typeof read.file.path === "string" ? read.file.path : "",
    planSource: appPlanSource(read.file.source),
    open: base + "/"
  }, query.view(read.plan, read.stored));
  if (args.json) process.stdout.write(JSON.stringify(data, null, 2) + "\n");
  else process.stdout.write(renderView(data));
}

// One saved setting, previewed and then written through the app's own
// POST /api/view. The key is the store's own, so nothing here invents a schema;
// the query module reads the value by the app's rules and returns the exact
// body the store takes.
async function runViewSet(args) {
  const words = args.subject.slice(1);
  if (words.length < 2) {
    throw usage("view set needs a key and a value, as view set zoom week; view prints every " +
      "setting and its stored value");
  }
  rejectWriteFlags(args);
  refuseOptions(args, VIEW_SET_REFUSALS,
    "view set changes one Saved setting and reads the app's own saved settings, so it takes neither");
  const key = words[0];
  const typed = words.slice(1).join(" ");
  // The key and the value are judged before the app is asked anything: an
  // unknown key, or a value the app would refuse or store as something else, is
  // an error whether or not the app is running, and names what it does take.
  query.viewSet(null, key, typed);
  const base = serverBase();
  const stored = await ask(base, "GET", "/api/view");
  const change = query.viewSet(stored, key, typed);
  const data = Object.assign({
    command: "view",
    action: "set",
    applied: false,
    server: base,
    open: base + "/"
  }, change);
  if (args.apply) {
    const applied = await applyViewChange(base, key, typed);
    data.before = applied.before;
    data.after = applied.after;
    data.change = applied.change;
    data.readBack = applied.view;
    data.applied = true;
  }
  if (args.json) process.stdout.write(JSON.stringify(data, null, 2) + "\n");
  else process.stdout.write(renderViewSet(data));
}

// The write itself, and the proof of it: the app is read again and the change
// rebuilt from that read, so a setting another hand moved between the preview
// and this write is kept and only this key is sent. Then one POST, and a read
// back that must be the stored view with exactly that one key changed. A write
// is done when the app's view shows it, never when the request returned 200.
async function applyViewChange(base, key, typed) {
  const before = await ask(base, "GET", "/api/view");
  const now = query.viewSet(before, key, typed);
  await ask(base, "POST", "/api/view", now.change);
  const after = await ask(base, "GET", "/api/view");
  const expected = Object.assign({}, before, now.change);
  if (!isDeepStrictEqual(after, expected)) {
    const differing = Object.keys(expected).filter(function (name) {
      return !isDeepStrictEqual(after[name], expected[name]);
    });
    throw new CliError("the write did not land: the app's view differs from what was sent in " +
      (differing.length === 0 ? "every key" : differing.join(", ")), "write-lost", 1,
      "the app is the authority here: run view to read its settings before trying again");
  }
  return {
    before: now.before,
    after: now.after,
    change: now.change,
    view: after
  };
}

// What the view does not take: --plan and --period are the app's, not the
// caller's, and every plan write's own option belongs to a plan write. `view`
// takes no --apply either, being a read; `view set` does, being the write.
const VIEW_REFUSALS = ["plan", "period"].concat(READ_REFUSALS);
const VIEW_SET_REFUSALS = ["plan", "period"].concat(READ_REFUSALS.filter(function (key) {
  return key !== "apply" && key !== "dryRun";
}));

/* --- Azure DevOps, through the app ---------------------------------------- */

/*
 * Three commands, one boundary: nothing here reaches Azure DevOps. Every read and
 * every write is the running app's - POST /api/ado/import and POST /api/ado/sync,
 * the routes the operations panel's own presses use - so the connection's token
 * stays where the server keeps it, the plan's mapping is read by the rules that
 * already read it, and the diff an import or a sync makes is the app's diff. The
 * tool asks, and prints what came back.
 *
 * `ado workitem` is the same import route with `preview` set: it answers what
 * ADO holds for one item and what an import would make of it, and writes
 * nothing, so a batch can be planned before anything is touched. `ado import`
 * previews each id and then applies it, one item at a time, and reports each
 * outcome as it lands - a refusal is one item's, and the ids after it are still
 * attempted. `ado sync` is the app's own comparison, previewed and then applied,
 * with a title both sides moved left exactly where it is and printed with both
 * values: nothing here guesses a side.
 */
const ADO_ACTIONS = ["workitem", "import", "sync"];

// The offer each flag answers, by the offer's own `kind`. A flag that answers a
// different offer is an error rather than an acceptance, and an offer no flag
// answers is printed in words.
const ADO_ANSWERS = {
  nesting: ["anyway"],
  "use-project": ["useExisting", "asCopy"],
  "link-another": ["another"]
};

// The options no ado command takes: they name a record's fields or narrow a
// list, and these commands name work items instead.
const ADO_REFUSALS = ["from", "to", "share", "name", "location", "availability",
  "colour", "absence", "note", "kind", "date", "top", "tags", "untag", "projects",
  "over", "under", "period"];

// The work item id a token names, by the rule the app reads one by - an id, a
// #id, or the browser's link - so one rule decides what an id is. The text is
// what travels to the app; the number is only the answer's own key.
function adoId(typed) {
  const reading = readWorkItemId(typed);
  if (reading.refusal) throw usage(reading.refusal);
  return reading.id;
}

// The Person a --person choice names, read live from the app's own plan so the
// choice is id-checked by the same live list the panel's dropdown shows.
async function adoPersonId(base, name) {
  if (name === undefined) return undefined;
  const wanted = String(name).trim();
  if (wanted === "") throw usage("--person needs a Person's name or id");
  const plan = await ask(base, "GET", "/api/plan");
  const key = wanted.toLowerCase();
  const live = ((plan && plan.people) || []).filter(function (person) {
    return person && !person.archived;
  });
  const matches = live.filter(function (person) {
    return String(person.id).toLowerCase() === key ||
      String(person.name || "").trim().toLowerCase() === key;
  });
  if (matches.length === 0) {
    throw new CliError('no live Person named "' + wanted + '" is on the plan', "unknown-person", 2,
      "use a name or id from the plan's live People");
  }
  if (matches.length > 1) {
    throw new CliError('more than one live Person matches "' + wanted + '"', "ambiguous-person", 2,
      "give the Person's id instead");
  }
  return matches[0].id;
}

async function runAdoWorkitem(args) {
  const words = args.subject.slice(1);
  if (words.length === 0) {
    throw usage("ado workitem needs one work item id, as ado workitem 1234");
  }
  if (words.length > 1) {
    throw usage("ado workitem reads one work item; ado import <id>... takes a list");
  }
  if (args.apply) {
    throw usage("ado workitem writes nothing, so it takes no --apply; ado import <id> --apply is " +
      "the write");
  }
  ADO_ANSWER_FLAGS.forEach(function (key) {
    if (taken(args, key)) {
      throw usage("ado workitem writes nothing, so there is no offer for " + flagOf(key) +
        " to answer; ado import <id> " + flagOf(key) + " --apply answers one");
    }
  });
  const typed = words.join(" ");
  const frame = await adoFrame(args);
  const personId = await adoPersonId(frame.base, args.person);
  const entry = await importOne(frame.base, typed, { apply: false, flags: { personId: personId } });
  const data = {
    command: "ado",
    action: "workitem",
    planFile: frame.planFile,
    planSource: frame.planSource,
    open: frame.open,
    items: [entry]
  };
  if (args.json) process.stdout.write(JSON.stringify(data, null, 2) + "\n");
  else process.stdout.write(renderAdoWorkitem(data));
}

async function runAdoImport(args) {
  const words = args.subject.slice(1);
  if (words.length === 0) {
    throw usage("ado import needs at least one work item id, as ado import 1234 1250 " +
      "--apply");
  }
  if (args.useExisting && args.asCopy) {
    throw usage("--use-existing and --as-copy answer one offer with different outcomes, so " +
      "give one of them");
  }
  const frame = await adoFrame(args);
  const personId = await adoPersonId(frame.base, args.person);
  const flags = {
    anyway: args.anyway === true,
    useExisting: args.useExisting === true,
    asCopy: args.asCopy === true,
    another: args.another === true,
    personId: personId
  };
  const items = [];
  // One id at a time: the ids after a refusal are still attempted, and each
  // outcome is reported as it happened rather than summarised at the end.
  for (const typed of words) {
    items.push(await importOne(frame.base, typed, { apply: args.apply === true, flags: flags }));
  }
  if (args.apply) await confirmImports(frame.base, items);
  const imported = items.filter(function (entry) { return entry.outcome === "created"; });
  // A refusal or a wait is not the whole batch done, so the run says so in its
  // exit code as well as in its lines.
  const settled = items.every(function (entry) {
    return entry.outcome === "created" || entry.outcome === "would-create";
  });
  if (!settled) process.exitCode = 1;
  const data = {
    command: "ado",
    action: "import",
    planFile: frame.planFile,
    planSource: frame.planSource,
    open: frame.open,
    applied: args.apply === true,
    imported: imported.length,
    items: items
  };
  if (args.json) process.stdout.write(JSON.stringify(data, null, 2) + "\n");
  else process.stdout.write(renderAdoImport(data));
}

async function runAdoSync(args) {
  if (args.subject.length > 1) {
    throw usage("ado sync takes no work item id: it compares every work item the plan links to");
  }
  if (args.person !== undefined) {
    throw usage("ado sync takes no --person: only ado import and ado workitem choose a Person");
  }
  const frame = await adoFrame(args);
  const reply = await ask(frame.base, "POST", "/api/ado/sync", args.apply ? { apply: true } : {});
  const data = {
    command: "ado",
    action: "sync",
    planFile: frame.planFile,
    planSource: frame.planSource,
    open: frame.open,
    applied: args.apply === true,
    sync: reply
  };
  // A record the run could not apply is a cause to fix, and a runner that exits
  // zero over one is a runner that says it worked when it did not.
  if (((reply && reply.refused) || []).length > 0) process.exitCode = 1;
  if (args.json) process.stdout.write(JSON.stringify(data, null, 2) + "\n");
  else process.stdout.write(renderAdoSync(data));
}

async function runAdo(args) {
  const action = args.subject.length > 0 ? args.subject[0] : "";
  refuseOptions(args, ADO_REFUSALS, "the ado commands name work items, not a record's fields");
  if (action === "") {
    throw usage("ado needs an action, and they are workitem, import and sync: " +
      "ado workitem <id>, ado import <id>... [--apply], or ado sync [--apply]");
  }
  if (ADO_ACTIONS.indexOf(action) === -1) {
    throw usage('unknown ado action "' + action + '"; the actions are workitem, import and sync');
  }
  if (action === "workitem") return runAdoWorkitem(args);
  if (action === "import") return runAdoImport(args);
  return runAdoSync(args);
}

// The frame every ado answer carries: the plan this checkout means, the file the
// app holds - which must be this one, so a preview and its write agree about the
// plan - and where the app serves.
async function adoFrame(args) {
  const resolved = resolvePlanFile(args.plan);
  const base = serverBase();
  await requireSamePlan(base, resolved.path);
  return { planFile: resolved.path, planSource: resolved.source, open: base + "/", base: base };
}

// One POST to the app's import route. A refusal is data here rather than an
// error: an item refused is one item's outcome, and the ids after it are still
// attempted. Everything else - no server, a plan the app is not holding - is the
// command's own failure and travels up.
async function importCall(base, typed, answered, preview) {
  const body = { id: typed };
  if (preview) body.preview = true;
  if (answered.anyway) body.confirmNesting = true;
  if (answered.useExisting) body.useProject = true;
  if (answered.asCopy) body.copyProject = true;
  if (answered.another) body.addAnother = true;
  if (answered.personId !== undefined) body.personId = answered.personId;
  try {
    return { reply: await ask(base, "POST", "/api/ado/import", body) };
  } catch (err) {
    const payload = err && err.payload;
    if (err && err.code === "server-refused" && payload && typeof payload.error === "string") {
      return {
        refusal: {
          message: payload.error,
          offer: payload.offer || null,
          linked: payload.linked || null
        }
      };
    }
    throw err;
  }
}

/*
 * One work item, previewed and then applied: the shape a batch is made of.
 *
 * The preview is asked without a flag first, so what comes back is what the
 * import would meet - including an offer, which is a press and not a refusal.
 * A flag answers that offer and the item is asked again, because an item can
 * raise two offers in turn (a nesting above a title clash) and each answer
 * uncovers the next one. A flag that answers no offer the item raised is an
 * error and nothing is written: guessing which press an agent meant is exactly
 * what the flags exist to prevent.
 */
async function importOne(base, typed, options) {
  const id = adoId(typed);
  const answered = {};
  if (options.flags && options.flags.personId !== undefined) {
    answered.personId = options.flags.personId;
  }
  for (let round = 0; round <= ADO_ANSWER_FLAGS.length; round += 1) {
    const planned = await importCall(base, typed, answered, true);
    if (planned.reply) {
      if (planned.reply.kind === "choose-person") {
        const offer = {
          kind: "choose-person",
          label: planned.reply.label || "Choose a Person",
          message: planned.reply.message,
          people: planned.reply.people || []
        };
        const wrong = ADO_ANSWER_FLAGS.filter(function (key) {
          return options.flags[key] === true && answered[key] !== true;
        });
        if (wrong.length > 0) {
          const entry = adoRefusal(id, {
            message: flagOf(wrong[0]) + " answers no offer work item " + id + " raised, so nothing was written: " +
              "choose a Person with --person <name>. " + planned.reply.message,
            offer: null
          });
          if (planned.reply.item) entry.item = planned.reply.item;
          return entry;
        }
        const entry = adoRefusal(id, { message: planned.reply.message, offer: offer });
        if (planned.reply.item) entry.item = planned.reply.item;
        return entry;
      }
      if (!options.apply) return adoEntry(id, "would-create", planned.reply);
      const written = await importCall(base, typed, answered, false);
      if (written.reply) return adoEntry(id, "created", written.reply);
      return adoRefusal(id, written.refusal);
    }
    const refusal = planned.refusal;
    if (!refusal.offer) return adoRefusal(id, refusal);
    const accepts = ADO_ANSWERS[refusal.offer.kind] || [];
    const wrong = ADO_ANSWER_FLAGS.filter(function (key) {
      return options.flags[key] === true && answered[key] !== true && accepts.indexOf(key) === -1;
    });
    if (wrong.length > 0) {
      const entry = adoRefusal(id, Object.assign({}, refusal, { message:
        flagOf(wrong[0]) + " answers no offer work item " + id + " raised, so nothing was written: " +
        answersText(accepts) + ". " + refusal.offer.message }));
      entry.outcome = "refused";
      return entry;
    }
    const chosen = accepts.filter(function (key) { return options.flags[key] === true; });
    if (chosen.length === 0) return adoRefusal(id, refusal);
    chosen.forEach(function (key) { answered[key] = true; });
  }
  return {
    id: id,
    outcome: "refused",
    message: "work item " + id + " raised one offer after another and the flags given did not " +
      "settle them, so nothing was written. Read it with ado workitem " + id + " and import it on " +
      "its own."
  };
}

// What a refusal is about, kept as it came: an offer is a field on the answer, so
// nothing here reads one back out of a sentence, and a refusal about an item the
// plan already links keeps the record it names.
function adoRefusal(id, refusal) {
  const entry = {
    id: id,
    outcome: refusal.offer ? "waiting" : "refused",
    message: refusal.message,
    offer: refusal.offer || null
  };
  if (refusal.linked) entry.linked = refusal.linked;
  return entry;
}

// One previewed or written import as the answer carries it: the record the
// import is about, and - for a preview - what ADO holds and the record the plan
// already carries that link on.
function adoEntry(id, outcome, reply) {
  const entry = {
    id: id,
    outcome: outcome,
    kind: reply.kind,
    facts: reply.facts,
    record: reply.kind === "project" ? reply.project : reply.assignment
  };
  if (reply.preview === true) {
    entry.item = reply.item || null;
    entry.linked = reply.linked || null;
  }
  return entry;
}

// The flags that answer an offer, in the tool's own spelling, for the refusal
// that names them: a reader is told what to type, not what to think.
function answersText(keys) {
  if (keys.length === 0) return "no flag of this tool answers that offer";
  return "the flag is " + keys.map(flagOf).join(" or ");
}

// The command that answers an offer, in the tool's own spelling: a reader is
// told what to type, not what to think. An offer with two presses gets two
// commands, because giving both flags at once is itself a refusal.
function answerCommand(id, keys, offer) {
  if (offer && offer.kind === "choose-person") {
    return "ado import " + id + " --person \"<Person>\" --apply";
  }
  return keys.map(function (key) {
    return "ado import " + id + " " + flagOf(key) + " --apply";
  }).join(", or ");
}

// The write is done when the app's plan shows it, never when the request
// returned 200: one read back of the plan after the batch, and every record an
// import said it created must be there by id.
async function confirmImports(base, items) {
  const created = items.filter(function (entry) { return entry.outcome === "created"; });
  if (created.length === 0) return;
  const plan = await ask(base, "GET", "/api/plan");
  const lost = created.filter(function (entry) {
    const list = entry.kind === "project" ? plan.projects : plan.assignments;
    return !(list || []).some(function (record) { return record.id === entry.record.id; });
  });
  if (lost.length > 0) {
    throw new CliError("the import did not land: the app's plan holds no " +
      lost.map(function (entry) {
        return (entry.kind === "project" ? "Project " : "Assignment ") + entry.record.id;
      }).join(", "), "write-lost", 1,
      "the app is the authority here: read the plan there before trying again");
  }
}

/* --- what the ado answers read as ----------------------------------------- */

function adoFrameLines(data) {
  return renderPairs([
    ["Plan file", data.planFile + sourceText(data.planSource)],
    ["Open", data.open]
  ]);
}

function workItemPairs(item) {
  const pairs = [
    ["Work item", (item.type === "" ? "work item" : item.type) + " #" + item.id +
      "  (revision " + item.rev + ")"],
    ["Title", item.title]
  ];
  if (item.assignedTo) {
    pairs.push(["Assigned", item.assignedTo.name + " <" + item.assignedTo.email + ">"]);
  } else {
    pairs.push(["Assigned", "nobody"]);
  }
  if (item.iterationPath) pairs.push(["Iteration", item.iterationPath]);
  pairs.push(["ADO dates", item.start || item.end
    ? (item.start || "no start") + " to " + (item.end || "no end")
    : "none"]);
  return pairs;
}

// What an import would make of one item, in the import's own line: the record it
// would place or link, its level, its Project, its Person and the date rule that
// placed it - or the refusal, or the offer it is waiting on.
function previewText(entry) {
  return entry.kind === "project" ? projectImportPreviewLine(entry.facts) : importPreviewLine(entry.facts);
}

function appliedText(entry) {
  return entry.kind === "project" ? projectImportLine(entry.facts) : importLine(entry.facts);
}

function renderAdoWorkitem(data) {
  const entry = data.items[0];
  const lines = adoFrameLines(data);
  lines.push("");
  if (entry.item) lines.push.apply(lines, renderPairs(workItemPairs(entry.item)));
  if (Array.isArray(entry.linked)) {
    lines.push("");
    lines.push("On the plan  " + entry.linked.map(function (record) {
      return record.kind === "project"
        ? "Project \"" + record.name + "\""
        : "Assignment \"" + record.name + "\" (" + (record.person || "unknown Person") + ")";
    }).join(", ") + ", which already carries this work item's link");
  } else if (entry.linked) {
    lines.push("");
    lines.push("On the plan  " + entry.linked.place + " \"" + entry.linked.title +
      "\", which already carries this work item's link");
  }
  lines.push("");
  lines.push("What an import would do");
  if (entry.outcome === "would-create") {
    lines.push("  " + previewText(entry));
  } else if (entry.outcome === "waiting") {
    lines.push("  waiting on an offer: " + entry.message);
    if (entry.offer && entry.offer.kind === "choose-person" && Array.isArray(entry.offer.people)) {
      lines.push("  choose one of: " + entry.offer.people.map(function (person) {
        return person.name;
      }).join(", "));
    }
    const command = answerCommand(entry.id, ADO_ANSWERS[entry.offer.kind] || [], entry.offer);
    if (command !== "") lines.push("  answer it with: " + command);
  } else {
    lines.push("  refused: " + entry.message);
  }
  lines.push("");
  lines.push("Nothing written: this command reads the work item and the plan, and writes neither.");
  return lines.join("\n") + "\n";
}

function importOutcomeText(entry) {
  if (entry.outcome === "would-create") return previewText(entry);
  if (entry.outcome === "created") return appliedText(entry);
  if (entry.outcome === "waiting") {
    const command = answerCommand(entry.id, ADO_ANSWERS[entry.offer.kind] || [], entry.offer);
    const choices = entry.offer && entry.offer.kind === "choose-person" &&
      Array.isArray(entry.offer.people)
      ? " Choose one of: " + entry.offer.people.map(function (person) { return person.name; }).join(", ") + "."
      : "";
    return "waiting on an offer: " + entry.message + choices +
      (command === "" ? "" : " Answer it with: " + command);
  }
  return "refused: " + entry.message;
}

// One line per work item, in the order the ids were given, each saying what
// happened to it and nothing about the others.
function renderAdoImport(data) {
  const lines = adoFrameLines(data);
  lines.push("");
  data.items.forEach(function (entry) {
    lines.push(entry.id + "  " + importOutcomeText(entry));
  });
  lines.push("");
  const count = function (outcome) {
    return data.items.filter(function (entry) { return entry.outcome === outcome; }).length;
  };
  const parts = [];
  const would = count("would-create");
  const created = count("created");
  const refused = count("refused");
  const waiting = count("waiting");
  if (would > 0) parts.push(would + " would be imported");
  if (created > 0) parts.push(created + " imported");
  if (refused > 0) parts.push(refused + " refused");
  if (waiting > 0) parts.push(waiting + " waiting on an offer");
  const total = data.items.length;
  lines.push(total + (total === 1 ? " work item: " : " work items: ") +
    (parts.length === 0 ? "nothing to do" : parts.join(", ")) + ".");
  if (!data.applied && would > 0) {
    lines.push("Nothing was written: re-run with --apply to import " +
      (would === 1 ? "it" : "them") + ".");
  } else if (data.applied && created > 0) {
    lines.push("Each import is one plan write and one Undo step back in the app.");
  }
  return lines.join("\n") + "\n";
}

// One compared title of a sync: which side moved, and to what. A conflict is
// both values and no decision, because the tool has no business choosing one.
function syncFieldText(field) {
  if (field.outcome === "conflict") return syncConflictQuestion(field);
  const from = field.outcome === "ado";
  return syncFieldLabel(field.field) + ": " + (from ? "from ADO" : "to ADO") + " - " +
    syncValueText(from ? field.ado : field.pact);
}

const SYNC_CONFLICT_NOTE = "Left as it is: a title both sides moved is not decided here. " +
  "Settle it in the app, which asks for one of the two values.";

function renderAdoSync(data) {
  const sync = data.sync || {};
  const lines = adoFrameLines(data);
  lines.push("");
  lines.push(sync.line || "");
  (sync.items || []).forEach(function (item) {
    const conflicts = (item.fields || []).filter(function (field) {
      return field.outcome === "conflict";
    }).length;
    lines.push("");
    lines.push(item.label + (conflicts > 0 ? "  (" + conflicts + " conflict" +
      (conflicts === 1 ? "" : "s") + ")" : ""));
    (item.fields || []).forEach(function (field) {
      lines.push("  " + syncFieldText(field));
    });
  });
  const conflicts = sync.unresolved || [];
  if (conflicts.length > 0) {
    lines.push("");
    conflicts.forEach(function (conflict) {
      lines.push("Conflict  " + conflict.label);
      lines.push("  " + syncConflictQuestion(conflict));
    });
    lines.push("  " + SYNC_CONFLICT_NOTE);
  }
  (sync.moves || []).forEach(function (move) {
    lines.push("");
    lines.push("Re-parent  " + move.move);
    lines.push("  " + move.message);
  });
  (sync.missing || []).forEach(function (entry) {
    lines.push("");
    lines.push("Missing     " + entry.label);
    lines.push("  " + entry.message);
  });
  (sync.refused || []).forEach(function (entry) {
    lines.push("");
    lines.push("Refused     " + entry.label);
    lines.push("  " + entry.message);
  });
  (sync.gone || []).forEach(function (entry) {
    lines.push("");
    lines.push("Gone        " + entry.label);
    lines.push("  " + entry.message);
    lines.push("  Its record and baseline are untouched; Unlink in the app takes the link off.");
  });
  lines.push("");
  if (sync.preview === true) {
    lines.push("Nothing written: re-run with --apply to apply what agrees. A conflict is");
    lines.push("left untouched and is settled in the app.");
  } else {
    lines.push("Applied through " + data.open + " as one plan write, so one Undo step back.");
  }
  return lines.join("\n") + "\n";
}

/* --- the run ------------------------------------------------------------- */

function reportError(err, json) {
  const code = err && typeof err.code === "string" ? err.code : "internal";
  const suggestions = err && Array.isArray(err.suggestions) ? err.suggestions : [];
  const hint = err && typeof err.hint === "string" ? err.hint : "";
  const exit = err && Number.isInteger(err.exitCode) ? err.exitCode : 1;
  if (json) {
    const body = { error: err.message, code: code };
    if (suggestions.length > 0) body.suggestions = suggestions;
    if (hint !== "") body.hint = hint;
    process.stderr.write(JSON.stringify(body, null, 2) + "\n");
  } else {
    process.stderr.write("pact: " + err.message + "\n");
    if (suggestions.length > 0 && code !== "ambiguous-subject") {
      process.stderr.write("  nearest: " + suggestions.map(function (name) {
        return "\"" + name + "\"";
      }).join(", ") + "\n");
    }
    if (hint !== "") process.stderr.write("  " + hint + "\n");
  }
  process.exitCode = exit;
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.command === null) {
    // `--help table` is the one help mode that is a table instead of this text:
    // it is what the page under docs/ carries, and what a test compares it with.
    process.stdout.write(args.help && args.command === "table" ? commandTable() : HELP);
    return;
  }
  // The three that cut a list are refused for every command that does not take
  // them - a write and a read of one subject alike - before anything is read.
  // An unknown command still gets its own refusal, from below.
  if (Object.prototype.hasOwnProperty.call(COMMANDS, args.command) ||
      WRITE_COMMANDS.indexOf(args.command) !== -1) {
    refuseCut(args);
  }
  // The flags that answer an import's offers belong to `ado import`: a plan
  // write that took one would be a press with no offer behind it.
  refuseAdoFlags(args);
  // `ado workitem`, `ado import` and `ado sync` reach Azure DevOps through the
  // app and nothing else, so they are dispatched before any plan is read here.
  if (args.command === "ado") {
    await runAdo(args);
    return;
  }
  if (args.command === "view") {
    await runView(args);
    return;
  }
  if (args.command === "assignment") {
    await runAssignment(args);
    return;
  }
  // `milestone add` and `milestone edit` change a Milestone; `milestones` reads
  // every one. A Milestone has no archived state, so the actions are two and
  // neither of them removes one: the app's own destruction route is unreachable
  // from here, which is why there is no third word to type.
  if (args.command === "milestone") {
    if (args.subject[0] === "add" || args.subject[0] === "edit") {
      await runMilestone(args);
      return;
    }
    const said = args.subject.length > 0 ? 'unknown milestone action "' + args.subject[0] + '"' : "";
    throw usage((said === "" ? "" : said + "; ") +
      "milestone needs an action, and they are add and edit: milestone add <name> --date <date>, " +
      "or milestone edit <name> --date <date>. A Milestone is never removed from this tool");
  }
  // `person add` and `project add` create a record; `person <name>` and
  // `project <name>` read one. The action is the first word, as in `assignment`.
  if (args.command === "person" && args.subject[0] === "add") {
    await runPersonAdd(args);
    return;
  }
  if (args.command === "project" && args.subject[0] === "add") {
    await runProjectAdd(args);
    return;
  }
  // `person edit` and `project edit` change the record the next word names.
  if ((args.command === "person" || args.command === "project") &&
      args.subject[0] === "edit") {
    await runRecordEdit(args, args.command);
    return;
  }
  // `person copy` and `project copy` create one more record from one that
  // already exists; `assignment copy` is its own action, dispatched above.
  if ((args.command === "person" || args.command === "project") &&
      args.subject[0] === "copy") {
    await runRecordCopy(args, args.command);
    return;
  }
  // `plan currency <code>` sets the plan's Currency; bare `plan` reads the plan.
  if (args.command === "plan" && args.subject[0] === "currency") {
    await runPlanCurrency(args);
    return;
  }
  // `holiday add` and `holiday remove`: one date at a time, for one Location.
  if (args.command === "holiday") {
    if (args.subject[0] === "add" || args.subject[0] === "remove") {
      await runHoliday(args);
      return;
    }
    const said = args.subject.length > 0 ? 'unknown holiday action "' + args.subject[0] + '"' : "";
    throw usage((said === "" ? "" : said + "; ") +
      "holiday needs an action, and they are add and remove: holiday add <location> <date>, " +
      "or holiday remove <location> <date>");
  }
  // `person archive` and `person restore`, and the same on a Project: the
  // action is the first word, as it is for `assignment`.
  if ((args.command === "person" || args.command === "project") &&
      (args.subject[0] === "archive" || args.subject[0] === "restore")) {
    await runSubjectMove(args, args.subject[0]);
    return;
  }
  const spec = COMMANDS[args.command];
  if (!spec) {
    throw usage('unknown command "' + args.command + '"; commands: ' +
      Object.keys(COMMANDS).concat("assignment").join(", "));
  }
  rejectForeignOptions(args);
  refuseNarrowing(args, spec.narrows);
  if (!spec.subject && args.subject.length > 0) {
    throw usage(args.command + " takes no subject");
  }
  if (spec.subject && args.subject.length === 0) {
    throw usage(args.command + " needs a name");
  }
  if (!spec.period && args.period !== undefined) {
    throw usage(args.command + " does not take a period; it reports the plan as stored");
  }
  const narrow = spec.narrows.length > 0 ? narrowRequest(args) : undefined;

  const resolved = resolvePlanFile(args.plan);
  const plan = loadPlan(resolved);
  const period = spec.period ? query.resolvePeriod(plan, args.period) : undefined;
  const result = spec.subject
    ? spec.run(plan, period, args.subject.join(" "))
    : spec.run(plan, period, narrow);
  const data = Object.assign({
    command: args.command,
    planFile: resolved.path,
    planSource: resolved.source
  }, result);

  if (args.json) process.stdout.write(JSON.stringify(data, null, 2) + "\n");
  else process.stdout.write(RENDERERS[args.command](data));
}

function fail(err) {
  if (err instanceof CliError || err instanceof query.QueryError) {
    reportError(err, process.argv.includes("--json"));
  } else {
    process.stderr.write("pact: internal error: " + (err && err.stack ? err.stack : String(err)) + "\n");
    process.exitCode = 1;
  }
}

run().catch(fail);
