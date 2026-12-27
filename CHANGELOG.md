# Changelog

All notable changes to PACT are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
While PACT is pre-1.0, its versioning policy is described in
[RELEASING.md](RELEASING.md).

## [0.1.0] - YYYY-MM-DD

First public release.

### Added

- Plan capacity on a Timeline of People and Projects: create, drag, move and
  resize Assignments, track holidays and Absences, and see Availability and
  over-allocation as the plan changes.
- Manage records safely with archive and restore, deletion with Undo and Redo,
  and multi-select group move, delete and copy/paste with landing previews.
- Analyse the plan with By project, By person, By tag, Utilisation, Tag catalog
  and Tag matrix reports: By project and By tag draw a table or a stacked area
  chart, Utilisation draws a chart, By person is table-only, and the two tag
  reports are tables; with filters and copyable plot images on the charts.
- Classify People, Projects and Assignments with plain, keyed and weighted
  tags, colour by key, and filter and pivot by tag.
- Model Cost from optional Daily rates and one plan Currency, with clear
  `No rate` and partial-rate handling in reports and the Projects rail.
- Keep plan data local in one readable JSON plan file and one local settings
  file, with atomic writes, stale-write refusal, automatic save status, no
  telemetry and no cloud dependency.
- Align a plan with Azure DevOps through optional import, linking, sync and
  write-back operations, with conflicts raised for a person to resolve and
  network calls made only on explicit presses.
- Work with the plan from a terminal through `bin/pact.mjs`, using the app's
  own validation, report rules and atomic writes, including JSON reads, guarded
  writes and the live view state.
- Learn and tune the interface with searchable in-app Help, hover tooltips,
  keyboard shortcuts, Saved settings and Reset view.

### Fixed

- Partially rated Cost rows are marked with a leading `*` and an explanation,
  while unrated rows read as `No rate`.
- Weighted People tags split planned FTE-days into their shares and show an
  `Unattributed` row where weights do not fill Availability.
- Report plot exports render at higher resolution with clearer y-axis spacing,
  consistent plot card heights and a borderless copy control.
- Group copy/paste previews every Assignment's landing row, dates and Share
  before paste, and multi-selection uses the same outline as a single selection.
- Settings and menu labels are consistent, with tooltips on menu controls.
