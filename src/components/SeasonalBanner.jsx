/* ============================================================================
   SeasonalBanner — top banner shown when a seasonal theme is active.
   ============================================================================ */
import { Link } from 'react-router-dom';
import { useSeasonalTheme } from '../hooks/useSeasonalTheme';
import { getSeasonCopy } from '../lib/season-copy';

export function SeasonalBanner() {
  const { season, phase, daysUntilChristmas, newYear } = useSeasonalTheme();
  if (season === 'none') return null;

  const copy = getSeasonCopy({ season, phase, daysUntilChristmas, newYear });

  return (
    <div className="sbc-top-banner" role="region" aria-label="Seasonal announcement">
      <span className="sbc-top-banner__star" aria-hidden="true">
        ✦
      </span>
      <span className="sbc-top-banner__text">{copy.bannerText}</span>
      <Link to="/book" className="sbc-top-banner__link">
        {copy.bannerCta} <span aria-hidden="true">→</span>
      </Link>
      <span className="sbc-top-banner__star" aria-hidden="true">
        ✦
      </span>
    </div>
  );
}
