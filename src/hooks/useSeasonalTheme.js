/* ============================================================================
   Seasonal theme hook — reads the active season from theme context.
   ============================================================================ */
import { useContext } from 'react';
import { SeasonalThemeContext } from '../components/SeasonalThemeProvider';

export function useSeasonalTheme() {
  const context = useContext(SeasonalThemeContext);
  if (context === undefined) {
    throw new Error('useSeasonalTheme must be used within a SeasonalThemeProvider');
  }
  return context;
}
