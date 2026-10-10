export const ESTIMATED_DELIVERY = {
  START_DAYS: 9,
  END_DAYS: 13,
};

export function addCalendarDays(baseDate, days) {
  const result = new Date(baseDate);
  result.setDate(result.getDate() + days);
  return result;
}

export function formatDeliveryDate(date) {
  return date.toLocaleDateString('en-GH', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).replace(/\./g, '');
}

export function getEstimatedDeliveryRange(orderDate) {
  if (!orderDate || isNaN(new Date(orderDate).getTime())) {
    return null;
  }
  const base = new Date(orderDate);
  const start = addCalendarDays(base, ESTIMATED_DELIVERY.START_DAYS);
  const end = addCalendarDays(base, ESTIMATED_DELIVERY.END_DAYS);
  return {
    start: formatDeliveryDate(start),
    end: formatDeliveryDate(end),
  };
}