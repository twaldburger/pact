---
name: pact-docs
description: Write, edit, split, move, or review PACT documentation and in-app Help pages under docs/. Use when adding or editing docs/features pages, updating docs/index.md or Help copy, splitting or reorganising documentation, or checking docs against the code and tests.
---

# PACT docs

This skill owns PACT's docs conventions. It does not replace the project map
([`AGENTS.md`](../../../AGENTS.md)), the language
([`GLOSSARY.md`](../../../GLOSSARY.md)) or the feature reference
([`docs/features.md`](../../../docs/features.md)); read those first.

## Audience and voice

- Write for the person using PACT and reading its in-app Help: the person who
  manages People, Projects, Assignments, schedules and reports.
- Lead with what the user can do and how to do it. Do not lead with element
  inventories, CSS measurements, resizing or wrapping mechanics, or
  implementation notes.
- Use PACT's terms from `GLOSSARY.md`, obey each term's `_Avoid_` line, and
  quote visible UI labels exactly as the interface wears them.
- Keep prose plain and short: active voice, concrete actions, no filler.
- Exact rules, edge cases, measurements and accessibility details go in
  `Good to know` only when genuinely useful. Otherwise link to
  `docs/agent-tooling.md`, an ADR, or the code rather than duplicating them.
- Preserve facts. Never invent behaviour or numbers; verify against the
  interface, constants or code-owned strings and tests.

## Document tree

Make small leaf pages a reader can finish in one sitting. Broad concept or
UI-area pages may be short maps linking to leaves, not dumps of every detail.
Organise feature pages under this approved grouping:

- `Start here` - what PACT is, first plan, plan file, getting around.
- `Plan board` - top bar; Timeline; People; Projects stack; Assignments;
  selecting and copying; Filter; Undo/Redo.
- `Settings and schedules` - Settings drawer; view and density; bands and
  markers; Plan period; Sprints; Holidays; Tags; Milestones; In-app help.
- `Reports` - overview; By project; By person; By tag; Utilisation;
  Tag catalog; Tag matrix; Cost and Currency.
- `Azure DevOps` - Connection and Mapping; ADO operations; importing and
  linking; Sync; Sync conflicts; Write back; Unlink; troubleshooting.
- `Reference` - keyboard shortcuts; command line (`docs/agent-tooling.md`);
  glossary; ADRs.

These are representative leaves; split an area into smaller pages as it grows.
Move existing sections into this tree as they are split rather than keeping a
parallel outline. Keep `GLOSSARY.md`, the ADRs and `docs/agent-tooling.md` in
their existing roles, not as feature pages.

## Page template

Every feature page opens with front matter and follows this shape:

```markdown
---
type: Reference
title: Short page title
description: One sentence saying what this page does.
scope: One sentence saying what this page covers and what belongs to sibling pages.
---

# Short page title

This page covers ...; ... belongs to [Sibling page](sibling.md).

## Short read

One short paragraph of plain user-facing prose (not bullets) saying what this
is and what it lets the reader do.

## Using it

Concise, task/action-oriented steps and controls, using the interface's labels.

## Good to know

Optional. Exact rules, edge cases, measurements or accessibility details only
where useful; link instead of repeating another page's fact block.
```

- The visible scope line under the H1 is required on feature pages. It says what
  this page covers and which sibling page owns adjacent material.
- `Short read` is one prose paragraph, not a bullet list.
- `Using it` is practical human usage: what to press, what appears, what
  happens. Keep it task-focused.
- `Good to know` is optional and compact. Do not introduce markup the Help
  renderer cannot draw (its supported constructs are in
  `public/lib/markdown.mjs`); use a plain section unless the renderer supports
  the form.
- Do not repeat the same fact block in both `Using it` and `Good to know`.

## User-first wording test

Before keeping a sentence, ask: does this tell the reader what they can do and
how, or does it describe how the interface is built? Rewrite the second into
the first, or move it to `Good to know`/an ADR/code.

The pilot rejected the old `Top bar` text because it led with window width,
wrapping and an inventory of plan identity and control internals.

Avoid:

> The identity (wordmark, plan period and save status) sits at the left of the
> first row. When the window has room for everything, the controls sit
> right-aligned on one row; otherwise they wrap into right-aligned rows.

Good:

> From the top bar you can switch between `Plan` and `Report`, open Azure
> DevOps with `ADO`, filter the board, jump to `Today`, change zoom and
> density, undo or redo a change, and open Settings. Save status beside the
> wordmark tells you whether plan writes have landed.

Keep resizing and element measurements for `Good to know` only if they help a
user, otherwise leave them out of the feature page.

## Workflow

1. Read `AGENTS.md`, the relevant glossary terms, `docs/index.md`, the existing
   page or `docs/features.md` section, `public/lib/help.mjs` and the coupled
   tests before writing.
2. Pick the right leaf page in the tree. If a section is too broad, split it
   into leaf pages plus a short map rather than growing one page.
3. Draft with the page template, checking every UI label and PACT term against
   the code and `GLOSSARY.md`.
4. Verify figures and code-owned strings against their owning constants or code
   rather than copying stale prose.
5. When moving or splitting, run the checklist below and update all coupled
   files in the same change.
6. Finish with a fact-diff pass: compare old and new page fact by fact, and
   check no rule, number, edge case, label or link was lost or duplicated.

## Splitting and moving checklist

- Preserve every fact and number from the source page. If something is
  deliberately dropped, confirm it belongs elsewhere or is no longer true.
- Use one-line Markdown link labels, e.g.
  `[Holidays](holidays.md)` or `[Sync](sync.md#sync-conflicts)`, so the Help
  link parser and docs tests can see them. Avoid links split across lines.
- Update `docs/index.md` (every page under `docs/` must be listed and resolve).
- Update the Help document/tree manifest and allowlist in `public/lib/help.mjs`
  and the in-app Help copy and document counts in `docs/features.md`.
- Update any `docs/features.md` pointer or map entry for the moved section.
- Update coupled tests together: `test/docs.test.mjs` (front matter, page
  listing, capability sections, Settings menu map, Help document list and
  counts, code-owned strings and figures), `test/help.test.mjs` (allowlist,
  served documents, anchors, search, renderer constructs), and as applicable
  `test/markdown.test.mjs`, `test/accessibility.test.mjs`,
  `test/accessibility-measured.test.mjs` and `test/help-measured.test.mjs`.
- Run the docs/help tests, for example `node --test test/docs.test.mjs
  test/help.test.mjs test/markdown.test.mjs`, plus the measured tests when UI
  copy or layout changed.

Docs and Help tests are tightly coupled: a page split or new Help document
changes the allowlist, counts, sections and anchors at once. Update them
together and expect a green docs test only after all of them agree.
