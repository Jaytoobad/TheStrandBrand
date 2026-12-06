/* ============================================================================
   SeasonalLights — a swag of fairy lights hanging from the bottom edge of the
   header. Pure CSS, decorative.
   ============================================================================ */
import { useSeasonalTheme } from '../hooks/useSeasonalTheme';

const BULBS = 30;

export function SeasonalLights() {
  const { isSeasonal } = useSeasonalTheme();
  if (!isSeasonal) return null;

  return (
    <ul className="sbc-lights" aria-hidden="true">
      {Array.from({ length: BULBS }, (_, i) => (
        <li key={i} style={{ animationDelay: `${(i % 6) * 0.45}s` }} />
      ))}
    </ul>
  );
}
