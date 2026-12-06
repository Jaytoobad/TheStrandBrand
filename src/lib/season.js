/* ============================================================================
   Seasonal theme logic
   - Work out the active season from UTC date (Christmas, New Year, none)
   - Derive phase, days-until values, and new-year label
   - Read the ?previewSeason= query param for testing
   - Detect admin/payment routes where the theme must be suppressed
   ============================================================================ */

export function getActiveSeason(now = new Date()) {
  const month = now.getUTCMonth(); // 0 = Jan, 11 = Dec
  const date = now.getUTCDate();

  // Christmas: 1 Dec – 31 Dec
  if (month === 11) return 'christmas';
  // New Year: 1 Jan – 7 Jan
  if (month === 0 && date <= 7) return 'newyear';
  return null;
}

export function getSeasonPhase(season, now = new Date()) {
  if (season === 'christmas') {
    const start = new Date(Date.UTC(now.getUTCFullYear(), 11, 1));
    const elapsed = Math.max(0, now - start);
    const days = Math.floor(elapsed / (1000 * 60 * 60 * 24));
    if (days < 7) return 'early';
    if (days < 14) return 'mid';
    if (days < 21) return 'late';
    return 'eve';
  }
  if (season === 'newyear') {
    const days = now.getUTCDate();
    if (days <= 2) return 'eve';
    if (days <= 4) return 'day';
    return 'after';
  }
  return null;
}

export function getDaysUntilChristmas(now = new Date()) {
  const year = now.getUTCFullYear();
  const christmas = new Date(Date.UTC(year, 11, 25));
  let diff = christmas - now;
  if (diff < 0) {
    // Already passed, count to next year's Christmas
    const nextChristmas = new Date(Date.UTC(year + 1, 11, 25));
    diff = nextChristmas - now;
  }
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

export function getNewYearLabel(now = new Date()) {
  return now.getUTCFullYear() + 1;
}

export function msUntilNextUtcMillnight(now = new Date()) {
  const next = new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0, 0, 0, 0
  ));
  return next - now;
}

export function readPreviewSeason(search) {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(search || window.location.search);
  const v = params.get('previewSeason');
  if (v === 'christmas' || v === 'newyear' || v === 'none') return v;
  return null;
}

/* Paths where the seasonal theme must never appear */
export function isThemeSuppressedPath(pathname) {
  return (
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname.startsWith('/pay/') ||
    pathname.startsWith('/account/')
  );
}

/* Storage key for the "already seen greeting" flag, per season and day */
export function greetingStorageKey(season, now = new Date()) {
  const day = now.getUTCDate();
  const month = now.getUTCMonth();
  const year = now.getUTCFullYear();
  return `styledbyc_greeting_seen_${season}_${year}-${month}-${day}`;
}

export function hasSeenGreeting(storageKey) {
  if (typeof window === 'undefined') return false;
  try {
    return sessionStorage.getItem(storageKey) === 'true';
  } catch {
    return false;
  }
}

export function markGreetingSeen(storageKey) {
  try {
    sessionStorage.setItem(storageKey, 'true');
  } catch { /* no storage available — treat as not seen next time */ }
}

export function isPreviewActive(search) {
  return readPreviewSeason(search) !== null;
}
