# PACT

People Allocation & Capacity Tracker: a local plan of who works on what, for how long, and how much of their time it takes.

## Language

**Person**:
Someone whose time the plan schedules, identified by a name and carrying an optional Location, an optional email, an Availability, any number of Person tags, and an optional note. The individual; the Timeline's row-header column that holds them is headed People.
_Avoid_: resource, user, employee, staff member

**Availability**:
The most a Person can be scheduled for - their own 100%, expressed as a share of a full working week. The full working week is the nominal week an FTE describes, not the particular calendar week a date falls in, so a week holding a holiday or an absence holds fewer working days rather than a smaller share. Allocations are absolute, so Availability is the ceiling they are compared against rather than the scale they are measured on.
_Avoid_: capacity, part-time factor, utilisation limit

**Availability line**:
The dashed rule each row draws at the height its Person's Availability reaches, with the over-allocation band above it. It is drawn by default, and drawn or hidden from the Options menu; hiding it hides a mark of the measurement, never the measurement, so the row height, the over-allocation band and every figure stay exactly as they were. The code and the earlier writing call it the ceiling, and the interface now calls it Availability lines.
_Avoid_: ceiling, availability marker, capacity line, limit line

**Location**:
The one free-text place a Person is at, for grouping and filtering people later. It is optional and single-valued: a new one can be typed, or one already in use on another Person chosen, matched case-insensitively with the first spelling winning. It is deliberately not a fixed country list, and it is also the key a Person's holidays are configured under, so the dates configured for a Location are the ones shaded on that Location's rows.
_Avoid_: office, site, city, country, timezone, or region

**Person tag**:
A short free-text label on a Person, for grouping and filtering people later. A new one can be typed, or one already in use on another Person chosen; people's tags, projects' tags and assignments' tags are separate lists.
_Avoid_: skill, role, attribute, capability, or an unqualified "tag"

**Assignment tag**:
A short free-text label on an Assignment, for grouping and filtering work later. A new one can be typed, or one already used on that Project's other Assignments chosen; assignments' tags, people's tags and projects' tags are separate lists.
_Avoid_: label, keyword, category, or an unqualified "tag"

**Project tag**:
A short free-text label on a Project, for grouping and filtering projects later. A new one can be typed, or one already in use on another Project chosen; projects' tags, people's tags and assignments' tags are separate lists.
_Avoid_: label, keyword, category, or an unqualified "tag"

**Typed tag**:
A free-text tag with a kind written before a colon and a value after it, as in `api: Stellar`. It is a convention rather than a schema: nothing is validated, an untyped tag like `DevOps` is untouched by it, and a kind with no value after it - `api:` - is not a typed tag. A trailing `:<whole number>` on one is a [Tag weight](#tag-weight) rather than part of its value. Its kind is what colour by key colours.
_Avoid_: namespaced tag, prefixed tag, key-value tag

**Tag key**:
The kind a typed tag carries before its colon - `api` in `api: Stellar` - and the unit colour by key chooses, one key per level: Projects, People and Assignments. The values under a chosen key take palette slots, and in the report's by-tag view a key's chip ticks or clears all of its tags at once.
_Avoid_: tag type, prefix, namespace, category

**Tag weight**:
A whole number written after a typed tag's value, as in `api:EVE:30`, stating what share of the record's days the tag accounts for. It is not part of the tag: `api:EVE:30` groups under `api:EVE`, so the chips, the catalogue, the colour slots and the Filter all read the tag alone - a field holding the tag shows it as stored, and a Filter or `--tag` term carrying a weight narrows to the records carrying that tag at that weight while the tag alone reaches every weight of it. A key on a record is either wholly weighted or wholly unweighted, and a half-weighted key is refused when the plan is saved. A Project's weighted key totals exactly 100, because its weights are the shares of its own FTE-days under that key, each key being a dimension of the whole record; a Person's totals at most their Availability and never zero, because a Person's percentages are absolute like their Availability. A Person's weight is stored and displayed and weights no figure. Only a typed tag carries one, and only a whole number is a weight.
_Avoid_: percentage tag, weighted tag, allocation figure, tag percentage

**Calendar day**:
A single day as the plan counts it, however it is worked: one column of the Timeline at Day zoom, and the unit a Plan period, a sprint's length and an Assignment's date range are stated in. It is the raw span, weekends, holidays and absences included, where a Working day is the day the plan counts as worked.
_Avoid_: day, weekday, business day

**Weekend**:
Saturday and Sunday, the two days of the week the plan treats as not worked for everyone, wherever they are. The weekend band shades them across the grid as a view setting; the shading follows the rule rather than making it.
_Avoid_: rest day, non-working day, holiday

**Holiday**:
A date configured against a Location and marked as a full day or a half day off, so the People at that Location do not work it. The list travels with the plan rather than coming from a library, so it is the owner's own and reaches any place a Location names, and a half day takes half of that day rather than all of it.
_Avoid_: public holiday, bank holiday, vacation, leave, absence

**Absence**:
A Project marked as an absence, so every Assignment under it takes time away from the Person rather than adding work to them: its days are not working days, and the time comes off the Capacity the Person offers on the days it covers instead of counting towards what they are allocated. Because it is a Project, it is tracked like any other work - a date range, a share, tags - so holiday, sick leave and rotation can be its Project tags rather than a Project each.
_Avoid_: holiday, leave, time off, vacation, non-working day

**Working day**:
A calendar day that is not a weekend, a holiday or an absence - a day the plan counts as worked. It is the unit the figures that measure time are counted in, so an Assignment spanning a holiday week is smaller than the same span in an ordinary one.
_Avoid_: business day, workday, weekday

**Capacity**:
The total time a Person offers, which their Availability expresses as a share of a full working week - so an 80% Availability is 0.8 FTE of Capacity. A holiday or an absence takes its time out of the Capacity the Person offers on the days it covers, so an absence lowers what is available instead of counting towards what is allocated.
_Avoid_: bandwidth, headcount, utilisation

**FTE**:
A full working week of one Person; Availability and Capacity are spoken of in it when a share alone would be ambiguous.
_Avoid_: full-time equivalent, heads

**FTE-day**:
One working day of one Person at a full Allocation, the unit a Project's or an Assignment's size is summed in; the FTE is the same unit one week long. A 60% Assignment over five working days is 3 FTE-days.
_Avoid_: person-day, man-day, day

**Allocation**:
The share of a full working week that one Assignment takes, set in the plan's Step. It is absolute: 60% is 0.6 FTE whether the Person is 100% or 80% available, which is what makes FTE-days add up across People and Projects.
_Avoid_: booking, commitment, effort, load, relative share

**Over-allocation**:
The state of a Person on a day whose Allocations add up to more than their Capacity; it is allowed, and the day is flagged. On the Timeline the flagged part is hatched from the actual daily total against Availability, never from the empty space a record's constant base reserves.
_Avoid_: overload, conflict, double-booking

**Project**:
A body of work that Assignments place onto People; it carries a name, a colour, any number of Project tags and an optional note, an optional [Link](#link) to the Azure DevOps work item it was imported from, and exists independently of any Person. Dragging a linked Project from the Projects rail onto the grid creates an Assignment already linked to that Project's own linked work item, with the Project's name copied into the new Assignment's name; dragging an unlinked Project creates an unlinked Assignment with an empty name.
_Avoid_: engagement, job, client, ticket

**Assignment**:
One Project placed on one Person for a continuous date range at an Allocation - the rectangle drawn on the Timeline. A change of share or a gap means a second Assignment. On a Person's row each non-absence Assignment is one whole rectangle across its full range with one constant bottom edge, placed longest span first - ties earlier start, then later end, then id - so it never splits when the lower work changes; record packing wins over Project alignment, so records of one Project may sit at different levels, and touching live records of one Project on the same base join seamlessly. It carries any number of Assignment tags, an optional note, an optional [Link](#link) to an Azure DevOps work item, and an optional name: free text that says which work the block is, so a Person allocated to the same Project twice can tell the two apart. An Assignment may link to its own Project's linked project-level work item alongside the Project's own link - several Assignments on that Project may share it - and a project-level item is refused on an Assignment whose Project does not already link it. The name is never a second Project - it carries no colour, no tags and no capacity, and the Project still decides the fill.
_Avoid_: booking, block, slot, shift, work, title

**Stack**:
The list of Projects available to drag onto the Timeline; it holds no dates of its own. The interface labels this rail Projects, and a report mounts the same rail - same width, same fold, same remembered collapsed state - listing the report's views instead.
_Avoid_: backlog, pool

**Timeline**:
The horizontal axis of the plan - a date range drawn at a chosen Zoom, with one row per Person.
_Avoid_: gantt, grid, chart, schedule

**Anchored panel**:
A record editor that opens beside the control that opened it - an Assignment, Project, Person or New assignment panel - rather than in the settings drawer. It keeps an 8px gap beside its trigger, flips to the other side when there is no room, and keeps its content height capped to the viewport.
_Avoid_: popover, popup, dialog

**Settings drawer**:
The inset right-hand sheet below the top bar that holds the plan's settings and the help: Sprints, Holidays, Tags, the Milestones list and its Add/Edit form, Azure DevOps settings, Plan file and Help. It keeps a 12px inset below the bar and from the right edge, with the same 12px reserved above the bottom edge as its cap; each panel keeps its own width, its height follows its content up to that cap, and a long panel scrolls internally. Every panel, the [ADO operations](#ado-operations) panel included, is a raised surface over a 30% veil that dims the page behind; the layer stays modal - a press outside or `Esc` closes it and the grid is blocked while it is open. The ADO operations panel is not a drawer: it opens centred over the grid below the bar.
_Avoid_: side panel, modal, dialog, popup

**Plan period**:
The plan's extent: an explicit start date and end date the owner sets, both inclusive, which the Timeline draws and every Assignment must fall inside.
It is the extent itself, not a view setting, and the app never derives or grows it.
_Avoid_: range, timeframe, window, horizon

**Plan file**:
The one JSON file that holds the active plan, by default `data/default.pact.json`, chosen from the `Plan file...` entry under the Options glyph. A path is stored absolute and resolved, with `~` expanded; the choice is remembered in the config beside the app, and `PACT_DATA` wins when it is set. An existing file opens as asked, a missing, read-only or deleted one is refused plainly, and a new plan is created truly empty under the `.pact.json` suffix.
The app writes only this file, and refuses a write when the file changed underneath it since it was last read.
_Avoid_: database, data store, document, save, dataset

**Config**:
The app's own settings file, `data/config.json`, kept beside the app rather than beside any plan file - it lives in the app's own `data/`, wherever the plan it names happens to be - and gitignored like the rest of `data/`. It holds the active plan file's path - one active plan, never a list of recent ones - and the [View settings](#view-setting). It never holds a credential. Its absence means the default; if it exists but cannot be read, the default is used and the app says so rather than failing silently.
_Avoid_: preferences, settings, options, registry

**Connection**:
A configured Azure DevOps organisation and project: a [Mapping](#mapping) in the plan, plus authentication through Azure CLI using the signed-in user's Microsoft Entra access token. The mapping travels with the plan and may be shared. Azure CLI must be installed with `az` on `PATH` in the terminal that starts PACT, and the user must have run `az login` there before the first ADO press - signing in after PACT starts is enough, since PACT need not be restarted (an account with no subscriptions can use `az login --allow-no-subscriptions`). PACT invokes `az account get-access-token --resource 499b84ac-1321-427f-aa17-267ca6975798 --output json` without a shell, uses the current `az` account with no profile or tenant flags, so that account's active tenant must be the organisation's tenant (see [Azure CLI sign-in troubleshooting](docs/features.md#azure-cli-sign-in-troubleshooting)), sends the token as `Authorization: Bearer <token>`, and caches it in server memory only - never on disk, in the config, in the plan or in the browser - refreshing five minutes before expiry with one in-flight request. It is set up in one place and used in another: the settings - the organisation's URL and the mapping's two lists, with a read-only note that PACT uses Azure CLI authentication and to run `az login` in the terminal that starts PACT then press `Test connection` - are reached from `Options` then `Azure DevOps...`, and using it is the [ADO operations](#ado-operations), opened from the `ADO` button in the top bar. It reaches Azure DevOps only in answer to a press - `Test connection`, `Save mapping`, an import, linking an existing Assignment, a sync, a write back or picking the ADO stack rank sort - which is the whole of the egress: there is no timer, no poll and no background check. Opening the settings panel neither calls Azure DevOps nor runs `az`. Azure CLI failures say when `az` is not on `PATH`, when the sign-in is missing or expired, and how to trust a TLS-inspecting proxy's root CA through `REQUESTS_CA_BUNDLE` for Azure CLI and `NODE_EXTRA_CA_CERTS` for Node, without dumping raw output. With Azure DevOps unreachable, the plan keeps working exactly as it does without a connection.
_Avoid_: integration, sync, account, login, credential

**ADO operations**:
The surface where a [Connection](#connection) is used rather than set up: importing one work item by its id or its link - including importing another [Assignment](#assignment) on a work item live records already carry, and choosing the Person from a dropdown when ADO's owner matches no live Person, is unassigned or is a group - linking a live unlinked Assignment from its own panel's `ADO` row, [syncing](#sync) the plan with every item already linked, writing one linked Assignment back, and [unlinking](#unlink) a record from the item it was imported from. It opens from the `ADO` button in the top bar, which is always there and withheld until an operation could work - a [Mapping](#mapping) in the plan; Azure CLI sign-in is acquired on demand and a press surfaces any missing CLI or sign-in failure rather than withholding the door. An operation answers with what it did or refused, so its line is its own, while the read-only authentication note and the last connection's ranks stay with the settings. The operations panel opens centred over the grid below the top bar rather than in the settings drawer. Its linked-items section is a disclosure that starts collapsed, summarising `Linked items (N)` with a quiet Assignment count and terse `conflict`, `gone` and `archived` badges. Opened, it is a flat linked-items list: one expandable Project root row showing the Project's linked work item, its name, its `N work items · M Assignments` count (M all linked Assignment records under the Project, archived included; N distinct work items linked by those Assignment records, including the Project's own work item when Assignments link it, and 0 when none) and its actions menu; expanding it shows one flat Assignment row per linked Assignment record, in the plan's order, with no work-item rows and no nested Assignment rows. The Project's own record stays the single root row and an Assignment linked to the Project's own project-level work item appears as a flat Assignment row beneath it, never absorbed into the root; findings and conflict boxes are drawn once per work item. Every Assignment row repeats its linked work item link, then the Assignment name (or the quiet `an unnamed Assignment`), a quiet `n/m` column right after the name over the Assignment records on that work item only (`1/1` for a single Assignment, `1/3`, `2/3`, `3/3` for several, archived records counted; the Project record makes no ordinal), its Person, inline flags only when present and its own actions menu. Project rows use three columns (tree, work item and Project name, counts, actions) and Assignment rows use four (tree, work item and Assignment name, `n/m`, Person, actions); flags sit inline only when present, and one actions button on each row opens a menu whose scopes and titles name whether the action covers that row alone or the row and all its children - syncing or unlinking the Project alone or with all its children - while any Assignment row offers only `Sync work item #N` and `Unlink this Assignment`.
_Avoid_: ADO panel, sync panel, import panel, integration

**Unlink**:
Taking a [Link](#link) off a record and keeping every other field exactly as it was - the dates, the share, the tags, the note and both ends, or a Project's name, colour, tags, notes and Assignments. The plan speaks of a work item being *linked*, so the action that ends a link is *unlink*: one word for the state and one for the action that ends it, and no second vocabulary for the same idea. It is the press in the footer of an [Assignment](#assignment)'s panel or a [Project](#project)'s, in line with `Copy`, `Archive`, `Delete` and `Save` and left of the two that destroy something because it destroys nothing, and it exists wherever a link does: any link can be taken off, not only a broken one. In the operations list a Project row's menu offers `Unlink this Project` or `Unlink this Project and all its children`, a Project with no linked work item offers `Unlink all its children (N work items)`, and an Assignment row offers `Unlink this Assignment` only; every group unlink is one batch plan write and one Undo step, leaving siblings outside its named scope linked. What goes is the record's link and, when no other link references that work item any more, the shared [Baseline](#baseline) too, in one plan write, so one Undo brings both back. When a Project and one or more of its Assignments share a work item, unlinking the Project removes only its link and leaves the Assignment links (and the shared baseline while any record still references it), and unlinking an Assignment leaves the Project link. It raises no confirmation - the change is reversible and destroys no plan data - and it makes no call to Azure DevOps and acquires no token, which is what lets it work when the item is gone, when Azure CLI is unavailable, or when the link was made against the wrong item. Afterwards the row reads `not linked`, a live Assignment's row offers `Link...` again, and the press is gone with it. A linked item that answers 404 is offered the same press from a [Sync](#sync)'s preview.
_Avoid_: detach, disconnect, remove link, delink

**Re-parent**:
A work item somebody moved to another parent in Azure DevOps. It is offered, never applied: a [Sync](#sync) whose linked work item's parent chain now resolves, through the [Mapping](#mapping), to a different [Project](#project) the plan has draws one row per work item - `moved from X to Y`, both Projects named - and the active linked Assignments move only when the run is applied. Applying it moves every active linked Assignment not already on that Project in the same plan write as every arriving title, so the run is still one Undo step, and each record's dates, share, tags and note go with it unchanged. The chain resolves to the nearest project level the plan actually has a Project for, walked fresh at every sync rather than recorded at import time, so a level the plan has since caught up with is found by itself. A chain the plan has no Project anywhere above is reported and moved nowhere: naming the missing level is the honest outcome, and a sync never creates a Project as a side effect. A chain that reaches no project level says nothing at all, because the plan already says where the work is, and a Project's own link is never re-parented, because PACT's Projects do not nest; a group holding a Project link therefore offers no move, since its Assignments must stay on the Project that links the item.
_Avoid_: move, reparent, transfer, follow

**Sync**:
One run that compares every work item the plan links to, one work item at a time and against its shared [Baseline](#baseline), and then applies what the comparison agreed. **Only the title is compared and written**: start and end dates, the iteration path, the owner and the share are never compared, conflicted or written. A Project's title is its name and an Assignment's is its name, so for a work item linked by a Project and/or active linked Assignments PACT's title is the common non-empty trimmed name when every active linked record agrees, and otherwise PACT has no title opinion at all. A field only one side moved takes that side silently, a field both sides moved is a [Sync conflict](#sync-conflict) asked once per work item and field with both values and no default, and a field neither moved is not mentioned. An arriving ADO title sets the name of every active linked record on the item - the Project and every Assignment linked to it - and updates the baseline title. PACT's own title goes to ADO as one conditional JSON Patch per work item, with the shared baseline revision as its single `test` op and the title as its only field; a 412 refuses that whole work item and leaves all its records and baseline untouched. Archived records are excluded from the active set: they contribute no title, are not renamed and do not move. Nothing ADO carries that PACT does not - state, tags, story points - is compared, and a closed item is not a line at all. Two things it meets on a linked work item are not fields at all: a work item somebody [re-parented](#re-parent) is offered one move applying to all its active linked Assignments, and one that answered 404 is flagged as one gone row with the press that [unlinks](#unlink) each record - its records and its baseline left exactly as they were. A legacy plan whose live links on one work item span two Projects, or put an Assignment on another Project from one whose Project links the item, still loads but its sync refuses that work item, naming both sides and leaving the baseline untouched. The run is a preview and then a commit: the preview writes nothing, and the commit is one plan write, so it is one Undo step back. It writes titles only - no comment, no dates, no iteration, and nothing a team reports on. Counts are per work-item field. A run is either the whole plan's - `Sync all` in the operations panel, previewed and then committed with `Apply` - or one work item's own press, which applies the same comparison restricted to that item. When the whole plan last applied something is the plan's `adoSync.at`; a run restricted to one item records no instant, because that one is a claim about every link.
_Avoid_: integration, two-way, push, pull, refresh

**Sync conflict**:
The work item's title that both sides moved since the baseline, and so the one thing a [Sync](#sync) does not decide. It is asked once per work item and field - keyed by work item id and field - shown with PACT's value and Azure DevOps' value, and answered by taking one of them; there is no default, so an unanswered conflict is simply not applied while everything else is. Taking PACT's value writes it to the work item through the conditional patch; taking ADO's sets the name of every active linked record on the item (the Project and its linked Assignments) and updates the baseline title.
_Avoid_: merge, clash, override, winner

**Write back**:
One linked [Assignment](#assignment) published to its work item, and the whole of what PACT writes to Azure DevOps: a comment naming the Person, their [Allocation](#allocation), the dates and the [FTE-days](#fte-day), and the iteration path of the sprint the Assignment starts in. Nothing a team reports on is written, nothing is read back, and no date PACT assumed is ever published - a write happens only once a person has set the dates. The comment is one per work item and PACT's own: its first line is **Allocation, from PACT** in bold, a comment that begins with that wording is edited in place, and PACT never posts a second one. The iteration is resolved by containing the start date, both ends inclusive and read in UTC, and never by name; a day no sprint covers, or two of them, is refused rather than guessed or written to the project's root.
_Avoid_: sync, push, export, publish, upload

**Mapping**:
The `ado` block in the plan: the Azure DevOps organisation's address, the project's name, and two lists of work-item type names - the types whose items become Projects (`projectLevels`) and the types whose items become Assignments (`assignmentLevels`). A tag level is no longer part of it: the lists say directly what a tag slot only ever approximated. It holds type names and an address and never a secret, and a credential-shaped key inside it is refused so a shared plan cannot carry one. Both lists must be non-empty and every name in them is checked against the instance's own backlog ranks when the mapping is saved, by one rule: every assignment type ranks below every project type, so a list of Initiatives and Epics over a list of Features and User Stories is one mapping. A refused pair names both offending types and both ranks; an empty list is refused with what that list produces. A plan written before the lists carries singular `projectLevel`/`assignmentLevel` keys, which are read as the one-item lists they mean, and a `tagLevel`, which is accepted and left out the next time the plan is written - so no plan needs migrating. A plan without a mapping behaves exactly as it did before there was a connection.
_Avoid_: schema, field map, binding, metadata

**ADO mark**:
The small link glyph a linked record wears in front of its name in the plan view: leading an Assignment block's label, inside the block and on the paper label above a block too small for its own, and leading a linked Project's name in the Projects rail between the colour chip and the name. It is drawn only while the [View setting](#view-setting) `ADO marks` is on, which it is by default, so a plan with no links looks exactly as it did and a record without a [Link](#link) draws nothing. The glyph is decorative and takes the ink of the label or row it sits in; hovering a marked block names the work item, as in `User Story 1234`, and the rail row's title names it the same way. Its room is part of the label's own measure, so a marked block that only just fitted its title without it draws a shorter label rather than overflowing, and a block too small for any label draws neither glyph nor text.
_Avoid_: badge, ADO icon, link indicator, marker

**Link**:
The thin membership that ties a record to the Azure DevOps work item it came from: the work item's id, the type it was read as, and whether the Assignment's dates are PACT's own guess. It carries no revision, no copied agreed values and no owner: the revision and agreed title sit once per work item in the shared [Baseline](#baseline), and the owner is the Assignment's Person. It has two homes, the same shape in each: an Assignment's link is the work an item became on a Person's row, and a Project's link is the item an import at the project level became. It sits in the plan beside the Assignment or the Project, because the plan is what travels, and it is optional everywhere - an Assignment typed onto the grid has none, a Project added by hand has none, and a plan without links behaves exactly as it did before there was an import. A link is established by an import, by the `Import another Assignment` offer on a work item live records already carry (the same Person may hold two linked Assignments on one item), by the `Link...` control on a live unlinked Assignment's `ADO` row - which may link a project-level work item only when it is the one the Assignment's own Project already links, while another project-level item or one on an unlinked Project is refused - by dragging a linked Project from the rail onto the grid, which creates the Assignment already linked to that Project's work item with the Project's name copied, or by copying a linked Assignment; linking an existing Assignment keeps its own name, dates, share, tags, note and Person and marks its dates as decided rather than assumed. An Assignment copy carries the same thin link (an exact copy keeps its dates-assumed marker; a clipboard paste at new dates marks them decided) and reuses the existing shared baseline; a Project or Person copy carries no link. Several records may point at one work item: live linked Assignments on one item must share one Project, and when a live Project links that item every live Assignment on it must belong to that Project. A work item may therefore be linked by its Project and by one or more Assignments on that same Project alongside the Project's own link; an Assignment from another Project sharing it is refused. A credential never appears in it, and a credential-shaped key inside it is refused when the plan is read or written. A linked record is ordinary in every other way: same panels, same figures, same rules, with the link shown as a link. [Unlink](#unlink) takes it off and leaves every other field as it was, removing the shared baseline when it was the last reference.
_Avoid_: reference, attachment, foreign key, pointer, sync record

**Baseline**:
The values both sides last agreed, kept once per work item in the plan's `adoBaselines`, keyed by the work item's id and shared by every [Link](#link) to it, so a later [Sync](#sync) can tell what changed rather than comparing records that run on independent clocks. It holds the work item's revision, its optional type name, and the agreed title - the one field sync compares and writes; dates and the iteration path are not synced and are not stored in it. ADO's revision is what a conditional write is checked against. An import or a link writes it from the item's current revision and title when the work item has none yet; a second import, link or copied link attaches to the existing baseline unchanged, because the baseline is the last agreement rather than a fresh snapshot and a copy never creates or overwrites one. A [Sync](#sync) rewrites the agreed title at the revision the item is at once the run's last write has landed; and a [Write back](#write-back) records the revision the item is at once its comment has landed, a comment being a revision of its own. A legacy link keeps its own baseline for migration, where the highest revision wins and no merge is invented; a plan with no links has no `adoBaselines` at all, and an [Unlink](#unlink) that removes the last reference removes the entry in the same commit.
_Avoid_: snapshot, sync state, checkpoint, watermark

**View setting**:
One of the display choices kept in the Config - which sits beside the app and holds the plan path - and restored on each load: the Zoom and its Grid spacing, the Row height, the weekend band, the holiday band, the Milestone rules, the availability lines, whether the assignment blocks are drawn, the Grid dividers, the Minimap, whether the Marker is drawn, the [ADO marks](#ado-mark), the Colour palette, what a [Block label](#block-label) names, whether the Stack is collapsed, the report's own zoom level, which of its views is showing, each merged view's own measure and display mode (By project's and By tag's kept apart), the two sort orders, and the ADO stack ranks the Projects sort keeps beside its key. The Filter is deliberately not a view setting, being a query, so it does not persist; nor does the Marker's date, being a cursor into the timeline - only whether the Marker is drawn does. `Reset view`, under the Options glyph, returns every view setting to its default in one press, leaving the plan, the plan path, the Filter and the Marker's date alone. A malformed stored value falls back to that setting's default on its own.
_Avoid_: preference, option, display state

**Step**:
The plan's granularity for Availability and Allocation: one whole number of per cent from 1 to 100, stored in the plan beside its period and defaulting to 10 when absent. One step is also the floor, and the ceiling stays 100, so a 10% step floors at 10% and a 1% step at 1%. The interface snaps its steppers, panels and vertical drag by it; the server never enforces it, so changing the step leaves every stored value exactly as it was.
_Avoid_: increments, resolution, granularity

**Milestone**:
A single dated point in the plan that something is delivered or due by: it carries a name, a colour, its own tags and an optional note, and optionally the Projects it relates to. It belongs to the plan rather than to a view, and its one date is not a span, so nothing is measured between two of them; it never compares itself to the work around it and never warns, being an annotation the Filter understands rather than an alarm. It is drawn as a vertical rule through the rows when milestones are switched on: one related to Projects appears only while at least one of them is in view, and one related to none is plan-wide.
_Avoid_: deadline, checkpoint, gate, release, flag, marker

**Milestone tag**:
A short free-text label on a Milestone, for grouping and for filtering Milestones, as in `milestone tag: api`. A new one can be typed, or one already in use on another Milestone chosen; milestones' tags, people's tags, projects' tags and assignments' tags are separate lists, so a bare `tag:` searches the rows' three and never the Milestones'.
_Avoid_: label, keyword, category, or an unqualified "tag"

**Marker**:
The draggable vertical line on the Timeline. It starts on today, and the date it sits on is the date the per-Person totals are read at. It is the reading cursor, not a Milestone: a Milestone is a dated point in the plan, while the Marker only sets the date the plan is read at. It is drawn by default and can be hidden from the Options menu, which takes the line and its date chip away - so there is nothing to drag - while leaving the reading where it was: a hidden Marker still sets the date the totals are read at.
_Avoid_: today line, now line, cursor, playhead, reference line, milestone

**Minimap**:
An overview strip of the Timeline, off by default and turned on under the Options glyph, fixed at the board's bottom-right. Its height is how much of the shown rows' available capacity is used on each day rather than an absolute assigned share, and a day past full is over-allocation, drawn at the top of that scale in the signal colour. It follows the Filter and Show archived as the grid does and shows an empty map when the Filter leaves nothing, and it highlights the stretch of the period the grid currently shows, which can be dragged - or the strip clicked - to scroll the Timeline. It is a view setting, kept in the Config and restored on load like Zoom and Row height, and is independent of the collapsible Stack.
_Avoid_: overview, thumbnail, mini-chart, density chart

**Block label**:
What the label drawn inside a block names: its Project's name, its Assignment's own name, both, or nothing at all - `Project · 40%`, `PDF export · 40%`, `PDF export · Atlas Platform Rebuild · 40%`, or no labels drawn. The choice is one row in the Options menu that states the setting in force and expands to the four, the active one checked, stored as a [View setting](#view-setting) and restored by `Reset view` to `Project name`. It chooses words and nothing else: the Project still decides the colour, the tags and every figure, and the Share follows the name whatever is chosen. A nameless Assignment falls back to its Project's name under the settings that ask for a name, so a block is never left saying only a percentage. Under `No labels` neither the inside label nor the paper label above a block is drawn, while the block's fills, hatching, geometry, stacking and archived badge are unchanged and its hover tooltip still names the work in the full `Both` form with its work item and note.
_Avoid_: title, caption, block text, assignment label, block name

**Zoom**:
The drawn width of one day. It changes what you see and never what is stored: dates are always exact days. There are four levels - Day, Week, Sprint and Month - each opening on its own Grid spacing; Sprint opens at half Week's width, so by default a two-week sprint spans what one week does at Week zoom, while its secondary band names the sprint chain instead of days or weeks.
_Avoid_: granularity, resolution, scale

**Grid spacing**:
The drawn width of one day for the active Zoom, in whole pixels, set by the horizontal-arrow pair between the row-height stepper and Undo/Redo. Each of the four zooms remembers its own value, so re-entering a zoom returns to the width last set for it rather than resetting. The Zoom buttons open the defaults - Day 44, Week 16, Sprint 8, Month 5 - and the pair then moves the active zoom's width in 2px steps between 2 and 48, disabled at each end. A block too narrow for its label draws nothing, exactly as before, and its label above names it in the words the Block label setting chose, when that setting draws labels at all.
_Avoid_: day width, column width, density, gap

**Sprint**:
A planning increment with a name and a date range, drawn as one cell of the Sprint zoom's secondary band. Sprints form a contiguous chain with no gaps, each starting the day after the previous ends, and the last one may run past the plan period's end rather than being cut in half.
_Avoid_: iteration, cycle, phase, milestone

**Sprint cadence**:
The rule the sprint chain is derived from: the first sprint's start date, the default length in days, and a name rule of a prefix and a first number, whose spelling sets the numbering's padding width. The plan also holds per-sprint adjustments keyed by ordinal - a length or a name, either of which re-flows every later sprint, or leaves the rule naming the rest. The chain itself is never stored: it is recomputed from the cadence, the adjustments and the plan period, and days before the cadence's start carry no sprint.
_Avoid_: sprint schedule, iteration plan, cadence settings

**Archive**:
To take a Person or a Project out of the Stack and the Timeline while keeping every Assignment it ever had; an archived item can be restored.
_Avoid_: delete, remove, hide, deactivate

**Delete**:
To permanently destroy a Person, a Project or an Assignment; deleting a Person or a Project destroys the Assignments that referenced it too, archived ones included. It is a different act from archiving, which keeps everything and can be restored, and neither is a precondition for the other. An Assignment can also be deleted with the Delete key while the pointer is over its block. There is no trash, and a deletion is recoverable only through the session's Undo history, for as long as the running server holds it.
_Avoid_: remove, purge, destroy, hide

**Undo**:
To step the plan back one change at a time, and Redo to step forward again, from two controls in the top bar. Every change is one step - a move, a reassign or a resize, a panel save, a create, an archive, a delete, a restore, a Plan period change or a Step change - because each is one write, and a delete it reverses brings the record and its Assignments back. Its history is the last 100 changes, held in the running server's memory: it survives a page reload and is lost when the server restarts. Nothing about it is written to disk.
_Avoid_: revert, roll back, history, snapshot

**Filter**:
The one piece of text that hides everything on the grid that does not match it, as a case-insensitive substring. A plain term is read through the Look in scope, across the People, Projects and Assignments it is set to look in; a single `field: value` term names the field it searches and ignores that scope, as in `person tag:architect`, `project tag:platform`, `people: tim`, `assignment name: wiring` or `project notes: delayed`, with a bare `tag:` spanning the rows' three tag kinds, `name:` spanning every row name - an Assignment's own included - and `project tag:` narrowing to Projects. A match carries what belongs to it - a matching Project brings all of its Assignments, a matching Person all of their work, and a matching Assignment its Person's row and its Project. The Filter also reaches Milestones, by name, tag and note (`milestone: api`, `milestone tag: delivery`, `milestone note: signed`): a term naming a milestone field narrows the Milestones alone and leaves the rows whole, because a Milestone is an annotation over the rows rather than one of them, and it still obeys the visibility rule that decides which Milestones are drawn. Milestone tags are their own fourth vocabulary, so a bare `tag:` never reaches them. It is session-only and respects Show archived.
_Avoid_: search, find, search bar, query

**Tag split**:
The tag views' own shared choice of what they list, read as two rows of chips in the view's head: one per tag key, whose tick lists or clears all of that key's tags; a second row of every tag the view offers, keyless ones included, one chip each; and an `All` chip at the end of each row, covering the whole of what that row can express - the keys' tags alone for the Keys row, so a tag carrying no key is left exactly as it is, and every offered tag for the Tags row. A key is only a shortcut for listing its tags, never a mode the table is in: a listed tag is a row, in the view's own size order, and a tag left unlisted draws no row and no residual. A key on a project is a dimension of its own: each key divides all of the project's FTE-days across that key's own tags - by [Tag weight](#tag-weight) where the key is weighted and evenly where it is not - and a keyless tag belongs to a No key dimension of its own. The by-tag view draws a block per key with a subtotal closing each; a key with no selected tag draws no block, a project carrying no tag at all is one `Untagged` row in the No key block beside any selected keyless tag, and the No key block disappears when no keyless tag is selected. Everything is listed to begin with, and what the plan stores is the tags that are **off**, so a tag added tomorrow is listed without being ticked again. The choice is stored in the plan beside the holidays and the tag colours, so it travels with the plan; each view reads and writes only the part of it its own levels offer, so the Tags Catalog's wider keys leave the by-tag view's choice standing. `By project` draws the same Keys and Tags rows and reads and writes the same Project-tag choice as an allow-list over the delivery Projects: with every offered Project tag selected it shows every delivery Project including any untagged one, otherwise only Projects carrying at least one selected tag identity, each matching Project whole and ignoring tag weights. With no tag selected, or a selection matching no Project the Filter leaves, it draws an empty state instead of its table or chart. Filtered rows and totals cover the matching Projects in row order while each row's Of plan and the Allocation denominator stay the whole plan's, and its Area chart stacks the same matching Projects with the stack reaching the matching total or matching share of offered capacity.
_Avoid_: grouping, pivot key, split setting, tag filter

**Tags Catalog**:
The first of the two report views with no period: one row per tag in use at any of the three levels, with three counts beside it - the live records carrying that exact tag as a People tag, a Project tag and an Assignment tag. A level the tag never appears at is a dash rather than a zero, the rows are one flat list ordered alphabetically by the whole tag text, case-insensitively, so a keyless tag falls where its own letter puts it, and a case variant is its own row. It has no period and no time buckets, so the report's zoom changes nothing in it.
_Avoid_: tag list, tag inventory, tag matrix

**Tags by person**:
The report view that answers who carries what: one row per [Person](#person), alphabetical by name, one column per [tag key](#tag-key) in use on the people it shows, and one `No key` column last whenever a keyless tag is listed. A cell holds that Person's tags for the key as their values in plain text, comma-separated, wrapping and growing the row when there are several, and a dash where they carry none - a Person carrying no tags at all is still a row, and that is the widest gap the view exists to show. Under each key the foot lists every tag of it with the number of people carrying it, alphabetical, and the number carrying none of them last. Nothing is declared: no key is required, no dimension exists, no completeness is checked, and a key somebody invents appears as a column by itself. The [Filter](#filter) narrows the People and the [tag split](#tag-split) the tags - a tag left out is in no cell and in no count, and a key whose every tag is left out takes its column and its foot with it. It has no period: a count of carriers is not a time series.
_Avoid_: coverage grid, tag matrix, skills matrix, required tags, completeness rule

**Report view**:
One of the seven readings a report shows at a time - By project, FTE-days by person, By tag, Allocation by person, Allocation against capacity, the Tags Catalog and Tags by person last - each named for its subject rather than for the shape of the table or chart that draws it. By project and By tag are merged pages: each rail entry names its subject while its heading names the active measure - FTE-days by project or Allocation by project, FTE-days by tag or Allocation by tag - chosen by its FTE-days / Allocation switch beside its Table / Area switch. Both draw the shared Keys and Tags chooser and its stored Project-tag choice, and By project uses that choice to narrow its rows to the matching Projects. Each merged view remembers its own measure and display mode separately. The selection is a view setting, so returning to the report resumes where it was left.
_Avoid_: tab, page, report tab

**Time bucket**:
One column of a report table and one point on its chart: the stretch of the Plan period a figure is counted over. The buckets are the report's own Zoom level - days, weeks, the derived sprints or months - tiled across the period and clipped at both ends, so they add up to the period exactly and a project's buckets sum to its total.
_Avoid_: interval, timeslot, slice, period

**Ruler**:
A report chart's reading cursor, over the pointer or the keyboard: it snaps to the nearest bucket's centre and states that bucket's label and figures, so a reading never depends on an estimate from the picture. On `Allocation against capacity` it states the bucket's allocated and capacity FTE-days and the share between them; on `By project`'s stacked area chart it states the matching Projects' total or share of offered capacity, or the plan's own total or utilisation when no tag choice narrows them, for the bucket under the active measure - stacked FTE-days, or a percentage share where a no-capacity bucket says `no capacity` - and, while the pointer is over a band, that matching project's label and its own FTE-days or percentage share; on `By tag`'s area charts it states the key's total in the same way, with the hovered tag's label and figure. It is not the Marker: the Marker sets the date the plan is read at on the grid, while the ruler reads one bucket of a report's chart.
_Avoid_: cursor, crosshair, tooltip, marker
