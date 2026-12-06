/* ============================================================================
   SeasonalThemeProvider — wraps the app with seasonal theme context.
   - Works out the active season from the UTC calendar.
   - Switches the theme off on admin/payment/account routes.
   - Writes data-season / data-season-phase on <html> before the first paint.
   - Re-checks at the next UTC midnight so an open tab flips on time.
   ============================================================================ */
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  getActiveSeason,
  getDaysUntilChristmas,
  getNewYearLabel,
  getSeasonPhase,
  isThemeSuppressedPath,
  msUntilNextUtcMillnight,
  readPreviewSeason,
} from '../lib/season';

const SeasonalThemeContext = createContext(null);

/**
 * Single source of truth for the seasonal theme.
 */
export function SeasonalThemeProvider({ children }) {
  const { pathname } = useLocation();
  const [now, setNow] = useState(() => new Date());
  // Captured once so a preview survives in-app navigation.
  const [preview] = useState(() =>
    typeof window === 'undefined' ? null : readPreviewSeason(window.location.search),
  );

  useEffect(() => {
    const timer = window.setTimeout(() => setNow(new Date()), msUntilNextUtcMillnight(now) + 1000);
    const refresh = () => setNow(new Date());
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [now]);

  const value = useMemo(() => {
    const calendarSeason = preview ?? getActiveSeason(now);
    const season = isThemeSuppressedPath(pathname) ? 'none' : calendarSeason;
    return {
      season,
      phase: getSeasonPhase(season, now),
      isSeasonal: season !== 'none',
      isPreview: preview !== null,
      daysUntilChristmas: getDaysUntilChristmas(now),
      newYear: getNewYearLabel(now),
      now,
    };
  }, [now, pathname, preview]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    if (value.season === 'none') {
      delete root.dataset.season;
      delete root.dataset.seasonPhase;
    } else {
      root.dataset.season = value.season;
      root.dataset.seasonPhase = value.phase;
    }
    return () => {
      delete root.dataset.season;
      delete root.dataset.seasonPhase;
    };
  }, [value.season, value.phase]);

  return (
    <SeasonalThemeContext.Provider value={value}>
      {children}
    </SeasonalThemeContext.Provider>
  );
}

export default SeasonalThemeProvider;
export { SeasonalThemeContext };
