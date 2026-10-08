// deliveryEstimate.test.js
// Unit tests for the delivery estimate helper. Runs with plain Node (no
// external test runner). Uses only the built-in assert module.

import assert from 'node:assert/strict';
import {
  DELIVERY_CONFIG,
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
  getDeliveryEstimate,
} from './src/lib/deliveryEstimate.js';

// Helper: build a UTC Date in Accra time (GMT, no DST)
function d(y, m, d, h = 10, mi = 0) {
  return new Date(Date.UTC(y, m - 1, d, h, mi, 0));
}

// ---------------------------------------------------------------------------
// Config sanity
// ---------------------------------------------------------------------------
function testConfig() {
  assert.equal(DELIVERY_CONFIG.processingDays, 0);
  assert.equal(DELIVERY_CONFIG.minDeliveryDays, 1);
  assert.equal(DELIVERY_CONFIG.maxDeliveryDays, 2);
  assert.equal(DELIVERY_CONFIG.cutoffHour, 15);
  assert.deepEqual(DELIVERY_CONFIG.workingDays, [1, 2, 3, 4, 5, 6]);
  assert.ok(DELIVERY_CONFIG.holidays.includes('2026-01-01'));
  assert.ok(DELIVERY_CONFIG.holidays.includes('2026-12-25'));
  assert.ok(DELIVERY_CONFIG.holidays.includes('2027-01-01'));
  console.log('✓ testConfig');
}

// ---------------------------------------------------------------------------
// isWorkingDay
// ---------------------------------------------------------------------------
function testIsWorkingDay() {
  // Monday
  assert.equal(isWorkingDay('2026-10-05', DELIVERY_CONFIG), true);
  // Friday
  assert.equal(isWorkingDay('2026-10-09', DELIVERY_CONFIG), true);
  // Saturday is working (Mon-Sat)
  assert.equal(isWorkingDay('2026-10-10', DELIVERY_CONFIG), true);
  // Sunday is NOT working
  assert.equal(isWorkingDay('2026-10-11', DELIVERY_CONFIG), false);
  // Holiday (New Year's Day)
  assert.equal(isWorkingDay('2026-01-01', DELIVERY_CONFIG), false);
  // Holiday (Boxing Day observed)
  assert.equal(isWorkingDay('2026-12-28', DELIVERY_CONFIG), false);
  console.log('✓ testIsWorkingDay');
}

// ---------------------------------------------------------------------------
// nextDay
// ---------------------------------------------------------------------------
function testNextDay() {
  assert.equal(nextDay('2026-10-08'), '2026-10-09');
  assert.equal(nextDay('2026-10-31'), '2026-11-01');
  assert.equal(nextDay('2026-12-31'), '2027-01-01');
  console.log('✓ testNextDay');
}

// ---------------------------------------------------------------------------
// addWorkingDays - weekend skipping
// ---------------------------------------------------------------------------
function testAddWorkingDaysWeekends() {
  const cfg = DELIVERY_CONFIG;
  // Thursday + 1 = Friday
  assert.equal(addWorkingDays('2026-10-08', 1, cfg), '2026-10-09');
  // Friday + 1 = Saturday (working day)
  assert.equal(addWorkingDays('2026-10-09', 1, cfg), '2026-10-10');
  // Saturday + 1 = Monday (Sunday skipped)
  assert.equal(addWorkingDays('2026-10-10', 1, cfg), '2026-10-12');
  // Friday + 2 = Monday (Sat is working, Sun skipped)
  assert.equal(addWorkingDays('2026-10-09', 2, cfg), '2026-10-12');
  // Saturday + 2 = Tuesday (Sun skipped, Mon working)
  assert.equal(addWorkingDays('2026-10-10', 2, cfg), '2026-10-13');
  console.log('✓ testAddWorkingDaysWeekends');
}

// ---------------------------------------------------------------------------
// addWorkingDays - holiday skipping
// ---------------------------------------------------------------------------
function testAddWorkingDaysHolidays() {
  const cfg = DELIVERY_CONFIG;
  // Friday Dec 25 is holiday -> skip to Monday Dec 28 (also holiday) -> Tuesday Dec 29
  assert.equal(addWorkingDays('2026-12-24', 1, cfg), '2026-12-29');
  // Thu Dec 24 + 2 -> Tue Dec 29 (Fri 25 hol, Sat 26 working but hol? 26 is Sat - working, wait 26 is Boxing Day which is Sat, listed as holiday)
  // Actually Dec 26 is listed as holiday (Boxing Day Sat)
  // So Thu 24 + 2 = Fri 25 hol -> Sat 26 hol -> Sun 27 weekend -> Mon 28 hol -> Tue 29
  assert.equal(addWorkingDays('2026-12-24', 2, cfg), '2026-12-30');
  // Wed Dec 30 + 1 -> Thu Dec 31 (working)
  assert.equal(addWorkingDays('2026-12-30', 1, cfg), '2026-12-31');
  // Thu Dec 31 + 1 -> Fri Jan 1 2027 (holiday) -> Sat Jan 2 (working day!)
  assert.equal(addWorkingDays('2026-12-31', 1, cfg), '2027-01-02');
  // Mon Dec 28 (holiday) + 1 -> Tue Dec 29
  assert.equal(addWorkingDays('2026-12-28', 1, cfg), '2026-12-29');
  console.log('✓ testAddWorkingDaysHolidays');
}

// ---------------------------------------------------------------------------
// addWorkingDays - month/year rollover
// ---------------------------------------------------------------------------
function testAddWorkingDaysRollover() {
  const cfg = DELIVERY_CONFIG;
  // Oct 30 (Fri) + 1 = Oct 31 (Sat) - Saturday is now working
  assert.equal(addWorkingDays('2026-10-30', 1, cfg), '2026-10-31');
  // Oct 30 + 2 = Nov 2 (Mon) - Sat working, Sun skipped
  assert.equal(addWorkingDays('2026-10-30', 2, cfg), '2026-11-02');
  // Dec 31 2026 (Thu) + 1 = Jan 2 2027 (Sat) - Jan 1 (hol), Jan 2 Sat working
  assert.equal(addWorkingDays('2026-12-31', 1, cfg), '2027-01-02');
  // Dec 30 2026 (Wed) + 2 = Jan 2 2027 (Sat) - Dec 31 working, Jan 1 hol, Jan 2 Sat
  assert.equal(addWorkingDays('2026-12-30', 2, cfg), '2027-01-02');
  console.log('✓ testAddWorkingDaysRollover');
}

// ---------------------------------------------------------------------------
// orderDateKey - cutoff hour
// ---------------------------------------------------------------------------
function testOrderDateKeyCutoff() {
  const cfg = DELIVERY_CONFIG;
  // Before cutoff (10:00) -> same day
  assert.equal(orderDateKey(d(2026, 10, 8, 10), cfg), '2026-10-08');
  // At cutoff (15:00) -> next working day (not < 15)
  assert.equal(orderDateKey(d(2026, 10, 8, 15), cfg), '2026-10-09');
  // After cutoff (16:00) -> next working day
  assert.equal(orderDateKey(d(2026, 10, 8, 16), cfg), '2026-10-09');
  // Friday after cutoff -> Monday (Sat is working day!)
  assert.equal(orderDateKey(d(2026, 10, 9, 16), cfg), '2026-10-10');
  // Saturday after cutoff -> Monday (Sun skipped)
  assert.equal(orderDateKey(d(2026, 10, 10, 16), cfg), '2026-10-12');
  console.log('✓ testOrderDateKeyCutoff');
}

// ---------------------------------------------------------------------------
// dispatchDateKey
// ---------------------------------------------------------------------------
function testDispatchDateKey() {
  const cfg = DELIVERY_CONFIG;
  // processingDays = 0 -> same as order date
  assert.equal(dispatchDateKey(d(2026, 10, 8, 10), cfg), '2026-10-08');
  // after cutoff -> next working day
  assert.equal(dispatchDateKey(d(2026, 10, 8, 16), cfg), '2026-10-09');
  console.log('✓ testDispatchDateKey');
}

// ---------------------------------------------------------------------------
// earliestDeliveryKey / latestDeliveryKey
// ---------------------------------------------------------------------------
function testDeliveryKeys() {
  const cfg = DELIVERY_CONFIG;
  // Mon 10:00 -> earliest = Wed, latest = Thu (processing 0, min 1, max 2)
  // Wait: Mon 10:00 is before cutoff, order = Mon, dispatch = Mon, +1 = Tue, +2 = Wed
  // But wait: Mon is 2026-10-12, Tue is 2026-10-13
  const mon = d(2026, 10, 12, 10);
  assert.equal(earliestDeliveryKey(mon, cfg), '2026-10-13');
  assert.equal(latestDeliveryKey(mon, cfg), '2026-10-14');
  console.log('✓ testDeliveryKeys');
}

// ---------------------------------------------------------------------------
// formatDateKey
// ---------------------------------------------------------------------------
function testFormatDateKey() {
  assert.equal(formatDateKey('2026-10-08'), 'Oct 08');
  assert.equal(formatDateKey('2026-12-01'), 'Dec 01');
  assert.equal(formatDateKey('2027-01-01'), 'Jan 01');
  assert.equal(formatDateKey('2026-03-06'), 'Mar 06');
  console.log('✓ testFormatDateKey');
}

// ---------------------------------------------------------------------------
// formatDateRange
// ---------------------------------------------------------------------------
function testFormatDateRange() {
  // Same month
  assert.equal(formatDateRange('2026-10-09', '2026-10-10'), 'Oct 09 - 10');
  // Cross month
  assert.equal(formatDateRange('2026-10-30', '2026-11-01'), 'Oct 30 - Nov 01');
  // Same day
  assert.equal(formatDateRange('2026-10-09', '2026-10-09'), 'Oct 09');
  // Year rollover
  assert.equal(formatDateRange('2026-12-31', '2027-01-04'), 'Dec 31 - Jan 04');
  console.log('✓ testFormatDateRange');
}

// ---------------------------------------------------------------------------
// formatHeadline
// ---------------------------------------------------------------------------
function testFormatHeadline() {
  const cfg = DELIVERY_CONFIG;
  // Before cutoff
  const h1 = formatHeadline(d(2026, 10, 8, 10), cfg);
  assert.ok(h1.includes('Order today'));
  assert.ok(h1.includes('1-2 business days'));
  // After cutoff -> order date becomes next working day
  const h2 = formatHeadline(d(2026, 10, 8, 16), cfg);
  assert.ok(h2.includes('Order Oct 09'));
  assert.ok(h2.includes('1-2 business days'));
  // Single day range
  const singleCfg = { ...cfg, minDeliveryDays: 1, maxDeliveryDays: 1 };
  const h3 = formatHeadline(d(2026, 10, 8, 10), singleCfg);
  assert.ok(h3.includes('1 business day'));
  // With processing days
  const procCfg = { ...cfg, processingDays: 2 };
  const h4 = formatHeadline(d(2026, 10, 8, 10), procCfg);
  assert.ok(h4.includes('process in 2 days'));
  console.log('✓ testFormatHeadline');
}

// ---------------------------------------------------------------------------
// getDeliveryEstimate - integration
// ---------------------------------------------------------------------------
function testGetDeliveryEstimate() {
  const est = getDeliveryEstimate(d(2026, 10, 8, 10));
  assert.ok(est.headline.includes('Order today'));
  assert.ok(est.dateRange.includes('-'));
  assert.equal(est.steps.length, 3);
  assert.equal(est.steps[0].key, 'confirmed');
  assert.equal(est.steps[1].key, 'processing');
  assert.equal(est.steps[2].key, 'delivered');
  assert.ok(est.isOrderToday);

  // After cutoff
  const est2 = getDeliveryEstimate(d(2026, 10, 8, 16));
  assert.ok(!est2.isOrderToday);
  assert.ok(est2.headline.includes('Order Oct 09'));

  // Holiday week
  const est3 = getDeliveryEstimate(d(2026, 12, 24, 10));
  assert.ok(est3.dateRange.includes('Dec 29'));

  // Year rollover
  const est4 = getDeliveryEstimate(d(2026, 12, 30, 10));
  assert.ok(est4.dateRange.includes('Jan'));
  console.log('✓ testGetDeliveryEstimate');
}

// ---------------------------------------------------------------------------
// Run all tests
// ---------------------------------------------------------------------------
function runTests() {
  console.log('\n=== Running deliveryEstimate tests ===\n');
  testConfig();
  testIsWorkingDay();
  testNextDay();
  testAddWorkingDaysWeekends();
  testAddWorkingDaysHolidays();
  testAddWorkingDaysRollover();
  testOrderDateKeyCutoff();
  testDispatchDateKey();
  testDeliveryKeys();
  testFormatDateKey();
  testFormatDateRange();
  testFormatHeadline();
  testGetDeliveryEstimate();
  console.log('\n=== All tests passed ===\n');
}

runTests();