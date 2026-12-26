---
type: Reference
title: "PACT scope"
description: What the first version covers, what is deliberately left out of it, and what has landed since.
---

# PACT - scope

Confirmed by the owner on 2026-11-02. The first version is locked; the interface was designed through the `frontend-design` skill and built. Everything under "later" is deliberately out of the first version.

## First version

- **People rows** - one row per Person, drawn a full FTE tall, ordered by Name ascending by default (the plan's own order stays available from the command line). Each Person's Availability is drawn inside the row as an availability line with the unavailable band above it, so an absolute share fills exactly its own height on every row. The line is hidden by default and can be drawn from the Settings menu: hiding it hides the mark of the measurement, never the measurement, so the row heights, the over-allocation band and every figure stay exactly as they were.
- **Person** - name and availability, stepped by the plan's percentage step, required; an optional Location, an optional Daily rate (a positive whole number from 1 to 9999 in the plan's Currency, blank for no rate), any number of Person tags and an optional note. No role or skillset field: labels about a person are Person tags.
- **Projects** - Projects with name, colour, tags and notes; add and edit them here. The rail collapses to the left from a control at the right of its header; collapsed, the rail and its list are gone, the timeline and its Person column take the full width, and the same control sits at the left edge at the same height to reopen it. The collapsed state is a saved setting kept in the config and restored on load, not written to the plan; while collapsed and filtered, the control shows the number of Projects the filter leaves and the layout stays collapsed.
- **Drag to create** - dragging a Project from the Projects rail onto a Person's row creates an Assignment over a date range.
- **Horizontal drag** - dragging an Assignment's edge changes its start or end date, snapped to whole days with a readout while dragging.
- **Vertical drag** - dragging an Assignment's edge changes its share of the Person's Availability in the plan's percentage step, between one step and 100%. The same share is set by the plus-and-minus stepper a Person's Availability uses, in the Assignment popover and the New assignment panel, so an Allocation is set by dragging or by stepping, never free-typed.
- **One share per Assignment** - the share holds for the whole range; a change of share, or a gap, is a second Assignment.
- **Assignment extras** - any number of Assignment tags and an optional note.
- **The Marker** - a draggable vertical line on the Timeline, starting on today, with the date it sits on being the date the per-Person totals are read at. Each Person's row header reads their absolute assigned total together with their Availability, as `assigned/availability` - `96/80%` - turning to the signal colour when the total passes the Availability. It is drawn by default and can be hidden from the Settings menu: hiding it takes the line and its date chip away, so there is nothing to drag, and leaves the reading where it was.
- **Default view** - opens on the past plus the next eleven months at month resolution, with free scrolling in both directions.
- **Tags** - Person tags, Project tags and Assignment tags are separate vocabularies. A new one is typed, or an existing one chosen from the same kind: for a Person, tags already used on other People; for a Project, tags already used on other Projects; for an Assignment, tags already used on that Project's other Assignments. The vocabulary is derived from use and matched case-insensitively. Every element's tags are stored alphabetically, case-insensitive A-Z, so the chips read and the saved array reads the same order. Tags are recorded and shown on the grid; grouping and colour-coding by tag have since landed, and are listed under "Since v1" below.
- **Tag display** - a compact marker on the Assignment's rectangle and the Person's row header, with full editing in the Assignment popover and the Person form; the marker is hidden in month zoom, where a rectangle is a few pixels wide.
- **Zoom** - day, week, sprint and month views, changing only what the grid draws and never the stored dates. Sprint opens at half the week's width, so by default a two-week sprint spans what one week does at Week zoom, and its secondary band names the derived sprint chain in place of days or weeks; the Sprint zoom is shown but disabled until a sprint cadence is defined. Beside the zoom sit two stepper pairs: a row-height control that changes the drawn height of every row in 8px steps from 32 to 120, defaulting to 48, drawn with vertical arrows, and a grid-spacing control that changes the drawn width of one day in 1px steps from 2 to 48, drawn with horizontal arrows, each of the four zooms remembering its own width. Both are saved settings kept in the config and restored on load, not written to the plan, and Reset view restores the spacing defaults of 44, 16, 8 and 5px. A Today control sits between the Filter and the zoom group and scrolls the view so today is visible again.
- **Percentage step** - one whole-number setting from 1 to 100, under the Settings glyph in the same shape as the plan-period control, that governs both a Person's Availability and an Assignment's Allocation: the steppers, the panels and the vertical drag snap by it, and one step is also the floor. It is plan data, stored beside the period and defaulting to 10 when absent, so an existing plan loads unchanged. The server never enforces it, accepting any whole number from 1 to 100, so changing the step leaves every stored value exactly as it was.
- **Sprint cadence** - a cadence of the first sprint's start, the default length in days and a name rule of a prefix and first number, stored in the plan beside people, projects and assignments, with per-sprint adjustments keyed by ordinal. The chain is derived from the cadence and the plan period, never stored, so each sprint starts the day after the previous ends and the last is kept whole rather than cut at the period's edge; a longer sprint re-flows every later one. It is set in a panel opened from the Settings menu, which also clears it and returns the plan to no sprints; the Sprint zoom is shown but disabled until a cadence exists, and renaming one sprint leaves the rule naming the rest.
- **Archive** - a Show archived item in the top bar's Settings menu for People, Projects and Assignments, alone in its own group between the saved settings and the plan's because it decides which records are included rather than what is drawn, and session-only: every load starts with it off and `Reset view` leaves it alone. Archived entries are hidden while it is off and cannot take new Assignments until restored.
- **Delete** - a Delete beside Archive in the person panel, the project panel and the assignment popover permanently destroys the record at once, with no confirmation; an Assignment can also be deleted with the Delete key while the pointer is over its block. A deletion needs no prior archive and an archived record can be deleted too; there is no trash, and a deletion is recoverable only through Undo while it remains in the running server's history.
- **Minimap** - an overview strip of the Timeline, off by default and enabled from the Settings menu, fixed at the board's bottom-right. Its height is how much of the shown rows' available capacity is used on each day rather than an absolute assigned share, with over-allocation marked distinctly at the top of that scale; it follows the Filter and Show archived and shows an empty map when the Filter leaves nothing. The stretch the grid currently shows is highlighted and can be dragged, and the strip clicked, to scroll the Timeline along its time axis. It is kept in the config like Zoom and Row height and is independent of the collapsible Stack.
- **Saved settings** - the Zoom, the Row height, the Grid spacing per zoom, the weekend band, the holiday band, the Milestone rules, the availability lines, whether the assignment blocks are drawn, the Grid dividers, the Minimap, whether the Marker is drawn, the Colour palette, the Block label, the Stack value, whether the Stack rail is folded, and the two sort orders are saved settings: they are kept in `data/config.json` beside the app and restored on each load, never written to the plan. The Filter is deliberately not a saved setting, being a query, so it does not persist; nor does the Marker's date, being a cursor into the timeline - only whether the Marker is drawn does. `Reset view`, under the Settings glyph, returns every saved setting to its default in one press and leaves the plan, the plan path, the Filter and the Marker's date alone. A malformed stored value falls back to that setting's own default.
- **Filter** - one field in the top bar that hides everything on the grid not matching a case-insensitive substring, with People, Projects and Assignments all looked in by default and each switchable behind a scope popover that states how many areas are being searched; a matching Project appears in the Projects rail with all of its Assignments, a matching Person with all of their work, and a matching Assignment brings its Person's row and its Project. Typing offers a keyboard-navigable list of the plan's own vocabulary - project names, people's names, Project tags, Assignment tags, Person tags and notes, and, under a milestone prefix, Milestone names, tags and notes - each labelled with its source and how much it would match, prefix matches first. A term naming a milestone field - `milestone:`, `milestone tag:` or `milestone note:` - narrows the Milestones alone, leaving the rows whole, and the visibility rule still decides which of them are drawn. Row-header figures keep describing the whole plan, the filter is session-only and respects Show archived, and an empty result names what was typed and offers to clear it.
- **Persistence** - every change is written to the active JSON file; starting the app loads it. The app keeps no backups of its own: one file, backed up by the owner however they choose.
- **Plan file choice** - the active plan is one file, chosen from the `Plan file...` entry under the Settings glyph: the panel holds the current file's resolved path, a field to type another, Open and New plan. An existing file opens as asked and the resolved path is reported; a missing, read-only, deleted or unmounted file is refused plainly and the current plan stays loaded; a new plan is truly empty - no people or projects - and is offered under the `.pact.json` suffix, while a plain `.json` may still be opened but is never offered as a plan by default. Paths are stored absolute and resolved with `~` expanded, no relative paths; the choice is remembered in `data/config.json` beside the app, and `PACT_DATA` wins when set. The app writes only the chosen file, and refuses a write when the file changed underneath it since it was last read. The default is `data/default.pact.json`, the old `data/pact.json` moved to it on the first run with this code.

## The interface

Designed through the `frontend-design` skill and built. The brief it was given: **a calm planning instrument** - the grid is the hero, colour is spent only where it carries meaning, one strong typeface with a tight scale and aligned figures, quiet chrome with no cards and no shadows, and none of the templated looks (dashboard card kits, gradient washes, tracked-out capital labels).

## Later, deliberately not in v1

- Exports - the report draws its figures in the app and writes no file; copying a plot to the clipboard as a slide PNG has since landed, listed under "Since v1" below.
- Forecasting and scenario planning (what if this Project moves).
- Multi-user access and any server-side sharing.
- Import from other planners or spreadsheets at large: one Azure DevOps work
  item imports today - one at a time from the panel, or a list of ids in one
  command from the command line - which is one shape of import rather than the
  general one.

## Out of scope entirely

- Any hosted or cloud service: PACT runs locally over one file.

## Since v1

Amended later, on 2026-11-27, against what the app now does. The list above is
the record of what v1 promised; these are the things on it that have landed
since, so a reader is not told in the past tense about work they can use.

- Grouping, reporting and colour-coding by tag - see [Tags, typed tags and
  colour by key](features.md#tags-typed-tags-and-colour-by-key) and [the
  reports](features.md#the-reports).
- Holidays, configured per Location and full or half day - see [the holidays
  panel](features.md#the-holidays-panel) and [the holiday
  band](features.md#the-holiday-band).
- Reports - see [the report](features.md#the-report). Copying a report plot to
  the clipboard as a slide-ready 3x PNG has landed - see
  [the chart and its ruler](features.md#the-chart-and-its-ruler) - while the
  report still writes no report or plan file, so the file-export entry above
  stays.
- The By tag report's Projects / People level, its own remembered `reportTagLevel`
  setting and separate People-tag selection, splitting each Person's planned
  FTE-days across People tags with the same measures, display modes and whole-plan
  Allocation denominator; a Person's absolute tag weights divide those days by
  their Availability with any points below it as an `Unattributed` row, while
  other reports stay weight-agnostic - see [the reports](features.md#the-reports).
- The Tag catalog's By tag / By record Rows and, in By record, its own active
  Level (People / Projects / Assignments), each remembered as its own
  `reportCatalogMode` or `reportCatalogLevel` setting, drawing only the active
  level's table card with that level's shared tag choice - see
  [the reports](features.md#the-reports).
- Daily rates and Cost - a Person's optional Daily rate, the plan's Currency
  (USD, CHF or EUR, default USD), the third `Cost` Measure on By project, By
  person and By tag with the Currency stated once in each Cost report heading and
  grouped whole numbers in cells and ticks, and the Projects stack's own Stack
  value setting choosing FTE-days or compact Cost without a currency symbol or
  code with the exact ISO amount on hover - see [Cost](features.md#cost), [Currency](features.md#currency)
  and [Stack value](features.md#stack-value).
- The Azure DevOps connection and its operations - the settings that hold the
  connection, importing a work item, writing an Assignment back, syncing the
  linked records and unlinking one - see [the Azure DevOps
  settings](features.md#the-azure-devops-settings), [importing a work
  item](features.md#importing-a-work-item), [syncing a plan with Azure
  DevOps](features.md#syncing-a-plan-with-azure-devops), and, for the command
  line's own three commands, [PACT's command line](agent-tooling.md#importing-and-syncing-from-azure-devops).
