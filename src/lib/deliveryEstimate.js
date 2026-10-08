// ============================================================================
// DELIVERY ESTIMATE -- "Order today, receive in N business days."
//
// One config object at the top controls every behaviour. Timezone is fixed to
// Africa/Accra (GMT, no DST), so all "today" / "now" calculations are done in
// that zone rather than the visitor's browser zone -- a customer in New York
// must not see a different dispatch day than one in Accra.
//
// Business-day counting skips weekends (Sat/Sun) and every holiday in
// HOLIDAYS. Movable feasts (Eid al-Fitr, Eid al-Adha, Good Friday, Easter
// Monday) are listed explicitly per year because the government announces them
// mid-year; review HOLIDAYS every January and update the Eid dates when the
// Office of the Chief Imam publishes them.
// ============================================================================

export const DELIVERY_CONFIG = {
  // Days spent preparing the order before it hands to the courier. 0 = ships
  // the same working day the order is confirmed.
  processingDays: 0,
  // Earliest a customer can expect the parcel, in working days after dispatch.
  minDeliveryDays: 1,
  // Latest a customer can expect the parcel, in working days after dispatch.
  maxDeliveryDays: 2,
  // Orders placed at or after this hour (Africa/Accra) count as the next
  // working day. 15:00 matches the cut-off shown at checkout.
  cutoffHour: 15,
  // Working days: Monday (1) .. Saturday (6). Sunday (0) is never a working day.
  workingDays: [1, 2, 3, 4, 5, 6],
  // Fixed-date public holidays in Ghana (YYYY-MM-DD). Substituted/observed
  // days are included where the Ministry of the Interior declared them.
  holidays: [
    // 2026
    '2026-01-01', // New Year's Day (Thu)
    '2026-01-07', // Constitution Day (Wed)
    '2026-01-09', // Constitution Day observed (Fri, declared by E.I.)
    '2026-03-06', // Independence Day (Fri)
    '2026-03-20', // Eid al-Fitr (Fri -- announced by Office of the Chief Imam)
    '2026-03-21', // Eid al-Fitr holiday (Sat)
    '2026-04-03', // Good Friday (Fri)
    '2026-04-06', // Easter Monday (Mon)
    '2026-05-01', // Labour Day (Fri)
    '2026-05-27', // Eid al-Adha (Wed -- announced 15 May 2026)
    '2026-07-01', // Republic Day (Wed)
    '2026-07-03', // Republic Day observed (Fri, declared by E.I.)
    '2026-09-21', // Founder's Day (Mon)
    '2026-12-04', // Farmer's Day (Fri -- first Friday of December)
    '2026-12-25', // Christmas Day (Fri)
    '2026-12-26', // Boxing Day (Sat)
    '2026-12-28', // Boxing Day observed (Mon, declared by E.I.)
    // 2027
    '2027-01-01', // New Year's Day (Fri)
    '2027-01-07', // Constitution Day (Thu)
    '2027-03-06', // Independence Day (Sat)
    '2027-03-08', // Independence Day observed (Mon, declared by E.I.)
    '2027-03-10', // Eid al-Fitr (Wed -- expected; confirm with Chief Imam)
    '2027-03-11', // Eid al-Fitr holiday (Thu -- expected; confirm with Chief Imam)
    '2027-03-26', // Good Friday (Fri)
    '2027-03-29', // Easter Monday (Mon)
    '2027-05-01', // Labour Day (Sat)
    '2027-05-03', // Labour Day observed (Mon, declared by E.I.)
    '2027-05-17', // Eid al-Adha (Mon -- expected; confirm with Chief Imam)
    '2027-07-01', // Republic Day (Thu)
    '2027-09-21', // Founder's Day (Tue)
    '2027-12-03', // Farmer's Day (Fri -- first Friday of December)
    '2027-12-25', // Christmas Day (Sat)
    '2027-12-26', // Boxing Day (Sun)
    '2027-12-27', // Christmas + Boxing Day observed (Mon, declared by E.I.)
  ],
};

// ---------------------------------------------------------------------------
// Internal helpers -- everything below is pure and deterministic, which is
// what makes the unit tests cheap: no DOM, no network, no clock except the
// `now` argument that callers inject.
// ---------------------------------------------------------------------------

// Accra is on GMT year-round, so the offset is a constant 0 minutes. Kept as a
// named constant so a future DST adoption only needs editing this one place.
const ACCRA_OFFSET_MINUTES = 0;

// Cache of UTC Date objects keyed by YYYY-MM-DD so the hot path in
// addWorkingDays does not allocate a Date per day.
const dateCache = new Map();

function cachedDate(y, m, d) {
  const key = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  let date = dateCache.get(key);
  if (!date) {
    date = new Date(Date.UTC(y, m - 1, d));
    dateCache.set(key, date);
  }
  return date;
}

// Formats a UTC Date as YYYY-MM-DD in the Accra calendar. Accra is GMT, so the
// UTC calendar IS the Accra calendar; the function exists so a future DST
// change only needs editing this one place.
function toAccraDateKey(date) {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + 1;
  const d = date.getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// True when the given Accra calendar date is a working day: not a weekend and
// not in the holiday set.
function isWorkingDay(dateKey, config) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dayOfWeek = cachedDate(y, m, d).getUTCDay(); // 0 = Sunday
  if (config.workingDays.indexOf(dayOfWeek) === -1) return false;
  if (config.holidays.indexOf(dateKey) !== -1) return false;
  return true;
}

// Advances a calendar date by one day and returns the new YYYY-MM-DD key.
// A new Date is allocated on purpose: the cache holds shared Date objects, so
// mutating the cached one in place would silently corrupt every earlier
// lookup that reused it.
function nextDay(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + 1);
  return toAccraDateKey(date);
}

// Counts N working days forward from `dateKey` (exclusive), skipping weekends
// and holidays. Returns the resulting YYYY-MM-DD key.
function addWorkingDays(dateKey, n, config) {
  let current = dateKey;
  let remaining = n;
  while (remaining > 0) {
    current = nextDay(current);
    if (isWorkingDay(current, config)) remaining -= 1;
  }
  return current;
}

// The "order today" anchor date. Orders placed before/at the cutoff hour
// dispatch today; anything later counts as ordered the next working day.
function orderDateKey(now, config) {
  const key = toAccraDateKey(now);
  if (now.getUTCHours() < config.cutoffHour) return key;
  return addWorkingDays(key, 1, config);
}

// Returns the YYYY-MM-DD key of the day the order leaves the warehouse.
function dispatchDateKey(now, config) {
  return addWorkingDays(orderDateKey(now, config), config.processingDays, config);
}

// Returns the YYYY-MM-DD key of the first delivery day.
function earliestDeliveryKey(now, config) {
  return addWorkingDays(dispatchDateKey(now, config), config.minDeliveryDays, config);
}

// Returns the YYYY-MM-DD key of the last delivery day.
function latestDeliveryKey(now, config) {
  return addWorkingDays(dispatchDateKey(now, config), config.maxDeliveryDays, config);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

// Formats a YYYY-MM-DD key as "Oct 09". Uses the Accra calendar, which for
// GMT is identical to UTC -- but going through Date keeps the code honest.
function formatDateKey(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = cachedDate(y, m, d);
  return date.toLocaleDateString('en-US', {
    month: 'short', day: '2-digit', timeZone: 'UTC',
  });
}

// Renders the delivery window as "Oct 09 - 10" (same month), "Oct 30 - Nov 01"
// (cross-month), or a single date when the earliest and latest coincide.
function formatDateRange(earliestKey, latestKey) {
  if (earliestKey === latestKey) return formatDateKey(earliestKey);
  const [ey, em, ed] = earliestKey.split('-').map(Number);
  const [ly, lm, ld] = latestKey.split('-').map(Number);
  const earliest = cachedDate(ey, em, ed);
  const latest = cachedDate(ly, lm, ld);
  const sameMonth = em === lm && ey === ly;
  const fmt = (date, opts) => date.toLocaleDateString('en-US', { timeZone: 'UTC', ...opts });
  if (sameMonth) {
    return `${fmt(earliest, { month: 'short' })} ${String(ed).padStart(2, '0')} - ${String(ld).padStart(2, '0')}`;
  }
  return `${fmt(earliest, { month: 'short', day: '2-digit' })} - ${fmt(latest, { month: 'short', day: '2-digit' })}`;
}

// Builds the headline: "Order today, receive in 1 business day." or
// "Order today, receive in 1-2 business days." The verb follows the actual
// order date -- after the cut-off the order counts as the next working day, so
// the line becomes "Order Friday, receive in 1-2 business days." The number of
// business days comes straight from the config rather than the computed range,
// so the headline stays stable across the whole day.
function formatHeadline(now, config) {
  const orderKey = orderDateKey(now, config);
  const todayKey = toAccraDateKey(now);
  const isToday = orderKey === todayKey && now.getUTCHours() < config.cutoffHour;
  const span = config.minDeliveryDays === config.maxDeliveryDays
    ? String(config.minDeliveryDays)
    : `${config.minDeliveryDays}-${config.maxDeliveryDays}`;
  const dayWord = isToday ? 'today' : formatDateKey(orderKey);
  const verb = config.processingDays === 0
    ? `Order ${dayWord}`
    : `Order ${dayWord}, process in ${config.processingDays} day${config.processingDays === 1 ? '' : 's'}`;
  return `${verb}, receive in ${span} business day${span.indexOf('-') === -1 && Number(span) === 1 ? '' : 's'}.`;
}

// The full estimate object consumed by the component. `now` is an injected
// Date so tests can pin the clock; the component passes `new Date()`.
export function getDeliveryEstimate(now = new Date(), config = DELIVERY_CONFIG) {
  const orderKey = orderDateKey(now, config);
  const dispatchKey = dispatchDateKey(now, config);
  const earliestKey = earliestDeliveryKey(now, config);
  const latestKey = latestDeliveryKey(now, config);
  const todayKey = toAccraDateKey(now);
  const isToday = orderKey === todayKey && now.getUTCHours() < config.cutoffHour;
  const headline = formatHeadline(now, config);
  return {
    orderDate: orderKey,
    dispatchDate: dispatchKey,
    earliestDate: earliestKey,
    latestDate: latestKey,
    dateRange: formatDateRange(earliestKey, latestKey),
    headline,
    isOrderToday: isToday,
    // Steps shown in the timeline.
    steps: [
      { key: 'confirmed', label: 'Order confirmed', dateKey: orderKey, date: formatDateKey(orderKey) },
      { key: 'processing', label: 'Processing', dateKey: dispatchKey, date: formatDateKey(dispatchKey) },
      { key: 'delivered', label: 'Delivered', dateKey: null, date: formatDateRange(earliestKey, latestKey) },
    ],
  };
}

// Test-only exports (not used in production). These keep unit tests fast and
// deterministic by exercising pure functions directly without DOM or clock.
export {
  isWorkingDay,
  nextDay,
  addWorkingDays,
  orderDateKey,
  dispatchDateKey,
  earliestDeliveryKey,
  latestDeliveryKey,
  formatDateKey,
  formatDateRange,
  formatHeadline,
};