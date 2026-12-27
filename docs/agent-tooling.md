---
type: Guide
title: PACT's command line
description: Working a plan from a terminal - the reads, the writes, the limits, the view read for what the app is drawing, and the command table the tool prints for itself.
---

# PACT's command line

`bin/pact.mjs` is PACT's tool: one command line over the same plan file the app
draws and the same figures the report counts. It is how you - or a colleague's
agent - answers a question about a plan without opening a browser, and how a
change is made from a terminal without editing the JSON by hand. Node 24 or
later, including the current supported LTS release, is the only requirement: no
install, no dependency, no build step, and every command below is run from the
repository root.

**The tool never deletes anything.** That is the boundary this page is ordered
by, so it comes first: the rest is easier to trust once it is known.

## The tool never deletes anything

There is no command, option or flag here that destroys a
[Person](../GLOSSARY.md#person), a [Project](../GLOSSARY.md#project), an
[Assignment](../GLOSSARY.md#assignment) or a [Milestone](../GLOSSARY.md#milestone).

Archiving is how work leaves a plan reversibly. `person archive`,
`project archive` and `assignment archive` take a record out of the plan, and
`person restore`, `project restore` and `assignment restore` put it back.
Neither destroys anything: `archived` is one flag in the plan file, the record
and its Assignments stay in the file exactly as they were, and the plan's totals
simply stop counting them. Archiving does not cascade, and the app's Show
archived draws whatever the tool archived.

A [Holiday](../GLOSSARY.md#holiday) date is one plan setting rather than a record,
so `holiday remove` edits one entry of one Location's list and destroys nothing.
It is restorable by adding the date back, it costs one Undo step, and every
other date of that Location is untouched.

The three Azure DevOps commands add nothing to any of that. An import creates a
record, a sync changes titles and a baseline, and neither removes anything: a
linked record's `Unlink` - the one press that takes a link and its baseline off
- stays in the app, where it can be seen.

Deletion stays in the app, where it can be seen, and Undo takes it back. The
boundary is deliberate, and it is not a gap waiting to be filled.

## Running the tool

`node bin/pact.mjs people --period 2026-11`

The plan file is `--plan <path>`, else `PACT_DATA`, else
`data/default.pact.json` beside the repository; a relative `--plan` is from the
directory you ran the tool in. On a fresh checkout `data/default.pact.json` does
not exist until `node server.mjs` has run once to create it, so run that once or
supply an existing plan with `--plan <path>`. Reads never write that file.

The period is `--period`: a month as `2026-11`, a sprint as `Sprint 24` or its
ordinal `24`, or a range as `2026-11-01..2026-11-30`. Without it the plan's own
period is counted, and a period outside it is allowed and stated.

`--json` prints the same answer as data instead of as text. `--help` prints
everything the tool can do, and `--help table` prints the commands as the table
at the end of this page, which is generated from the tool's own list. Put the
tool on your `PATH` as `pact` and `pact people --period 2026-11` is the same
command.

## Answering a question about a plan

**A read works from the plan file with no app running**, no server and no
network.

- `plan` - the plan period, Step, Currency, counts and totals.
- `people` - each Person's Capacity, Allocated and Remaining, and Allocated as a
  share of what that Person offers.
- `person <name>` - one Person, and the Assignments that meet the period.
- `projects` and `project <name>` - the same on the Project side: Allocated, and
  its share of the plan and of what the plan offers.
- `tags` and `tag <tag>` - each tag's FTE-days; a tag key names every tag under
  it. A tag's figure is the days of the Projects carrying it, counted under its
  own key, so tags of different keys overlap and their rows do not add up; a
  key's own figures are its dimension of the plan's days.
- `capacity` - Capacity offered against Allocated, per time bucket.
- `holidays` and `milestones` - those records as they are stored.

A subject is a name or an id, case-insensitive: `person anna` and
`person "Anna Meier"` find the same Person. An unknown or ambiguous name is an
error naming the nearest matches, never a zero. Every read leaves archived
records out, exactly as the grid does.

## Reading the figures

The figures are the report's own, because the tool imports the report's modules
rather than counting anything itself: the same working days, the same holiday
and Absence rules, the same FTE-days. `people --period 2026-11` prints what the
report's people view draws for that period, and `--json` carries the same
numbers under the same keys - unrounded, where the text rounds to one decimal.

- Capacity is what a Person offers over the period, net of their Location's
  holidays and their Absences. Allocated is the FTE-days their Assignments take,
  Remaining is the difference and may be negative. Absence Projects are left out
  of every figure, as in the report. An archived Absence Project or Assignment
  is left out of the arithmetic too, exactly as Show archived off leaves it out;
  Show archived on in the app includes it.
- Of offer is Allocated over Capacity; of plan is a row over the plan's own
  total; of capacity is a row over what the whole plan offers in the same
  stretch. A stretch offering no Capacity has no share and reads as `-`.
- Cost is the report's FTE-days valued at each Person's Daily rate in the
  plan's Currency; a Person without a Daily rate carries no Cost and reads as
  `No rate`. `plan` prints the plan's Currency, each Person row carries `dailyRate`
  and `cost`, and each Project and tag row carries its Cost, Of plan share and
  whether its Cost is partial.

`lib/query.mjs` is the seam a future protocol adapter would share. It takes a
plan and a period and returns one answer object, with no printing, no file and
no process: the tool renders that object as text or `--json`, and a server
route or a protocol server would render the same one. So a figure can gain a
second mouth without gaining a second calculation.

## Capacity, and who is over it

`people` and `projects` print whole lists, which is the wrong size for one
question: who in Berlin is over capacity wants two rows, not fourteen.

`node bin/pact.mjs people --location Berlin --over --period 2026-11`

Five options narrow a list: `--location`, `--tag` (repeated, one per tag),
`--over`, `--under` and `--top <n>`. `people` takes all five, `projects` takes
`--tag` and `--top`, and any other read refuses one rather than ignoring it.
Each is a named term, with no expression to parse and no operator to get subtly
wrong, and `--over` with `--under` is refused: a Person at exactly their
Capacity is in neither.

A narrowed answer says so. It prints the filter in plain words and how much of
the list it kept - "Filter location: Berlin, over capacity" and "Matched 2 of
14 People" - and its Total row is headed Plan total, because that row is still
the whole plan's. `--top` states its order, and a cut that falls inside a tie
says how many rows share the boundary figure. An empty result is still an
answer: it names the filter, says nothing matched, and exits zero.

The options narrow and compute nothing. Every figure on a narrowed row is that
row's own, over the same plan and the same period, exactly as the unfiltered
list would print it: a filter can hide a number, never make one up.

## Changing a plan

Twenty-two commands change a plan, and every one of them goes through the running
app. **Nothing is written without `--apply`**: each prints a preview first -
what would be created, the old and new value, the figures before and after -
and the preview is the default. `--dry-run` says the same thing out loud.

- `person add <name>` and `project add <name>` create one record. A name the
  live plan already answers to is refused, naming the record that holds it. A
  Person takes `--daily-rate <n>` (also `--rate <n>`), a positive whole number
  from 1 to 9999 in the plan's Currency per working day, and `--rate none` clears
  it on an edit. A Project with no `--colour` takes the server's least-used
  colour slot among every Project on the plan, archived ones included, and the
  preview names that slot.
- `person copy <name>`, `project copy <name>` and
  `assignment copy <project> --person <name>` create a second record from one
  that exists, carrying what the app's own Copy carries: a Project's colour,
  tags, notes and absence flag; a Person's Location, Daily rate, Availability, tags and
  note; an Assignment's Person, dates, Share, name, tags, note and thin link. A
  copied Assignment keeps the same work item and reuses the existing shared
  baseline without creating or overwriting one, keeping its dates-assumed
  marker; Project and Person copies carry no link. **No work follows
  a copy** - a copied Person or Project has no Assignments - and the source is
  untouched. The name is the app's own rule, `<source> (copy)` and then
  `(copy 2)`, `(copy 3)` while a live record holds it.
- `person edit <name>` and `project edit <name>` change a record that already
  exists, and print a diff of exactly the fields that change. The preview also
  states what the change costs: an Availability or a Location change prints the
  FTE-days the Person offers before and after, and switching a Project's
  `--absence` prints the FTE-days its Assignments are worth and the plan's
  Capacity and Allocated either side. Tags are **added and removed, never
  replaced** - `--tag` adds one, `--untag` removes one, and the preview prints
  the resulting tag list in full - so no tag somebody else added is dropped
  silently. There is no `--tags` to replace the list. A key whose tags carry
  weights is converted in one edit - several `--tag` and `--untag` in the same
  command - because the plan refuses a half-weighted key.
- `assignment add <project>` creates one Assignment on a Person over `--from`
  and `--to` at `--share`; `assignment move <project>` reschedules or resizes
  one. Over-allocation is allowed and stated before it is made, never refused.
- `person archive` and `person restore` - and the same pair for a Project and
  for an Assignment - are the reversible way out, described above.
- `holiday add <location> <date>` and `holiday remove <location> <date>` write
  one date of one Location's list. The preview prints that Location's resulting
  list in full, so a lost entry is visible before it is written.
- `plan currency <code>` sets the plan's Currency to `USD`, `CHF` or `EUR`,
  previews first and applies with `--apply`. Changing Currency relabels amounts
  and converts no stored rate.
- `milestone add <name>` and `milestone edit <name>` create a Milestone and move
  or change one. **A Milestone can be created and edited but never removed**: it
  has no archived state, so there is no action here to take one out of a plan,
  and deleting one stays in the app where it can be seen.

The app has to be started at all - `node server.mjs`, with `PACT_URL` naming it
when it is not on `http://localhost:4173` - and it has to be the one holding this
plan file: before writing, the tool reads the app's `/api/plan-file` and refuses
rather than change a different plan. Each write then sends its body through the
app's own route, the route the interface itself uses. So the validation, the
atomic write and the guard against a file changed underneath are the app's, not
a second copy here, and the change is one step back with the Undo control.

After writing, the tool reads the plan back and confirms the record holds what
it asked for. A write the plan does not show exits non-zero and says it did not
land. The preview and that read-back are the proof; a zero exit on its own is
not.

## Importing and syncing from Azure DevOps

Three commands work a [Connection](../GLOSSARY.md#connection) through the app.
None of them reaches Azure DevOps itself: the server acquires the Azure CLI
access token, reads the plan's [Mapping](../GLOSSARY.md#mapping) and makes every
call, and the tool asks the app's own `POST /api/ado/import` and
`POST /api/ado/sync` - the routes the ADO operations' presses use - and prints
what came back. So the two lists' level mapping, the nearest project level the
plan actually has a Project for, the assumed month, the sprint by date, the
[Baseline](../GLOSSARY.md#baseline) and the nesting warning are the app's own
rules rather than a second copy, and the access token is never read here, never
printed, and never in an answer.

**`ado workitem <id>` reads, and writes nothing.** It prints what ADO holds for
that work item - its type, its title, its owner, its iteration and its own dates
- and what an import would make of it: which level it would land at, which
Project it would attach to and which project level it walked over to get there
when the plan has no Project of that title, which sprint's dates placed the
block, and any warning or offer it would raise. It takes no `--apply` and needs
none, so a batch is planned before anything is touched. An item whose
[Link](../GLOSSARY.md#link) is already on the plan says so, naming the records
it is, and offers another Assignment rather than reading as a fresh import.
`--person <name>` previews the import onto a chosen live Person when ADO's owner
matches nobody.

**`ado import <id>...` takes one id or a list, previews each one, and applies it
with `--apply`.** Each id is its own import: a refusal does not abandon the ids
after it, each outcome is reported as it happened - imported, refused with its
cause, or waiting on an offer - and each applied import is one plan write and
one Undo step back, exactly as in the app. A work item id may also be the
browser's link to it, by the same rule the app reads one by. After writing, the
tool reads the plan back and confirms every record it said it imported, so a
write the plan does not show exits non-zero.

**Three offers can come back from an import, and each needs its own flag.**

- An item whose ancestor or descendant is already on the plan as an
  [Assignment](../GLOSSARY.md#assignment) raises the nesting warning - the same
  work would be planned twice - and `--anyway` accepts it.
- A project-level item whose title a live [Project](../GLOSSARY.md#project)
  already carries raises the choice: `--use-existing` stores the link on that
  Project and creates nothing, `--as-copy` imports the item beside it under the
  app's own copy name, `X (copy)`.
- An item live records already carry raises the offer to import **another
  Assignment** on the same work item, which `--another` answers; it adds a
  second link on the live Project and leaves the existing shared baseline
  unchanged.

Without the matching flag the item is refused and the offer is printed in words,
because an agent must say which press it means. A flag that answers a different
offer is an error and not a yes, and a flag with no offer in front of it is
simply unused, so one batch can carry a flag only some of its ids need. An id
that raises two offers in turn is asked again after each answer, and every
refusal names the offer that came back.

**An owner ADO cannot match asks for a Person, and `--person <name>` answers
it.** An assignment-level import matches ADO's owner to a live Person by email
automatically. When the owner matches no live Person, or the item is unassigned
or assigned to a group, the import returns the item and its context with the
list of every live Person; no Person is ever created by an import. `--person
<name>` (a name or id from the plan's live People, checked by the server)
continues the import on that Person, and `ado workitem <id> --person <name>`
previews the same choice. With no live People at all the import refuses and says
a Person must be added to PACT first.

**`ado sync` is the comparison the app makes**, over every work item the plan
links to, one work item at a time: a work item linked by a Project and by one or
more of that Project's Assignments is one group, read and written once. It
compares **the title only** - start and end
dates, iteration and owner are never compared, conflicted or written - and prints
the counts (per work-item field), each item whose title moved and to which side,
the moves a re-parented item offers, the items that are gone, and the ones Azure
DevOps would not answer for. `--apply` applies what agreed - a title only one
side moved, in both directions - as one plan write, so the run is one Undo step
back. A title both sides moved is a [Sync conflict](../GLOSSARY.md#sync-conflict)
keyed by work item id and field: it is left exactly as it is and printed with
both values, for a human to settle in the app, which asks for one of the two.
There is deliberately no flag to resolve one, because nothing here may guess a
side.

A server that is not running is named as that and nothing else, and a record the
signed-in account cannot read or write is reported with Azure DevOps' own refusal
rather than skipped.

The three exit differently, which is how a script reads them. `ado workitem`
exits zero when it read the item, refused or not, because a refusal is its
answer. `ado import` exits non-zero when any id was refused or is waiting on an
offer, even though the ids around it were imported - and a preview that would
import everything exits zero. `ado sync` exits non-zero when any record was
refused. A server that is not running, or a plan the app is not holding, is an
error for all three before any work item is read.

## Seeing what the app shows

Two commands are about neither the plan nor its figures but how the app draws
it. Both read the running app, because the display settings live there.

- `view` prints the Saved settings - the Zoom and each zoom's Grid spacing, the
  Row height, the overlays, the palette, the Block label, the Stack value,
  whether the Stack rail
  is folded, and the two sort orders - together with the report settings: the
  report's zoom, which of its six reports is showing (`By project`, `By
  person`, `By tag`, `Utilisation`, `Tag catalog` or `Tag matrix`), each
  merged report's Measure (`fte`, `allocation` or `cost`) and Display
  (`table` or `area`) - `By project report`'s, `By person report`'s and
  `By tag report`'s Measure settings stored apart from each other, and `By
  project report`'s Display apart from `By tag report`'s, with `By person
  report` Table-only - `By tag report`'s Level (`projects` or `people`), the
  Tag catalog report's Rows (`tag` or `record`) and Level (`people`, `projects`
  or `assignments`), the Tag matrix report's Level (`people`, `projects` or
  `assignments`), the plan period, Step, Currency and sprint cadence they rest on, and
  the URL the app serves on,
  so a reader knows where to open. A config still naming the old separate
  `allocation-by-tag` view reads as the By tag report in `allocation` Measure, one
  still naming `allocation-by-person` reads as the By person report in `allocation`
  Measure, one still naming `tags-by-person` reads as the Tag matrix
  report on its People Level, and one naming the `Utilisation` report's
  earlier label `Allocation against capacity` (or its `report`-suffixed form)
  reads as `Utilisation`.
- `view set <key> <value>` changes one of those settings, previews first, and
  needs `--apply` like a plan write. The app's Undo covers the plan and not its
  display, so the preview prints the command that puts the setting back. The
  Block label is written as
  `view set blockLabel <project|assignment|both|none>` - an explicit value, never
  a cycle, because a command line has room to say which one it means. It
  defaults to `both`, and `none` (or the menu label `No labels`) draws no block
  labels at all. `view set stackValue <fte|cost>` chooses whether each Projects
  stack row shows its FTE-days or its Cost, defaulting to `fte`. Both sort
  orders default to Name ascending; a sort key accepts
  an optional direction, or `none` to keep that list in the plan's own order. The `By tag report`'s
  Measure is `view set reportTagMeasure <fte|allocation|cost>` and its Display is
  `view set reportTagMode <table|area>` and its Level is
  `view set reportTagLevel <projects|people>`, defaulting to `projects` and
  falling back to it for an unknown stored value; the `By project report`'s are
  `view set reportProjectMeasure <fte|allocation|cost>` and
  `view set reportProjectMode <table|area>`; the Tag catalog report's Rows is
  `view set reportCatalogMode <tag|record>`, defaulting to `tag` and falling
  back to it for an unknown stored value, and its Level is
  `view set reportCatalogLevel <people|projects|assignments>`, defaulting to
  `people` and falling back to it for an unknown stored value; and the Tag
  matrix report's Level is `view set reportMatrixLevel <people|projects|assignments>`,
  defaulting to `people` and falling back to it for an unknown stored value.
  Each report's settings are independent, the two merged reports' Measures are
  independent of each other, and the By tag Level, the Tag catalog report's Rows
  and Level and the Tag matrix report's Level are independent of every other
  setting. The old `Tags by person` report
  key and label are accepted where a report is chosen and read as the Tag
  matrix report, the `Utilisation` report is chosen by its key `allocation` or
  its label `Utilisation` as well as its earlier `Allocation against capacity`
  label, and the earlier labels that ended in `report` are accepted too.

Neither touches a plan record, a figure, or anything that deletes.

What `view` prints is what the screen should be drawing, never what it drew.
**Appearance is checked by looking**, and
[Checking how PACT looks](checking-appearance.md) says how: measured, or looked
at, and what to say when neither happened.

## What it will not do

- Delete anything, or take a record out of a plan for good. Nothing here reaches
  the app's deletion.
- Remove a Milestone. It is created and edited; deleting one stays in the app.
- Change a plan with the app closed, or change a plan the app is not holding.
- Change the plan period, the Step or the sprint cadence, or set a View key it
  does not name. The refusal says which control in the app does.
- Settle a sync conflict. Both values are printed and the field is left alone;
  the app is where one of them is chosen.
- Reach Azure DevOps itself. Its three `ado` commands go through the app's own
  routes, so every ADO read and write is the server's: the tool never calls ADO,
  never reads or acquires the connection's credential, and never reads the
  plan's [Mapping](../GLOSSARY.md#mapping) itself. The
  connection is set up and tested in the app, from `Settings` then
  `Azure DevOps...`, and its operations open from the `ADO`
  button in the top bar.
- Unlink a record. Taking a link and its baseline off stays in the app, in the
  record's own footer.
- Tell you what the screen looks like. Only measuring it or looking at it does.

## The commands, in full

The table below is generated from the tool's own list of commands, by
`node bin/pact.mjs --help table`, and a test compares the two so that neither
can change alone. One row per command, in one stated order: the reads that
answer a question, then the writes that change a plan, then the three that work
Azure DevOps through the app, then the two about how
the app draws it. The Needs column is the difference that matters: a row that
needs the plan file works from a checkout with no app running, and a row that
needs the app is refused when nothing is serving it - and the three ADO rows need
a connection set up as well, which the refusal names.

<!-- command-table:begin (generated by node bin/pact.mjs --help table; edit the tool, not this block) -->
| Command                          | What it does                                            | Needs                         |
| -------------------------------- | ------------------------------------------------------- | ----------------------------- |
| `plan`                           | the plan period, Step, counts and totals                | the plan file                 |
| `people`                         | each Person: Capacity, Allocated, Remaining, of offer   | the plan file                 |
| `person <name>`                  | one Person, and the Assignments meeting the period      | the plan file                 |
| `projects`                       | each Project: Allocated, of plan, of capacity           | the plan file                 |
| `project <name>`                 | one Project, and the Assignments meeting the period     | the plan file                 |
| `tags`                           | each tag with its FTE-days                              | the plan file                 |
| `tag <tag>`                      | one tag by name, or every tag under a tag key           | the plan file                 |
| `capacity`                       | Capacity offered against Allocated, per time bucket     | the plan file                 |
| `holidays`                       | the holidays as stored, by Location                     | the plan file                 |
| `milestones`                     | the Milestones as stored                                | the plan file                 |
| `person add <name>`              | create one Person                                       | the app                       |
| `project add <name>`             | create one Project                                      | the app                       |
| `person copy <name>`             | copy one Person, with no Assignments                    | the app                       |
| `project copy <name>`            | copy one Project, with no Assignments                   | the app                       |
| `person edit <name>`             | change one Person's fields                              | the app                       |
| `project edit <name>`            | change one Project's fields                             | the app                       |
| `assignment add <project>`       | create one Assignment                                   | the app                       |
| `assignment move <project>`      | reschedule or resize one Assignment                     | the app                       |
| `assignment copy <project>`      | duplicate one Assignment                                | the app                       |
| `person archive <name>`          | archive one Person                                      | the app                       |
| `person restore <name>`          | restore an archived Person                              | the app                       |
| `project archive <name>`         | archive one Project                                     | the app                       |
| `project restore <name>`         | restore an archived Project                             | the app                       |
| `assignment archive <project>`   | archive one Assignment                                  | the app                       |
| `assignment restore <project>`   | restore an archived Assignment                          | the app                       |
| `holiday add <location> <date>`  | add one holiday date for one Location                   | the app                       |
| `holiday remove <location> <date>` | remove one holiday date for one Location                | the app                       |
| `plan currency <code>`           | set the plan's Currency                                 | the app                       |
| `milestone add <name>`           | create one Milestone                                    | the app                       |
| `milestone edit <name>`          | move or change one Milestone                            | the app                       |
| `ado workitem <id>`              | what ADO holds, and what an import would do             | the app and ADO, reading only |
| `ado import <id>...`             | import work items, one at a time                        | the app and ADO               |
| `ado sync`                       | compare every linked work item, and apply what agrees   | the app and ADO               |
| `view`                           | how the app is displaying the plan, and where it serves | the app, reading only         |
| `view set <key> <value>`         | change one Saved setting                                | the app                       |
<!-- command-table:end -->

The options a command takes, the JSON keys its `--json` answer carries, and the
words of every refusal are in `--help`, under the command's own heading.
