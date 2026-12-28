---
type: Reference
title: PACT feature reference
description: What each capability does, how it behaves, and where its controls live.
---

# PACT feature reference

A capability by capability account of the app that exists: what each one does,
the rules and edge cases a reader would otherwise trip over, and where its
controls live. The vocabulary is defined once in [`GLOSSARY.md`](../GLOSSARY.md)
and linked from here rather than restated, so the two cannot disagree.

The whole interface is one board: a column of People down the left, a
[Timeline](../GLOSSARY.md#timeline) of days across, and the Projects rail down
the side. Everything else is either in the top bar above it, behind the Settings
glyph in that bar, or on the report's own page. The plan itself is
one JSON file, and every change is written to it as it happens.

Start with [the plan and its file](#the-plan-and-its-file) if you are opening
PACT for the first time; the remaining sections are independent and each states
its own controls.

## The plan and its file

The plan is one JSON file holding the [Plan period](../GLOSSARY.md#plan-period),
the People, the Projects, the [Assignments](../GLOSSARY.md#assignment), the
Milestones, the holidays, the sprint cadence, the tag colours and the report's
tag split. The server reads that file at start-up and writes it after every
change; a page load re-reads the disk when the file's fingerprint shows somebody
else changed it, adopts that plan, and clears Undo and Redo with a notice,
while a reload of an unchanged file keeps the server's history. So the screen is
never ahead of the disk.

The default file is `data/default.pact.json`. On a fresh checkout it is created
from a seeded plan - three people and four projects, with one of the people
over-committed - so the first screen is not empty. That seed is convenience
data, not part of anyone's real plan. Only that built-in default path is
seeded: a plan path named by `data/config.json` or `PACT_DATA` that does not
exist is refused plainly rather than created behind the owner's back.

Every plan file carries a top-level `schemaVersion`, currently `1`. A plan
written before the field existed loads as version 1 and gains the field on its
next save. A plan whose `schemaVersion` is newer than this PACT supports, or is
not a whole number of at least 1, is refused with a clear message and left
untouched rather than read as the wrong shape or overwritten.

The active file is chosen in the [Plan file](../GLOSSARY.md#plan-file)
panel. A path is stored absolute with `~` expanded; there are no relative paths.
Opening a file that is not there is refused plainly and leaves the running plan
loaded; the panel then offers to create it instead, under the `.pact.json`
suffix. A symlink is resolved to its target, and writes go through to the target
while the symlink itself stays in place. A read-only or unreadable file is
refused plainly, and refusals state the reason without echoing the absolute path
or quoting the file's contents. Creating one gives a
plan with a default period and nothing else in it. `PACT_DATA` in the
environment wins over the panel and fixes the file for that run, in which case
the panel says so and its field is disabled.

Writes are atomic: the new plan is written to a temporary file beside the old
one and renamed over it, so an interrupted save cannot truncate the plan. A new
file is created readable only by its owner (`0600`) and new directories are
private (`0700`), while an existing file keeps its mode and ownership; a
read-only plan file is refused at startup as well as when opened. A save that
changes nothing writes nothing and adds no Undo step. A write is refused when
the file changed underneath the app since it last read it, which is what stops
two windows from silently overwriting each other. The app writes only the active
plan file and its own settings file, and keeps no backups of its own: the saved
settings live in `data/config.json` beside the app, not in the plan.

The server binds to loopback only (`127.0.0.1`); there is no non-loopback mode
in 0.1. Its API refuses cross-origin requests using `Origin`, `Host` and
`Sec-Fetch-Site` checks, and every API write must declare `application/json`.
A malformed or invalid plan file, or a port already in use, stops startup with a
plain message naming `PACT_DATA` or `PORT` and a non-zero exit rather than a
stack trace.

**Where the controls are.** The Settings glyph (`...`) in the top bar's primary
controls, then `Plan file...`, opens the Plan file panel in the settings drawer,
holding the current path, a field to type another, `Open` and `New plan`.

## The top bar

The top bar is shared by the Plan and Report pages and keeps its original
control order: the identity (wordmark, plan period and save status), then
`Plan`/`Report`, `ADO`, the Filter, `Today`, the zoom group, the row-height
pair, the Grid-spacing pair, Undo/Redo and Settings. When the window has room
for everything the controls sit right-aligned on one row; when it does not,
they wrap in that order into as many right-aligned rows as needed, so no
control is hidden, clipped or scrolled sideways. The Filter keeps its 16rem
input whenever its container is wide enough and shrinks only when the container
is narrower.

The bar's rendered height is measured and sets `--bar-h`, so the board below it
and the settings drawer and centred operations panel always start under the bar
it actually drew: they neither overlap it, leave a gap below it, nor cap a panel
against a stale bar height.

**Where the controls are.** The identity at the left of the first row, then
the controls in their original order: the `Plan`/`Report` switch, `ADO`, the
Filter, `Today`, the zoom group, the row-height pair, the Grid-spacing pair,
Undo/Redo and the Settings glyph, packed from the right and wrapping into
right-aligned rows when they do not fit.

## Save status

Three words sit beside the wordmark: `Saved`, `Saving...` and `Not saved`. They
track plan writes only - a half-filled panel, a typed filter, a changed saved
setting or a read-only Azure DevOps press (`Test connection`, or a preview that
writes nothing) is not a write and says nothing. While any write is in flight
the word is `Saving...`; with none in flight the most recent write's fate
decides, and `Not saved` stays on screen in the signal colour until a later
write lands.

**Where the controls are.** The top bar, after the plan period, beside the
wordmark. It is read-only, and a polite live region, so a screen reader
announces each change of state while a failing write keeps the refusal in its
own alert.

## Panels and the settings drawer

A panel is a record editor anchored beside the control that opened it, a settings
surface in the right-hand inset drawer, or - for the Azure DevOps operations
panel alone - a sheet centred over the grid below the top bar. Assignment,
Project, Person and New assignment panels are anchored editors: each opens beside
its trigger with an 8px gap, flips to the other side when there is no room, and
keeps its content height capped to the viewport.

Sprints, Holidays, Tags, Milestones (its list and its Add/Edit form), Azure
DevOps settings, Plan file and Help open in the settings drawer: an inset
right-hand sheet below the top bar, with a 12px inset (`--drawer-inset`,
`--sp-4`) below the bar and from the right edge, and the same 12px reserved above
the bottom edge as its cap. Each panel keeps its own width - Holidays 24rem,
Sprints 30rem, Tags 26rem, Milestones list and Add/Edit form 26rem, ADO settings
24rem, Plan file 24rem, Help 34rem. Its height follows its content, capped at
the space from below the bar to the bottom inset, so a short drawer such as Plan
file stays short and a long one scrolls internally. Help keeps its title,
document switch and search fixed and scrolls only its prose. Opening a Milestone
from the Milestones list replaces the list with the Add/Edit form in the same
sheet.

The Azure DevOps operations panel is not in the drawer: it is opened from the
`ADO` button in the top bar, so it is centred horizontally over the grid, at
the same 12px inset below the top bar (`--drawer-inset`) and the same 12px
reserved above the bottom edge as its cap. It is 46rem wide with `max-width:
calc(100vw - 2 * var(--drawer-inset))`; its height follows its content up to
the cap and a long body scrolls internally. It centres with auto margins rather
than a translated left, so the entrance animation's transform never fights the
centring.

Every panel is a raised surface - `--panel-surface` (`#FFFFFF`), a 1px border in
`--rule-strong`, and a two-layer ink shadow - with a full-viewport
`.panel-layer` carrying the 30% `--ink` veil over the page behind it. The sticky
footer paints the panel's own surface. Small menus and popovers - Settings, Filter
suggestions, sort menus, the operations panel's row actions menu, colour
pickers, the Milestone Related projects list and the other fixed dropdowns - are
not panels and keep their canvas surface, 1px `--rule-strong` border, and no
shadow or veil.

The [settings drawer](../GLOSSARY.md#settings-drawer), the centred operations
panel and every [anchored panel](../GLOSSARY.md#anchored-panel) share the same
modal layer: clicking outside the panel or pressing `Esc` closes it, the grid
cannot be clicked while it is open, and the dialog carries `aria-modal="true"`
while the page behind it is inert and hidden from assistive technology. `Tab`
and `Shift+Tab` stay inside the open panel, nested menus and popovers included,
wrapping at its ends. Focus returns by stable identity to the control that
opened the panel: a record editor returns to the redrawn block, row header or
rail row after Save - even when the record moved to another row, Person or
Project - and a panel opened from the Settings menu returns to the Settings
button. Opening a panel moves focus into it - the close control, or Help's
search field - and the settings drawer slides and fades in from the right under
the stylesheet's reduced-motion rule.

## People

A [Person](../GLOSSARY.md#person) is one row of the Timeline. The row header
carries their name, their
[Availability](../GLOSSARY.md#availability) figure read at the
[Marker](../GLOSSARY.md#marker)'s date as `assigned/availability`, and a
colour mark when their tags are coloured by key.

The anchored Person panel beside a row header holds everything a Person is: a
name, an optional Email,
an optional [Location](../GLOSSARY.md#location), an optional
[Daily rate](../GLOSSARY.md#daily-rate), an Availability, any number of
[Person tags](../GLOSSARY.md#person-tag), and a note. The Daily rate sits between
Location and Availability: a compact field of positive whole digits from 1 to
9999 per day, with the plan's [Currency](../GLOSSARY.md#currency) code beside it
and blank for no rate. The Email is what an
[import](../GLOSSARY.md#link) from Azure DevOps matches a Person by, compared
without case. Clearing the Email removes it. Two live People may not share an
email, compared without case: setting a duplicate on create or update is
refused, while a legacy plan that already holds one still loads and can be
edited. Availability moves in the plan's [Step](../GLOSSARY.md#step), from
one step up to 100%; one step is also the floor, so a 10% step floors at 10%.

Location and tags are free text with suggestions, not fixed lists. A Location
is suggested from the Locations other People use and from the Locations the
holidays configure, matched case-insensitively with the first spelling winning.
Tags are sorted alphabetically as they are stored, and suggested only from other
People's tags: teams, roles or Places live in Person tags, while Projects' and
Assignments' tags are separate vocabularies and never appear here.

Archiving a Person takes their row and their work off the grid and keeps every
Assignment. Deleting destroys the Person and every Assignment that referenced
them, archived ones included, and is permanent apart from
[Undo](../GLOSSARY.md#undo) for as long as the running server holds the history.
An archived row remains visible with Show archived on, marked, with `Restore`
and `Delete` beside it; an archived Person cannot take a new Assignment, and a
drop on their row is refused by name.

Copying a Person makes a copy at once, with no form in between: the new Person
carries the source's Location, Daily rate, Availability,
[Person tags](../GLOSSARY.md#person-tag) and note, under the name `X (copy)` -
`X (copy 2)`, `X (copy 3)` and on while a live Person already holds the one
before. It starts with no Assignments, because their work is their own, so a
copy arrives as a row with nothing drawn in it. The source is untouched, the new
name is announced in the app's toast, as `Copied "Anna Meier" as "Anna Meier
(copy)"`, and the copy is one step of [Undo](../GLOSSARY.md#undo) away. A copy
is offered on an archived Person too, since copying creates rather than restores.

**Where the controls are.** The `+` in the People column header adds a Person;
clicking a row header opens its anchored panel beside it. Copy, Archive and
Delete sit at the foot of the
Person panel, in that order and with Copy in the ordinary style rather than the
danger one; Archive and Delete are hidden on an archived Person and Copy is not
- and `Ctrl+C` over a row header then `Ctrl+V` over the People column is the same
copy with no panel in the way (see [Assignments](#assignments)). `Delete` over a
row header is the panel's own Delete with no dialog and no panel to open: the
Person and every Assignment of theirs go in one write, and the notice names the
cascade - `Deleted "Anna Meier" and their 3 Assignments` - where a Person with
no work is named alone. Anywhere else in the column deletes nothing, and
[Undo](../GLOSSARY.md#undo) steps the whole removal back.

## Projects

A [Project](../GLOSSARY.md#project) exists on its own, before any Person. It
carries a name, a colour, any number of
[Project tags](../GLOSSARY.md#project-tag), notes, and one mark that changes how
its work is read: Absence.

A colour is one of ten slots in the active palette, never a free colour, so
switching palette recolours every Project without changing which Project it is.
A new Project takes the least-used slot, which is the one least likely to sit
beside a Project of the same colour. The server's automatic choice counts every
Project on the plan, archived ones included, so an archived Project still claims
its colour slot.

The rail's row for a Project ends in its whole-plan
[FTE-days](../GLOSSARY.md#fte-day), rounded to whole days, read across all of
its Assignments and never narrowed by the Filter. Archiving a Project keeps its
Assignments and takes it out of the rail; deleting it takes the Assignments with
it. Both behave as they do for People: archived Projects cannot take new work,
and a drop on the grid with one is refused by name.

Copying a Project makes a copy at once, with no form in between: the new
Project carries the source's colour, [tags](../GLOSSARY.md#project-tag), notes
and Absence mark, so a Project that repeats does not have to be retyped. It
takes the name `X (copy)` - `X (copy 2)`, `X (copy 3)` and on while a live
Project already holds the one before - and its colour is the source's own
rather than the least-used slot a new Project would take. It starts with no
Assignments and no Milestone relations of its own, and the source is untouched.
The new name is announced in the app's toast, as `Copied "Atlas" as "Atlas
(copy)"`, and the copy is one step of [Undo](../GLOSSARY.md#undo) away. A copy
is offered on an archived Project too, since copying an old one as a new one is
what an archived Project is most often wanted for.

**Where the controls are.** The `+` in the Projects rail header adds a Project;
clicking a rail row opens its anchored panel beside it. Copy, Archive and
Delete sit at the foot of the
Project panel, in that order and with Copy in the ordinary style rather than the
danger one; Archive and Delete are hidden on an archived Project and Copy is
not - and `Ctrl+C` over a rail row then `Ctrl+V` over the rail is the same copy
with no panel in the way (see [Assignments](#assignments)). `Delete` over a rail
row is the panel's own Delete with no dialog and no panel to open: the Project
and every Assignment of it go in one write, and the notice names the cascade -
`Deleted "Atlas" and its 3 Assignments` - where a Project with no work is named
alone. [Undo](../GLOSSARY.md#undo) steps the whole removal back. Absence is a
checkbox in the same panel, and the `ADO` row follows it, saying which work item
the Project came from or `not linked` - see
[Importing a work item](#importing-a-work-item).

## Assignments

An [Assignment](../GLOSSARY.md#assignment) is one Project on one Person over a
continuous date range at one [Allocation](../GLOSSARY.md#allocation). It is the
rectangle drawn on the Timeline. A change of share, or a gap, is a second
Assignment - the share holds for the whole range.

An Assignment carries an optional `Name` as well as its tags and note: free
text, set in the Assignment's own dialog, and absent from a plan that never uses
it. It says which work the block is where the Project says only which Project,
so a Person allocated to the same Project twice - or to a Project that is
several different things - produces blocks that read apart. It is not a second
Project: the name carries no colour, no tags and no capacity, and the Project
still decides the fill, the tags and the figures. Two Assignments may share a
name, as they may share a note; nothing is refused. What a block's label names
is the [Block label](../GLOSSARY.md#block-label) setting, and a nameless
Assignment falls back to its Project's name there under every setting that
draws a name.

A Person's row stacks its Assignments one record at a time, longest span first.
Every non-absence Assignment on the row is ordered by span length descending -
end day minus start day plus one - with ties broken by earlier start, then later
end, then id. Project identity and plan order do not decide placement. Records
are walked in that order, and each Assignment is one whole block over its full
date range with one constant bottom offset: the largest sum of shares of the
records already placed that are active on any day of its span. This keeps each
record whole and prevents overlap, and a constant base may reserve empty space
beneath a record where the lower work is absent on some of its days. Record
packing wins over Project alignment: records of one Project may sit at
different levels where avoiding an overhang puts them there, with no extra
reservation to align them. Absences take no stacked space and no load and stay
at the bottom of the row, left out of the placement ordering; archived
Assignments stay in the placement so the live work around them does not jump.

Two touching records of one Project - left end day plus one equals right start
day - that are both live (neither an absence nor archived) and share the same
constant base form a seamless stepped run: the corners on their joined sides are
squared so the silhouette is continuous. They stay separate blocks, each with
its own label, hover title, data, click and drag or resize behaviour. Because
placement order no longer groups a Project's records, joins are computed from
that Project's own records sorted by start, then end, then id; joining never
moves a record to match another's base. When their bases differ, or a record is
archived or an absence, they are drawn as separate rounded blocks at their own
levels. A run of three or more joins each touching pair that shares its base
boundary.

There are three ways to make one. Pressing `N` on the Plan page opens a New
assignment panel where the Person, Project, Start, End, Share, a name, tags and
a note are chosen; the Person and Project lists offer live records, the dates
must fall inside the Plan period with the start not after the end, and Create
makes the Assignment and focuses its new block. Dragging a
Project from the rail onto a row is a pointer shortcut that creates five days at
100% from the day under the pointer, kept inside the period. Dragging a linked
Project creates the Assignment already linked to that Project's linked work
item, with the Project's name copied into the new Assignment's name and the
shared baseline reused; dragging an unlinked Project creates an unlinked
Assignment with an empty name. Dragging across an empty stretch of a row opens
the same New assignment panel anchored beside the drawn range, with the Person
and those dates already set; the dates stay editable there, so drawing is only a
shortcut that prefills them. Only live Projects are offered there; creating a
Project stays a rail action.

Once drawn, an Assignment is changed by its body or its ends, or by the fields
in its own panel. The body moves it along time and onto another Person, keeping
its length; the end handles change its dates or, dragged vertically, its
Allocation. Each drag shows the value it would set, and Escape during a body
drag puts the block back. The vertical drag moves by the plan's Step and snaps
to the same values its Share stepper reaches, so the two can never store
different numbers. The grid keeps every drag inside the Plan period, and a
change that would leave it is refused with a message naming the period. The
panel's editable Person, Project, Start and End fields make the same moves,
reschedules and reassignments without a drag, and its Share stepper changes the
Allocation with the arrow keys, `Home` and `End`; both routes write the same
record and are kept inside the period.

Clicking a block opens its anchored panel beside it: Person, Project, Start, End,
Name, Share, tags and a note, plus Copy, Archive and Delete. Saving the panel
writes the dates, Person, Project, Share, name, tags and note together, and the
record's redrawn block gets focus back. The panel also carries one `ADO` row
saying whether a work item is
behind the Assignment - the item's id as a link to it, or `not linked` with a
`Link...` control on a live unlinked Assignment - which is
[Importing a work item](#importing-a-work-item)'s own row. Assignment tags
are their own
vocabulary, suggested from that Project's other Assignments. The Delete key
deletes the focused Assignment - or the record under the pointer when no record
has focus - with no confirmation, and [Undo](../GLOSSARY.md#undo) is the
recovery. `Ctrl+C` then `Ctrl+V` on focused blocks copies the held Assignment to
the focused block's row and start day, or to the pointer's row and day when no
record has focus, at the same share, name, tags, note, length and thin link. If the source carries a [Link](../GLOSSARY.md#link), the
paste keeps the same work item on the same Project and marks the new dates as
decided rather than assumed, because the paste's dates are a person's choice.
That copy lives in memory only; the system clipboard is never read or written,
and a copy is used up by the paste it makes. While the copy is held, its target
row carries the drop tint and a paste ghost follows the pointer at the day the
paste would land on, with the Project's fill, the Share's height and the
landing dates; it stands down over a refused target and off the grid.
An archived Assignment is history: it is drawn, marked, and can be restored,
but it cannot be dragged or copied until it is.

Copy duplicates the Assignment where it already is, with no form and
no clipboard in between: the copy lands on the same Person over the same start
and end dates and carries the same [Allocation](../GLOSSARY.md#allocation),
name, tags, note and thin [Link](../GLOSSARY.md#link), with the tags copied into
their own list rather than shared with the source. An exact copy keeps the
source's dates-assumed marker too, so assumed dates stay assumed and decided
dates stay decided. Nothing is destroyed, so Copy sits before Archive and Delete
and wears the ordinary style rather than the danger one. It
is the one create the grid makes anyway, so the grid's own rules hold: an
archived Person or Project refuses by name and nothing is created, and an
archived Assignment offers no copy at all. The source is untouched, the new
Assignment is announced in the app's toast, as `Copied the Assignment of
"Atlas" on "Anna Meier"`, and it is one step of [Undo](../GLOSSARY.md#undo)
away. Because a row stacks a Person's Assignments by cumulative share, the copy
draws as a second band directly above the original, and the row's figure and
hatching then read the duplication.

A Project is copied the same way, but from the rail. With the pointer over a
rail row, `Ctrl+C` holds that Project and says `Copied Atlas`; `Ctrl+V` over
the rail makes the copy at once. It needs no target position - a Project lives
in the rail and sorts itself - and it is the Copy button's own path, so
the copy carries the source's colour, tags, notes and Absence mark, takes the
next free `X (copy)` name, and is one press of [Undo](../GLOSSARY.md#undo)
away. A held Project tints the rail row under the pointer. A block in the grid
carries nothing to `Ctrl+C` - only a rail row does - and over the grid `Ctrl+V`
on a held Project does nothing at all, since there is no position for it to
land at.

A Person is copied by both routes as well, from their own column. `Ctrl+C` over
a row header holds that Person and says `Copied "Anna Meier"`; `Ctrl+V` over the
People column makes the copy at once. A name has no position to place either, so
it sorts itself into the column, and the paste is the Copy button's own path:
the copy carries Location, Availability, Person tags and note and no
Assignments. A held Person tints the row header under the pointer. The rail
carries nothing to `Ctrl+C` about a Person - only a row header does - and
`Ctrl+V` on a held Person over the grid does nothing at all.

One slot holds all three kinds, so what is held decides what a paste can be: a
held Project never pastes as an Assignment or a Person, and neither of those
pastes as a Project. A held Assignment lands on the grid and nowhere else, and
a held Person in the People column and nowhere else.
`Escape` clears the slot whichever kind it holds, and the tint and the ghost go
with it. It keeps its other meanings first: a panel, a list inside one and a
drag in progress each take the key before the clipboard does.

Over-allocation is allowed and drawn, never refused. The part of the allocation
above the Person's Availability line is hatched, and the row header's figure
turns to the signal colour. The hatch follows the actual daily total share
against the Person's Availability rather than the empty space a record's
constant base reserves; when the hatch height varies across the days inside one
record, the hatch is composed as spans inside that one block without splitting
its fill, label or hit target. A Person row's figure is read at the Marker's
date from the whole plan, so a Filter that hides an Assignment never changes
what the row says; a day that is not a working day for that Person carries no
load at all.

**Where the controls are.** Pressing `N` on the Plan page opens the panel for a
new Assignment; dragging a Project from the rail onto a row, or dragging across
empty row space, creates one as a pointer shortcut. Drag a
block's body or ends to change it, or click it, or focus it and press Enter, to
open its panel and edit Person, Project, Start, End, Name, Share, tags and note
with the keyboard. Copy, Archive and Delete sit
at the foot of the Assignment dialog, in that order, with Copy in the ordinary
style and Archive and Delete in the danger one. The `Delete` key acts on the
focused record first - a block, a Person row header or a Projects rail row - or
on the Assignment selection, and falls back to the pointer only when no record
has focus. It deletes with no dialog: over a block that Assignment alone, over a
row header the Person and over a rail row the Project - the same record
`Ctrl+C` picks up, from the same lookup. A Person's or a Project's Assignments
go with them in one write, the notice names the count, and
[Undo](../GLOSSARY.md#undo) is one step back for all of it. `Ctrl+C` and `Ctrl+V`
also act on the focused record first and fall back to the pointer; `Ctrl+V` on a
focused block lands the held Assignment or group at that block's own start day
and row. Over a rail row, `Ctrl+C` copies that Project and `Ctrl+V` over the
rail makes the copy, and over a row header, `Ctrl+C` copies that Person and
`Ctrl+V` over the People column makes that one.

## Selecting Assignments

Shift-click toggles an Assignment in or out of the selection, with no
range-from-last-click. Holding Shift and dragging a box across the grid selects
every Assignment block the box touches, live or archived as the grid draws it.
Plain drag on a block still moves it, an edge still resizes it, and an
empty-row drag still draws its date range, so no existing gesture changes
meaning. A selected block wears the same thin solid one-pixel ink outline, set
two pixels outside the block, as a single selected block, distinct from the
hover lift and an archived block's dashed edge; the small selection pill states
the count and carries `Clear`.

Dragging any selected block moves the whole selection: every Assignment shifts
by the same whole-day offset and the same Person-row offset, keeping relative
dates and row order, snapped to whole days. If any block would leave the Plan
period or the first and last visible rows, the whole group stops at the edge
rather than moving partly. An archived Assignment in the selection, or an
archived destination Person, refuses the group move without moving anything.
The whole group is one write and one step of [Undo](../GLOSSARY.md#undo),
selected blocks stay selected after release, and the row figures and
over-allocation hatching update after the move. Dragging an unselected block
clears the old selection and moves just that block as before.

`Delete` with an Assignment selection - or with focus on a selected block -
removes every selected Assignment, archived ones included, immediately and with
no dialog, in one write and one Undo step, and the toast names the count
(`Deleted 3 Assignments`). The selection clears after it. `Ctrl+C` or `Cmd+C`
with a selection, focused on a block or with no record focused, holds the group
with its relative day and Person-row offsets instead of the single block under
the pointer and says `Copied 3 Assignments`; archived Assignments are skipped,
since they are uncopyable. `Ctrl+V` or `Cmd+V` on a focused block places the
group anchored at that block's row and start day, and with no record focused it
anchors at the pointer's Person row and day, keeping relative dates
and rows, clamped as a whole inside the Plan period and visible rows, with the
same Link and create rules as a single paste and no read or write of the system
clipboard. A refused destination pastes nothing and keeps the copy; a
successful paste is one write and one Undo step, selects the new blocks and
says `Pasted 3 Assignments`. While the group is held, every copied Assignment
draws its own paste ghost on the row and day it would land on, with its own
Project fill, Share height and landing dates, and every destination row carries
the drop tint; a missing Project, a refused target row or a group too large for
the visible rows clears every ghost and tint rather than showing one that cannot
land. With no selection, single-block `Ctrl+C` and
`Ctrl+V` behave exactly as before, and a copy over the rail or a row header
still picks up that Project or Person.

The selection clears on `Escape`, a click on empty grid, an ordinary drag on an
unselected block, `Delete`, `Undo` or `Redo`, a plan replacement, and any view
change that could hide or move blocks: the Filter, `Show archived`, Zoom, Grid
spacing and the `Assignments` toggle; switching to the Report page loses it with
the page. A move or copy keeps the selection, a group paste selects the new
blocks, and a sort re-marks the same Assignment blocks by identity. The
selection only ever holds blocks the grid is drawing.

Enter or Space on a focused block still opens its panel; `Shift+Space` or
`Shift+Enter` toggles that block in or out of the selection.

**Where the controls are.** Shift-click a block or Shift-drag across the grid;
drag any selected block; `Delete`, `Ctrl+C` and `Ctrl+V` over the grid; the
selection pill at the board's top-right carries the count and `Clear`. `Escape`
clears the selection.

## Absences

An [Absence](../GLOSSARY.md#absence) is a Project marked as one, so every
Assignment under it takes time away from the Person instead of adding work. It
is the same Project machinery on purpose: holiday, sick leave and rotation can
be Project tags on one absence Project rather than a Project each.

Its days are not working days for that Person, so the time comes off the
[Capacity](../GLOSSARY.md#capacity) they offer over those days rather than
counting towards what they are allocated. An archived Absence Project or
Assignment follows Show archived like any other archived record: left out of
the absence arithmetic by default, and included when Show archived is on. In the
grid an absence is drawn
hatched at the bottom of the row in the calendar's own grey - the same grey
the weekend band and a full-day holiday fill use - whatever the Project's
colour or a colour-by-key choice says, with its label in the deep ink; it
takes no stacked space, adds no load, is left out of the row's placement order
and never triggers the over-allocation band. Its chip in the Projects stack
draws that same grey too, whatever its stored colour. In the report an absence is not a row at all and contributes no
FTE-day to any figure, which is why every report whose figures are net of
absences says "Absences are left out" underneath. The Tag catalog carries the
same line because both its counts and its By record rows leave absence records
out; the Tag matrix, whose numbers are counts of carriers rather than figures
net of absences, carries no such line at any of its levels. The Milestones panel does not offer
absence Projects as something a delivery relates to.

**Where the controls are.** The `Absence` checkbox in the Project panel. While
it is ticked the Colour picker is disabled and greyed out and shows the grey
an absence draws, and the Project keeps its stored colour; unticking it gives
the picker and that stored swatch back. The Assignments themselves are made and
edited like any other.

## Zoom

[Zoom](../GLOSSARY.md#zoom) is the drawn width of one day, at one of four
levels: Day, Week, Sprint and Month. It changes what is drawn and never what is
stored - dates are always exact days - and it opens on Month by default.

Each level keeps its own [Grid spacing](#grid-spacing), so returning to a level
comes back to the width last set for it rather than resetting it. Day, Week and
Month each name the axis in their own band; Sprint additionally names the
derived sprint chain in place of days or weeks. The Sprint level is present but
disabled until a sprint cadence exists, and if the cadence is cleared while
Sprint is showing, the view steps back to Week rather than drawing a level it
can no longer name.

Changing zoom keeps the Marker where it sits on screen, re-rules the Grid
dividers on the new level's own boundaries, and re-decides which Milestone axis
labels have room.

**Where the controls are.** The `Day`, `Week`, `Sprint` and `Month` buttons in
the top bar, after `Today`. On the report the same group sets the report's own
level, which is the report's [time bucket](#the-reports-time-buckets).

## Row height

Row height is the drawn height of one Person's row: whole pixels, 32 to 120 in
8px steps, defaulting to 48. The row is one step taller than the height an
Assignment fills, so a full-height block never quite touches the row below.

The whole grid follows it - the row-header column and the Timeline together -
and nothing is stored in the plan. Below 48px at the default text size the row
header tightens: its figure steps down a size, and an archived row's controls
shrink to fit while its compact `Archived` badge and its accessible name keep
saying `archived`. Because that threshold is in real pixels, a reader who raises
their text size gets the roomier treatment back on the same row height.

**Where the controls are.** The vertical-arrow pair in the top bar, after the
zoom group: down for shorter rows, up for taller. Each button disables at its
end of the range. Its native tooltip names the action, the current height and
the height the next press sets, or the bound once it is disabled.

## Grid spacing

[Grid spacing](../GLOSSARY.md#grid-spacing) is the drawn width of one day for
the active zoom: whole pixels, 2 to 48 in 1px steps. The four levels open at Day
44, Week 16, Sprint 8 and Month 5, and each remembers its own width afterwards,
so a level returns to the spacing last set for it rather than to its default.

Pressing `Reset view` restores those four defaults. A block too narrow for its
label draws nothing and names itself on the paper above instead, unless that
paper label would overlap another block or title anywhere in the grid, in which
case it is withheld; a block with no room at all and a block whose paper label
is withheld keep their whole label in the hover tooltip.

**Where the controls are.** The horizontal-arrow pair in the top bar, beside the
row-height pair: left for narrower days, right for wider. Each button disables
at its end of the range. Its native tooltip names the action, the current width
and the width the next press sets, or the bound once it is disabled.

## The Marker

The [Marker](../GLOSSARY.md#marker) is the draggable vertical line that sets the
date the per-Person totals are read at. It starts on today. The row header's
`assigned/availability` figure is read at the Marker - not at the left edge of
the view, and not at today once the Marker has moved.

The line can be dragged, moved with the arrow keys a day at a time or with
`Home` and `End` to the ends of the period, or placed by clicking the axis band.
The date chip in the axis band is a second handle for the same drag. `Today`
both scrolls today into the middle of the view and puts the Marker back on it.

Hiding the Marker removes the line and its chip, so there is nothing on screen
to drag, and a click in the axis band no longer places it - but the date stays
where it was and every figure keeps reading it. Only whether the Marker is drawn
is a saved setting; its date is a cursor and is not stored.

**Where the controls are.** The line itself, the date chip in the axis band, the
`Today` button in the top bar, and `Settings` then `Marker` to draw or hide it.

## Availability lines

Each row draws a dashed line at the height that Person's
[Availability](../GLOSSARY.md#availability) reaches, with the over-allocation
band above it. It is off by default, so a fresh session draws no line until it
is switched on, and `Reset view` returns it to off. The code calls it the
ceiling; the interface calls it Availability lines.

Hiding it hides a mark, never a measurement. The row height, the
over-allocation hatch and every figure are drawn from the plan, so they stay
exactly as they were - the only thing lost is the dashed reminder of where the
ceiling sits. This is a saved setting, kept in the config and restored on load.

**Where the controls are.** `Settings` then `Availability lines`.

## The Assignments toggle

Every row's work is drawn as blocks. `Assignments` draws or hides them,
absences included, leaving a grid of dates with People down the side. It is on
by default. Like the availability lines, it hides drawing rather than work:
every figure stays put, including the row headers and the Marker's totals, and
the over-allocation hatch goes with the blocks because it is drawn on them.

With the blocks hidden the grid cannot make a new Assignment at all. A drag, a
drop or a paste is refused with a message naming the setting, because a block is
what a reader drags and one created there would land where nothing is drawn. A
block is also what a reader clicks, so with the blocks hidden the work already
in the plan has no handle on the grid; turning the setting back on brings every
block back exactly as it was, because nothing about them was ever hidden in the
plan.

**Where the controls are.** `Settings` then `Assignments`.

## Weekends

[Weekends](../GLOSSARY.md#weekend) are Saturday and Sunday, everywhere. The
weekend band shades those two days across the whole grid as a saved setting; it
follows the rule rather than making it, so switching the band on or off changes
no figure. The band draws the same fill at every Zoom level, Month included. It
is off by default.

**Where the controls are.** `Settings` then `Weekends`.

## The holiday band

The holiday band shades, in each row, the dates configured as time off for that
Person's Location. A full day and a half day are drawn differently, and a row
whose Location has no holidays configured is untouched. The fill is the same at
every Zoom level, Month included: a full day keeps the grey fill and a half day
keeps its striped fill. It is off by default and
is a saved setting; the dates themselves are plan data, set in the
[holidays panel](#the-holidays-panel).

**Where the controls are.** `Settings` then `Holidays` for the band; `Settings`
then `Holidays...` for the dates.

## Grid dividers

Grid dividers are the 1px rules between the cells of the active zoom's finest
unit: days at Day zoom, weeks at Week zoom, the derived sprint cells at Sprint
zoom and months at Month zoom. They are on by default, and are the boundaries
the axis itself divides on, so a rule always sits under an axis separator.

Grid dividers are drawn beneath the rows, so a holiday band or a block paints
over them; a rule is a guide under the work, never a cut through it.

**Where the controls are.** `Settings` then `Grid dividers`.

## The Minimap

The [Minimap](../GLOSSARY.md#minimap) is an overview strip of the whole period,
fixed at the board's bottom-right and off by default. It belongs to the Plan
page only: the Report page draws no grid and no Minimap, whatever the stored
Minimap setting says. Its height is the share of the shown rows' available
capacity that is used on each day, not an absolute assigned share, so a fully
allocated day reaches the top of the strip and a day past full is drawn at the
top in the signal colour. It follows the Filter and Show archived exactly as the
grid does, and shows an empty strip when the Filter leaves nothing.

The stretch of the period the grid currently shows is highlighted. Dragging that
highlight scrolls the grid; pressing or dragging anywhere else on the strip
moves the view to the day under the pointer.

The strip is also a focusable horizontal `scrollbar` named `Timeline overview`
with `aria-controls="scroller"` and a visible focus ring. `ArrowLeft` and
`ArrowRight` move the view one drawn day earlier or later, `Home` and `End` jump
to the start and end of the period, `Enter`, `Space` and `PageDown` move one
visible screenful on and `PageUp` one back, all clamped to the scroller's range.
Its accessible value states the visible day range, so focus announces what is
showing as the keys move it.

**Where the controls are.** `Settings` then `Minimap`, and the strip itself at
the board's bottom-right. On a report the `Minimap` row is disabled beside the
other grid-only rows, and the strip is not drawn.

## Milestones

A [Milestone](../GLOSSARY.md#milestone) is one dated point in the plan - a
delivery, a deployment, a deadline - carrying a name, a date, a palette colour,
its own [tags](../GLOSSARY.md#milestone-tag), notes, and the Projects it relates
to. Its one date is not a span, so nothing is measured between two of them.

With the Milestones switch on, each visible date draws a vertical rule through
the rows in that Milestone's colour, with its name and date in the axis band.
Several Milestones on one date share one rule, named by the first in the plan's
order and counted as `+2`. A label starts at its own date and stays clear of
the next date: when the whole `Name · Date` label has no room, the name is cut
with an ellipsis to the longest prefix that fits beside the separator and date,
falling back to the cut name alone when the date plus the shortest cut cannot
fit, and to a bare tick when even the shortest cut cannot. A cut label and a
bare tick both carry the full name and date in the native tooltip.

Which rules are drawn is a visibility rule, not a filter. A Milestone related to
Projects is drawn while at least one of them is in the grid; one related to no
Project - because it names none, or because the Projects it named have been
deleted - is plan-wide and always drawn. A date outside the Plan period is
simply off the axis. The same switch rules the report plots - Utilisation and
the By project and By tag Area charts - where each Milestone is a vertical rule
at its own date, labelled beside the rule's top by the same truncation rule and
keeping the full name and date in the hover title; every table-only report
leaves them out.

A Milestone is an annotation: no total, share or over-allocation check counts
it, and it never warns. The Filter can reach one by name, tag or note
(`milestone: api`, `milestone tag: delivery`, `milestone note: signed`). A
Milestone has no archived state - it either exists or it is deleted - and
deleting one is permanent apart from Undo.

**Where the controls are.** `Settings` then `Milestones` draws or hides the
rules; `Settings` then `Milestones...` opens the Milestones panel in the settings
drawer, and `Add milestone` replaces the list with the Add/Edit form in the same
drawer; its `Related projects` row opens its own searchable list of Projects.

## The Projects rail

The rail is the list of Projects available to drag onto the Timeline. It is
labelled Projects, holds no dates of its own, and can be folded away from the
chevron in its header: folded, the rail and its list are gone and the Timeline
with its Person column takes the whole board, with the same chevron at the
board's left edge at the same height to reopen it.

The folded state is a saved setting. While the rail is folded and a Filter is
active, the chevron carries the number of Projects the Filter leaves - a count,
never a reason to expand.

**Where the controls are.** The chevron at the right of the rail's header; the
`+` beside it to add a Project; a rail row to open that Project; and a row
dragged onto the grid to make an Assignment.

## Sorting the rail and the rows

Each list has its own display order, chosen from a small set of keys: the
Projects by Name, First assignment start, Last assignment end, Total assigned
FTE or ADO stack rank; the People by Name, Location, Free at the Marker, Load at
the Marker or Earliest assignment. A key is applied on its first press in its
own sensible direction, and a separate Ascending/Descending row flips it.

Ordering is display order only. It is a saved setting, never written to the plan.
Both lists open on Name ascending, and `Reset view` returns them to it; the
command line can still choose the plan's own order explicitly with
`view set sort.projects none` (or `sort.people none`). Ties break by name in
every case, and a missing value - a Person with no Location, a Project with no
Assignment - sorts last in both directions rather than displacing real work.

`ADO stack rank` reads each linked Project's work item order from Azure DevOps
when the key is picked in the menu; picking it again while it is in force is the
refresh. That read is an explicit `POST /api/ado/stack-ranks` request made only
by the press, never a GET or a background refresh. Azure DevOps leaves the order
fields `Microsoft.VSTS.Common.StackRank` and `Microsoft.VSTS.Common.BacklogPriority`
empty on a work item until it is
moved on a backlog, so the order comes from the Azure Boards backlogs instead:
the project's backlog levels are combined in portfolio hierarchy order - Epics,
then Features, then Stories, then Tasks - and within a level in the order the
board shows the items, giving each work item its position from 1 upwards. A
work item that sits in no backlog level falls back to its numeric `StackRank`,
otherwise its numeric `BacklogPriority`; a string or non-finite value is not a
rank. The ranks are kept in the saved settings beside the sort, so a reload with that key
still orders the rail from them without a call, and flipping the direction
reuses the held ranks. A lower rank comes first, which is the key's own
direction. Projects not linked to ADO, or whose work item holds no rank, come
after every ranked Project and are ordered alphabetically ascending in both
directions.

`Load at the Marker` and `Free at the Marker` read the Marker's date, so they
are recomputed when the order is applied and when the Marker is released, but
never while it is being dragged: rows stay where they are under the pointer. Free
capacity is the Person's Availability minus their load at that date and goes
negative for an over-allocated Person rather than being clamped at zero.

**Where the controls are.** The sort icon in the Projects rail header, and the
sort icon beside the People column header. Each opens a menu of that list's keys
and its direction row.

## The Filter and its Look-in scope

The [Filter](../GLOSSARY.md#filter) is one field that hides everything on the
grid that does not match it. A plain term is a case-insensitive substring
anywhere in a Person's, a Project's or an Assignment's own fields; `rea` finds
React, and whole words are never required.

A match carries what belongs to it: a matching Project brings all of its
Assignments into view, a matching Person brings all of their work, and a matching
Assignment brings its Person's row and its Project. Look in decides which of the
three areas a plain term searches, each area switching on and off
independently; the button states how many are being searched, as `in 3 areas`.
The scope decides what is matched, never what a match takes with it: an area
switched off cannot produce a match of its own, but anything a match does reach
is still shown whole, so a Project that matched still appears in the rail with
all of its Assignments even while Assignments is switched off.

A single `field: value` term names the field it searches and sets the scope
aside: `person tag: architect`, `project notes: delayed`, `people: tim`,
`project tag: platform`, `assignment name: wiring`, `milestone: api`. Both
singular and plural work, a bare
`tag:` searches the rows' three tag kinds and never the Milestones', `name:`
searches every name of the three row kinds - an Assignment's own included - and
`note:` searches Person and Assignment notes.
A tag value that carries its own kind - a colon inside it, as in
`person tag: skill:D` - matches every tag that starts with it, case-insensitively
and trimmed, so a typed tag can be narrowed a character at a time: `skill:D`
finds `skill:DevOps` and `skill:Data`. It reaches the numbered neighbour too,
so `person tag: skill:DevOps` finds `skill:DevOps-2` beside `skill:DevOps`, but
never a bare `DevOps`, which is what the colon asks to be spared. A value
without a colon keeps the loose rule, so `person tag: devops` still finds
`DevOps`, `skill:DevOps` and `skill:DevOps-2`. A value that carries a
[weight](../GLOSSARY.md#tag-weight) names that tag at that weight exactly, so
`project tag: api:Lunar:50` finds only the records carrying it, while
`project tag: api:Lunar` finds every weight of that tag - the weight is read as
a figure beside the tag, never as part of its name.

The text before a colon that names no field is not a field name, so the whole
term is read as plain text: the plan's own typed vocabulary can be searched as
it is typed, and `skill:De` finds the rows carrying `skill:DevOps` the way any
plain term does. When that plain search leaves nothing, the empty state names
the prefix it could not read as a field and lists the fields the Filter does
know, so a mistyped field still explains itself rather than passing as text.

A term naming a Milestone field narrows the Milestones alone and leaves the rows
whole. That is deliberate: with the Milestone rules switched off, hiding the
rows would leave an empty grid and nothing drawn to explain it. Any other term
leaves the Milestones to the visibility rule, so matching a Milestone never
forces it into view. Milestone tags are their own vocabulary, reachable only by
`milestone tag:`.

Typing offers the plan's own vocabulary as a keyboard-navigable list of at most
eight rows: `Search everywhere` first for a plain term, then the values that
would match, each labelled with its source and how many things selecting it
would leave. A tag is offered as its identity, once, however many records carry
it weighted and however many carry it plain: `api:Lunar` already includes the
record carrying `api:Lunar:50`, so no weighted variant sits beside it in the
list, and a weighted tag stays available to whoever types it in full. Arrow keys move, Enter applies, and choosing a prefix keeps the
caret in the field and offers that field's own values. Matching is drawn from
the areas being looked in, which is why Milestones are offered by their prefixes
instead of by a plain term.

Row-header figures describe the Person, not the query, so they are never
narrowed by the Filter. The Filter is session-only and never written to the
plan; a reload therefore loses it, but moving between the plan and the report
carries it across. An empty result names what was typed, says what was searched
and offers to clear it. The Filter respects Show archived, and a Filter with a
query changes the count the folded rail shows.

**Where the controls are.** The field in the top bar between `ADO` and
`Today`; the `in N areas` button beside it opens the three Look in switches, announced with
`aria-expanded`, `aria-controls` and the `Look in` group's own name. The `x`
clears the field; `Esc` closes the open list first, then the Look in popover
returning focus to its button, then the Filter. The popover also closes when
focus leaves it or its button. The Filter draws a visible focus ring while its
field has keyboard focus.

## Show archived

[Archiving](../GLOSSARY.md#archive) keeps everything and takes a record out of
the plan as it is drawn. `Show archived` decides whether archived People,
Projects and Assignments are included: off, an archived record of any kind is
never drawn; on, archived records appear alongside the live ones, marked, so
they can be restored.

It is not a display setting. It decides which records are included rather than
how they are drawn, it is session-only - every load starts with it off - and
`Reset view` deliberately leaves it alone, which is why it sits in a group of its
own in the Settings menu. The rail, the grid, the Minimap and the report all
follow it, and an Assignment is only drawn while both its Person and its Project
are drawn, so archiving a Person takes their work off the grid with them.

Archived records refuse new work by name; archived Assignments are drawn but
cannot be dragged or copied; archived rows carry `Restore` and `Delete`, both on
the row itself. The `Delete` key over an archived row deletes it as it deletes a
live one, since the row is the record either way - `Restore` stays the route
that keeps it.

**Where the controls are.** `Settings` then `Show archived`, alone in the menu's
second group.

## Undo and redo

[Undo](../GLOSSARY.md#undo) steps the plan back one change at a time and redo
steps it forward again. Every write is one step - a move, a reassign or a
resize, a panel save, a create, an archive, a delete, a restore, a group move, a
bulk Delete, a group paste, a Plan period change, a Step change, a sprint
cadence, the holidays, the tag colours, the tag split - because each is one
atomic save. Undoing a delete brings the record and its Assignments back, and
undoing a group move, bulk Delete or group paste restores or removes the whole
group in one step.

The history is the running server's memory: the last 100 changes. It survives a
page reload because the server does, unless the plan file changed on disk since
PACT last read it - a reload then adopts the changed file and clears Undo and
Redo with a notice - and it is gone when the server restarts, because nothing
about it is written to disk. Both buttons grey out when there is nothing to step
to.

**Where the controls are.** The two curved-arrow buttons in the top bar, after
the grid-spacing pair. `Ctrl+Z` steps back and `Ctrl+Y` steps forward through
the same path as the buttons. Both keys stand down while the caret is in a text
field, in a report, while a panel or the Settings menu is open, while a drag is
in flight, and when there is nothing to step to. A report disables both
buttons.

## In-app help

The help is opened from the first entry of the Settings menu: the `Feature
reference` (this page), the [Glossary](../GLOSSARY.md) and the
[Command line](agent-tooling.md), in the Help panel in the right-hand settings
drawer. The grid does not move because it exists, and `Esc`, the close control or a press outside it closes it. Because
the menu that opened it
is closed first, focus lands on the page when the panel goes, exactly as it does
for the menu's other panel entries. The entry is in the menu of both pages, so
what a report's own vocabulary means is a search away from the report.

The field at the top of the panel searches the document showing. A section
whose heading carries the search comes before a section that only mentions it
in its text, and within each of those the results stay in reading order; the
search is case-insensitive and covers headings and body text alike. A result
names the section, or the glossary term, and quotes the line that matched, and
choosing one opens that section. A search typed before a switch is kept rather
than cleared, and is run again against the document switched to, so a word
looked up in the reference finds its term in the glossary.

The row under the panel's title is the switch between the three documents:
`Feature reference`, `Glossary` and `Command line`, side by side, the one
showing filled the way the Plan/Report switch fills the page you are on.
Choosing another shows that document in place - at its opening with the field
empty, at the results of a query already typed - so the lexicon and the command
line are a press away rather than a search away. Every visit still starts on
this reference, with the field empty: the document read last is not remembered.

Inside the text, a link to the glossary or to another section of this page
moves within the panel, and the switch marks whichever document the panel is
then showing. A link anywhere else - the README or an ADR - is
drawn as plain text, because reading the rest of the docs tree is not what this
panel is for. The three documents are read from the repository each time the
panel opens rather than kept as a copy, so the help cannot describe a version
of the app that has moved on.

**Where the controls are.** `Settings`, then its first entry, `Help...`.

## The Settings menu

The Settings menu holds the infrequent controls, grouped top to bottom by what
they do, with a divider above the first row of each group after the first:

- `Help...`, alone, because it opens the help rather than changing anything;
- the saved settings: `Weekends`, `Holidays`, `Milestones`,
  `Availability lines`, `Assignments`, `Grid dividers`, `Minimap`, `Marker`,
  `ADO marks`, then the `Colour palette` disclosure, the `Block label`
  disclosure, the `Stack value` disclosure and `Reset view`;
- `Show archived`, alone, because it decides which records are included rather
  than how they are drawn;
- the plan's own settings: `Plan period` and `Percentage step` disclosures, the
  `Currency` disclosure, then the `Sprints...`, `Holidays...`, `Tags...` and
  `Milestones...` panel
  entries, each stating in its detail what opening it will find;
- `Plan file...`, `Azure DevOps...` beside it, whose detail says
  `Not configured` or names the mapped ADO project, and `Server logs...`
  after it, whose detail states the live logging level (`Off`, `Info` or
  `Debug`).

A disclosure opens its control in place, one at a time, and keeps its own value
line visible while open. A checkable row ticks when its state is on. The menu
closes on `Esc`, on a press outside it, or when it opens a panel.

The Settings control is a disclosure popover with dialog semantics: the glyph
carries `aria-haspopup="dialog"`, `aria-expanded` and
`aria-controls="options-menu"`, and the popover is a non-modal `dialog` named
`Settings`. Opening it - by a press or by `ArrowDown` on the glyph - moves focus
to its first enabled row. `ArrowDown`, `ArrowUp`, `Home` and `End` walk the
top-level rows, wrapping at the ends and skipping a row the page disables; `Tab`
keeps the native order through every control the open popover shows and closes
the popover when focus leaves it. A checkable row is a `switch` with
`aria-checked`; a disclosure row is a native button with `aria-expanded` and
`aria-controls` naming the panel it opens; and the choices inside the `Colour
palette`, `Block label`, `Stack value` and `Currency` disclosures are a
`radiogroup` of `radio` buttons with one tab stop, walked and chosen with the
arrow keys and `Home`/`End`. Action rows are native buttons, so `Enter` or
`Space` activates the focused row. `Esc` closes the popover and returns focus to
the Settings glyph, a press outside closes it without moving focus, and a panel
opened from the popover still returns focus to the Settings glyph when it
closes.

Every row in the Settings menu, and every choice inside its `Colour palette`,
`Block label`, `Currency` and `Stack value`
disclosures, carries a native hover tooltip stating what the
option controls and what it changes or leaves alone. On a report, a disabled row
keeps its explanation and adds that it is only available on the Plan page.

The bar is shared with the report, and the menu is the same menu there; a report
disables the rows it cannot act on - the grid's display settings, `Block label`,
`Stack value` and `Reset
view` - rather than moving or hiding them. Which rows those are is stated once,
beside the menu's own items, so the two pages cannot disagree. Note what stays
live on a report: `Show archived`, `Help...`, `Server logs...`, the
`Milestones` switch that rules its chart, and the plan-facing rows, including
Plan period, Percentage step and Currency, which are plan changes and not
saved settings.

**Where the controls are.** The Settings glyph (`...`) in the top bar's primary
controls.

## Colour palette

The palette is one of two ColorBrewer schemes, Paired and Set3, ten fills each;
Set3 is the default. A Project's colour is a slot into whichever palette is active, so switching
palette recolours every Project, every Milestone and every coloured tag chip at
once without changing which record is which. Exactly one scheme is ticked. It is
a saved setting kept in the config, so the plan never learns which one is active.

**Where the controls are.** `Settings` then `Colour palette`, which expands to the
two schemes.

## Block label

What a block's drawn label names: its Project, its Assignment's own name, both,
or nothing at all. The row states the setting in force, and expands to the four
- `Project name`, `Assignment name`, `Both` and `No labels`, the active one
checked - as the Colour palette beside it does.

`Both` is the default and draws the Assignment's own name followed by the
Project's. `Project name` draws only the Project's name - what every block said
before an Assignment could be named - and `Assignment name` draws only the
Assignment's own name where the Project's used to be. The share follows either
way, so a block reads `PDF export · 40%` or `PDF export · Atlas Platform
Rebuild · 40%`. A nameless Assignment falls back to its Project's name under
both of the settings that ask for a name, so no block is ever left saying only
a percentage.
`No labels` draws no label at all: no inside label and no paper label above any
block, whether tall, short, absence, archived, linked or unmarked. The block
fills, hatching, geometry, stacking, joins, selection and archived badge stay as
they are, and the native hover tooltip still names the work in the full `Both`
form with its work item and note.

What the label names is not what the block is: the Project still decides the
fill, the tags, the Share and every figure, and the setting changes nothing
anywhere outside the drawing. A block too narrow for its label draws nothing and
names itself on the paper above it instead, in the same words this setting
chose, unless that paper label would overlap another block or title anywhere in
the grid, in which case it is withheld and the hover tooltip still names it.
Under `No labels` neither label is drawn.

It is a saved setting kept in the config, so the plan never learns which one is
active, `Reset view` returns it to `Both`, and a report disables the row
the same way it disables the other grid-only entries: a report page draws no
blocks.

**Where the controls are.** `Settings` then `Block label`, directly below
`Colour palette`, which expands to the four settings.

## Currency

The plan's Currency is one of `USD`, `CHF` and `EUR`, defaulting to `USD` when
the plan carries none. The disclosure's row states the code in force and expands
to the three ticked choices. It is plan data, stored in the plan beside its
period and Percentage step; changing it only relabels Daily rates and Cost
amounts and converts nothing, and `Reset view` leaves it alone. Exact amounts in
tooltips, the API and the command line print as whole Currency units with
locale-style grouping and the ISO code in front, as in `USD 12’345`,
`CHF 2’500` or `EUR 840`, using the typographic apostrophe. Cost report headings
state the Currency once (`Cost by project (USD)`, `Cost by person (USD)`,
`Cost by tag (USD)`), so report cells and chart ticks show grouped whole numbers
alone; the Projects stack uses a compact thousands form without a currency
symbol or code (`850`, `400k`, `340k`) with the exact ISO amount on hover.

**Where the controls are.** `Settings` then `Currency`, in the plan settings
group.

## Stack value

What each row of the Projects stack shows: its whole-plan FTE-days (the default)
or its Cost in the plan's Currency. The disclosure's row states the value in
force and expands to `FTE-days` and `Cost`, one ticked. It is a saved setting in
the config, remembered independently of the reports' Measures, and `Reset view`
returns it to `FTE-days`. A Cost stack row shows a compact figure without a
currency symbol or code, in the plan's Currency: a whole amount under 1000 and
the nearest whole thousand with `k` from there, as in `850`, `400k` or `340k`.
Its hover tooltip carries the exact ISO amount, such as `USD 399’814` or
`CHF 399’814`. It follows the same missing and mixed rate rules as the reports:
an unrated Project reads `No rate` with its own tooltip, and a Project whose
work is partly unrated
shows its rated cost in the signal colour with a quiet leading `*` before its
compact figure, its exact amount and the partial explanation on hover.

**Where the controls are.** `Settings` then `Stack value`, in the saved-settings
group.

## ADO marks

A record that carries an Azure DevOps [link](../GLOSSARY.md#link) wears a small
link glyph in front of its name on the Plan page, so a record imported from a
work item reads apart from one typed by hand. An Assignment's block leads its
label with the glyph - inside the block, and on the paper label above a block
too small for its own - and a linked Project's row in the Projects rail leads
its name with it, between the colour chip and the name. The glyph is
decorative, drawn in the label's or the row's own ink, and a record without a
link draws nothing.

The glyph takes room in the label's own measurement: a linked block's label
measures its text plus the glyph and the small gap, so a block that only just
fitted its title without the mark drops to a shorter label rather than
overflowing, and a block too small for any label draws neither glyph nor text.
Hovering a marked block names the work item on a line of its own after the
label and before any note - `User Story 1234`, from the link's own type and id -
and its accessible name says it is linked to the same work item. The rail row's
title names the work item the same way. The test is whether the record carries
a link, not whether an address can be built for it, so a plan whose mapping was
removed still marks the records that came from work items.

It is a saved setting kept in the config, on by default, so a plan with no links
draws exactly as it did and `Reset view` returns it to on. With it off no mark
is drawn anywhere. A report disables the row, as it disables the other
grid-only entries: the Report page draws no blocks and its rail lists reports rather
than Projects.

**Where the controls are.** `Settings` then `ADO marks`, directly below `Marker`.

## Plan period

The [Plan period](../GLOSSARY.md#plan-period) is the plan's extent: an explicit
start and end date, both inclusive, set together. It is the extent itself, not a
saved setting, and the app never derives or grows it: an Assignment that would
fall outside it is refused with a message naming the period.

The two dates are applied together, so a half-typed pair never re-steps the plan,
and a start after its end or a malformed date is refused in the control rather
than closing it. A change is one undo step. Work already stored outside the
period is not an error: it is drawn only as far as the axis reaches and not at
all if it is wholly outside, while its real dates stay on the record.

The period also governs the report's columns, the Marker's range, the `Today`
button - which is inert while today falls outside it - and which Milestones and
sprint cells have anything to draw.

**Where the controls are.** `Settings` then `Plan period`, which expands to
`Start`, `End` and `Apply`.

## Percentage step

The [Step](../GLOSSARY.md#step) is the plan's granularity for Availability and
Allocation: one whole number of per cent from 1 to 100, defaulting to 10 when the
plan carries none. It governs every stepping control - a Person's Availability,
an Assignment's Share - the panels and the vertical drag, all of which snap by
it. One step is also the floor, so a 10% step floors at 10% and a 1% step at 1%;
the ceiling stays 100.

The step is plan data, stored beside the period, and the server never enforces
it: any whole number from 1 to 100 is accepted. Changing the step therefore
leaves every stored value exactly as it was - it changes what the controls can
offer next, not what is already in the plan. Opening a Person's or Assignment's
panel and saving without touching Availability or Share likewise leaves a stored
value that is not a multiple of the current step exactly as it was; only a
press or arrow key on the stepper snaps it.

**Where the controls are.** `Settings` then `Percentage step`, which expands to a
number field and `Apply`.

## Sprints

A [Sprint](../GLOSSARY.md#sprint) is a planning increment drawn as one cell of
the Sprint zoom's secondary band and as one column of a Sprint report.
Sprints form a contiguous chain with no gaps, each starting the day after the
previous ends, and the last may run past the plan period's end rather than being
cut in half.

The chain is never stored: it is derived from the
[cadence](../GLOSSARY.md#sprint-cadence) - a first start date, a default length
of 1 to 365 days, and a name rule of a prefix and first number - plus any
per-sprint adjustment and the plan period. A prefix's trailing space is what
separates it from the number, and the first number's spelling sets the padding
width: the prefix `Sprint` and a space, then `24`, give `Sprint 24` and
`Sprint 25`, while `26-` and `01` give `26-01`, `26-02`. The same prefix
without that space gives `Sprint24`, so the prefix a new cadence is offered
already ends in one.

In the panel, each row's name and end date can be edited; changing either writes
an adjustment keyed by the sprint's ordinal and re-flows every later sprint at
once, without closing the panel. Each row also states its calendar length and the
working days it holds, counted over that row's own dates with weekends and the
configured holidays taken out. `Clear cadence` returns the plan to no sprints.

Days before the cadence's start carry no sprint and nothing is derived
backwards, so a period starting earlier than the first sprint shows a blank
stretch. Without a cadence the Sprint zoom is disabled and a Sprint report falls
back to months rather than drawing an empty table.

**Where the controls are.** `Settings` then `Sprints...`, whose detail counts the
sprints (`Not defined yet` before one exists), opens the Sprints panel in the
settings drawer.

## The holidays panel

[Holidays](../GLOSSARY.md#holiday) are one date and a full-or-half mark,
configured per Location. They travel with the plan rather than coming from a
library, so they are the owner's own and reach any place a Location names. A
Location is matched case-insensitively and trimmed, so `Switzerland` and
`switzerland` configure the same dates.

The panel holds one card per Location, each with its dates, a full/half choice
per date, `Add date` and `Add location`, and one `Save holidays` for the whole
list. Locations are suggested from the People and from the Locations already
configured. A half day takes half of that day rather than all of it, and two
marks on one date add up only as far as a whole day.

Each Location appears once, matched case-insensitively and trimmed, and a date
appears at most once for a Location - whether within one card or across two
cards naming it - while two different Locations may share a date. A save
refuses a duplicate Location or a duplicate date with a clear message, naming a
full-versus-half conflict on one date. A legacy plan that already holds
duplicates still opens: it is loaded as a deterministic merge, keeping the first
Location's spelling and position and each date's first place, with a full day
winning over a half day on a conflicting date. The next save that changes the
plan stores the merged list, and removing a date removes every entry for it so a
legacy duplicate can never stay active.

The dates feed two things and nothing else: the
[holiday band](#the-holiday-band) in the grid, and the working-day counts that
every FTE-day figure and every sprint figure is built from. They do not reduce a
Person's Availability, and they are not absences.

**Where the controls are.** `Settings` then `Holidays...`, whose detail counts
the dates configured, opens the Holidays panel in the settings drawer. Each
date's `x` remove control is named for that holiday date and Location rather
than being a bare multiplication sign.

## Tags, typed tags and colour by key

Every Person, Project, Assignment and Milestone carries any number of tags, and
each of the four is a separate vocabulary. A [typed tag](../GLOSSARY.md#typed-tag)
is a convention rather than a schema: if a tag has text before a colon and text
after it, the part before is its [key](../GLOSSARY.md#tag-key) and the part after
its value, so `api: Stellar` is a tag of key `api` with value `Stellar`. Nothing
is validated and nothing is enforced; `DevOps` is an ordinary untyped tag and
`api:` is not a typed tag at all, because nothing follows the colon.

A typed tag can also carry a [weight](../GLOSSARY.md#tag-weight): a trailing
`:<whole number>`, as in `api:EVE:30`. The number is not part of the tag - the
tag is `api:EVE` - so the chips, the catalogue, the colour slots and the Filter
all read the tag alone, and `api:EVE:30` and `api:HPLS:70` are the two tags
`api:EVE` and `api:HPLS` with their figures beside them. Only a typed tag
carries one, and only a whole number is a weight: `api::30` has no value left to
weigh, and `api:EVE:3.5` or `api:EVE:beta` keep their last segment as part of
the value. There is no control for it: a weight is typed in the tag field, which
shows the tag as it is stored - `api:EVE:30` - because that is what the field
holds. The percentage form belongs to the report's Tag matrix cells, where a
weight rides beside its value in brackets.

Weight validation applies to People and Projects only: on a Person or a Project
a key is either wholly weighted or wholly unweighted, so converting a key means
replacing its tags in a single edit, and a half-weighted key is refused when the
plan is saved, naming the record and the tag: a Project's weighted key must
total exactly 100, and a Person's must total at most their Availability and more
than zero. Assignment and Milestone tags are exempt from weight validation - they
may carry weights, but no key on them is checked for half-weighting or a total.
A Project's weights are the shares of its own FTE-days, dividing them across the
key's tags within the Project. A Person's weights are absolute
points of their Availability, stored and displayed, and in the By tag report's
People level they divide that Person's planned FTE-days by `weight / Availability`
across the key's tags, with any points below Availability drawn as an
`Unattributed` row in that key; every other report ignores Person tag weights
for figures and matching, while the Tag matrix and record tables still show them
descriptively. The plan's percentage step governs
what the editor offers and never what a stored weight may be, exactly as it
governs no other stored value: lowering or raising it later invalidates nothing.

A chip's text is the control that renames its tag in place: clicking it turns the
text into an input holding the whole stored tag, selected so typing replaces it,
with `Enter` committing and `Escape` or a click away cancelling. The commit is
the typing rule over the list the old tag was removed from, so a variant
differing only by case is the same tag and the list stays sorted; empty text
cancels rather than removing, and the `×` still removes. A rename that would
leave a key half weighted is stored as typed and refused when the panel saves,
in the plan validator's words - the field keeps no second validation.

The tag field offers the vocabulary of its own editor as you type, from the
same fixed dropdown the Filter uses, and several tags can be taken from it at
once. The list narrows by a case-insensitive match anywhere in the tag, so
`sign` finds both `design` and `Design review`, and an empty field lists the
whole vocabulary. A tag the edited record already carries is not offered, and
neither is one added as a chip earlier in the same edit, because the chips
beside the field already say what is applied.

A tick chooses a row before anything lands. The list opens with its first row
already highlighted, and every narrowing that still has rows highlights the
first of them, so one `Space` ticks the obvious choice without an arrow press.
The arrow keys move the highlight, `Space` ticks the highlighted row, and
`Enter` takes the highlighted row - the first match of what has been typed,
which is what a datalist taught everyone to expect. While a row is ticked the
last row reads `Add N tags` and commits the whole set, so a pointer ticks rows
by clicking them and commits from there, and `Enter` with rows ticked adds them
all rather than the highlight. The typed text stays in the field while the
list is open - one narrowing serves several picks - and clears when the list
closes, whether by `Enter`, `Escape` or a click away. `Enter` makes a new tag
only of a term the list holds no row for, stored exactly as typed, so free text
for a genuinely new tag is never lost to the list and a half-typed `skill:back`
chooses the existing `skill:backend` instead of polluting the vocabulary; text
differing from a row only by case or surrounding space is that row. `Escape`
closes the list and adds nothing, and a second `Escape` then closes the panel.
A comma commits the typed text as it always did, and Backspace on an empty
field removes the last chip. A space ticks nothing while no row is highlighted,
so multi-word free text still reads.

A Location is single-valued, so its suggestion stays a plain browser list: one
value at a time, with nothing to tick.

Colour by key turns those keys into colours. A key can be chosen for each of
three levels - Projects, People and Assignments - and then every typed tag whose
key is chosen takes a palette slot, which is the same ten slots Projects use.
Assign the slots by hand with the swatches, or let a newly seen value take the
next free slot; pressing the slot a value already draws in clears it, so the same
control chooses and clears. A project's block resolves its colour most specific
first: its own tag under the Assignments key, then its Project's tag under the
Projects key, then the Project's own colour. A Person is marked in the People
column by their own tag under the People key, and People have no colour of their
own. Once a key that can colour a block is chosen, a block that no chosen key
colours draws hollow instead of falling back to its Project colour - so a hollow
block means "no tag colour here", which is a different statement from an unkeyed
plan where every block simply wears its Project's colour.

The keys and the value colours are plan data, stored beside the holidays and the
sprint cadence, so they travel with the plan and Undo steps through them. The
report's tag chips carry the same colours, which is why a tag reads the same in
both places.

**Where the controls are.** The tag field in the Person, Project, Assignment
and Milestone panels; `Settings` then `Tags...`, whose detail counts the
keys and colours set, opens the Tags panel in the settings drawer: a `Projects`,
`People` and `Assignments` select for the key, then the values grouped by key
with their swatches.

## The Azure DevOps settings

PACT can be told how an Azure DevOps project maps onto the plan. A
[connection](../GLOSSARY.md#connection) is a [Mapping](../GLOSSARY.md#mapping),
which is plan data and is written into the plan file, plus authentication through
Azure CLI using the signed-in user's Microsoft Entra access token. The mapping
travels with the plan and may be shared; no credential is ever stored in the
plan, in the app's config, or on disk by PACT.

**Azure CLI is the prerequisite.** Azure CLI must be installed, with `az` on
`PATH` in the terminal that starts PACT, and the user must have signed in with
`az login` in that environment before the first Azure DevOps press. PACT
acquires the token on the next ADO operation, so signing in after PACT starts is
enough and PACT need not be restarted - only `az` must have been on `PATH` when
PACT started. An account with no Azure subscriptions can sign in with `az login
--allow-no-subscriptions`. PACT does not provide an in-app sign-in flow. See
[Azure CLI sign-in troubleshooting](#azure-cli-sign-in-troubleshooting) for the
common sign-in failures.

Setting the connection up and using it are two surfaces, and each door opens
exactly one kind of thing. The settings are this one: they change rarely, they
are visited carefully, and a person who is not configuring anything never meets
them. The operations - importing a work item and syncing the plan - open from the
top bar's own `ADO` button and are documented under
[Importing a work item](#importing-a-work-item) and
[Syncing a plan with Azure DevOps](#syncing-a-plan-with-azure-devops).

The panel asks for one URL, because a URL is what a person has to hand - from
the browser bar, or pasted out of a work item - while the organisation's address
and the project's name are what PACT needs and not what anyone thinks in. The
URL is the panel's only address input: the pair it yields is written into the
plan and never read back as two fields, so a mis-pasted URL is caught at `Test
connection`, which reports the project it read. Five shapes are read:
`https://dev.azure.com/{org}/{project}`, `https://dev.azure.com/{org}` which names
no project, `https://{org}.visualstudio.com/{project}`,
`https://{org}.visualstudio.com/DefaultCollection/{project}`, and an ADO page
below one of them, such as a work item or a board - the project is a path
segment, so `_workitems` and `_boards` are never taken for it. Only `https://` is
accepted: plaintext `http://`, user info, a port, a query string, a fragment, a
host that is neither `dev.azure.com` nor `{org}.visualstudio.com`, and any path
that is not an ADO organisation, project or page address are refused rather than
coerced, and the refusal names the shapes it does accept. A trailing slash and
`%20`-style encoding are normalised, so `PACT%20Lab` is the project `PACT Lab`.
A URL carrying no project is refused rather than used without one: the panel
asks for a URL, so the project has to be in it. The same rule checks the plan's
stored mapping when the plan is loaded or saved and again before every Azure
DevOps operation, so an existing invalid mapping is refused with the reason and
has to be re-entered.

The mapping is the plan's `ado` block: the organisation's address, the ADO
project's name, and **two lists of work-item type names** - the types whose items
become Projects, and the types whose items become Assignments. Nothing else is
in it: a tag mapping is deliberately not part of it, because a list can say what
a tag slot only ever tried to, and a kind of mapping that produced nothing but a
label is not worth a slot. A credential-shaped key (`token`, `pat`, `password`
and the like) inside the block is refused when the plan is read or written, so a
plan can be shared, versioned and diffed with no secret in it, and a plan without
an `ado` block loads and behaves exactly as it did before there was a connection.

The lists are checked against the instance's own backlog ranks - the number ADO
gives each backlog level, higher meaning a higher level - not against a fixed
list of type names. Both lists must be non-empty, every name in them must be a
type the instance ranks, and **every assignment type must rank below every
project type** (`min(project ranks) > max(assignment ranks)`). The rule is a pair
of sets, not a pair of names: `projectLevels: [Initiative, Epic]` with
`assignmentLevels: [Feature, User Story]` is one configuration, and
`projectLevels: [Epic]` with `assignmentLevels: [Feature]` is another. A pair
whose sets overlap - equal ranks, or an assignment type sitting above a project
type - is refused with **both offending names and both of their ranks**, and an
empty list is refused with the sentence saying what that list produces. Because
the ranks belong to the instance, a mapping is saved only after a successful
Test connection: the check needs the instance, and nothing is written when it
cannot be read.

A plan written before the lists is read as they mean: a singular
`projectLevel`/`assignmentLevel` becomes the one-item list it is, a `tagLevel` is
accepted and left out of the block the next time the plan is written, and no plan
needs migrating to load.

**Authentication is Azure CLI's own.** PACT invokes Azure CLI without a shell:
`az account get-access-token --resource 499b84ac-1321-427f-aa17-267ca6975798
--output json`, using the current `az` account with no profile or tenant flags,
so that account's active tenant must be the organisation's tenant; see
[Azure CLI sign-in troubleshooting](#azure-cli-sign-in-troubleshooting).
The returned access token is sent to Azure DevOps as `Authorization: Bearer
<token>` and never appears in a URL, a response, a log line or an error message.
The token is cached **in server memory only** - never on disk, in the config, in
the plan or in the browser - and is refreshed five minutes before its expiry,
with one in-flight request so concurrent ADO operations cannot spawn parallel
`az` calls. There is no cache across a server restart and no cached token file.
Acquisition is on demand only: server startup, page load, `GET /api/ado` and
passive timers never run `az`, and opening the settings panel does not run Test
connection or `az`; the explicit `Test connection` press and the explicit ADO
operations are the triggers.

Azure CLI failures are explained in the panel's own words without dumping raw
output. If `az` is not found on `PATH`, the failure says Azure CLI must be
installed and `az login` run in the terminal that starts PACT. If `az` exits
non-zero, returns no token, outputs malformed JSON or times out, the failure says
Azure CLI is not signed in or its sign-in has expired and to run `az login` in
the terminal that starts PACT and try again. A TLS or proxy certificate failure
names both trust-store variables: `REQUESTS_CA_BUNDLE` for Azure CLI and
`NODE_EXTRA_CA_CERTS` for Node.

Test connection is the call that reads the instance, and it reports what came
back: the project, its team, and each backlog type with its rank. An answer is
the instance only when its status is 2xx and its body is the JSON that was asked
for, whatever the 2xx is - a 203 Non-Authoritative Information from a proxy in
the path is a success, while a 203 holding the sign-in page Azure DevOps
redirects an unaccepted request to is an auth refusal, and never a connection.
Everything else is refused in the panel's own words: a signed-in account that is
expired, under-permissioned or not accepted for this organisation (401 and 403),
a project the instance does not have (404), an answer with no content or one
that is not JSON, and the redirect to the sign-in page. The refusals name the
signed-in Azure CLI account and the permissions it needs - Work Items (read) and
Project and Team (read), plus Work Items (write) for a write-back - and say to
run `az login` in the terminal that starts PACT if the sign-in has expired. On a
401 or a 203 sign-in-page auth failure PACT clears the cached token and
reacquires once for an idempotent read; a 403 is never retried, and a
non-idempotent mutation such as a write-back comment is never retried once any
part of it could have been sent. If the retry still fails, the normal refusal is
surfaced.

Every ADO call is the direct result of a press - `Test connection`, `Save
mapping`, an import, linking an existing Assignment, a sync, a write back or
picking the ADO stack rank sort, which sends `POST /api/ado/stack-ranks` - and
never of a timer, a poll or a background check. Opening the settings panel reads
the plan's mapping only and invokes neither Azure DevOps nor Azure CLI. With ADO unreachable the plan keeps working
exactly as it does without a connection, and the panel whose press failed says
why. Saving the mapping is one plan write, so it is one Undo step back, like
any other change.

The panel draws a read-only authentication note under its rows in the panel's
quiet note style: `PACT uses Azure CLI authentication. Run az login in the
terminal that starts PACT (before starting PACT if it is not signed in), then
press Test connection.` The sign-in it asks for is read on the next ADO press, so
it may happen after PACT starts and PACT need not be restarted. It holds no token
field, no Save, Replace or Clear
control for a token, and no token state line; the old token-file routes and settings are
gone, and PACT neither reads nor deletes any old token file. Under the note, the
extra certificates line appears when the server started with
`NODE_EXTRA_CA_CERTS` set: `Extra certificates loaded from <path>.`, in the same
neutral style. The connection's line follows, and before any test has run there
is no such line at all: after a successful test it reads `Connected to PACT
(PACT Team): Epic 4, Feature 3, User Story 2, Bug 1, Task 1.` in green - the
project, its team and every backlog type with its rank, which is what the
mapping rows are chosen from and why the line names them rather than saying only
that something connected. The status ADO answered its project read with is kept
in the line's `title` rather than its words, because that code only helps
somebody debugging whatever sits between this machine and ADO. A failed test
replaces the line with that failure's own sentence in the danger colour. Success
is therefore drawn as success rather than as a failure that happens not to be
one. The certificate line is display only: the value is read from the environment
at server start, nothing is stored or configurable in the panel, and it changes
no request.

Behind a TLS-inspecting proxy, PACT needs the proxy's root CA trusted before it
can reach Azure DevOps through Node, and Azure CLI needs the same root CA trusted
through its own runtime. PACT adds no setting for it: name the root CA in
`NODE_EXTRA_CA_CERTS` for Node and in `REQUESTS_CA_BUNDLE` for Azure CLI in the
environment before the server starts. The panel's certificate line and the
failure messages point at those variables.

The panel holds the URL and the two lists that name what the mapping is drawn
from. The rows read `Project` and `Assignment`, and no line explains them on
screen: each explains itself on hover, as a `title` on the row's label, with the
same slight delay a block's own title has. The `Project` row holds the types a
PACT Project comes from, and every type in it must rank above every type in the
assignment row. The `Assignment` row holds the types a PACT Assignment comes
from, the levels that carry a person and their time. Two types on each side is an
ordinary plan, not an exception: a person who plans Initiatives and Epics both
says both.

Each row is one field, and it is the tick list the app's tag fields open rather
than a stack of native checkboxes. Closed, the field names what is chosen -
`Epic, Feature` - or reads `Choose...` when nothing is. Opened, it lists the
work-item types the instance itself ranks, with the chosen ones ticked: Space
ticks a row, Enter takes the ticks and closes, and Escape closes without
changing them, so a mis-click on a list of ten costs nothing. Nothing can be
typed into it, because the vocabulary is the instance's and not the reader's. The
list is filled by Test connection, and before it has answered it says what it is
waiting for rather than opening empty.

No row opens on a guess: both start with only what the plan already stores, and
nothing is chosen on the panel's own initiative, so the rank rule - not a
default - is what decides whether a pair may be saved. A stored name the
instance does not report stays listed and ticked, so a plan from another
instance shows what it holds rather than losing it.

It opens with a stored mapping shown as the one URL it is.

**Where the controls are.** `Settings` then `Azure DevOps...`, whose detail says
`Not configured` or names the mapped ADO project, opens the Azure DevOps
settings panel in the settings drawer. The panel holds the URL, the mapping's two
lists, the read-only authentication note, the extra certificates line when
`NODE_EXTRA_CA_CERTS` is set, the last connection line, and a footer with
`Test connection` and `Save mapping`. It holds no import control at all - an operation
is not a setting - and no token control of any kind.

## Azure CLI sign-in troubleshooting

These are the signs and fixes for the common Azure CLI sign-in failures. Each
one is diagnosed from Azure CLI's own state, which is what the panel's failure
lines point at. The `REQUESTS_CA_BUNDLE` and `NODE_EXTRA_CA_CERTS` trust-store
guidance for a TLS-inspecting proxy sits with the settings in
[The Azure DevOps settings](#the-azure-devops-settings).

**Install and sign in.** Azure CLI must be installed, with `az` on `PATH` in the
terminal that starts PACT. Sign in with `az login --allow-no-subscriptions`;
accounts with no Azure subscriptions need the flag. PACT acquires the token on
the next ADO operation, so it need not be restarted after `az login` - only `az`
must have been on `PATH` when PACT started. If the browser does not open,
`az login --allow-no-subscriptions --use-device-code` signs in with a device
code.

**The tenant must be the organisation's tenant.** An Azure DevOps organisation
belongs to one Microsoft Entra tenant. PACT asks Azure CLI for a token with the
current `az` account and passes no `--tenant` flag, so a multi-tenant account
whose active `az` subscription or tenant differs from the organisation's tenant
receives a token for the wrong tenant. Azure DevOps then refuses it with a 403
such as `Identity ... has not been materialized`, or redirects to its sign-in
page. Check the active tenant with `az account show`, which prints its
`tenantId`; Azure DevOps shows the organisation's directory in the profile
**Switch directory** dialog. If the two differ, run `az login --tenant
<tenant-id> --allow-no-subscriptions` for the organisation's tenant, or select
the matching tenant or subscription, then retry `Test connection`. A tenant that
requires multifactor authentication can report `AADSTS50076`; the explicit
`--tenant <tenant-id>` sign-in handles that too.

**An identity must have signed in to the organisation once.** A valid CLI token
can still be refused until the account has signed in to
`https://dev.azure.com/<organization>` once in a browser with that same account.
Confirm the organisation and the correct directory or tenant are visible, then
retry. `Identity <id> has not been materialized` is the visible sign that Azure
DevOps has not yet materialised the identity.

**A login-selector traceback on some Azure CLI versions.** On Azure CLI versions
where `az login --allow-no-subscriptions` ends in a `'NoneType' object has no
attribute 'get'` traceback from the subscription selector - typically when the
account has no visible subscriptions or a tenant requires MFA - set
`az config set core.login_experience_v2=off`, then run the tenant-explicit
`az login --tenant <tenant-id> --allow-no-subscriptions` again.

## Importing a work item

**The import.** The operations panel holds one field and one press: paste a
work-item id - `12345`, or `#12345` - or the browser's link to it, and press
`Import`. The link may be any of the shapes ADO writes, such as
`https://dev.azure.com/{org}/{project}/_workitems/edit/12345` or the same page
under `https://{org}.visualstudio.com/DefaultCollection/{project}`, read through
the same strict `https://` address rule as the settings URL: a host that is
neither `dev.azure.com` nor `{org}.visualstudio.com`, plaintext `http://`, user
info, a port, a query string, a fragment or an arbitrary path is refused with
the shapes that are read. **One work item per press, and its children are not
imported** - the hint
under the field says so, rather than leaving it to be discovered.

**Children are never imported, and there is no exception to ask for.** A work
item's children are asked about for exactly one thing: the search the nesting
warning makes below the item, which is one query for the whole subtree, so a
work item nested two levels down is still found without a child being read.
Nothing else touches them, and nothing ever creates a record for one. An item
whose record carries children becomes the one record its own type decides - a
Project or an Assignment - and everything beneath it is left where it is: an
Epic's Features are not imported with the Epic, and no Person arrives because a
child was assigned to somebody. Paste each id when its turn comes.

What the import needs from ADO is a title and the item's own type: which of the
mapping's two lists the type is in decides what the item becomes, before any
person is considered. An owner is needed only for an Assignment, and dates are
never required.

**The type's list decides the record.**

- An item whose type is in the mapping's **project levels** becomes a
  [Project](../GLOSSARY.md#project): the title verbatim as its name, the
  least-used colour slot as any new Project takes, and no notes. Its `AssignedTo`
  is not read at all - a Project needs no owner - and no Assignment is created.
  The import records the item's [Link](../GLOSSARY.md#link) and its shared
  [Baseline](../GLOSSARY.md#baseline) on that Project, so a later sync can keep
  its name current.
- An item whose type is in the **assignment levels** becomes an
  [Assignment](../GLOSSARY.md#assignment): the title as its own Name, the owner
  matched to a Person, the parents walked for the Project, and the dates by the
  rules below.
- An item whose type is in **neither list** is refused, and the refusal names
  both lists and the item: *“this is a Feature; your project levels are Epic and
your assignment levels are User Story”*. Adding that type to one of the lists in
  the settings is the way in, and the refusal never blames the owner.

The lists are what decide a type's level; the instance's backlog ranks are not
consulted by an import at all. That is what makes two levels on each side work:
a Feature is an Assignment because the assignment list says so, not because of
where its rank sits.

**A closed work item is silent.** PACT plans time rather than tracking work
state, so the item's `System.State` is not read at all - the field is not even
named among the ones an import reads. A closed item imports, and refuses,
exactly as an open one does: its title, type, owner, dates and iteration are
what the plan takes, and nothing about its state reaches the plan, a panel, the
report or a line of the app's prose. Closing work in Azure DevOps is a change to
the work rather than to the plan, so there is nothing to report and nothing to
ask.

**Nesting is a warning, not a refusal.** An item whose ancestor or descendant is
already on the plan as an [Assignment](../GLOSSARY.md#assignment) would put the
same work on the plan twice, and the two lists make planning an item and
something inside it a legitimate choice rather than a mistake. So the import says
so - naming the linked work item, that it is an Assignment, and that the two
records' figures overlap, so the report adds them together - and offers
`Import anyway`. Nothing is written until that press; then the import proceeds
exactly as it would have. The search looks at the ancestors it walks anyway and
at the item's descendants, and it asks ADO about the descendants in one query
for the whole subtree rather than reading it: the ids come back, the plan's own
links are what they are intersected with, and no child is read at all. A query
ADO will not answer lets the import through without the warning rather than
failing it.

A [Project](../GLOSSARY.md#project) above or below the item is context rather
than overlap, and gets no warning at all: a Project's row in the report is the
sum of its assignments, so it holds no figures of its own to be added twice, and
an Assignment beneath an imported Project is the intended shape of a plan.

**A title the plan already carries is offered, never duplicated.** When a live
Project's name matches the item's title - compared trimmed and without case, as
everywhere else - the panel draws two presses instead of importing: `Use
"<name>"`, which stores the link on that Project and creates nothing, and
`Import as a copy`, which creates a second Project under the app's own copy rule,
`X (copy)` and then `X (copy 2)` while that name is taken. An archived Project is
not offered and does not match: an import never lands on something the plan has
put away.

At the assignment level the owner is matched to a Person **by email and never by
name** - the instance's own `uniqueName`, compared without case against each
live Person's email - because "Anna Meier" and "Meier, Anna (EXT)" are one
person and no string comparison can know that. When the email matches one live
Person, the import uses them automatically. When it matches more than one live
Person on a legacy plan, the import refuses rather than guessing which one the
work belongs to. When it matches no live Person - or
the item is unassigned, or assigned to a group or an identity with no email -
the import does **not** refuse and never creates a Person: it returns the item
and its resolved context with every live Person on the plan, and the panel draws
a **dropdown of all of them** with a press that continues the import on the
chosen Person. The choice is sent to the server, which checks the Person is live
and exists, and the import lands on them. With no live People at all the
dropdown would be empty, so the import is refused with the rule's own sentence:
`Work item 1234 ("PDF export") cannot be imported because PACT has no live People to import it onto. Add a Person to PACT first, then import it again.`
This same owner rule applies to an import that adds another Assignment to an
already linked work item.

**An already linked work item offers another Assignment.** Re-importing a work
item that one or more live linked Assignments - or a live linked Project -
already carry is not refused outright: the panel names the existing linked
records and offers `Import another Assignment`. Accepting adds one more
Assignment on the live Project the item resolves to, linked to the same work
item with a new thin [Link](../GLOSSARY.md#link), and leaves every other record
and the existing shared [Baseline](../GLOSSARY.md#baseline) untouched - the
baseline is the last agreement, not this read's snapshot. When the matched
Person already has a linked Assignment for the item, the offer says so, because
the same Person may hold two linked Assignments and the second starts with the
same dates and 100% Share until it is changed. The owner rule above decides the
Person exactly as for a fresh import. A project-level item keeps its own `Use
"<name>"` / `Import as a copy` offer instead. The store's live rules still hold:
live linked Assignments on one work item must share one Project, and when a live
Project links that item every live Assignment on it must belong to that Project.
One work item may therefore be linked by its Project and by one or more
Assignments on that same Project; an Assignment from another Project, or one
that would put live linked Assignments on two Projects, is refused with all
sides named.

**The parents decide the Project**, for an item that becomes an Assignment. The
import walks up from the item through the ancestors whose work-item type is in
the mapping's project levels and takes the **nearest one that is a live Project
on the plan**, matched by title without case: `Invoices` for an Epic of that
name. A project level the plan is behind on is **walked over rather than
blocking the walk** - an item under an Epic under an imported Initiative is
placed under the Initiative's Project, and the line says which level it stepped
past: `its Epic "Checkout" is not on the plan; attached to the nearest Project
above it instead`. Depth is unbounded, so a Theme above them resolves the same
way, and the nearest level that exists always wins over a higher one: with both
of them on the plan the item goes to the Epic's Project, because the nearer
ancestor is the closer container. Nothing about a skipped level is stored: a
sync walks the chain again with the plan in hand, so the day the Epic becomes a
Project the move is offered by itself. A chain with **no Project at any level
above it** is refused, naming every level it walked and the project levels it
was looking for - **an assignment-level import never invents a Project**,
because a wrong Project puts real work in the wrong place. A mapping has no tag
row, and no import writes a tag: a level the mapping does not name is refused
rather than labelled.

The chain is read **one level at a time and each item once**: a parent's id is
only known from the item below it, so a chain cannot be asked for in a single
call - the batching a sync gets is between chains, and an import has one.
Nothing is read twice, and the reads an import makes are its item, its parents
one per level, the descendant query when nesting has to be checked, and the
iteration reads an item without both of its own dates asks for.

**The dates follow three rules, in order.** ADO's own win whenever the item's
type carries both, and are recorded as not assumed; the end field is resolved per
type, because it is a `TargetDate` on an Epic or a Feature and a `FinishDate` on
a User Story or a Task, and a Bug carries none. One date alone is not a span, so
it is treated as no dates rather than given an invented end. Otherwise the item's
iteration decides: an iteration whose start date falls inside a PACT sprint puts
the block on that sprint's dates, matched **by containment of a date and never by
name or ordinal**, with the iteration dates read in UTC and the sprint's end
inclusive. Otherwise the block is **one month long from today, marked assumed**,
and a today outside the plan period is clamped inside it rather than landing
off-screen - a month back from the period's end when today is past it. A plan
with no sprint cadence, or an iteration in no PACT sprint, takes the assumed
month, and the line says which of the three rules placed the block.

Every date that is not ADO's is assumed, and the assumed marker is stored rather
than inferred: nothing writes an assumed date back to ADO until a person confirms
it. An imported Assignment takes **100% as its Share** - the whole of that person
for those dates - because ADO has no notion of "40% of Anna" and nothing in the
work item suggests a slice, so any smaller number would be a guess drawn as a
plan. The person narrows it in
the panel when the work is not full time, and over-allocation is allowed and
drawn, so an import that commits somebody past their Availability says so on the
grid rather than understating the work. The plan's
[Step](../GLOSSARY.md#step) still governs the Share steppers and the vertical
drag; it no longer decides what an import starts at.

The import records a thin [Link](../GLOSSARY.md#link) beside the Assignment:
`{ workItemId, workItemType, datesAssumed }`. Everything shared with the work
item lives once per work item in the plan's `adoBaselines`, keyed by the work
item's id, as `{ rev, workItemType, values: { title } }` - the revision both
sides last agreed and the one title sync compares and writes. Dates and the
iteration path are not part of it: the import still reads ADO's dates and
iteration once to place the block, but sync never compares or writes them, and
the owner is the Assignment's Person rather than a field on the link. A
project-level import stores the same thin link and shared baseline on the
Project. A credential-shaped key inside the link or the baseline is refused when
the plan is read or written, exactly as one inside the mapping is, and a link
anywhere but an Assignment or a Project - on a Person or a Milestone - is refused
too. An old plan whose links carry their own copy of the baseline still loads and
is migrated: the shared entry takes the highest revision when one work item
appears twice, and nothing is merged. The link is optional throughout: a plan
without one loads, validates and behaves as it did before, and a linked record
is ordinary afterwards - same panels, same figures, same rules.

**An Assignment copy keeps its link; a Project or Person copy takes none.**
Copying a linked Assignment makes another linked Assignment on the same work
item: the copy carries the thin [Link](../GLOSSARY.md#link) - its work item id
and type - and reuses the shared [Baseline](../GLOSSARY.md#baseline) already in
the plan, never creating or overwriting one. An exact copy (the Assignment
panel's `Copy`, or `assignment copy`) keeps the source's `datesAssumed` marker;
a clipboard paste lands at new dates, so its link is marked `datesAssumed:
false` because those dates are a person's decision. The copy keeps the same
Project, so the live same-Project rule still holds; a copy that would put live
linked Assignments on two Projects is refused by the store naming both. Project
and Person copies carry no link, and an Assignment copy made from an unlinked
source stays unlinked. The app's and the tool's copy builders send explicit
fields rather than the source entire, which is what makes this a property of the
code rather than a habit that could be broken by a spread.

**A linked record's panel names the work item, and links its id.** The `ADO` row
appears on an Assignment's panel and on an existing Project's - always, linked
or not, because reading that no work item is behind a record is information -
and a new Project has no link yet so it carries no row. Linked, it reads the
work item's type as the link records it and the id as the link: `Feature 1234`,
with the number the only clickable part. A link that recorded no type shows the
id alone rather than being called a work item. The id opens the item's own page
- `https://dev.azure.com/{org}/{project}/_workitems/edit/{id}`, whose org and
project are the plan's mapping and whose id is the link's - in a new tab so
reading the plan is not interrupted, and a `{org}.visualstudio.com` connection
keeps its own host. The link is drawn in the app's own ink rather than the
browser's link blue. The address is built from the plan's mapping, never
guessed: a plan with no mapping saved, or a record with no link, reads `not
linked` in the same quiet style, because an invented address would point at
something real and wrong.

The facts the row used to spell out are its hover title, which is where this app
explains things: the work item's type and id, whether the dates are assumed, and
when other live Assignments share the item, `Shared with N other Assignments`.
The hover wording reflects the narrowed sync: only the title syncs, and dates
and iteration never do. On a **live, unlinked Assignment** the row's `not
linked` carries one inline `Link...` control: it opens a single work-item id
field - the same input, paste shapes and hover rules as the operations panel's
import field, with `12345 or a work item URL` as its placeholder - and a `Link`
press. Enter submits and Escape closes the field without closing the panel.
Linking reads the work item and its parent chain from ADO, refuses a Project
that does not match the Assignment's (naming both Projects), an archived
Assignment and one already linked, then creates the thin link and - only if the
work item has no shared baseline yet - a baseline from its current revision and
title; an existing baseline is attached unchanged. A project-level work item may
be linked to an Assignment only when it is the work item the Assignment's own
Project already links: that link is allowed and keeps the Assignment's own
name, dates, share, tags, note and Person, while another project-level work item,
or a project-level work item on an unlinked Project, is refused with its own
sentence naming the Project and the item it does link if any. Several
Assignments on that Project may link the same project-level work item alongside
the Project's own link, like several Assignments sharing one work item today.
The Assignment keeps its own Name, dates, Share, tags, note and Person, and its
`datesAssumed` becomes false because a hand-drawn block is a person's decision.
The toast then reads `Linked Feature #1234 to "PDF export" (Anna Meier on
Invoices): its name, dates, share, tags, note and Person are unchanged, and its
dates are now decided rather than assumed.` A Project's panel keeps its
read-only `ADO` row: a Project link is established by a project-level import,
never by this control. `Unlink` in the record's
footer removes a link altogether, and the row stores no owner: the owner is the
record's Person.

**`Unlink` takes the link off and keeps everything else.** It is a plan change
on the record rather than an Azure DevOps operation, so its press sits in the
record's footer with `Copy`, `Archive`, `Delete` and `Save` - left of the two
that destroy something, because it destroys nothing - and it is drawn wherever
a link exists: an Assignment's panel and a Project's alike, an archived
record's included, and for nothing at all when there is no link. `Unlink`
removes the record's link and - when no other record still links that work item
- its shared [Baseline](../GLOSSARY.md#baseline), and **nothing else**: the
dates, the share, the tags, the note and both ends stay exactly as they were, so
a record stops being connected without becoming a different record. When a
Project and one or more of its Assignments share a work item, unlinking the
Project removes only its link and leaves the Assignment links - and the shared
baseline while any record still references it - and unlinking an Assignment
leaves the Project link. It is one plan write and therefore one step of
[Undo](../GLOSSARY.md#undo), reversible in one press, and it raises no
confirmation - the house has dropped those dialogs, and a dialog on a reversible
change only teaches people to press through dialogs. It makes no call to Azure
DevOps and acquires no token, which is what lets it work when the item is gone,
when Azure CLI is unavailable, or when the link was made against the wrong item. Afterwards
the row reads `not linked` again and `Unlink` is gone from the footer, because
there is nothing left to unlink, while the app's
toast names what was unlinked: `Unlinked User Story #17 from "Invite a colleague by
email" (Anna Meier on Atlas): its dates, share, tags and note are unchanged.`
When other records still link the work item, the toast adds how many stay
linked. Any link can be taken off, not only a broken one. A row menu's
group-scope unlink - `Unlink this Project and all its children` and
`Unlink all its children (N work items)` - sends
one batch of explicit `records` to the unlink route: every record is validated
before anything is removed, all named Project and Assignment links go in one
plan write, the shared baselines are pruned once, and the whole batch is one
Undo step back with one summary toast.

**Each import is one write and one Undo step.** An Assignment with its link and
baseline lands in a single write through the plan's store, and so do a Project
created with its link, a link stored on an existing Project, and `Import another
Assignment`, each as one write of its own. So the validation, the atomic write
and the changed-underneath guard cover the whole record, and none of them can
leave a half-written one behind. A refusal writes nothing at all and records no
history, so an import that cannot be finished leaves nothing behind rather than
a Project with no link. Re-importing a work item that live records already carry
offers `Import another Assignment`; accepting it creates a second link on the
same Project and keeps the shared baseline. Re-importing a project-level item
offers its Project instead: using it stores the link again and creates nothing.
Re-importing an item whose ancestor or descendant is already linked warns first:
the press that accepts the warning is the one that writes, and the plan's own
figures then carry both records. ADO's own dates outside the plan period are
refused by the plan's rule rather than moved, and widening the period or
archiving is the answer.

**Where the controls are.** The `ADO` button in the top bar sits between the
`Plan`/`Report` switch and the Filter, before `Today` and the zoom group; the
controls share one row when there is room and wrap in their original order into
right-aligned rows when there is not. It
is always visible, and it is withdrawn until an operation could work: a mapping in the plan, with both of its lists. Azure CLI sign-in is acquired on demand, so a
press on a mapped plan surfaces any missing CLI or sign-in failure rather than
withholding the door. It is withdrawn
with `aria-disabled` rather than `disabled`, because a natively disabled button
takes no focus and its tooltip is unreliable: it keeps its focus and its title,
and a press while it is withdrawn writes nothing and says the same words in the
app's toast, so a mouse and a keyboard both learn the reason. On a plan that is
not configured at all, the reason is the rule's own
`Connect PACT to Azure DevOps first: Settings then Azure DevOps…`, which points
at the settings. The Azure DevOps operations panel opens centred over the grid
below the top bar at 46rem, not in the settings drawer, and holds the import's
field and its `Import` press, the offers an import can raise (`Import another
Assignment`, `Import anyway`, `Use "<name>"` and `Import as a copy`), the
assignee dropdown of live People with its press when the ADO owner cannot be
used, and its own line reporting what the import did or refused - a Project
created, a Project linked, or a refusal's own sentence. Below the import it
holds `Sync all` with the `Last full sync` line on its own row and the `Apply`
press that commits what its preview showed, and below that the linked-items
disclosure. The disclosure is collapsed on every fresh panel open: its summary
button shows `Linked items (N)`, the quiet Assignment count when several
Assignments share or follow the items, and terse right-aligned badges for a
conflict a run found, gone work items and archived records (`1 conflict`,
`1 gone`, `1 archived`). Opened, it is a linked-items list inside a
16rem-bounded scroll, with no column-header row: one expandable root row per
Project showing the Project's linked work item (`Epic #980` style, or
`not linked` when it has none), the Project name, a quiet count of
`N work items · M Assignments` in the count column (linked child work items and
linked Assignment records under the Project, archived included) and the row `⋯`
actions menu. Expanding the Project shows one flat Assignment row per linked
Assignment record, in the plan's order, with no work-item rows and no nested
Assignment rows: every Assignment row repeats its linked work item link in the
work-item column, then the Assignment name (or the quiet `an unnamed
Assignment`), a quiet `n/m` column right after the name (`1/1` for a single
Assignment, `1/3`, `2/3`, `3/3` for several, archived records counted), its
Person, inline flags only when present and its own actions menu. Project rows use
three columns (tree, work item and Project name, counts, actions), while
Assignment rows use four (tree, work item and Assignment name, `n/m`, Person,
actions), leaving the Person column narrower and Assignment names wider.
All rows share one typographic voice (Archivo, 14px, 84% width, regular weight)
and one chevron, with quiet `n/m`, Person and count columns and flags
(`Conflict`, `Gone`, `Archived`) inline only when present. Long and unnamed names,
`n/m` and Person names truncate with an ellipsis and carry the full text as a
title. One `⋯` actions button on each row opens a positioned menu with
separators between sync and unlink scopes: a Project row with a link offers
`Sync work item #N`, `Sync work item #N and all its children`, `Unlink this
Project` and `Unlink this Project and all its children`; a Project with no
linked Project work item withholds those two Project actions and offers
`Sync its linked children (N work items)` and
`Unlink all its children (N work items)`; every Assignment row offers only
`Sync work item #N` and `Unlink this Assignment` (there are no per-work-item
bulk actions in a row menu). Archived records lose Sync and keep Unlink; a
missing connection or a gone item leaves Sync withheld with the existing reason
while Unlink stays live. A run that finds a conflict or a gone item expands the
section and the Project ancestor of its row, and its result lines and conflict
box sit once beneath that work item's last Assignment row; a quiet open never
moves it, and collapsing again keeps the badges visible. The
two explanations that used to sit under those presses are gone: what an import
does one item at a time, and that a sync compares the title only and writes
nothing until Apply, are on the presses' own titles. Nothing about the URL, the
authentication note or the mapping's levels is in it: the settings are the other
door. The row a record shows is in that record's own
panel rather than in either of these: an Assignment's `ADO` row, or a Project's,
with the id as the link to the work item, or `not linked`. A live unlinked
Assignment's row carries `Link...` and its one inline field; otherwise the row is
read-only. `Unlink`, the one action that acts on a link, sits in that record's
footer with `Copy`, `Archive`, `Delete` and `Save`, wherever a link exists, on
either record.

## Writing an Assignment back

**The write back.** A linked Assignment can publish what PACT knows about it to
its work item: **one comment**, and **the iteration path of the sprint it starts
in**. Nothing else goes out - no field a team reports on, and nothing is read
back from ADO - because this is the first write rather than the sync, and a
write path proven on two things is worth more than a wide one proven on none.
The comment is the vehicle for the allocation because ADO has no field for it,
and a comment a person can read is better than a field nobody owns.

**An assumed date is never published.** An imported block whose dates are still
the ones the import assumed carries the assumed marker, and no write is made for
it while it does: only values a person decided go out. ADO's own dates and dates
a person set are not assumed, and a person setting either end of a linked
Assignment is what clears the marker. The marker is stored rather than inferred,
so a save that sends the same dates back leaves it as it was and only a real
decision unblocks the write.

**The shared baseline holds the title and the revision.** The write back reads
the item's title and the revision it must test from the shared
[Baseline](../GLOSSARY.md#baseline), and reads the dates and the start sprint it
publishes from the Assignment itself; on success it records the settled revision
back in that baseline. **One comment per work item, updated in place.** The comment's own first line is
the marker - **Allocation, from PACT**, the words in bold rather than an HTML
comment, so a reader can see which comment PACT maintains. PACT's own comment is
edited; a comment that does not begin with the marker is somebody else's and is
left alone, whatever it says; and a comment is posted only when none is PACT's.
A second write back updates the one comment, so a thread PACT has written to
once never grows a second PACT comment.

The comment is that heading, with *maintained automatically* in italic after it,
then this table and nothing after it:

| Person | Share | From | To | FTE-days |
| --- | --- | --- | --- | --- |
| Anna Example | 40% | 2026-01-05 | 2026-02-13 | 8.8 |

The row is the Person's name, the Share as a percentage, the Assignment's dates,
and the FTE-days that Share is worth over them - the plan's own figure, computed
by the report's own arithmetic, so the comment cannot disagree with the grid.

**The iteration is the sprint the Assignment starts in**, and it is resolved by
date rather than by name. PACT reads the project's iterations and takes the one
whose dates contain the Assignment's start, **both ends inclusive and read in
UTC** - the same arithmetic the import placed the block by. A day no iteration
covers is refused, naming the date, and so is a day two of them cover: PACT does
not fall back to the project's root and does not choose an iteration by name or
by ordinal, because either would put real work in a sprint nobody chose.

**The conditional write is one JSON Patch.** `If-Match` is silently ignored by
this API, so the revision is a `test` op in the same patch that sets
`System.IterationPath`: the test against the baseline's revision, then the one
field, in that order. An item that changed answers **412**, and that is reported
rather than retried - PACT holds the revision both sides last agreed, and
overwriting somebody else's change with the newest one is exactly what the
baseline exists to prevent.

**The order is the honest part.** Two calls cannot be one, so the conditional
patch goes first - it is the call that fails on somebody else's change - and the
comment is posted or edited only once it has landed. A comment therefore never
claims a state the item is not in. When the comment fails afterwards, the
refusal says exactly that: the iteration moved and the comment did not, followed
by the reason the comment failed. The baseline is written once both calls have
landed: it takes the revision the item is at after the comment - a comment is a
revision of the work item too, one past the patch's - beside the agreed title,
because a baseline one behind the comment would read PACT's own comment as
somebody else's change and refuse every later write. When the comment fails instead, the plan records the revision
the patch answered with and the refusal says so, so a later write back reports a
moved item rather than claiming the two agreed.

**Every refusal names its own cause**: the item moved (412), a signed-in account
that may not write (403, naming the **Work Items (write)** permission it needs),
an item that no longer exists (404), a day no ADO sprint covers, a day two cover, an
Assignment with no work item, and dates still assumed. All of them happen before
the first call, so nothing is half-written by a refusal; the one way two halves
can differ is the comment failing after the patch succeeded, which says so.

**The write is one plan change, so it is one Undo step.** The baseline is one
write through the plan's store, with the validation, the atomic write and the
changed-underneath guard any other plan change gets. Undo steps the plan back to
the revision PACT held before it, and leaves ADO as it is: Undo is the plan's
history, not a second write to somebody else's system.

**Where the controls are.** No record's panel carries a `Write back` press.
Writing back is what a [sync](#syncing-a-plan-with-azure-devops) does now: `Sync
all` in the `ADO` operations panel compares every linked record with its work
item in one run and writes PACT's own moved fields back to all of them, and
`Sync` on one row of that panel's list does the same for exactly that item. A
press in a record's panel would be a third way to say one thing - and a record's
panel is for the record rather than for the connection. The per-item press was
removed, not greyed and not withdrawn, and the row press is what it became. The
write path itself is unchanged and still here: it
is the conditional write the sync writes through, and the agent tool will publish
through it.

**The comment has no press of its own.** A sync writes fields and nothing else,
so the allocation comment described above is none of its work, and with the
per-item press gone nothing in the app posts that comment today. A press for it -
most likely in the `ADO` operations panel, where the connection's other
operations already live - is a separate decision rather than part of removing
this one.

The press a linked record offers in its own panel is `Unlink`, which is not a
write back and needs no revision: it sits in the record's footer with `Copy`,
`Archive`, `Delete` and `Save`, takes the link off the plan, keeps every other
field, and calls nothing - documented under
[Importing a work item](#importing-a-work-item) with the row it sits under. A
live unlinked Assignment's `ADO` row also offers `Link...` to establish a link
without importing anything new.


## Syncing a plan with Azure DevOps

**The sync.** Every work item the plan links to - one group per work item, made
of its shared [Baseline](../GLOSSARY.md#baseline) and its active (non-archived)
linked records - can be compared with Azure DevOps, and what the comparison
agrees applied. The comparison is against the shared baseline, never against a
timestamp: the baseline is what both sides last agreed, so it says which side
moved without PACT keeping a field-level log of its own. A run is a
[Sync](../GLOSSARY.md#sync), and it is manual: it happens when a person presses
`Sync all`, or a row's own `Sync work item #N`, and at no other time.

**Only the title is compared and written.** Start and end dates, the iteration
path, the owner, the Share, tags, state and story points are never compared,
never conflicted and never written. Import still reads ADO's dates and iteration
once to place the block, but that is placement rather than sync. What sync
compares is the one agreed title in the shared baseline: a Project's title is its
name and an Assignment's is its name, so over a work item linked by a Project
and/or several Assignments PACT's title is the common non-empty trimmed name when
every active linked record agrees on it. When they disagree, or any is unnamed,
PACT has no title opinion, so a local label on one person's block never renames
the ADO item; for a single link this is exactly the older title rule.

**Per field, three outcomes and a silence.** A title that moved on exactly one
side since the baseline takes that side silently: ADO's title arrives on the
plan, or PACT's is written back to ADO. A title that moved on **both** sides is a
conflict, and the sync asks. A title neither side moved is not mentioned at all -
a list of everything that did not change is not a diff, so the preview names only
what would move.

**An arriving title renames the group.** An ADO title that arrives sets the
`name` of every active linked record on the work item - the Project and every
Assignment linked to it, both when they share the item - and updates the
baseline title in the same plan write. An archived linked record is
excluded from the active set: it contributes no title, receives no arriving name
and is never moved. A blank ADO title is refused rather than written as a name,
and nothing else about the work item - dates, iteration, owner - arrives with it.

**A conflict is asked once per work item and field.** The preview draws it with
PACT's value and ADO's value, with a press for each - `Take PACT's` and `Take
ADO's` - and **no default**, so a title both sides moved is never decided for
anybody. It is keyed by work item id and field (`workItemId.field`), because one
work item is one group. Taking PACT's value writes it to the work item through
the conditional patch; taking ADO's renames every active linked record and
updates the baseline title. Unanswered conflicts do not block the rest: what can
be applied is applied, and conflicts left are listed again and simply not
applied.

**PACT-to-ADO is one conditional patch per work item.** One JSON Patch carries a
`test` op against the shared baseline revision and the title as its only field,
because `If-Match` is silently ignored by this API. An item that changed answers
**412**, and that refuses that **whole work item**: nothing is applied to any of
its records, its baseline stays exactly as PACT found it, and the rest of the run
continues. On success the baseline records the revision the item is at once the
write has landed, read after the write rather than taken from the patch's own
answer - a comment is a revision too - and a quiet item records the revision the
run read. A sync writes **titles and nothing else**: no comment, no date, no
iteration, and nothing a team reports on.

**The items are read in calls, not in a call each.** Azure DevOps' work-item
endpoint takes a list of ids, so a run reads its linked work items in **one
call** and the parents its chains walk in **one more per depth**, rather than one
call per item. An item that is both a linked record's item and somebody else's
ancestor is read **once**, and only within that press: the memory is made for
the request and thrown away with it. The list answers only what it can: an id
that is gone comes back from its own read, so the `Unlink` flag below is drawn
from the same **404** it always was, and an instance that refuses the list
outright costs every id its own read.

**A preview, then one commit.** `Sync all` reads every linked work item,
compares, and says how it found the plan: **N from ADO, M to ADO, K conflicts**,
with the title detail under it - and `, N moves` when a
[re-parenting](../GLOSSARY.md#re-parent) offers some, because a move is a row of
its own rather than a field. Counts are per work-item field: one arriving title
that renames two Assignments is `1 from ADO`, not two. A preview whose only row
is a move says so rather than claiming the plan agrees with itself. The preview
writes nothing anywhere, to the plan or to ADO. `Apply` is the second press, and
it compares afresh before applying - an answer given to a conflict that has since
settled is not used - so what lands is what the press was shown. The whole run is
**one plan write and one Undo step back**, and a run that applies nothing writes
nothing at all, not even the record of when it ran.

**A work item somebody re-parented is offered once, never applied.** A linked
work item's parent chain is read once and walks the very path an import places a
block by, resolving through the mapping's project levels to the **nearest one
that is a live Project on the plan** - walked afresh at every sync rather than
recorded at import time, so a level the plan has since caught up with is found
by itself. When that Project is another one, the preview carries one row for the
work item - `moved from Atlas to Invoices`, both Projects named - and its active
linked Assignments move **only when the run is applied**: nothing in the plan
moves because somebody edited Azure DevOps. Applying it moves every active linked
Assignment not already on that Project, in the same plan write as every arriving
title, so the run is still one Undo step, and each record's dates, share, tags
and note go with it unchanged; archived linked records stay put. A chain the
plan has **no Project at any level above** is **reported once and moves
nothing** - the sentence names the missing level and a sync never creates a
Project as a side effect. A chain that reaches no project level says nothing at
all, and a Project's own link is never re-parented: PACT's Projects do not nest,
so the level above a Project's item is context rather than somewhere it could
move to.

**A work item that is gone is flagged once, with the press that ends the link.**
An item that answers **404** has been deleted in Azure DevOps, or moved
somewhere this signed-in account cannot see. Its records are **not** touched: they keep
their dates, their share, their tags and their note, and the shared baseline
stays exactly where it was, because a read that failed must never be able to
erase the record of what both sides agreed. The preview draws one gone row for
the work item, carrying the `Unlink` press per linked record - the one action
that ends a link without touching the record and makes no call, so it works for
exactly this case. One gone work item does not stop the rest of the run.

**A closed work item is not even reported.** PACT plans time rather than tracking
work state, so `System.State` is not read, is not compared, and is named nowhere
in a sync's answer: an item somebody closed produces no line at all, in the
preview or in what a run reports. Closing work is a change to the work, not to
the plan, and a line about it would be noise dressed as information.

**Live links on one work item must share one Project.** More than one Assignment
may carry a link to the same work item - the same Person may even hold two linked
Assignments on it - and a work item may be linked by a Project and by one or more
Assignments on that same Project alongside the Project's own link. The live
linked Assignments on one item must sit on one Project, and when a live Project
links that item every live Assignment on it must belong to that Project: an
Assignment from another Project is refused naming the Project, the Assignment
and the Assignment's Project. The store refuses a write that would create or
change such a mismatch. A legacy plan that already carries one still loads; its
sync refuses that work item with a sentence naming both sides, leaving its
baseline untouched until the person unlinks or moves a record.

**A run records when it happened.** The plan's `adoSync.at` holds one instant -
the moment of the last run that compared **every** link and applied something,
and no history beside it - so a later "changed since the last sync" query could
bound itself by it rather than reading every item. A run restricted to one work
item leaves it exactly where it was: the instant is a claim about every link, and
a row nobody read must not move it. The panel draws it beside the `Sync all` press
as `Last full sync: 12 minutes ago`, and that line is the only place the claim is
made.

**One item's own sync.** A press on one row of the list runs the very same
comparison, the same writes and the same commit, restricted to the records linked
to that one work item: one implementation with a filter, never a second diff. It
is the two-way press in one go - it applies what the comparison agreed, so it is
what the per-item `Write back` used to be, on the row of exactly the item a
person means. A conflict it finds is asked in that row rather than in a list of
its own: the title, PACT's value, Azure DevOps' value, and `Take PACT's` /
`Take ADO's`, with no default. An answer is applied by the next press of that
row's `Sync`, because the server compares afresh and applies an answer only where
its conflict is still there. Nothing else on the plan moves, and `Last full sync`
stays where it is.

**The list is drawn from the plan as a flat list.** The operations panel lists
every linked work item, in a disclosure that starts collapsed with a summary of
`Linked items (N)` (distinct work items, so a Project root and an Assignment row
sharing one item count once), the quiet Assignment count when several share or
follow them, and terse badges for conflicts a run found, gone work items and
archived records. Opened, it is a linked-items list inside a 16rem-bounded
scroll, in the plan's own order. Each Project with any linked record gets one
expandable root row - its linked Project work item (or the quiet `not linked`
when it has none), the Project name, the quiet count `N work items · M
Assignments` in the count column, inline flags and its `⋯` actions menu - and no
separate Project heading or `PROJECT` label exists. The count's M is all linked
Assignment records under the Project, archived included; N is distinct work
items linked by those Assignment records, including the Project's own work item
when Assignments link it, and 0 when none. Expanding the root shows one flat
Assignment row per linked Assignment record, in the plan's order, with no
work-item rows and no nested Assignment rows: the Project's own record stays the
single root row and every linked Assignment under that Project - including an
Assignment linked to the Project's own project-level work item - is a flat row
beneath it rather than absorbed into the root. Each row repeats its linked work
item's type and id (the id a link opening the item in a new tab) in the fixed
work-item column, then the Assignment's name (or the quiet `an unnamed
Assignment`), a quiet `n/m` column right after the name over the Assignment
records on that work item only (`1/1` for a single Assignment, `1/3`, `2/3`,
`3/3` for several, archived records counted; the Project record makes no
ordinal), its Person, inline flags (`Archived`, `Gone`) and its own actions
menu. The shared diff, conflict boxes and result notes are drawn once per work
item: beneath the Project root row when the Project's item has findings, or
beneath the work item's last Assignment row otherwise. Rows align in one grid per level: Project rows use
three columns (tree, work item and Project name, counts, actions) and Assignment
rows use four (tree, work item and Assignment name, `n/m`, Person, actions),
with the Person column narrower and Assignment names wider; the Project and
Assignment names and the work-item links share one typographic voice (Archivo,
14px, 84% width, regular weight, only the underline distinguishing the link),
while `n/m`, People and counts stay quiet in `--fs-data` and `--ink-soft`. Long
and unnamed names, `n/m` and Person names truncate with an ellipsis and carry
the full text as a native title. Each row's `⋯` menu acts on that row alone or
on the row and all its children, with a separator between sync and unlink scopes
and a title on every item naming exactly what stays and what goes: a Project
with a linked work item offers `Sync work item #N`,
`Sync work item #N and all its children` (withheld with a title when nothing sits
underneath), `Unlink this Project` and `Unlink this Project and all its
children`; a Project without one withholds its Project actions and offers
`Sync its linked children (N work items)` and `Unlink all its children (N work
items)`; every Assignment row offers only `Sync work item #N` and
`Unlink this Assignment`, with no per-work-item bulk actions. A Project whose
Assignments share its own work item counts those shared Assignments apart from
other child work items in the menu titles, and its
`Sync work item #N and all its children` id set dedupes the shared work item id
so it is read and written once; `Unlink this Project` leaves those shared
Assignments linked, while `Unlink this Project and all its children` includes
their records in its batch. A Project-scoped
sync collects the deduped ids of the Project work item and its children (or the
children alone) and its result lands on every row it covered. Group unlinks send
one explicit `records` batch to the unlink route, which validates every record,
unlinks all the Project and Assignment links in one plan write, prunes the
shared baselines once and is one Undo step back; a single `Unlink this Project`
or `Unlink this Assignment` keeps the single-record route unchanged. Drawing the
list costs nothing: it is the plan, not a query, so there is no Azure DevOps
call when the panel opens or when a Project expands, and a large plan with many
Projects opens short because collapsed Projects draw only their root rows. A
refused or absent connection still draws the whole list - it withholds the Sync
items while Unlink stays live.

**A conflict mark lasts for the panel's session.** A conflict is not stored in
the plan and is not re-found by drawing the list, so the marks are what a run in
this session reported: they appear when a run finds them, and they stay on their
rows until the panel closes. The summary badge counts them per work item without
opening the section, and a run that finds a conflict or a gone item expands the
section and the Project ancestor of the finding's row rather than leaving it
behind a collapsed row. Reopening the panel starts from a quiet, collapsed list, which is
the honest state - nothing has been compared since.

**Two records that are linked but must not be synced.** A work item that
answered **404** stays in the list as its flat Assignment rows, flagged `Gone`,
with the Sync menu item withheld with the gone refusal title and Unlink live -
which ends a record's link and leaves its dates, share, tags and note exactly as
they were. An **archived** record is listed too, marked `Archived`, with no Sync
item and its Unlink item kept: its work is history and is not rewritten or
synced, but a stale link on it still needs a way off.

**Every refusal names its own cause**: no connection configured, no linked record
on the plan to compare, a signed-in account that may not write (403, naming
**Work Items (write)**), a work item that moved during the run (412, refusing that whole work
item), an item ADO holds without a title, and a legacy live group whose links
span two Projects or put an Assignment on another Project from one whose Project
links the item. A work item ADO will not
answer for is reported with that answer's own sentence and does not stop the
others; every refusal leaves the records it names and their baseline exactly as
PACT found them.

**Where the controls are.** The operations panel, behind the `ADO` button in the
top bar and centred over the grid below it at 46rem, holds three things and no
prose. The import is a field, its `Import` press, the offers and the assignee
dropdown. Under it `Sync all` reads every linked item and draws the preview
line, with each item's moving fields laid on that item's row, then holds the
`Apply` press that commits them, and carries `Last full sync: …` beside it.
Under that is the linked-items disclosure: the summary button with the count,
the quiet Assignment count and the terse badges, opening the flat list of
expandable Project root rows and Assignment rows. Each row has one `⋯` actions
button opening a positioned menu: the Project row offers its Project-only and
Project-and-children sync and unlink scopes (or the child scopes when it has no
linked Project work item), and an Assignment row offers `Sync work item #N` and
`Unlink this Assignment` only. A conflict is a box beneath the work item's last
Assignment row, drawn once, with `Take PACT's` and `Take ADO's`. The whole sync block follows
the same rule as the button that opened the panel: its Sync items are withheld
while the connection is half missing, with the reason on the item and in the
panel's line, and a run's findings land on the row of the item they are about
and open every ancestor above them.

## Logging

**What the terminal is for.** PACT writes to the terminal it was started from,
while it runs: for each request that touches Azure DevOps - `/api/ado` and
`/api/ado/*` - a start header when the request arrives, one line for each call
the server makes to Azure DevOps during it as that call completes, and a closing
line when the response is done. Every other request - `/api/plan`, `/api/view`,
`/api/plan-file`, the collections, undo, help - prints nothing at all. The split
is deliberate: the browser already shows what the page asked for, in DevTools'
Network panel, so the terminal shows what the server did on Azure DevOps'
behalf, and the two halves are read apart rather than confused. The
[command line](agent-tooling.md) calls the same endpoints with no browser in
sight, which is the other reason a press that reaches Azure DevOps keeps its
lines. Nothing else is logged: no plan reads, no grid events, no line per static
file. A line is an aid to reading what PACT did, not an audit trail.

**One variable, three levels, and a command each.** `PACT_LOG` is read from the
environment the server starts in, beside `PORT` and `PACT_DATA`, and it sets the
startup level. These are the four commands that start PACT, and the first runs
at the default without naming a level:

| Command | The level, and what it prints |
| --- | --- |
| `node server.mjs` | `info`, the default: a start header, one line per call, and a closing line for each request that touches Azure DevOps, compact with no blank line between groups, each address whole and without its query |
| `PACT_LOG=off node server.mjs` | `off`: nothing at all, from either boundary |
| `PACT_LOG=info node server.mjs` | `info`: the same as the default, said explicitly, which is what a script writes when it will not rely on a default |
| `PACT_LOG=debug node server.mjs` | `debug`: the same lines, with each address as it was called, and each Azure DevOps call's request and response bodies beneath it |

**On Windows, in PowerShell.** PowerShell has no `VAR=value` prefix:
`PACT_LOG=debug node server.mjs` is read there as an assignment whose
right-hand side is a program named `debug`, and the shell answers
`The term 'debug' is not recognized`. Setting the variable first is the only
form, the statements on one line separated by `;`:

`$env:PACT_LOG = "debug"; node server.mjs`

That sets the level for the rest of the session. For one run only, end it with
`Remove-Item Env:PACT_LOG` - the same line with
`; Remove-Item Env:PACT_LOG` appended - or go through `cmd`, which does have
the prefix: `cmd /c "set PACT_LOG=debug&& node server.mjs"`. The levels are the
same three - `off`, `info` and `debug` - and `PORT` and `PACT_DATA` take the
same shape.

**The variable goes before the command, in bash.** PowerShell has no such
prefix - setting the variable first, above, is the only form there. Written
after it -
`node server.mjs PACT_LOG=debug` - node hands the assignment to the server as an
argument and PACT never sees it: the run starts at the default, and that looks
exactly like debug mode not working. The startup level is read once, when the
server starts; after that the Server logs dock changes the live level in memory
until the server restarts, when `PACT_LOG` applies again.

**Reading a line.** Every line starts with a three-column tree gutter, then the
time, the id, the side of the boundary, the method, the status, how long it
took, and the address last, so a long address or a long body pushes nothing
sideways. The gutter and the fixed columns stay aligned across a start header,
its children and its closing line:

| Column | What it is |
| --- | --- |
| the 3-column gutter | `┌─ ` on an `api` start header; blank on an `ado` call made outside any request; `├─ ` on an `ado` child of a live request; `└─ ` on the closing `api` line; `│  ` on a debug body line under an `ado` child |
| `17:01:30.219` | the wall clock time, to the millisecond, on this machine: arrival on a start header, call time on an `ado` line, response close on the closing `api` line |
| `0008` | the short id of the request: the start header, its Azure DevOps children and its closing line carry the same one, so a run is read as a group, and a call made outside any request is given an id of its own |
| `api` or `ado` | which side of the boundary the line is about: the app asking the server, or the server asking Azure DevOps |
| `GET` | the method |
| `200` | the status; a start header prints `...` until the response closes, and a call that got no answer at all has `-` |
| `54ms` | how long it took, measured on a monotonic clock; a start header prints `...`, the closing `api` line carries the whole request, and an `ado` line carries the call and its body |
| the address | for `api`, the origin it went to and the path; for `ado`, the whole organisation-and-project path. At `info`, everything before the `?` and nothing from it; at `debug`, the whole address as called, with any credential-shaped parameter masked |
| a code after the address | present only when a call got no answer: the transport's own code, such as `ECONNRESET` |

A press and the calls it caused read as one group, because they carry one id and
the gutter opens and closes them. A request that makes no ADO calls still shows
its start and closing lines. Groups are compact: no blank line is printed
between them, no call count is added, and the log carries no ANSI colour
escapes, so the structure is plain text:

- `┌─ 17:01:30.219 0008 api POST   ...     ... http://localhost:4173/api/ado/import`
- `├─ 17:01:30.223 0008 ado GET    200    54ms https://dev.azure.com/example/PACT/_apis/wit/workitems/60`
- `├─ 17:01:30.374 0008 ado POST   200   261ms https://dev.azure.com/example/PACT/_apis/wit/wiql`
- `└─ 17:01:30.643 0008 api POST   200   424ms http://localhost:4173/api/ado/import`
- `┌─ 17:09:11.870 000a api POST   ...     ... http://localhost:4173/api/ado/sync`
- `├─ 17:09:11.873 000a ado GET    -    15021ms https://dev.azure.com/example/PACT/_apis/wit/workitems/12 ECONNRESET`
- `└─ 17:09:26.897 000a api POST   502  15027ms http://localhost:4173/api/ado/sync`

The transport code is printed after the address rather than wrapped in a
sentence because the three common ones are three different problems:
`ECONNRESET` is a dropped connection, `ENOTFOUND` a name that does not resolve,
and `TimeoutError` an instance that accepted the connection and said nothing
back.

**Where an `api` line's origin comes from.** The address the request itself
named, which is its `Host` header, so a press that reached PACT through
something forwarding to it reads as the address it was asked on rather than the
port PACT happens to listen on. A request that arrived without one - a bare
HTTP/1.0 request, which nothing in the app sends - falls back to the address the
connection landed on. The scheme is the socket's own, so TLS in front of PACT
reads `https`: neither a port, nor a hostname, nor a scheme is a constant, and
both the start header and the closing line follow whatever `PORT` the server
started on.

The origin joins the address the query rule already governs, so both levels keep
their rule, and nothing else about the line changes: the columns, the ids and the
join between a press and its calls are as they were, because the address is the
line's last column and a longer one pushes nothing sideways.

**What `debug` adds.** The whole address, query string and all, because it is
read beside a body: `api-version=7.1`, `$depth=5`, `$fields=...` and the other
parameters are what a reader checks when an answer is surprising. Because a
query is printed, a parameter whose name looks like a credential - `token`,
`key`, `sig`, `code`, `secret`, `password`, and the variants `lib/log.mjs` lists
- is printed as `name=redacted`: the name stays, so the call is still
identifiable, and the value never reaches a line. At `info` no parameter of any
kind is printed, so the masker has nothing to do there.

**The bodies follow.** Each Azure DevOps call's request body and response body
appear on their own lines beneath it, continuing the child's `│  ` gutter and
indented 41 columns after the gutter so they line up with the call's address,
and a body longer than 800 characters is cut and marked, so one that stops
mid-sentence never reads as the whole answer:
`response: {"queryType":"tree",... (truncated: 1924 of 2724 characters not shown)`.
Bodies are printed for Azure DevOps calls only - the one place they are ever
printed - and never for an `api` line.

**What never appears in a line.** Any request or response header, at every
level - that is what keeps the access token out, since it travels only in the
`authorization` header, and a test holds a known token and asserts its value and
its halves appear in no captured line, at `info` and at `debug` alike. The query string at `info`, where an address is logged as its path. A
credential-shaped parameter's value at `debug`, where the parameter is named and
printed `name=redacted`. And the app's own `/api/*` request and response bodies
at any level: the browser already shows them, and a second copy of the plan in a
scrollback buffer buys nothing.

**A consequence of `debug`, stated rather than left to be noticed.** Azure
DevOps responses carry colleagues' email addresses in `assignedTo`, so `debug`
puts personal data into the terminal. On the owner's own machine that is
acceptable and was decided knowingly; it is written here so nobody meets it as a
surprise.

**A value it does not recognise.** A typo does not leave somebody without logs:
`PACT_LOG=verbose node server.mjs` logs at `info` and says so once, at startup,
rather than once per line, with
`PACT_LOG: "verbose" is not a level - off, info and debug are; logging at info.`
The Server logs dock then shows `Info` as the live level.

**The Server logs dock.** `Settings` then `Server logs...` opens a full-width,
non-modal dock at the bottom of the window on Plan and Report. It is titled
`Server logs` and shows the session's recent lines at the level the server is
running at: the same formatter, tree gutter, fixed columns, newest-at-bottom
groups and redaction rules as the terminal, never request or response headers
or API bodies. The viewport has `role="log"`, is keyboard focusable, scrolls
long lines horizontally rather than wrapping, and follows new lines while it is
at the bottom; scrolling up keeps the reader's place, and reopening the dock or
changing level starts at the bottom.

Every log field stays plain `--ink` text, with no muted metadata or extra
colours. Only a failed call row carries the alert treatment: a 4xx or 5xx status
on an `ado` call or an `api` close line, or a transport error code such as
`ECONNRESET` or another failed call with no successful answer, draws a full-row
`--signal` background with `--canvas` text (7.18:1 contrast). The background
spans the whole row and viewport width and stays under the line while scrolling
horizontally. Start headers, pending `...` lines, successful calls, requests
that made no ADO calls and Debug body lines stay plain in both `Info` and
`Debug`, and the status or error code remains in the line so colour is not the
only cue. The rendered line text, fixed columns, terminal output and plain-text
`Copy` are unchanged. Its header carries one inline subtitle and
level hint - at `Info`, `PACT's ADO endpoint calls. Kept in memory until the
server restarts. Info: PACT endpoint requests and any DevOps calls; query strings
omitted.` - with shorter Off and Debug hints, the Debug hint warning inline that
response bodies may contain personal data. There is no footer hint.

The controls are the three-way `Off`, `Info` and `Debug` segmented switch, the
ghost buttons `Copy`, `Clear` and `Close`, and the top grip. `Off` stops new
lines and `Info`/`Debug` select live logging; the terminal continues at the same
selected level and is neither replaced nor suppressed. `Copy` copies the dock's
current text and `Clear` empties the server's buffer without changing the level;
both are disabled when the dock has no text. Empty states distinguish `Off`
(logging is off and no new ADO endpoint requests are recorded) from no requests
yet at `Info`/`Debug`. The grip resizes the viewport by pointer drag or
keyboard arrow keys (`Home` and `End` reach the ends), with separator ARIA
values: it defaults to 13rem, ranges from 8rem to 30rem, and its height is
session-only, not persisted. `Close` hides only the dock; the selected level
keeps running, a modal panel's veil still covers the dock while the buffer keeps
recording, and reopening from Settings shows the accumulated lines.

**The buffer.** The server keeps a bounded in-memory tail of about 500 rendered
lines from startup, whether or not the dock has ever been opened, shared by all
tabs, surviving a page reload and reset by a server restart. `Clear` empties it.
The live level starts from `PACT_LOG` (`Info` when unset or invalid, preserving
the one-time fallback notice), changes through the dock's switch, and resets to
the startup level on restart. The tail, its live updates, the level and Clear are
served through same-origin `/api/logs` routes under the usual loopback and API
boundary rules, and the existing API routes are unchanged.

**Where the controls are.** `Settings` then `Server logs...` opens the dock;
its header holds the `Off`/`Info`/`Debug` switch, `Copy`, `Clear` and `Close`,
and the top grip resizes it. `PACT_LOG` remains the startup level for the
terminal the server was started from.

## Reset view

`Reset view` returns every saved setting to the default the app ships with, in
one press: zoom and each level's grid spacing, row height, the bands, the
Milestone rules, the availability lines, the assignment blocks, the Grid
dividers, the Minimap, the Marker's visibility, the ADO marks, the colour
palette, what a block's label names, the folded
rail, the two sort orders, and the report settings - the report's own zoom,
report, Measures, Display settings, Tag catalog Rows and Level and Tag matrix Level.

That means the availability lines return off, the Block label returns to
`Both`, the Stack value returns to `FTE-days`, and both sort orders return to Name ascending. It leaves the plan alone,
and it deliberately leaves the plan path, the Currency, the Filter, the Marker's date and Show
archived alone too - which is why it is called Reset view rather than Reset
config. A malformed stored value already falls back to that setting's default on
its own, so a broken config never needs this.

**Where the controls are.** `Settings` then `Reset view`.

## The report

The Report page is the second of the two top-level pages, `/report.html`, reached
from the `Report` link in the top bar and returned from by `Plan`. It draws the
same plan over the same period, from the same bar and the same rail - the rail
is headed `Reports` and lists the six reports in place of Projects, at the same
width, folding by the same chevron, and remembering the same folded state.

The report reads the plan through the Filter and the two sort orders, and
respects Show archived. It has no grid, so it makes none of the grid's writes:
nothing is dragged and nothing is created. Its own content writes one thing, the
tags a tag report leaves out, which is stored in the plan so that it travels with
the plan like the holidays.

The bar's grid controls stay in place but are disabled on a report: `Today`, the
row-height pair, the grid-spacing pair and Undo/Redo. The report draws no grid
and no Minimap. The Filter, the zoom and the Settings glyph stay live. Absences
are left out of every figure, and each report whose figures are net of absences
says so.

**Where the controls are.** The `Plan`/`Report` links in the top bar's primary
controls; the report page's own rail, headed `Reports`, for its reports; the
zoom group for its buckets.

## The reports

There are six reports, drawn one at a time, listed in the rail under the heading
`Reports`, by subject. Most figures
are [FTE-days](../GLOSSARY.md#fte-day) computed with the grid's own working-day
rule, so a project's total in the report is the same arithmetic behind the
number the rail shows for it - clipped to the buckets, where the rail counts the
whole assignment. The three merged reports also offer Cost, the same FTE-days
valued at each Person's [Daily rate](../GLOSSARY.md#daily-rate).

Every report's heading carries a subtitle of one or two rows defining what its
rows and columns mean - what `Total`, `Of plan` and, on `By person report`,
`Of offer` are in that report. The subtitle always reserves the height of two rows, so a
shorter line never moves the table or chart underneath when the Measure or
Display control is switched. `By project report` and `By tag report` subtitles
follow both their controls: with Display set to `Table` they describe the
table's rows, its `Total` and `Of plan`, and the active Measure, while with
Display set to `Area` they describe the chart cards, their bands and the ruler
under that Measure, never table rows or columns. `By person report` is
Table-only and its subtitle follows its Measure and its People-tag filter state,
naming the matching People and their totals instead of all People when the
choice narrows them. `Utilisation` has its own defined subtitle
for the unfiltered plan and for the people matching the selected tags, naming
the quiet roof band, the allocation line, the stats strip below and the ruler's
share and headroom reading, all within the same reserved two-row height so
filtering never moves the chart. When the `By project report` tag choice narrows the rows its
subtitles name the matching Projects and the matching stack target instead of
all delivery Projects and the plan total or plan utilisation, still within the
same reserved two-row height so filtering never moves the table or chart. The
`Tag catalog report` subtitle follows its own Rows and, in `By record`, its
active Level: `By tag` names what a row counts and what a dash means, while
`By record` names that Level's single table, the stored tags it lists and what
that Level's chosen tags filter. The `Tag matrix
report` has a distinct subtitle at each of its Levels, naming
the record count and tag count and what a dash means, and changes it with the
Filter without leaving the same reserved two-row height. The three merged reports
- `By project report`, `By person report` and
`By tag report` - put their Measure control, and their Display control where the
report has one, at the top-right of the report header: the group is top-aligned
with the title and right-aligned with the table or plot content below, the title
and subtitle stay left and never overlap it, and it wraps at narrow widths.
`By tag report` also puts its Level control (`Projects` / `People`) in that
group before Measure. The
`Tag catalog report` puts its Rows control (`By tag` / `By record`) in the same
top-right header group, and in `By record` it puts its Level control (`People` /
`Projects` / `Assignments`) beside Rows in that group; in `By tag` the Level
control is hidden rather than leaving an empty gap. The `Tag matrix report` puts
its Level control (`People` / `Projects` / `Assignments`) there too. The report
control groups are named Measure (`FTE-days` / `Allocation` / `Cost`), Display (`Table` /
`Area`), Level (`Projects` / `People` on `By tag report`, `People` / `Projects` /
`Assignments` on `Tag catalog report` and `Tag matrix report`) and Rows (`By
tag` / `By record`); the visible button labels stay exactly those words. The Keys and Tags chooser takes its own
full-width row below the header. The table column
heads for `Total` and `Of plan` carry native title tooltips saying the same:
under FTE-days `Total` is the total FTE-days over the period; under Allocation on
`By project report` and `By tag report` it is the share of the capacity the plan
offers over
the period (100% is full capacity and above 100% is over-allocation), while on
`By person report` a row's `Total` is the person's own-offer share and the Total
row's
is the matching People's; `Of plan` is the share of the plan's total FTE-days in
both measures, and `By person report`'s `Of offer` is the person's FTE-days
against the
FTE-days they offer over the period. Those definitions are not hover-only: every
report table head or cell that carries a `title` explanation - the bucket date
ranges, `Total`, `Of plan` and `Of offer` heads, the `No rate` and partial-rate
Cost cells, a by-tag row's weight breakdown and a Tag matrix foot entry's
carrier count - also carries `aria-describedby` pointing at an off-screen copy
of the same words outside the table, and takes a keyboard focus stop where it is
not a native control. Focusing one announces its definition, while the table's
own copy and visual layout stay unchanged. A plot's area legend item likewise
describes its band's explanation off-screen and on focus.

- `By project` - one merged report for the plan's project matrix, with
  the rail entry named `By project` and the report heading naming the
  active Measure: `FTE-days by project`, `Allocation by project` or `Cost by project (USD)` (the active plan Currency in parentheses under Cost). Its compact
  Measure control (`FTE-days` / `Allocation` / `Cost`) sits beside its Display control
  (`Table` / `Area`) in one group of report controls at the top-right of the
  report header, top-aligned with the title
  and right-aligned with the table or chart below, using the chip-row type scale
  and the Plan/Report segmented shape; on narrow widths the group wraps without
  overlapping the title or subtitle. The shared Keys and Tags chooser takes its
  own full-width row below the header. The chooser is the same one `By tag
  report`
  draws and writes the same stored Project-tag choice,
  so both reports show the same selection; selected tags are an allow-list over
  delivery Projects. With every offered Project tag selected, every delivery
  Project shows including any untagged one, and no filter is active; otherwise
  only Projects carrying at least one selected tag identity show, each matching
  Project whole and ignoring tag weights, in the existing row order. With no tag
  selected, or a selection matching no Project the Filter leaves, the report
  draws a clear empty-state line instead of a table or chart. Its Measure is its
  own report setting stored in the config beside its Display setting, independent
  from `By tag report`'s and defaulting to `FTE-days`; switching Measure keeps
  Display and switching Display keeps Measure. Both measures draw
  the same compact table columns and column edges - `Project`, one column per
  [time bucket](#the-reports-time-buckets), `Total` and `Of plan` - with no
  `Tags` column, so rows stay compact and switching measure moves no column
  edge. Under `FTE-days` the buckets and `Total` are each project's FTE-days and
  `Of plan` is its share of the plan's total FTE-days; under `Allocation` each
  bucket and `Total` cell is that project's share of the capacity the plan
  offers in the same bucket and over the period, with over-allocation marked
  above 100% and a bucket offering no capacity reading as a dash, never 0% or an
  infinity, while `Of plan` remains the share of the plan's total FTE-days.
  Filtered rows and the Total row cover the matching Projects: under `FTE-days`
  the Total row cells and total are the sum of the matching rows, and under
  `Allocation` each bucket and total is the matching Projects' share of the
  capacity the whole plan offers, so they add to the matching share rather than
  plan utilisation; each row's `Of plan` stays its share of the whole plan's
  total FTE-days and the Total row's `Of plan` is the matching total over the
  whole-plan total. Over-allocation marks and no-capacity dashes are kept. With
  every Project shown the Total row closes with the plan's total FTE-days or
  plan utilisation in `Total` and 100% in `Of plan`. Project rows keep their
  own palette-colour swatch, and the table uses the same shared column plan and
  container-query shrinking as `By tag report`, so a twelve-month table fits before it
  scrolls. With Display set to `Area` the report draws one stacked area chart card across
  the matching (or all delivery) Projects in table row order: under `FTE-days` each
  band is a project's absolute FTE-days per bucket and the stack reaches the
  matching projects' total, or the plan total when unfiltered; under
  `Allocation` each band is that project's share of the capacity the plan offers
  and the stack reaches the matching projects' share of offered capacity, or
  plan utilisation when unfiltered, with percentage ticks, values past 100%
  unclipped, and a no-capacity bucket reading `no capacity` rather than 0%.
  Bands wear the project palette colours, a swatch-and-name legend names the
  matching Projects, and the chart reuses the report's ruler, hover readout,
  keyboard handling and responsive sizing; the chart frame is 320 CSS pixels
  tall - taller than `By tag report`'s 196-pixel key charts - so one stack carrying
  many Projects stays readable, and the card, legend and ruler still fit a
  standard laptop viewport without the report scrolling vertically. The ruler
  and readout name only matching Projects and state the matching total. Stacked
  is the only Area layout - there are no per-project small multiples and no
  layout switch. A
  stored old `allocation-by-project` selection opens the By project report in
  `Allocation` Measure.
- `By person` - one merged, Table-only report for the plan's People, with
  the rail entry named `By person` and the report heading naming the
  active Measure: `FTE-days by person`, `Allocation by person` or `Cost by person (USD)` (the active plan Currency in parentheses under Cost). Its own compact
  Measure control (`FTE-days` / `Allocation` / `Cost`) sits at the top-right of the report header,
  top-aligned with the title and right-aligned with the table content below,
  using the chip-row type scale and Plan/Report segmented shape; the shared Keys
  and Tags chooser takes its own full-width row below the header. Its Measure is
  its own report setting stored in the config, independent of `By project
  report`'s and `By tag report`'s and defaulting to `FTE-days`; a stored old
  `allocation-by-person` selection opens the By person report in `Allocation`
  Measure. `By person report` is Table-only:
  it draws no Display control and no Area chart. All three measures draw the
  same compact
  columns - `Person`, one column per [time bucket](#the-reports-time-buckets),
  `Total`, `Of plan` and `Of offer` - with the Person's colour-slot swatch in
  the first column, so switching measure moves no column edge. Under `FTE-days`
  the buckets and `Total` are each person's FTE-days, `Of plan` is their share
  of the whole plan's total FTE-days, and `Of offer` is their FTE-days against
  the FTE-days they offer over the period. Under `Allocation` each person's
  bucket and `Total` cells are their own-offer share, with over-100%
  over-allocation marked and a bucket they offer nothing in read as a dash,
  never 0% or Infinity; `Of plan` stays their whole-plan FTE-day share, and
  `Of offer` repeats the own-offer share. Under `Cost` each cell is the Person's
  planned FTE-days valued at their Daily rate, printed as a grouped whole number
  without a Currency code (the heading states it), `Of plan` is their share of
  the plan's total rated Cost, and `Of offer` is their assigned Cost over
  offered capacity valued at their rate, an unrated Person reading `No rate` or
  a dash; partial work keeps the signal colour, a leading `*` before the figure
  and the tooltip.
  The `Total` head's hover wording names that measure's denominator. The report draws the shared Keys and Tags chooser
  told to offer People tags - the same team, function and skill tags the
  `Tag matrix report`'s People Level offers - and shares its stored choice with
  that same Level.
  Selected tags are an allow-list over whole People: with every offered People
  tag selected, every Person shows including untagged ones; otherwise a Person
  stays when carrying at least one selected tag identity, weights ignored, and
  each matching Person stays whole in view order. With no tag selected, or a
  selection matching no Person the Filter leaves, the report draws a clear
  empty-state line instead of a table. Filtered rows cover the matching People;
  the Total row's FTE-days and buckets sum the matching rows, its `Of plan` is
  those days over the whole plan's total, its `Of offer` and Allocation `Total`
  are the matching FTE-days over the matching People's own offered FTE-days, and
  its Allocation bucket cells are the matching FTE-days per bucket over the
  matching offered FTE-days per bucket (a no-offer bucket a dash). Individual
  Allocation rows keep their own-offer denominator and `Of offer` repeats each
  row's own-offer share.
- `By tag` - one merged report for the plan's tag split, with the rail
  entry named `By tag` and the report heading naming the active Measure:
  `FTE-days by tag`, `Allocation by tag` or `Cost by tag (USD)` (the active plan Currency in parentheses under Cost). Its compact Level control
  (`Projects` / `People`) sits before its Measure control
  (`FTE-days` / `Allocation` / `Cost`) and Display control (`Table` / `Area`)
  in one group of report controls at the
  top-right of the report header, top-aligned with the title and right-aligned
  with the table or plot content below, with Level, Measure and Display using
  the chip-row type scale and the Plan/Report segmented shape; on narrow widths
  the group wraps without overlapping the title or subtitle, and the shared Keys
  and Tags chooser takes its own full-width row below the header. Its Level is
  the `reportTagLevel` report setting (`projects` or `people`), stored in the
  config beside Measure and Display, defaulting to `projects`, with an unknown
  or malformed stored value falling back to `projects` and old stored views
  remaining on Projects; switching Level keeps Measure and Display. Its Measure
  is a report setting stored in the config beside the Display setting,
  defaulting to `FTE-days`; switching Measure keeps Display and switching
  Display keeps Measure. At its Projects level the rows are Project tags and
  the chooser offers Project tags from the shared Project-tag choice. At its
  People level the chooser offers only People tags (`team`, `function`, `skill`)
  and reads and writes its own People-tag choice, independent of the shared
  People-tag choice `By person report`, `Utilisation` and the `Tag matrix
  report`'s People level use, defaulting to every People tag selected; each
  Person's planned FTE-days from non-absence Assignments are split across each
  key's tags using trailing weights where present and evenly otherwise, untagged
  People follow the existing `Untagged` / `No key` rules, the key blocks are
  `function`, `skill` and `team`, and `No people tags in this report.`,
  the nothing-selected note and `No people match the selected tags.` are the
  clear states. Both levels and all three measures draw the same selected tag rows,
  in the same key order, as one block per key with a subtotal closing each, in
  bordered table cards or stacked area chart cards bearing the same key-only
  card head. All three measures have the same columns - `Tag`, the buckets,
  `Total` and `Of plan` - so switching measure moves no column edge. Under
  `FTE-days` the rows show each tag's FTE-days and the `Of plan` share; under
  `Allocation` each bucket and `Total` cell is that tag's share of the capacity
  the plan offers in the same bucket and over the period, with over-allocation
  marked above 100% and a bucket offering no capacity reading as a dash, never
  0% or an infinity; under `Cost` each cell is the tag's rated Cost, split by
  the existing tag weights and printed as a grouped whole number without a
  Currency code (the heading states the plan's Currency), with the
  `Unattributed` row carrying its share at the People level. Under `FTE-days` and `Allocation`
  `Of plan` is the row's share of the plan's total FTE-days, and under `Cost` it
  is the row's share of the plan's total rated Cost; each key's subtotal takes
  its `Of plan` share from its selected rows alone. The closing plan Total row
  shows 100% `Of plan` and, under Allocation, plan utilisation in `Total`, or
  the plan's rated Cost under Cost. At the People level the same rules hold: FTE-days cells and totals
  are the split FTE-days, `Of plan` is the share of the whole plan's total
  FTE-days, and Allocation divides every row, subtotal and the Total row by the
  whole-plan offered capacity in the same bucket and over the period, so key
  subtotals reconcile with plan utilisation. Switching the measure remounts the headers and cells with that
  measure's formatting and hover text, leaving every column in the same place.
  With Allocation Measure and `Area` Display the same selected bands stack their
  allocation shares per bucket, the y ticks are percentages over the report
  chart's friendly ceiling applied to the share maximum, values past 100% stay
  unclipped, and a no-capacity bucket draws zero-height shares whose readout
  says `no capacity` rather than 0%.
- `Utilisation` - the chart report: one measured-width area-card plot with a
  compact four-stat headline strip beneath it, over the People the shared
  People-tag choice matches. The capacity offered is the quiet roof band, what
  is allocated a clear line over a soft area beneath it, and anything allocated
  past the roof a signal hatch so over-allocation is visible without clipping
  its values. Its heading keeps `Utilisation`; it draws no Measure or Display
  control and never splits By person. Its People-tag chooser, chart, stats,
  empty states, ruler and laptop fit are described under
  [the chart and its ruler](#the-chart-and-its-ruler). The report was earlier
  named `Allocation against capacity`; that name and its report-suffixed form
  are still accepted where the report is chosen.
- `Tag catalog` - the first report that is not a time series, with a
  compact Rows control (`By tag` / `By record`) at the top-right of the report
  header, top-aligned with the title and right-aligned with the content edge,
  using the same report control group as the merged reports. `By tag` stays the
  default; the choice is the `reportCatalogMode` report setting (`tag` or
  `record`), stored in the config independently of every other report setting,
  and a missing, unknown or malformed value falls back to `By tag`. In `By
  record` a compact Level control (`People` / `Projects` / `Assignments`) sits
  beside Rows in that same header group; in `By tag` it is hidden, leaving no
  gap. `People` stays the default for that Level; the choice is the
  `reportCatalogLevel` report setting (`people`, `projects` or `assignments`),
  stored in the config independently of Rows, the Tag matrix's own Level and
  every other report setting, with a missing, unknown or malformed value falling
  back to `people` and old stored views opening on People. Switching Rows keeps
  the stored Level, and switching Level keeps Rows. Both switches fit a laptop
  report width without pushing the page sideways. With Rows
  set to `By tag` the report keeps its counts table unchanged: one row per tag in use at any of
  the three levels, with `People`, `Projects` and `Assignments` columns counting
  the live records carrying that exact tag at each level. A tag is read without
  its weight, so `api:EVE` counts every record carrying it at any weight and no
  row is split per percentage. A level a tag never appears at is a dash, not a
  zero. The three count columns are equal, and wide enough for the
  `Assignments` header itself. The tag column grows to the longest tag the report
  lists: it is never narrower than 7.5rem, which is what a table of short tags
  is, and never wider than 16rem, so one long tag widens the table only as far
  as it needs and no further. A tag past that cap is cut with an ellipsis, and
  every tag cell carries its whole tag as its title, so hovering reads a cut
  name out in full; the Total row's first cell states a count of tags rather
  than a tag and carries no title. The Filter narrows it as it narrows the
  `By tag report`: a tag no record in the filtered report carries draws no row,
  while the unfiltered report is where every tag in the plan appears. The rows are one
  flat list ordered by the whole tag text, case-insensitively, the way the
  chips read, with no key blocks: a tag carrying no key falls where its own
  letter puts it, and every first cell keeps the whole tag as it is stored, key
  included. `skill:Python` and `skill:python` are two rows: a case variant
  stays visible as the small wrong row it is. A Total row counts the tags
  listed, and under each level the records tagged, rather than presenting a sum
  across keys. With Rows set to `By record` the report draws only the active
  Level's table card - `People` (`Person | Tags`), `Projects` (`Project | Tags`)
  or `Assignments` (`Assignment | Person | Project | Tags`) - matching the `By
  tag report` table-card styling and shared column plan, with one row per
  record. People and Projects are ordered alphabetically by name,
  case-insensitively; Assignments keep the report's own order and carry their
  Person and Project beside their name, with an unnamed Assignment reading as a
  quiet `an unnamed Assignment`. The rows are the records the report leaves, so
  the Filter and Show archived apply and absence Projects and their Assignments
  are left out. A record carrying no tags stays a row with a quiet `none` cell.
  Each `Tags` cell lists the record's stored tags as chips, weights included
  (`api:Identity:60`, `skill:Frontend:60`), with the identity's colour slot and
  the full stored text as the chip tooltip. In `By record` the shared chooser
  offers only the active Level's keys and tags (People tags `team`, `function`
  and `skill`, Project tags, or Assignment tags) and reads and writes that
  Level's part of the shared tag choice, so a People choice is shared with the
  `Tag matrix report`'s People Level, `By person report` and `Utilisation`, a
  Project choice with the Project-tag reports, and an Assignment choice with
  the assignment-tag views, while toggling one Level leaves the other Levels'
  selections untouched. That choice is an allow-list over the active Level's
  whole records: with every offered tag selected every record shows, untagged
  ones included; otherwise a record stays when carrying at least one selected
  tag identity, weights ignored, and each matching row still lists all of its
  assigned tags rather than only the selected chips. With no tag selected, or no
  records matching after the Filter, the report draws a clear empty state naming
  the active Level instead of the card; a Level with no rows inside a matching
  report says so clearly in its own card. With Rows set to `By tag`
  the chooser keeps its existing meaning: it offers all three Levels' keys and
  tags, narrows the listed tag rows and never changes a listed tag's counts.
  Each Rows mode and each `By record` Level has its own defined subtitle within
  the reserved two-row height, and both Rows carry the absences note (`Absences
  are left out.`). The report has no period and draws no bucket columns.
- `Tag matrix` - the second report with no period, a matrix of who or what
  carries what at whichever Level is active. The rail entry is named
  `Tag matrix`; the heading names the active Level - `Tags by person`,
  `Tags by project` or `Tags by assignment` - and a compact Level control
  (`People` /
  `Projects` / `Assignments`) sits at the top-right of the report
  header in the same report control group as the other reports, top-aligned
  with the title and right-aligned with the table content below. `People` stays
  the default; the choice is the `reportMatrixLevel` report setting (`people`,
  `projects` or `assignments`), stored in the config independently of every
  other report setting, with a missing, unknown or malformed value falling back
  to `people`. A stored old `tags-by-person` report selection opens the matrix on
  its People Level. The shared Keys and Tags chooser takes its own full-width row
  below the header, offers only the active level's tags, and shares that
  level's stored choice with the other reports; its Keys row stays fixed
  while the Tags chips keep the shared three-row vertical scrollport in every
  level. At every level one row is one record and one column is one tag key
  that level's selected tags carry, alphabetical like the catalogue's key
  groups, plus one `No key` column last whenever a keyless tag is selected. A
  cell holds the record's values for the key, comma-separated, wrapping and
  growing the row when there are several, and a weight rides beside its value in
  brackets as `Architect (30%)` or `Billing (40%)`; a record carrying no
  selected tag under a key reads as a dash, which is the gap the report exists to
  show. An unticked tag disappears from cells, columns and counts, and a key
  whose every tag is unticked takes its column and its foot with it. Nothing is
  declared and nothing is checked: no key is required, no dimension exists, so a
  key somebody invents appears as a column by itself. At the **People** level one
  row is one Person, alphabetical by name with their tag colour-slot swatch, a
  Person carrying no tag at all included with a dash in every cell, and columns
  are the keys the selected People tags carry; its foot's first cell reads
  `<n> people`. Its foot entries also explain their count on hover: the people,
  the FTE their weights add up to at the report's own decimal, then how many
  gave no weight at all - `1 person, 0.6 FTE` or `3 people, 0.6 FTE, 1 without
  a weight`, since a weight is an absolute percentage of a full-time person; an
  entry whose carriers all gave no weight states `3 people, no weights`, while
  `none (n)` names no tag and carries no title. At the **Projects** level one row
  is one delivery Project, alphabetical by name with its project colour swatch
  and absence Projects excluded, and columns are the keys the selected Project
  tags carry; its foot's first cell reads `<n> projects`, and its entries state
  each tag's carrier count (the tag's value and count, with `none (n)` last) and
  explain their count on hover with the carrier count - `1 project` or
  `2 projects` - since a Project's weights are shares of the record rather than
  availability. At the **Assignments** level one row is one Assignment in view
  order with absence Assignments excluded, no colour swatch, `Assignment`,
  `Person` and `Project` context columns before the tag-key columns, and an
  unnamed Assignment reading as a quiet `an unnamed Assignment`; its foot's
  first cell reads `<n> assignments`, leaves the two context cells blank, and
  counts carriers the same way with `none (n)` last, its entries explaining
  their count on hover as `1 assignment` or `2 assignments` while `none (n)`
  carries no title. The
  Filter, Show archived and the absence exclusions apply as everywhere in the
  report; absence and Leave records are never rows. Under each key the foot
  lists only the tags the records shown carry, with the number carrying each,
  alphabetical, and the number carrying none of them last - so a squad foot
  reads `1 (8), 2 (5), none (2)`. A tag no record shown carries is absent from
  that key's foot rather than listed at zero, and `none (n)` is drawn only when
  a record shown carries nothing under the key, so a Filter narrows the foot
  along with the rows instead of leaving a wall of zeros. The heading counts the
  records shown and the tags they carry, which is the same number as the tag
  entries in the feet below it. The Filter narrows the rows and the counts under
  them, and nowhere else: the columns are what the plan's tags at that level
  carry, so a Filter that removes a record leaves every key's question standing
  even when no record shown answers it. If the active Level offers no tags at
  all in the report, the report draws a clear line - `No people tags in this
  report.`, `No project tags in this report.` or `No assignment tags in this
  report.` -
  instead of rows of dashes; if tags exist but none is selected, or selected
  tags produce no columns, it keeps the defined nothing-selected note. Like the
  catalogue's carrier counts, its numbers are counts of carriers, not figures
  net of absences, so it carries no absences line at any level.

The tag chooser in the tag reports shares two rows of chips, one for the keys
their tags carry and one for every tag they can list. The catalogue offers the
keys and tags of all three levels in `By tag`, and only the active Level's keys
and tags in `By record`; `By tag report` offers the active level's
tags - Project tags at Projects and People tags at People - with its People
level keeping its own People-tag choice apart from the shared one; `By project
report` offers Project tags only and shares that choice with `By tag report`'s
Projects level; `By person report` offers People tags
only and shares that part of the stored choice with the `Tag matrix report`'s
People Level and `Utilisation`; and the `Tag matrix report` offers only the
active Level's tags -
People, Projects or Assignments - sharing each Level's stored choice with the
other reports that offer that level.
In every report that
draws the chooser, the Tags chips sit in a bounded vertical scrollport showing
at most three chip rows including the row gaps, so a plan carrying many tags
scrolls the Tags area inside it while the Keys row stays fixed and visible; the
chooser height stays bounded, the content below it does not move when a chip is
toggled or a Filter narrows the rows, and the scrollport adds no horizontal
overflow. Everything is ticked
to begin with, so a report lists everything unless a tag is left out, and a tag
added later is listed without being ticked again. A key's chip ticks all of its
tags or clears all of them; leaving out every chip leaves that report with
nothing to list rather than falling back to every tag. The chips narrow which tags are
listed and never a listed tag's counts; in `By project report` the same choice
filters the rows to the matching Projects, as an allow-list, rather than drawing
tag blocks, and in `By person report` the People-tag choice filters the rows to
the matching People in the same allow-list way, untagged People included only
while every offered People tag is selected. With `Tag catalog report`'s Rows
set to `By record` the active Level's choice is the same allow-list over that
Level's whole records, with each matching row still listing all its assigned
tags, while with its Rows set to `By tag` the all-three-level choice keeps
narrowing the listed tag rows alone. With no
tag selected, or a selection matching no Person the Filter leaves, `By person
report` draws an empty state instead of a table; its filtered rows and totals cover the matching People, with the
Total row's Allocation and `Of offer` read over the matching People's own offer
while `Of plan` stays the whole plan's FTE-day share and individual Allocation
rows keep their own-offer denominator.

Each row opens with an `All` chip, scoped to the whole of what that row can
express, so a whole row is switched without scrolling past every chip first. The
Keys row's `All` turns every keyed tag on or off and leaves a tag carrying no key
exactly as it is, because a tag with no key is not a key; the Tags row's `All`
turns every tag the report offers on or off, keyless ones included. Each reads
pressed when nothing in its own row is off and unpressed when anything is.
Pressing a wholly on row turns it off; pressing a row with anything off - one
tag or every one of them - turns the whole row back on, so a press never leaves
a row half cleared. Like every chip beside them, an `All` writes only the levels
its own report offers.

A key on a record is a dimension of its own. On a Project each key divides all of
that Project's FTE-days across that key's own tags: by their weights where the
key is weighted, evenly where it is not. An unweighted project with `api:EVE` and
`skill:Java` therefore puts all of its days under api to EVE and all of them
under skill to Java rather than half under each, and a single tag under a key is
silently the whole of it. A Project's weighted key totals 100, so its weights
are the shares of that Project's days under that key. At `By tag report`'s People
level each key divides each Person's planned FTE-days from non-absence
Assignments across that Person's tags: a Person's weights are absolute points of
their Availability, so each tag of a weighted key takes `weight / Availability`
of that Person's days and the points below Availability become an `Unattributed`
share of the same key. A Person offering 60 with 30 planned FTE-days carrying
`skill:Architect:30` and `skill:Design:20` therefore reads Architect 15.0,
Design 10.0 and Unattributed 5.0, with the key's subtotal reconciling at 30.0.
An unweighted People key keeps the even split across its tags, a weighted key
whose weights total Availability has no Unattributed row, and a Person offering
nothing falls back to the even split rather than dividing by zero. A keyless tag
belongs to a `No key` dimension of its own.

The `By tag report` draws those dimensions as blocks: one block per key, in
alphabetical order by key and case-insensitively with `No key` last, a block's
tags in the report's size order and a subtotal line closing it. Because every key
counts the same days, the blocks do not add up; the table's Total row is the
plan's own figure, the plan's days under FTE-days or its utilisation under
Allocation. A row inside a keyed block prints its tag's value alone under the
heading that already names its key - `Terra` under `api` - while a row of the
`No key` block prints its whole keyless tag, and a project carrying no tag at
all takes part in no key's dimension, so it is one `Untagged` row drawn last in
the `No key` block, beside the keyless tags. At the People level a weighted key's
`Unattributed` row is drawn last in that key's block, in the neutral none colour,
and joins that block's subtotal; it is not a tag, so the chooser draws no chip
for it.

All three measures list the selected tags only. A block appears only when at least
one of its own tags is selected, and it carries only those selected rows, no
residual row for hidden tags and no hidden-tag days: its subtotal is the sum of
the shown rows on that measure's own denominator. A People key's `Unattributed`
row is the one residual: it is no tag and no chooser chip, so it rides last
while any selected tag of its key keeps the block visible, and when every tag of
the key is left out the block disappears with it. A key with every tag left out
draws no block at all, and the `No key` block appears only when a keyless tag is
selected - when it does, `Untagged` is shown beside the selected keyless tags,
and with no keyless tag selected the block disappears even though an untagged
project has days. The plan's own Total row stays below the key cards (the plan's
days under FTE-days, plan utilisation under Allocation, rated Cost under Cost).

A tag row's own name explains the weights behind its figure the same way: the
weights its records gave it, largest first, each with the number of records
that gave it, then the records whose key carries no weights and so split it
evenly - `80 on 1 project, even split on 4 projects`, or `80 on 3 projects,
50 on 1 project, even split on 2 projects`; at the People level the same
clauses say `person` and `people`. The numbers are whole, with no
percent sign; two records giving one weight are one clause; the count is the
records the pivot summed into that row, so it reconciles with its block. A row
every record split evenly has no weight to explain and keeps no title, and the
`Untagged` row is left alone. At the People level a key's `Unattributed` row
explains itself on hover whenever it carries records, stating the weight points
below Availability and how many People they came from, as in `Weight points below
Availability: 10 on 1 person`.

The choice is stored in the plan, under `tagSplit`, and it records the tags that
are **off**; everything else is listed. `By tag report` at Projects and `By
project report` read and write the
same Project-tag part of it (`off`), `By person report`, `Utilisation` and the
`Tag matrix report`'s People Level
read and write the same shared People-tag part (`off`), the `Tag matrix
report`'s Projects and
Assignments Levels read and write those levels' parts, sharing them with
`By project report`, `By tag report` and the `Tag catalog report` where those
reports offer the same Levels, and `By tag report`'s People Level reads and
writes its own separate People-tag off list (`byTagPeopleOff`), defaulting to
nothing off and staying independent of the shared People-tag part. The `Tag
catalog report` reads and writes only its active Level's part in `By record`,
and all three Levels' parts in `By tag` for its counts table. Each report writes
only the part its own Levels can offer, so a tick in the catalogue leaves the
other Levels and the `By tag report`, `By project report`, `By person report`
and `Tag matrix report` choices standing. A plan stored in the shape this replaced - a key plus
the tags added beside it - reads as the same rows it selected before, and is
never written back in that shape.

`By tag report` has two Display settings, chosen by its Display control (`Table`
/ `Area`) at the
top-right of the report header beside its Measure control, both top-aligned with
the title and right-aligned with the tag content below. The control follows the
shape of the `Plan` / `Report` switch at the chip row's own compact type, and
serves all three Measures; `Allocation` and `Cost` use the same cards as `FTE-days`. The
Display setting is a report setting stored in the
config beside the report's zoom, report and Measure, so returning to the Report
page resumes it; an unknown stored value falls back to `Table`, and Table stays
the default while the area plots are a proof of concept. Both Display settings
answer the chips above and the report's zoom below.

With Display set to `Table` the report draws one bordered table card per shown key block,
stacked vertically in the split's own block order. Each card's head names the
key alone, with no subtotal, and the card repeats the bucket column headings so
it stands alone, holding its selected tag rows (the keyless rows and `Untagged`
when the `No key` block has a selected keyless tag), plus at the People level a
weighted key's `Unattributed` row placed last when it has one, with no `Other`
residual row, and its subtotal row. Under `FTE-days` and `Allocation` the
subtotal's `Of plan` cell is its share of the plan's total FTE-days, computed
from the shown rows alone, so switching tags off shrinks the subtotal and its
percentage together; under `Allocation` the subtotal closes on its share of the
capacity the plan offers in `Total`; under `Cost` `Of plan` is its share of the
plan's total rated Cost. Every card shares one column plan: the name, bucket, `Total` and
`Of plan` columns are the same widths in every card and under either measure,
so their edges line up across the stack and switching measure moves no column
edge. Those columns and their cell padding also shrink with the report as it
narrows, each down to a floor that still holds every heading and figure
entire - only a long tag name may be cut with an ellipsis in the name column -
so a twelve-month plan at Month zoom fits a laptop report width before it has
to scroll; only when the report is too narrow for those floors does the whole
stack scroll together under its sticky name column rather than one card
scrolling out of step. The plan's own `Total` row stays
below the key cards as a quiet closing table card in the same column plan,
because the keys are dimensions that do not add up; the chooser stays above and
the absences note below.

With Display set to `Area` the same shown key blocks become one stacked area chart card per
key, in the same order and wearing the same card head naming the key alone,
laid out as a responsive two-column grid that drops to one column on narrow
screens. Under `FTE-days` each chart stacks the block's selected bands only,
absolute FTE-days per bucket bottom-up in the table's own row order. Under
`Allocation` the same bands stack their allocation shares per bucket, so the
chart shows share of offered capacity over time; the vertical scale is the
report chart's friendly ceiling applied to the share maximum and its y ticks
are percentages, with values above 100% unclipped, and a no-capacity bucket's
missing shares draw as zero-height geometry while the readout says `no
capacity`. Under `Cost` the same bands stack rated Cost in the table's own row
order, the y ticks show grouped whole numbers without the Currency code (the
heading states it), and the readout states `No rate` where nothing is rated,
marks a partial band or total with a leading `*` before its figure, and prints
grouped whole-number Cost figures. Bands take their configured tag colour slots
where there is one; tags without one take distinct palette slots
deterministically per key in band order, while `Untagged` and the People
level's `Unattributed` draw as neutral bands. A compact legend under each chart
names each band with its own swatch and label alone, printing no figure. Each
chart is drawn at its card's measured width in CSS pixels rather than scaled
from a fixed frame, so its tick and readout type keep the app's own size however
wide the screen is, and the ticks keep enough gap not to overlap. Hovering a
chart, or focusing it and using the arrow keys or `Home` and `End`, snaps a
ruler to the nearest bucket and states the bucket label and the key's total in
that bucket - FTE-days under FTE-days, the key's share with its percentage under
Allocation, or its grouped whole-number Cost under Cost - adding the band under the
pointer and that band's own figure or share while hovering a band; the readout goes away when the pointer leaves
or focus is lost. Its subtitle describes those chart cards rather than the
table at both levels - at Projects, stacked area charts per key with one band
per selected project tag, each band the project FTE-days carrying it (or under
`Allocation` its share of the capacity the plan offers); at People, stacked
area charts per people key with one band per selected people tag plus any
`Unattributed` band, each band the planned FTE-days of the people carrying it
(or under `Allocation` its share of the whole-plan offered capacity); the stack
reaches the plan total or plan
utilisation, the ruler or hover gives exact figures or shares, and under
`Allocation` above 100% is over-allocation. The table stays the default and the reference for
exact figures while the POC is evaluated.

**Where the controls are.** The report page's rail, headed `Reports`, lists the
six reports; the chips
in the tag reports and in `By project report`'s, `By person report`'s,
`Utilisation`'s and the `Tag matrix report`'s full-width chooser
rows are the choice; the Measure
controls (`FTE-days` / `Allocation` / `Cost`) at the top-right of the `By project
report`, `By person report` and `By tag report` headers choose that report's
Measure; the Display controls (`Table` / `Area`) beside Measure on `By project
report` and `By tag report` choose its table or area chart (`By person report`
is Table-only); the Level control (`Projects` / `People`) at the top-right of
the `By tag report` header chooses its pivot level; the Rows control (`By tag` /
`By record`) at the top-right of
the `Tag catalog report` header chooses its Rows, and the Level control (`People`
/ `Projects` / `Assignments`) beside it chooses its active record Level while
Rows is `By record` (hidden in `By tag`); the Level control (`People` /
`Projects` / `Assignments`) at the top-right of the `Tag matrix report` header
chooses its Level; and each report remembers its own report settings. In `By
project report`, `By person report`, `By tag report`, `Utilisation`, both `Tag
catalog report` Rows and the `Tag matrix report` the Keys
and Tags chooser sits below the header on its own full-width row, with its Tags
chips in the bounded three-row vertical scrollport. `Utilisation` offers People
tags and reads and writes the same stored People-tag
choice as `By person report` and the `Tag matrix report`'s People level.

## Cost

Cost is the third Measure on the three merged reports - `By project`, `By person`
and `By tag`, in Table and Area modes - never on `Utilisation`, `Tag catalog` or
`Tag matrix`, and never on the Plan grid. Their headings state the plan's
Currency once in parentheses: `Cost by project (USD)`, `Cost by person (USD)` and
`Cost by tag (USD)`, filled from the active Currency and updated when Currency
changes; FTE-days and Allocation headings stay unchanged. Cost is the report's
FTE-days valued at each Person's Daily rate: by project, each Assignment's
FTE-days times its Person's rate; by person, each Person's planned FTE-days
times their rate; by tag at the Projects level, each Project's rated Cost split
across its Project tags by the existing Project tag weights; and by tag at the
People level, each Person's rated Cost split by the absolute weighted split with
its `Unattributed` row carrying its share of the Cost.

Cost table cells, key-card cells, totals, subtotals, Of plan and Of offer cost
figures and area chart y ticks print grouped whole numbers without the ISO code
- `57’932`, `886’351` - because the heading states the Currency once. Of plan,
Of offer and totals are computed from exact unrounded costs and only displayed
rounded. The exact ISO form (`USD 12’345`, `CHF 2’500` or `EUR 840`) remains in
tooltips and in the API and command line. Of plan is the row's share of the
plan's total rated Cost, and filtered totals cover the matching rows while Of
plan keeps the whole-plan denominator. By person keeps Of offer as assigned Cost
over the offered capacity valued at that Person's rate, which equals FTE-days
over offer when the Person is rated; an unrated Person reads a dash or `No rate`.

An unrated Person contributes no Cost. Totals sum rated work only; a row with no
rated work reads `No rate`; and a row with some rated and some unrated work shows
its rated Cost in the signal colour with a quiet leading `*` before the figure
and a native tooltip explaining that some work has no Daily rate and only rated
Cost is shown. Area bands stack Cost in table order with grouped numeric ticks
under a `Cost` axis and the same no-rate and partial rules. Copied Cost plots carry the Currency in
their title (`Project cost by API tags (USD)`, `Cost by project (USD)`) with a
`Cost` y-axis and grouped numeric ticks; FTE-days and Allocation export wording
and formatting stay unchanged.

**Where the controls are.** Each merged report's Measure control, then its
Display control where it has one; Daily rates and the plan's Currency live on
the Person panel and under `Settings`.

## The report's time buckets

A [time bucket](../GLOSSARY.md#time-bucket) is one column of a report table and
one point on its chart. The four are the four zoom levels, taken literally: Day,
Week, Sprint and Month. The report keeps its own level, so moving the grid to Day
never turns the report into 365 columns.

The buckets tile the plan period exactly and are clipped at both ends. Day is one
bucket per calendar day. Week runs from the period's own start to the Sunday
that closes that week, then whole Monday-to-Sunday weeks, so only the first and
last buckets are short: a period starting on a Sunday gets a one-day first
bucket, and one starting midweek gets a first bucket of the days left before its
Sunday. Month is one bucket per calendar month. Sprint is one bucket per derived
sprint, clipped to the period and named by the sprint; with no cadence the
report falls back to months rather than an empty table. In `By project report`,
`By person report` and `By tag report` the same
buckets are the table's columns, and on `By project report` and `By tag report`
the x axis of
the area chart(s), so changing the zoom rebuckets both Display settings and all
Measures
together.

**Where the controls are.** The `Day`, `Week`, `Sprint` and `Month` buttons in
the top bar. On the report they set the report's level, not the grid's.

## The chart and its ruler

`Utilisation` is one chart report drawn in the `By project`
plot language: a bordered report card whose head names `Capacity vs allocation`,
an SVG drawn at the card's measured width in CSS pixels (so one viewBox unit is
one CSS pixel and the plot's type keeps the app's size), friendly whole-number
y ticks and grid, sparse bucket labels, a swatch-and-name legend naming
`Allocation` and `Capacity`, and the shared ruler, readout and live region. The
capacity offered is the quiet roof band under a solid edge; what is allocated is
a clear line over a soft ink area beneath it. Its vertical scale stops at the
smallest friendly step above the largest value of either series - whole
multiples such as 1, 1.25, 1.5, 2 and 2.5 times a power of ten - so a plan's
figures divide into readable ticks and an over-allocated value stays unclipped.
Where allocation exceeds the roof in a bucket, the over-capacity portion above
the roof is drawn in the signal treatment (a signal hatch over a soft signal
wash), so over-allocation is visible and values remain readable.

Below the chart sits a compact four-stat headline strip: `Allocated` in
FTE-days, `Offered capacity` in FTE-days, `Utilisation` as a whole percentage and
`Headroom` in FTE-days, offered minus allocated. The stats follow the report
Filter and the matching People; a period with no offered capacity shows a dash
for Utilisation rather than dividing by zero (never `Infinity` or `NaN`), and a
negative Headroom shows the over amount with the signal treatment the report's
over-allocation marks wear. The strip folds to two pairs on a narrow report, and
the strip, chooser and chart fit a standard laptop viewport at 1280x720 and
1366x768 without the report scrolling vertically.

The shared Keys and Tags chooser takes its own full-width row below the report
header, told to offer People tags (the team, function and skill keys People
carry), with its Tags chips in the bounded three-row scrollport while the Keys
row stays fixed. It reads and writes the same stored People-tag choice as `By
person report` and the `Tag matrix report`'s People level. The selection is an
allow-list over whole People: with every offered People tag selected every
Person shows, including untagged ones; otherwise a Person matches when carrying
at least one selected tag identity, with tag weights ignored, and a matching
Person stays whole. Both offered capacity and allocated FTE-days are recomputed
from the matching People - capacity per bucket from their offered FTE-days and
allocation from their assigned FTE-days - and the report Filter, Show archived
and the absence exclusions apply as in every report. A view offering no People
tags draws `No people tags in this report.`; tags offered but none selected
draws `Nothing is selected yet - tick the tags the people should match.`; a
selection matching no Person the Filter leaves draws `No people match the
selected tags.` Instead of stats and chart, each of those states draws its clear
line, and the report keeps `Absences are left out.` when figures are shown.

The [ruler](../GLOSSARY.md#ruler) is how the chart answers a question. It snaps
to the nearest bucket's centre and states that bucket's own figures in a readout
fixed in the plot's bottom-left corner - the bucket's label, allocated over
capacity in FTE-days, the utilisation share, and the free capacity or
over-allocation named in FTE-days (`51.6 FTE-days free` or `12.0 FTE-days over`)
- so a reading never depends on estimating from the picture. A bucket that
offers no capacity says `no capacity` rather than dividing by zero, a percentage
or a free/over amount.

The ruler follows the pointer while it is inside the plot and disappears when the
pointer leaves. The chart is also focusable: focus opens the first bucket's
reading, the arrow keys walk one bucket at a time, and `Home` and `End` jump to
the ends. When the Milestones switch is on, each visible Milestone is a vertical
rule at its own date, in its own colour, under the data ink and under the
readout's paper so the figure stays legible over it.

The `Area` Display charts of `By tag report` and `By project report` use the
same focusable ruler and readout language, one chart per key (or one stacked
project chart), under either measure. The ruler snaps to each chart's nearest
bucket and states that bucket's label and the key's total there - stacked
FTE-days under FTE-days, or the key's share of offered capacity as a percentage
under Allocation, where a bucket with no capacity says `no capacity` instead of
0%. While the pointer is over a band it also states that band's label and its own
FTE-days or percentage share. The keyboard walks the buckets and states the
key's total, and the readout is put away when the pointer leaves or the chart
loses focus.

Each plot card - `By project` in `Area` Display, every `By tag` `Area` key
card and `Utilisation` - carries a quiet `Copy plot` control at the top-right of
its card head. It is overlaid at the head's top-right without changing the
head's height or moving the key, and stays hidden until the header area is
hovered or keyboard focus enters it, with no layout shift, and remains a
focusable native button named and tooltipped `Copy plot: <card name>`, so each
plot's control has its own accessible name and no two read alike. Clicking it copies the
plot as a 3x PNG on a fixed light paper, independent of the active palette
scheme or theme: the image carries a title, a y-axis label, an x-axis label and
the period subtitle derived from the current report state and plan period, the
plot as currently drawn with its bands or capacity/allocation notation and
legend in the active palette's colours, and the Milestone rules and labels while
the Milestones switch is on, while the ruler, readout, hover tooltip, focus
ring, buttons and app chrome stay out. A `By tag` card's title names its level,
measure and key - `Project allocation by API tags`, `Project FTE-days by API
tags`, `Project cost by API tags (USD)` under Cost, `People ...` at the People level, `api` written `API`, other keys as
stored and a no-key block falling back to `by tag`; `By project` uses its report
heading (`Allocation by project`, `FTE-days by project` or `Cost by project (USD)`);
`Utilisation` uses `Utilisation` with `FTE-days` as its vertical label. Under Cost the
y ticks are grouped whole numbers without the Currency code, which the title states. The
y-axis label is `Allocation`, `FTE-days` or `Cost`, the x-axis label is the
report zoom bucket (`Month`,
`Week`, `Day` or `Sprint`), and the PNG file is named from the title, such as
`pact-project-allocation-by-api-tags.png`. A successful copy confirms with the
toast `Copied plot to clipboard`; when the browser offers no image clipboard or
refuses the write, the app explains that and downloads the PNG instead
(`Clipboard images are not available here - downloaded <file> instead.` or
`Could not copy to the clipboard - downloaded <file> instead.`). Copying a plot
changes no selection, opens no panel, and writes no plan or saved setting.

**Where the controls are.** The chart itself: point at it, or focus it and use the
arrow keys, `Home` and `End`. Each plot card's `Copy plot` icon at the top-right
of its head copies that plot: `By project` in `Area` Display, each `By tag`
`Area` key card and `Utilisation`. The Milestones switch that rules its
milestones is `Settings` then `Milestones`. The `Utilisation` report's People
tags are the chips in its full-width Keys and Tags chooser below its header.

## Keyboard shortcuts

PACT's keyboard shortcuts are fixed key bindings rather than configurable remapping: there are no custom keybindings or hotkeys to set up.
Each table below names the context a key acts in and the exact modifier the handler checks;
`Ctrl` is the Control key, and `Cmd` is the Command key (Meta) where a shortcut accepts either. Keys that a field, list, menu or picker handles are taken before the panel or the board sees them.

**Board-wide shortcuts and clipboard**

| Context | Keys | Action | Notes |
| --- | --- | --- | --- |
| Focused Assignment block, Person row header or Projects rail row, an Assignment selection, or else the pointer over one of them | `Ctrl+C` or `Cmd+C` | Copies that Project, Person or Assignment into PACT's own session clipboard. A focused record comes first, then an Assignment selection, then the record under the pointer; with a selection and focus on a block or no focused record, copies the selected group with relative day and Person-row offsets instead of the single block. | Accepts Ctrl or Meta (Cmd); Alt and Shift are rejected. Stands down while a text field or editable content has focus. An archived Assignment is not copied, and the system clipboard is never read or written. Panels and drags are not checked; a report has no board surface, so the key does nothing there. |
| Focused Person row header, Projects rail row or Assignment block for a held record, otherwise the surface under the pointer | `Ctrl+V` or `Cmd+V` | Pastes the held record and uses up the copy: Project over the rail, Person in the People column, Assignment onto the focused block's row and start day or the pointer's row and day, or a held group anchored there with relative dates and rows kept and the new blocks selected. | Accepts Ctrl or Meta (Cmd); Alt and Shift are rejected. Stands down while a text field or editable content has focus. A held kind pastes only on its own surface; the pointer is only the fallback when no record has focus. Panels and drags are not checked; a report has no board surface, so the key does nothing there. |
| Focused Assignment block, Person row header or Projects rail row, an Assignment selection, or else the pointer over one of them | `Delete` | Deletes the record with no dialog: that Assignment, Person or Project. A focused record comes first, then an Assignment selection, then the pointer; with a selection and focus on a block or no focused record, deletes every selected Assignment (archived ones included) in one write and clears the selection; the toast names the count. A Person or Project takes their Assignments in one write, and the toast names the cascade. | `Backspace` is not handled. Stands down while a text field or editable content has focus. Archived records delete too. Panels, drags and modifiers are not checked, and a report has no board surface, so nothing happens there. |
| Plan page with no text field focused, no panel or Settings menu open and no drag in flight | `Ctrl+Z` | Undo through the same history path as the Undo button. | Ctrl only: Meta (Cmd), Alt and Shift are rejected. Also stands down in a report, when there is nothing to undo (the Undo button is disabled), and for an event a nearer control has already cancelled. Clears any Assignment selection. |
| Same context as `Ctrl+Z` | `Ctrl+Y` | Redo through the same history path as the Redo button. | Ctrl only: Meta (Cmd), Alt and Shift are rejected. Same stand-downs as `Ctrl+Z`, including an empty redo history. Clears any Assignment selection. |
| Anywhere on the plan with a held copy | `Escape` | Clears PACT's held Project, Person or Assignment copy and removes its row tint or paste ghost. With an Assignment selection, clears the selection first. | Document-level, not limited to a focused field. Stands down while a panel or the Settings menu is open, while a drag is in flight, and when a nearer control has already cancelled the key. |
| Anywhere on the plan with an Assignment selection | `Escape` | Clears the Assignment selection and hides the selection pill. | Document-level, not limited to a focused field. Stands down while a panel or the Settings menu is open, while a drag is in flight, and when a nearer control has already cancelled the key. |
| Any open panel, including a record editor, the settings drawer and Help | `Escape` | Closes the panel and returns focus by stable identity to the control that opened it: the redrawn record's block, row header or rail row after a save, and the Settings button for a panel opened from the Settings menu. | The page behind an open panel is inert and hidden from assistive technology. An open nested list, picker, menu or inline field takes the first Escape; a second Escape closes the panel. |
| Assignment body drag or an empty-row range draw | `Escape` | Cancels the drag: a moved block is put back, and a drawn range band is removed. | Only the Assignment body drag and the range draw bind Escape; edge drags and a rail-to-row drag do not. |
| Assignment group drag | `Escape` | Cancels the group move without a write, putting every selected block back in place. | The selection stays; the blocks are not written until the pointer is released. |

**Focused controls on the board**

| Context | Keys | Action | Notes |
| --- | --- | --- | --- |
| Focused Assignment block | `Enter` or `Space` | Opens that Assignment's panel, same as clicking the block. | Blocks are focusable buttons (`tabindex="0"`, `role="button"`); an archived Assignment's panel opens too. |
| Focused Assignment block | `Shift+Space` or `Shift+Enter` | Toggles that block in or out of the Assignment selection. | Enter or Space alone still opens the panel; an archived block toggles too. |
| Focused Marker | `ArrowLeft`, `ArrowRight` | Moves the Marker one day earlier or later, staying inside the Plan period. | Updates the row-header figures. If People are sorted by `Free at the Marker` or `Load at the Marker`, each keyboard move re-sorts the rows. Modifiers are not checked, and a hidden Marker has no focusable line. |
| Focused Marker | `Home`, `End` | Moves the Marker to the first or last day of the Plan period. | Same row re-sort as the arrows. |
| Focused Availability or Share value | `ArrowUp`, `ArrowRight` | Raises the value by one plan Step. | The value is a focusable `spinbutton`; modifiers are not checked. In a panel the change stays part of the panel's value until Save. |
| Focused Availability or Share value | `ArrowDown`, `ArrowLeft` | Lowers the value by one plan Step. | The stepper stops at its floor of one Step, and a button is disabled at each end of its range. |
| Focused Availability or Share value | `Home`, `End` | Sets the value to its floor (one Step) or to 100%. | Modifiers are not checked. |

**Filter**

| Context | Keys | Action | Notes |
| --- | --- | --- | --- |
| Filter field with suggestions | `ArrowDown`, `ArrowUp` | Moves the highlight through the suggestion rows. | Typing highlights the first row; movement stops at the first and last row. |
| Filter field with a highlighted suggestion | `Enter` | Applies the highlighted suggestion. | Choosing a prefix keeps the caret in the field and offers that field's own values. |
| Filter field | `Escape` | Closes the suggestion list; else closes the Look in scope popover; else clears the Filter. | Checked in that order. |
| Filter field with suggestions open | `Tab` | Closes the suggestion list. | Focus moves on natively. |
| Look in scope button or one of its switches | `Escape` | Closes the Look in popover and returns focus to the Look in button. | The popover also closes when focus leaves it or its button. The button states `aria-expanded`, `aria-controls="filter-scopes"` names the popover, and the popover is a `Look in` group. |

**Tag field and tag chips**

| Context | Keys | Action | Notes |
| --- | --- | --- | --- |
| Tag field in a Person, Project, Assignment or Milestone panel, suggestion list closed | `ArrowDown` or `ArrowUp` | Opens the suggestion list and highlights its first row. | Typing also narrows the list and highlights its first row. |
| Tag field with list open | `ArrowDown`, `ArrowUp` | Moves the highlight down or up. | Stops at the first and last row. |
| Tag field with list open | `Space` | Ticks or unticks the highlighted row. | With the list closed, Space is typed into the tag text. |
| Tag field with list open or text typed | `Enter` | Adds every ticked row if there are ticks, else the highlighted row, else the typed text as a new tag; closes the list. | Text differing from a row only by case or surrounding space chooses that row. An empty field with nothing ticked or highlighted just closes. |
| Tag field | `,` (comma) | Commits the typed text as a new tag and closes the list. | A blank value just closes the list. |
| Tag field with list open | `Escape` | Closes the list, clears the typed text and adds nothing. | Stops the event so the panel stays open; a second Escape closes the panel. |
| Tag field with list open | `Tab` | Closes the list. | Focus moves on natively; leaving the field commits typed text as a new tag. |
| Tag field with the input empty | `Backspace` | Removes the last tag chip. | Defined only for tag fields; an Azure DevOps mapping list ignores it. |
| Focused tag chip text | `Enter` or `Space` | Opens the in-place rename input for that tag. | Native button activation of the chip's text. |
| Tag chip rename input | `Enter` | Commits the rename. | Empty text leaves the tag unchanged. |
| Tag chip rename input | `Escape` | Cancels the rename and returns focus to the chip or the tag input. | Blur or clicking away also cancels. |

**Azure DevOps mapping lists**

| Context | Keys | Action | Notes |
| --- | --- | --- | --- |
| Mapping list button in Azure DevOps settings, list closed | `ArrowDown`, `ArrowUp`, `Space` or `Enter` | Opens the tick list. | The list opens with the current choice ticked. Nothing can be typed into it, so comma and Backspace are not used. |
| Mapping list with list open | `ArrowDown`, `ArrowUp` | Moves the highlight down or up. | Stops at the first and last row. |
| Mapping list with list open | `Space` | Ticks or unticks the highlighted row. | |
| Mapping list with list open | `Enter` | Commits the ticked rows as the whole choice and closes the list. | Choosing no ticks commits an empty choice; the commit row reads `Use no types` or `Use N types`. |
| Mapping list with list open | `Escape` | Closes the list without changing the choice. | Stops the event so the panel stays open; a second Escape closes the panel. |
| Mapping list with list open | `Tab` | Closes the list. | Focus moves on natively. |

**Menus and pickers**

| Context | Keys | Action | Notes |
| --- | --- | --- | --- |
| Sort button in the Projects rail or People column header | `ArrowDown` | Opens the sort menu and focuses its first enabled item. | The menu items are buttons, so Enter or Space activates the focused item natively. |
| Sort menu | `ArrowDown`, `ArrowUp` | Moves through the enabled sort items, wrapping at the ends. | |
| Sort menu | `Home`, `End` | Moves to the first or last enabled item. | |
| Sort menu | `Escape` | Closes the menu and returns focus to the sort button. | |
| Azure DevOps row actions button in the operations panel | `ArrowDown` | Opens that row's actions menu and focuses its first item. | The menu items are buttons, so Enter or Space activates the focused item natively. |
| Azure DevOps row actions menu | `ArrowDown`, `ArrowUp` | Moves through the menu items, wrapping at the ends. | |
| Azure DevOps row actions menu | `Home`, `End` | Moves to the first or last item. | |
| Azure DevOps row actions menu | `Escape` | Closes the menu and returns focus to its trigger. | |
| Settings button | `ArrowDown` | Opens the Settings popover and focuses its first enabled row. | A press on the glyph does the same. The popover is a non-modal dialog named `Settings`. |
| Settings popover | `ArrowDown`, `ArrowUp` | Moves through the top-level rows, wrapping at the ends and skipping disabled rows. | Rows are native buttons, so Enter or Space activates the focused row. |
| Settings popover | `Home`, `End` | Moves to the first or last enabled top-level row. | |
| Settings popover: `Colour palette`, `Block label`, `Stack value` or `Currency` choice | `ArrowDown`, `ArrowRight`, `ArrowUp`, `ArrowLeft`, `Home`, `End` | Moves and chooses among the radio choices. | The group has one tab stop, on the checked radio. |
| Settings popover | `Tab` or `Shift+Tab` | Moves through the open popover's controls in native order; leaving it closes the popover. | |
| Settings popover | `Escape` | Closes the popover and returns focus to the Settings button. | |
| Related projects button in the Milestone panel | `ArrowDown` | Opens the Related projects picker and focuses its search field. | Enter, Space or a click also toggles the button natively. |
| Related projects search field | `Enter` | Moves focus to the first visible Project checkbox instead of submitting the Milestone form. | If no Project matches, focus stays in the search field. |
| Related projects search field or visible checkbox | `ArrowDown`, `ArrowUp` | Moves focus through the search field and the visible checkboxes. | Hidden checkboxes are skipped; movement stops at the ends. Space ticks or clears a focused checkbox natively. |
| Related projects picker | `Escape` | Closes the picker and returns focus to the button, leaving the choice unchanged. | Stops the event so the Milestone panel stays open. |
| Related projects picker | `Tab` or focus leaving the picker | Closes the picker when focus moves outside it. | |

**Panels and fields**

| Context | Keys | Action | Notes |
| --- | --- | --- | --- |
| Any open panel, including its nested menus and popovers | `Tab` or `Shift+Tab` | Moves through the panel's own focusable controls and wraps at its first and last stop. | Focus never escapes to the inert page behind the panel; the dialog carries `aria-modal="true"` and the background is `aria-hidden` and inert. |
| Plan page with no text field, panel, Settings popover or drag active | `N` | Opens the New assignment panel for a new Assignment. | The panel's Person and Project are selects, Start and End are date fields, and Create validates the dates against the Plan period. |
| New assignment panel or Assignment panel | `Tab`, arrow keys and typing | Moves through and edits the Person and Project selects, Start and End dates, and Name, Share, tags and note. | The Share value is a `spinbutton` stepped by the arrow keys, `Home` and `End`; the date fields accept a typed `YYYY-MM-DD` date or the native picker. In an Assignment panel Save writes every edited field. |
| Any panel form (Person, Project, Assignment, New assignment, Milestone, Sprints, Plan file, Azure DevOps settings or Import) | `Enter` in a single-line field | Submits the form's primary action, such as Save, Create, Open, Save mapping or Import. | Fields that handle Enter themselves keep it: the tag field, the ADO link field and the pickers. In a textarea, Enter inserts a newline. |
| Settings menu: Plan period Start or End date field | `Enter` | Applies the start and end dates, same as Apply. | |
| Settings menu: Percentage step number field | `Enter` | Applies the percentage step, same as Apply. | |
| ADO link field in a live Assignment panel | `Enter` | Submits the typed work item id or URL, same as the `Link` button. | |
| ADO link field in a live Assignment panel | `Escape` | Closes the link field without linking and returns focus to `Link...`. | Stops the event so the Assignment panel stays open. |
| Help search field with results showing | `Enter` | Opens the first result. | Results are buttons; Enter or Space opens a focused result. |
| Help search field with results showing | `ArrowDown` | Moves focus to the first result. | |

**Report charts**

| Context | Keys | Action | Notes |
| --- | --- | --- | --- |
| Focused `Copy plot` button in a plot card head | `Enter` or `Space` | Copies that plot's PNG to the clipboard, or downloads it when image clipboard writing is unavailable or refused. | The button is a native button named and tooltipped `Copy plot: <card name>`, unique to that plot. Its icon is hidden until the card head is hovered or keyboard focus enters it, and it stays in the tab order while hidden. |
| Focused report tag chip in a tag chooser | `Enter` or `Space` | Toggles that tag, key or `All` chip on or off. | The chip is a native button with `aria-pressed`; the save redraws the chooser and focus returns to the matching chip by stable identity. |
| Focused `Utilisation` chart, or a focused `By project` or `By tag` Area chart | `ArrowLeft`, `ArrowRight` | Moves the ruler one bucket earlier or later, staying on the chart's buckets. | The chart is a focusable group (`tabindex="0"`); focusing it shows the first bucket's readout, and the readout is hidden when focus leaves. On `Utilisation` the readout states the bucket's allocated and capacity FTE-days, share and free or over FTE-days, and a no-capacity bucket says `no capacity`. If no bucket has been read yet, the first arrow still starts at the first bucket. Modifiers are not checked. |
| Same focused report charts | `Home`, `End` | Moves the ruler to the first or last bucket. | |
