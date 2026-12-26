/*
 * PACT cost rules: the plan's Currency, a Person's optional Daily rate, and the
 * one way a cost is written. A plain ES module with no imports, so the store,
 * the API, the browser (public/app.js), the reports, the tool and `node --test`
 * read exactly the same source. Every rule here is pure.
 *
 * A rate is a positive whole number of the plan's Currency per working day, or
 * absent for a Person who carries no cost. The Currency relabels amounts and
 * converts nothing. Exact amounts print as whole units with locale-style
 * grouping and the ISO code in front: `USD 12’345`, with the typographic
 * apostrophe U+2019. The report surfaces state the Currency once in the heading
 * and print grouped whole numbers alone (`57’932`), while the Projects stack
 * prints a compact symbol-and-thousands form (`$400k`, `CHF 340k`, `$850`) and
 * keeps the exact ISO amount for its hover tooltip.
 */

export const CURRENCIES = Object.freeze(["USD", "CHF", "EUR"]);
export const CURRENCY_DEFAULT = "USD";

export function isCurrency(value) {
  return CURRENCIES.indexOf(value) !== -1;
}

// A stored or sent Currency as a Currency: an absent or malformed one reads as
// the default, so an old plan keeps working.
export function normalizeCurrency(value) {
  return isCurrency(value) ? value : CURRENCY_DEFAULT;
}

// The plan's Currency setting's own rule: the refusal, or null when the value
// may be stored. An unknown code is refused rather than converted.
export function currencyRefusal(value) {
  if (!isCurrency(value)) {
    return "The plan currency must be one of " + CURRENCIES.join(", ") + ".";
  }
  return null;
}

export const DAILY_RATE_MIN = 1;
export const DAILY_RATE_MAX = 9999;

// A Person's Daily rate as stored: a positive whole number from 1 to 9999, or
// null when the Person has none. Anything else is no rate rather than a
// malformed figure the reports would have to guard against.
export function normalizeDailyRate(value) {
  return Number.isInteger(value) && value >= DAILY_RATE_MIN && value <= DAILY_RATE_MAX
    ? value
    : null;
}

export function dailyRateRefusal(value) {
  if (!Number.isInteger(value) || value < DAILY_RATE_MIN || value > DAILY_RATE_MAX) {
    return "The daily rate must be a whole number from " + DAILY_RATE_MIN + " to " +
      DAILY_RATE_MAX + ".";
  }
  return null;
}

export const NO_RATE_TEXT = "No rate";

// A whole amount with typographic-apostrophe grouping and no Currency code:
// 57’932. Shared by the exact form and the report display form.
function groupedWhole(value) {
  const rounded = Math.round(value);
  const sign = rounded < 0 ? "-" : "";
  const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, "\u2019");
  return sign + digits;
}

// A whole amount in the plan's Currency, with the ISO code and locale-style
// grouping: USD 12’345. Non-finite input reads as the report's dash.
export function formatCost(value, currency) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return normalizeCurrency(currency) + " " + groupedWhole(value);
}

// The report display form: whole grouped units without the ISO code, because
// the Cost report heading names the Currency once. Non-finite input reads as
// the report's dash.
export function formatCostAmount(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return groupedWhole(value);
}

// The Currency as the compact stack prefix: `$` for USD, `€` for EUR, and
// `CHF ` for Swiss francs, whose code has no unambiguous symbol.
export function currencySymbol(currency) {
  const code = normalizeCurrency(currency);
  if (code === "EUR") return "\u20ac";
  if (code === "CHF") return "CHF";
  return "$";
}

// The Projects stack's compact Cost: whole symbol amounts under 1000 and the
// nearest whole thousand with `k` from 1000 up, e.g. $850, $400k, €340k,
// CHF 340k. Non-finite input reads as the report's dash.
export function formatCompactCost(value, currency) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  const whole = Math.round(value);
  const sign = whole < 0 ? "-" : "";
  const abs = Math.abs(whole);
  const symbol = currencySymbol(currency);
  const prefix = symbol === "CHF" ? symbol + " " : symbol;
  if (abs < 1000) return sign + prefix + String(abs);
  return sign + prefix + Math.round(abs / 1000) + "k";
}

// The exact hover text for a stack Cost row: the full ISO amount, with the
// partial-work explanation appended when only some of the Project is rated.
export function stackCostTitle(value, currency, partial) {
  const exact = formatCost(value, currency);
  return partial === true ? exact + ". " + COST_PROJECT_PARTIAL_TITLE : exact;
}

// The quiet marker a cost carries when only part of its work is rated.
export const COST_PARTIAL_MARK = "*";
export const COST_PARTIAL_TITLE = "Some work has no daily rate; showing rated cost only.";
export const COST_PROJECT_PARTIAL_TITLE =
  "Some work on this Project has no daily rate; showing rated cost only.";
export const COST_NO_RATE_STACK_TITLE = "No Person on this Project has a daily rate yet.";
