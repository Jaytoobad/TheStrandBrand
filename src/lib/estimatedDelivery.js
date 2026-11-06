export const ESTIMATED_DELIVERY = {
  START_DAYS: 9,
  END_DAYS: 17,
};

// All arithmetic runs on the order's calendar date in Africa/Accra (UTC+0),
// so a customer who orders in the evening still gets the same date math as
// one who orders in the morning. The day count is calendar days, not
// business days — see docs/MASTER-PLAN.md phase 3.
const ACCRA_TIME_ZONE = 'Africa/Accra';

function accraCalendarDate(date) {
  // Pull the order's calendar date out in Accra, then rebuild it as a
  // midnight UTC Date so addCalendarDays works on whole days. Using the
  // parsed UTC instant directly would shift the date at the Accra boundary.
  const accra = new Intl.DateTimeFormat('en-GB', {
    timeZone: ACCRA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
  const [d, m, y] = accra.split('/').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addCalendarDays(baseDate, days) {
  // UTC math only. `baseDate` is always rebuilt as midnight UTC by
  // accraCalendarDate, so setDate/getDate (local time) and setUTCDate/getUTCDate
  // agree on a UTC+0 machine — but on any other process timezone the local
  // variants drift by the offset and silently add or drop a day. The result
  // must be the same instant no matter what TZ the server runs in.
  const result = new Date(baseDate);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

export function formatDeliveryDate(date) {
  // "18 Oct 2026" — no leading zero on the day.
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: ACCRA_TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

// "10 Oct" — the order date shown on the timeline card, no year needed.
export function formatOrderDateShort(date) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: ACCRA_TIME_ZONE,
    day: 'numeric',
    month: 'short',
  }).format(date);
}

// Today in Accra, as a calendar date string ("YYYY-MM-DD"). ProductDetails,
// Cart and Checkout pass no orderDate at all, so the estimate has to anchor on
// the customer's today rather than the server's clock.
export function todayAccraDateString() {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: ACCRA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date()).replace(/(\d{2})\/(\d{2})\/(\d{4})/, '$3-$2-$1');
}

export function getEstimatedDeliveryRange(orderDate) {
  if (orderDate === undefined) {
    return getEstimatedDeliveryRange(todayAccraDateString());
  }
  if (orderDate === null || isNaN(new Date(orderDate).getTime())) {
    return null;
  }
  const base = accraCalendarDate(new Date(orderDate));
  const start = addCalendarDays(base, ESTIMATED_DELIVERY.START_DAYS);
  const end = addCalendarDays(base, ESTIMATED_DELIVERY.END_DAYS);
  return {
    start: formatDeliveryDate(start),
    end: formatDeliveryDate(end),
  };
}