/*
 * PACT settings: the infrequent controls that live behind the Settings menu
 * rather than in the bar itself. A pure rule listing the menu's items, what
 * each item's check reflects and the tooltip copy every row wears, so the
 * browser (public/app.js) and `node --test` read exactly the same source.
 * Sharing the app's two-zone bar, this is the only place a future infrequent
 * control has to be added.
 */
import {
  PALETTE_DEFAULT,
  PALETTE_LABELS,
  PALETTE_NAMES,
  isPalette
} from "./palette.mjs";
import {
  BLOCK_LABEL_DEFAULT,
  BLOCK_LABEL_LABELS,
  BLOCK_LABEL_SETTINGS,
  isBlockLabel
} from "./label.mjs";
import { DEFAULT_STEP, STEP_MIN, STEP_MAX, normalizeStep } from "./panels.mjs";
import { cadenceFrom, sprintsFor } from "./sprints.mjs";
import { tagKeys, tagColourSlots } from "./tags.mjs";
import { CURRENCIES, normalizeCurrency } from "./cost.mjs";
import { STACK_VALUE_LABELS, normalizeStackValue } from "./stack.mjs";
import { serverLogLevelLabel } from "./logs.mjs";

/*
 * The tooltip copy for every row and sub-row of the Settings menu, in the
 * settled concise outcome wording. Keeping it here, beside the labels and
 * checks, is what stops a row's words from drifting apart from its control.
 * A row disabled on a report adds the suffix below, so the hover explains both
 * what the setting does and why it is unavailable there.
 */
export const OPTION_TIPS = Object.freeze({
  help: "Opens the Help panel with the Feature reference, Glossary and Command line.",
  weekends: "Shades Saturdays and Sundays on the Timeline. Only changes the grid, not the plan.",
  holidays: "Shades dates from the Holidays list on the Timeline. Only changes the grid; edit dates under Holidays below.",
  milestones: "Draws milestone rules on the Timeline and report charts. Switches them on or off; edit them under Milestones below.",
  availabilityLines: "Draws each Person's Availability line inside their row, with the unavailable band above it; it does not change the stored Availability.",
  assignments: "Shows or hides Assignment blocks on the Timeline, so the grid can be read as People and availability alone.",
  dividers: "Draws vertical rules at the active zoom's time units - days, weeks, sprints or months - across the grid.",
  minimap: "Shows the overview strip at the bottom-right of the Timeline; drag it or click it to scroll along the plan.",
  marker: "Shows the draggable Marker line and its date chip; the totals are still read at the Marker's date when hidden.",
  adoMarks: "Shows a small link glyph on records imported from Azure DevOps; it does not change any links or values.",
  palette: "Chooses the colour scheme - Paired or Set3 - used for Projects, Milestones and tag chips; which record is which stays unchanged.",
  paired: "Uses the Paired ColorBrewer scheme for Projects, Milestones and tag chips.",
  set3: "Uses the Set3 ColorBrewer scheme for Projects, Milestones and tag chips.",
  blockLabel: "Chooses what text appears inside or above an Assignment block; the share and every figure stay the same.",
  project: "Draws only the Project name and share inside each block.",
  assignment: "Draws only the Assignment name (or the Project name when unnamed) and share.",
  both: "Draws the Assignment name followed by the Project name and share.",
  none: "Draws no labels inside or above blocks; hovering still names the work in full.",
  currency: "Chooses the currency used to show Daily rates and Cost reports - USD, CHF or EUR; it relabels amounts and converts nothing.",
  USD: "Shows Daily rates and Cost amounts in US dollars.",
  CHF: "Shows Daily rates and Cost amounts in Swiss francs.",
  EUR: "Shows Daily rates and Cost amounts in euros.",
  stackValue: "Chooses whether each Projects stack row shows its FTE-days or its Cost; remembered independently of the report measures.",
  fte: "Shows each Project's whole-plan FTE-days in the Projects stack.",
  cost: "Shows each Project's whole-plan Cost in the Projects stack, from each Person's Daily rate.",
  "reset-view": "Returns every saved view and report setting to its default: zoom, spacing, row height, overlays, palette, labels, sort and report settings. Leaves the plan, plan file, Filter, Marker date and Show archived alone.",
  archived: "Includes archived People, Projects and Assignments in the grid and reports; session-only and left alone by Reset view.",
  range: "Sets the Timeline's start and end dates, both inclusive; Assignments outside the period are refused.",
  "range-start": "First date the Timeline draws and the earliest date an Assignment may use.",
  "range-end": "Last date the Timeline draws and the latest date an Assignment may use.",
  step: "Sets the step for Availability and Allocation changes (1-100%) used by steppers, panels and vertical drag snapping; stored values stay unchanged.",
  sprints: "Opens Sprint settings: cadence, length, name prefix/number and per-sprint adjustments; enables the Sprint zoom when defined.",
  "holidays-panel": "Opens the Holidays list to add or edit dates shaded as holidays and excluded from working days.",
  tags: "Opens tag colour settings: which tag keys colour by, and the colours assigned to tag values.",
  "milestones-panel": "Opens the Milestones list to add, edit or remove dated milestones and choose their colour and related Projects.",
  "plan-file": "Opens the active plan file panel: current path, open another plan, or start a new empty plan.",
  ado: "Opens Azure DevOps connection settings: organisation URL, project, mapping levels and Test connection; Azure DevOps is called only on a press.",
  "server-logs": "Opens the Server logs dock at the bottom of the window: PACT's ADO endpoint calls, with Off, Info and Debug levels."
});

export const REPORT_ONLY_TIP_SUFFIX = "; only available on the Plan page.";

// A tip's base wording, plus the report-disabled note only when the row cannot
// act on a report.
export function reportTip(tip, reportOnly) {
  if (!reportOnly) return tip;
  return tip.replace(/\.$/, "") + REPORT_ONLY_TIP_SUFFIX;
}

/*
 * The menu's checkable rows, Show archived first. It is a toggle like the rest,
 * but not a view toggle: it decides which records are included rather than how
 * they are drawn, it is session-only and Reset view leaves it alone, so
 * optionGroups below gives it a group of its own.
 */
export function optionsItems(showArchived, highlightWeekends, gridDividers, minimap, highlightHolidays, milestoneRules, markerVisible, availabilityLines, assignmentsVisible, adoMarks) {
  return [
    { key: "archived", label: "Show archived", checked: !!showArchived, tip: OPTION_TIPS.archived },
    { key: "weekends", label: "Weekends", checked: !!highlightWeekends, tip: OPTION_TIPS.weekends },
    { key: "holidays", label: "Holidays", checked: !!highlightHolidays, tip: OPTION_TIPS.holidays },
    { key: "milestones", label: "Milestones", checked: !!milestoneRules, tip: OPTION_TIPS.milestones },
    // The dashed line each row draws at its Availability. Named for what a
    // reader sees rather than the code's "ceiling", and plural like Grid
    // dividers beside it, since every row draws one.
    { key: "availabilityLines", label: "Availability lines", checked: !!availabilityLines, tip: OPTION_TIPS.availabilityLines },
    // The blocks each row draws its work as. A noun beside Availability lines,
    // named for what is drawn rather than for the Assignment it draws.
    { key: "assignments", label: "Assignments", checked: !!assignmentsVisible, tip: OPTION_TIPS.assignments },
    { key: "dividers", label: "Grid dividers", checked: !!gridDividers, tip: OPTION_TIPS.dividers },
    { key: "minimap", label: "Minimap", checked: !!minimap, tip: OPTION_TIPS.minimap },
    { key: "marker", label: "Marker", checked: !!markerVisible, tip: OPTION_TIPS.marker },
    { key: "adoMarks", label: "ADO marks", checked: !!adoMarks, tip: OPTION_TIPS.adoMarks }
  ];
}

/*
 * The Settings menu, group by group, top to bottom: the help, what is drawn,
 * what is included, the plan and the app. `items` is optionsItems' own list
 * minus Show archived, so a future view toggle joins the view group without a
 * second edit; the palette, the Block label and Reset view follow them. Show
 * archived is alone in the third group, because it changes which records are
 * included rather than what is drawn - the owner's decision, and the reason
 * Reset view leaves it alone. The plan group's "holidays" and "milestones" are
 * the actions that open their panels, not the toggles of the same keys above.
 * This is the one
 * place the menu's shape is stated; public/app.js appends its rows in this
 * order.
 *
 * Help opens the menu, alone in the first group: it is an action like the
 * panel entries below, and the owner wanted it first, a divider below it, so
 * the saved settings that follow are not read as a continuation of it.
 */
export function optionGroups(items) {
  const view = items
    .map(function (item) { return item.key; })
    .filter(function (key) { return key !== "archived"; })
    .concat(["palette", "blockLabel", "stackValue", "reset-view"]);
  return [
    ["help"],
    view,
    ["archived"],
    ["range", "step", "currency", "sprints", "holidays", "tags", "milestones"],
    ["plan-file", "ado", "server-logs"]
  ];
}

/*
 * The rows a divider sits above: the first row of every group but the menu's
 * own first. A line therefore always means a boundary between groups, never
 * that a row happens to be an action. Derived from optionGroups so the two
 * cannot drift apart.
 */
export function optionDividerKeys(items) {
  return optionGroups(items).slice(1).map(function (group) { return group[0]; });
}

/*
 * The menu entries a report cannot act on, by key: the grid's own display
 * toggles (the weekend band, the holiday band, the availability lines, the
 * assignment blocks, the Grid dividers, the Minimap and the Marker), the Block
 * label - which names what a block says, and a report page draws no blocks at
 * all - and Reset view. A report page draws no grid and makes no plan writes,
 * so these are disabled rather than moved or hidden; the plan-facing entries,
 * Show archived - which decides which records a report includes, so it is a
 * group of its own - and Milestones stay live, since a report's chart draws the
 * milestone rules and takes the same switch the grid does. Help is
 * live too: a report's own vocabulary needs the reference as much as the
 * grid's does. Expressed here, beside the menu's own items, so the menu and
 * the report cannot disagree about which rows act.
 */
export function reportDisabledOptionKeys() {
  return ["weekends", "holidays", "availabilityLines", "assignments", "dividers", "minimap", "marker", "adoMarks", "blockLabel", "stackValue", "reset-view"];
}

/*
 * The granularity of the Grid dividers: the finest time unit the active zoom
 * can show, as a name the drawing side turns into cells. It is one toggle, so
 * this is the whole rule. An unknown zoom falls back to the coarsest - month -
 * so a stray value draws the quietest grid rather than the busiest.
 */
export function dividerUnit(zoom) {
  if (zoom === "day") return "day";
  if (zoom === "week") return "week";
  // Sprint is denser than Week and draws its own boundaries: a sprint is a
  // run of its own length, so its dividers are the derived sprint cells.
  if (zoom === "sprint") return "sprint";
  return "month";
}

/*
 * The Colour palette group: the two schemes as checkable items, exactly one of
 * them checked. A saved setting stored in the config, like Zoom and Row height
 * - the plan never learns which is active, so it takes no part in
 * optionsItems' saved-state list.
 */
export function paletteItems(active) {
  const name = isPalette(active) ? active : PALETTE_DEFAULT;
  return PALETTE_NAMES.map((key) => ({
    key: key,
    label: PALETTE_LABELS[key],
    checked: key === name,
    tip: OPTION_TIPS[key]
  }));
}

/*
 * The Help entry in the Settings menu: like the Sprints entry below it, an
 * action rather than a checked state, opening the help panel over the board.
 * It states no detail, because there is nothing to count: the panel always
 * holds the documents it holds. Its label carries the ellipsis every
 * panel-opener here carries, which is what makes it read as one.
 */
export function helpItem() {
  return { key: "help", label: "Help...", tip: OPTION_TIPS.help };
}

/*
 * The Sprints entry in the Settings menu. Unlike the toggles it is an action,
 * not a checked state: opening it opens the Sprints panel. The detail counts
 * the sprints that panel lists, by the panel's own rule (sprintsFor over the
 * cadence, the adjustments and the plan period), so the entry states the count
 * opening it will find rather than counting a second way. A plan with no
 * cadence has no chain to count and says so, rather than "0 sprints".
 */
export function sprintsItem(cadence, adjustments, period) {
  const count = sprintsFor(cadence, adjustments, period).length;
  return {
    key: "sprints",
    label: "Sprints...",
    detail: cadenceFrom({ cadence: cadence }) === null
      ? "Not defined yet"
      : count + (count === 1 ? " sprint" : " sprints"),
    tip: OPTION_TIPS.sprints
  };
}

/*
 * The Holidays entry in the Settings menu. Like the Sprints entry it is an
 * action, not a checked state: opening it opens the Holidays panel. The detail
 * counts the dates configured, so the menu says what opening it will find.
 */
export function holidaysItem(holidays) {
  const count = (holidays || []).reduce(function (total, group) {
    const dates = group && Array.isArray(group.dates) ? group.dates : [];
    return total + dates.length;
  }, 0);
  return {
    key: "holidays",
    label: "Holidays...",
    detail: count === 0 ? "None yet" : count + (count === 1 ? " date" : " dates"),
    tip: OPTION_TIPS["holidays-panel"]
  };
}

/*
 * The Tags entry in the Settings menu. Like the Sprints and Holidays entries it
 * is an action, not a checked state: opening it opens the Tags panel. The
 * detail states what the panel holds - the colour-by-key choices and the values
 * given a colour - so the menu says what opening it will find.
 */
export function tagsItem(tagColours) {
  const keyCount = Object.keys(tagKeys(tagColours)).length;
  const colourCount = Object.keys(tagColourSlots(tagColours)).length;
  if (keyCount === 0 && colourCount === 0) {
    return { key: "tags", label: "Tags...", detail: "None yet", tip: OPTION_TIPS.tags };
  }
  const parts = [];
  if (keyCount) parts.push(keyCount + (keyCount === 1 ? " key" : " keys"));
  if (colourCount) parts.push(colourCount + (colourCount === 1 ? " colour" : " colours"));
  return { key: "tags", label: "Tags...", detail: parts.join(", "), tip: OPTION_TIPS.tags };
}

/*
 * The Milestones entry in the Settings menu. Like the Sprints, Holidays and Tags
 * entries it is an action, not a checked state: opening it opens the Milestones
 * panel. The detail counts them, so a plan carrying Milestones is not silent
 * about them while their drawing is switched off.
 */
export function milestonesItem(milestones) {
  const count = Array.isArray(milestones) ? milestones.length : 0;
  return {
    key: "milestones",
    label: "Milestones...",
    detail: count === 0 ? "None yet" : count + (count === 1 ? " milestone" : " milestones"),
    tip: OPTION_TIPS["milestones-panel"]
  };
}

/*
 * The Azure DevOps entry in the Settings menu: the settings door. Like the panel
 * entries above it an action, not a checked state: opening it opens the
 * Azure DevOps settings, where a connection is set up - the URL and the
 * mapping's two lists - so the row is always there rather than appearing
 * once a mapping exists, which would leave no way to make the first one. The
 * detail states whether a mapping is configured, and names its ADO project when
 * one is. The mapping is plan data, so a plan with no mapping says so.
 *
 * It is titled for what it configures rather than for the operation surface it
 * was once the only door to: the operations live in the top bar's own button,
 * so a reader opening this row meets settings and nothing else.
 */
export function adoItem(mapping) {
  const project = mapping && typeof mapping.project === "string" ? mapping.project.trim() : "";
  return {
    key: "ado",
    label: "Azure DevOps...",
    detail: project === "" ? "Not configured" : project,
    tip: OPTION_TIPS.ado
  };
}

/*
 * The Server logs entry in the Settings menu: the dock's door, in the final
 * group after Azure DevOps. Its detail states the level in force (`Off`,
 * `Info` or `Debug`), read from the server's live level.
 */
export function serverLogsItem(level) {
  return {
    key: "server-logs",
    label: "Server logs...",
    detail: serverLogLevelLabel(level),
    tip: OPTION_TIPS["server-logs"]
  };
}

/*
 * The Colour palette row: a disclosure, not a group of items. Its detail names
 * the active scheme, and expanding it shows the two schemes paletteItems
 * lists. A saved setting stored in the config, like Zoom and Row height.
 */
export function paletteControl(active) {
  const name = isPalette(active) ? active : PALETTE_DEFAULT;
  return {
    key: "palette",
    label: "Colour palette",
    detail: PALETTE_LABELS[name],
    tip: OPTION_TIPS.palette
  };
}

/*
 * The Block label group: the four settings as checkable items, exactly one of
 * them checked, in the order the settings are stated. A saved setting stored in
 * the config, like the palette beside it.
 */
export function blockLabelItems(active) {
  const name = isBlockLabel(active) ? active : BLOCK_LABEL_DEFAULT;
  return BLOCK_LABEL_SETTINGS.map((key) => ({
    key: key,
    label: BLOCK_LABEL_LABELS[key],
    checked: key === name,
    tip: OPTION_TIPS[key]
  }));
}

/*
 * The Block label row: the second display choice about how a block is drawn,
 * directly after the Colour palette, because the two belong together and
 * neither is one of the overlay toggles. Like the palette it is a disclosure,
 * not a group of items: its detail names the setting in force, and expanding it
 * shows the four settings blockLabelItems lists, the active one checked. A
 * saved setting stored in the config, like the palette.
 */
export function blockLabelControl(active) {
  const name = isBlockLabel(active) ? active : BLOCK_LABEL_DEFAULT;
  return {
    key: "blockLabel",
    label: "Block label",
    detail: BLOCK_LABEL_LABELS[name],
    tip: OPTION_TIPS.blockLabel
  };
}

/*
 * The plan's Currency group: USD, CHF and EUR as checkable items, exactly one
 * checked. Plan data rather than a saved setting, so Reset view leaves it
 * alone.
 */
export function currencyItems(active) {
  const name = normalizeCurrency(active);
  return CURRENCIES.map(function (key) {
    return { key: key, label: key, checked: key === name, tip: OPTION_TIPS[key] };
  });
}

// The Currency row: a disclosure in the plan group whose detail names the code
// in force, expanding to the three ticked choices.
export function currencyControl(active) {
  const name = normalizeCurrency(active);
  return {
    key: "currency",
    label: "Currency",
    detail: name,
    tip: OPTION_TIPS.currency
  };
}

/*
 * The Projects stack value group: FTE-days or Cost as checkable items, exactly
 * one checked. A saved setting in the saved-settings group, remembered apart
 * from the report measures.
 */
export function stackValueItems(active) {
  const name = normalizeStackValue(active);
  return ["fte", "cost"].map(function (key) {
    return { key: key, label: STACK_VALUE_LABELS[key], checked: key === name, tip: OPTION_TIPS[key] };
  });
}

// The Stack value row: a disclosure whose detail names the value in force.
export function stackValueControl(active) {
  const name = normalizeStackValue(active);
  return {
    key: "stackValue",
    label: "Stack value",
    detail: STACK_VALUE_LABELS[name],
    tip: OPTION_TIPS.stackValue
  };
}

// One stored range date as the menu states it: two-digit day, month and year,
// separated by dots, as in "01.01.26". Anything that is not a full ISO date
// reads empty rather than as a fragment.
function shortDate(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  return iso.slice(8, 10) + "." + iso.slice(5, 7) + "." + iso.slice(2, 4);
}

/*
 * The plan period row: one explicit start date and one explicit end date, set
 * together, plus the read-back of what is stored. The detail names the stored
 * range so the collapsed row says what expanding it will find; a plan with a
 * missing or malformed pair says so rather than showing a fragment.
 */
export function rangeControl(range) {
  const start = range ? range.start : "";
  const end = range ? range.end : "";
  const from = shortDate(start);
  const to = shortDate(end);
  return {
    key: "range",
    label: "Plan period",
    detail: from && to ? from + " - " + to : "Not set",
    start: start,
    end: end,
    tip: OPTION_TIPS.range,
    startTip: OPTION_TIPS["range-start"],
    endTip: OPTION_TIPS["range-end"]
  };
}

/*
 * The percentage step row, beside the period row: one whole number from 1 to
 * 100, applied on its own so a half-typed value never re-steps the plan. Its
 * detail states the plan's current step, and an absent one reads as the
 * default of 10.
 */
export function stepControl(step) {
  const value = normalizeStep(step);
  return {
    key: "step",
    label: "Percentage step",
    detail: value + "%",
    value: value,
    min: STEP_MIN,
    max: STEP_MAX,
    defaultValue: DEFAULT_STEP,
    tip: OPTION_TIPS.step
  };
}
