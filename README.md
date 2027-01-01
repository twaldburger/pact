# PACT

**People Allocation & Capacity Tracker** - or also **Project Allocation & Cost Tracker**. Both describe the same tool: a local plan of your team and projects, showing who works on what, for how long, at what share, and what it costs.

<p align="center">
  <a href="docs/images/plan.png"><img src="docs/images/plan-thumb.png" width="32%" alt="PACT Plan page: Timeline of people, projects and assignments"></a>
  <a href="docs/images/person-edit.png"><img src="docs/images/person-edit-thumb.png" width="32%" alt="PACT Person edit dialog"></a>
  <a href="docs/images/assignment-edit.png"><img src="docs/images/assignment-edit-thumb.png" width="32%" alt="PACT Assignment edit dialog"></a>
  <br>
  <a href="docs/images/report-cost-by-project.png"><img src="docs/images/report-cost-by-project-thumb.png" width="32%" alt="PACT Report page: Cost by project table"></a>
  <a href="docs/images/report-allocation-by-tag.png"><img src="docs/images/report-allocation-by-tag-thumb.png" width="32%" alt="PACT Report page: Allocation by tag area charts"></a>
  <a href="docs/images/report-utilisation.png"><img src="docs/images/report-utilisation-thumb.png" width="32%" alt="PACT Report page: Utilisation capacity vs allocation chart"></a>
</p>


## Running PACT

```
node server.mjs
```
Node 24 or later, including the current supported LTS release, is the only requirement. Beyond that there is nothing to install, no build step and no dependency. PACT runs a local server on loopback only (`127.0.0.1`), reachable on <http://localhost:4173> by default. Its API accepts writes only as same-origin `application/json` and refuses cross-origin requests. If the port is already in use, start it with `PORT=4174 node server.mjs`; a malformed or invalid plan file stops startup with a plain message instead of a stack trace. It starts from a small seeded plan so the screen is not empty.

To run a specific version instead, see [Running a specific release](#running-a-specific-release).


## Key features

- **Plan capacity on a timeline** - *Who works on what, when, and at what share?* Drag Projects onto People, create, move and resize Assignments, mark holidays and absences, and see availability and over-allocation as the plan changes.
- **See workload and utilisation at a glance** - *Who is overloaded, who has room, and where is the crunch?* Row totals compare assigned share with availability at the Marker, the Utilisation report shows allocated against offered capacity, and the Minimap gives an overview of the whole period.
- **Reports for decisions** - *How is work distributed, how much capacity is used, and what does it cost?* `By project`, `By person` and `By tag` are merged reports over FTE-days, Allocation and Cost, with `By project` and `By tag` in Table or stacked Area display and `By person` Table-only. `Utilisation` is a capacity-against-allocation chart, `Tag catalog` and `Tag matrix` list and pivot tags, and the plots on `By project` Area, `By tag` Area and `Utilisation` offer `Copy plot` for a slide-ready PNG, with filters and consistent totals throughout.
- **Tags that make the plan queryable** - *Who or what belongs together, and how does work split across categories?* Plain, keyed and weighted tags classify People, Projects and Assignments; colour by key, filter across levels, pivot By tag, and browse the Tag catalog and Tag matrix.
- **Cost and rates alongside capacity** - *What does this plan, project, person or tag cost?* Optional daily rates and a plan Currency turn FTE-days into Cost in the reports and Projects stack, with clear No rate and partial-rate handling.
- **Change plans safely** - *What if we move work to another date or person, duplicate a group, or remove something?* Multi-select and move a group, copy/paste relative groups with landing previews, delete in one step, archive and restore records, and Undo/Redo whole changes as one unit.
- **Own your data, locally** - *Where is my data, and can I trust it?* One plan JSON file and one local config, atomic writes, stale-write refusal, automatic save status, no telemetry, and no cloud dependency; a team can share the plan file from a shared drive.
- **Optional Azure DevOps alignment** - *How does our delivery plan stay aligned with the Azure DevOps backlog?* Import or link mapped work items, sync titles with conflicts raised rather than guessed, write back linked Assignments, and mark linked records on the plan.
- **Scriptable and agent-ready** - *How can automation read or change PACT without bypassing its rules?* The command-line tool exposes plan reads, writes and the live view state, using the same validation, reporting rules and atomic writes as the app.
- **Easy to learn and tune** - *Where is that control, what does it do, and how do I get back to a clean view?* Hover tooltips explain controls, Help is searchable (Feature reference, Top bar, Save status, Panels and drawer, Glossary and Command line), a Settings `Server logs` dock shows Azure DevOps endpoint calls live, and Saved settings with Reset view let each view be adjusted and restored.


## Data model and design principles

PACT keeps one small plan and derives everything it shows from it. The guiding principle is a single source of truth:
- one plan file holds the work,
- every report figure is derived from the plan with the same working-day rules,
- every plan write is explicit, atomic and undoable,
- and config holds only local settings.

The core concepts and design choices are:
- **Three record levels:** **People** (who works), **Projects** (what the work is) and **Assignments** (who works on which Project, from when to when, at what Share). An Assignment joins one Person to one Project over a continuous date range.
- **Tags and weights:** every level can carry free-text tags - plain (`DevOps`), keyed (`function:DevOps`) or weighted (`function:DevOps:60`). **Keys** are a naming convention, not a fixed schema and PACT does not require particular keys. **Weights** are validated and used where values are split by tag. Meaningful keys and tags are what make the reports expressive.
- **Two pages - Plan and Report:** **Plan** is where the plan's records are edited and drawn on the Timeline. **Report** reads the same plan without editing its records and draws tables and plots.
- **One Filter across both pages:** the top-bar **Filter** narrows People, Projects and Assignments and carries across Plan and Report. It is a session-only query, never saved into the plan.
- **Two local files:** the active plan is one JSON file (`.pact.json`) holding the plan content. `data/config.json` beside the app holds the active plan path and this installation's saved display/report settings. Writes are atomic and plan writes are also refused if the file changed on disk since PACT last read it. The undo history lives in the running server's memory, not on disk.
- **Local-first governance:** PACT runs on a local Node server and keeps the plan and config local. It has no telemetry and no cloud dependency, and sends nothing anywhere unless you explicitly use the optional Azure DevOps integration.
- **Collaboration with a shared plan file:** a team can point multiple PACT installations at the same plan file on a shared drive while everybody keeps their own `config.json`. There are no accounts, permissions or live synchronisation: others' changes appear after a reload, the changed-on-disk guard refuses a stale write rather than silently overwriting it, and concurrent edits are not merged.
- **Optional Azure DevOps integration:** a configured mapping lets you import work items as Projects or Assignments, link or unlink existing records, sync linked titles (with conflicts raised rather than guessed) and write back a linked Assignment. It authenticates through Azure CLI on demand and calls Azure DevOps only on explicit operations: `Test connection`, `Save mapping`, `an import`, `linking an existing Assignment`, `a sync`, `a write back` and `picking the ADO stack rank sort`.
- **Agent-friendly tooling:** every read, write and live view state is exposed through a documented command-line tool that shares the app's validation, report math and atomic writes - no separate backend or direct file editing required.


## Running a specific release

PACT 0.1.0 can be run from the tagged checkout or from the source archive on
the [Releases page](https://github.com/twaldburger/pact/releases).

Clone the tag directly:

```
git clone --branch v0.1.0 --depth 1 https://github.com/twaldburger/pact.git
cd pact
node server.mjs
```

Or clone first and check out the tag afterwards:

```
git clone https://github.com/twaldburger/pact.git
cd pact
git fetch --tags
git checkout v0.1.0
node server.mjs
```

On the Releases page, the source archive under `Assets` (`Source code (zip)` or
`Source code (tar.gz)`) holds the same tagged source: download it, extract it,
and run `node server.mjs` from the extracted folder.

Plan data lives under `data/` beside the code and is not tracked by git: your
plan file and your local settings at `data/config.json`. Switching to another
tag in the same folder leaves that data in place. Running from a new folder
starts from a fresh seeded plan, so to keep your plan, copy your plan file into
the new folder's `data/`, or point the new checkout at the existing plan file
through the Plan file panel or `PACT_DATA`.


## Docs

- [`GLOSSARY.md`](GLOSSARY.md) - domain model and its language.
- [`docs/features.md`](docs/features.md) - what each capability does, how it behaves and where its controls live.
- [`docs/agent-tooling.md`](docs/agent-tooling.md) - command line: the reads, writes and limits, the `view` read for what the app is drawing, and the command table it generates for itself.
- [`docs/index.md`](docs/index.md) - every page under `docs/`, with what it is for.
- [`CHANGELOG.md`](CHANGELOG.md) - what changed in each release.
- [`RELEASING.md`](RELEASING.md) - checklist for cutting and verifying a release.
- [`docs/checking-appearance.md`](docs/checking-appearance.md) - how to check what the app draws, measured or looked at.
- [`docs/adr/`](docs/adr) - key decisions behind PACT.
- [`AGENTS.md`](AGENTS.md) - map for an agent working in this repository.

## Licence

MIT, 2026 twaldburger - see [LICENSE](LICENSE).