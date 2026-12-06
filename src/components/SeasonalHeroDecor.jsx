/* ============================================================================
   SeasonalHeroDecor — decorations that sit behind the hero content.
   Hidden from assistive tech.
   ============================================================================ */
import { useSeasonalTheme } from '../hooks/useSeasonalTheme';
import { Bauble, Sparkle } from './SeasonalArt';

const SPARKLES = [
  { left: '6%', top: '22%', size: 12, delay: 0 },
  { left: '14%', top: '68%', size: 9, delay: 1.1 },
  { left: '31%', top: '14%', size: 10, delay: 2.2 },
  { left: '47%', top: '82%', size: 8, delay: 0.6 },
  { left: '58%', top: '18%', size: 12, delay: 1.7 },
  { left: '71%', top: '74%', size: 10, delay: 2.8 },
  { left: '88%', top: '46%', size: 9, delay: 0.3 },
  { left: '94%', top: '86%', size: 12, delay: 1.4 },
];

export function SeasonalHeroDecor() {
  const { season, newYear } = useSeasonalTheme();
  if (season === 'none') return null;

  return (
    <div className="sbc-hero-decor" aria-hidden="true">
      {SPARKLES.map((s, i) => (
        <Sparkle
          key={i}
          size={s.size}
          className="sbc-hero-sparkle"
          style={{ left: s.left, top: s.top, animationDelay: `${s.delay}s` }}
        />
      ))}

      {season === 'christmas' ? (
        <>
          <Bauble color="#c0283f" shade="#6e1020" size={38} string={46} className="sbc-bauble sbc-bauble--a" />
          <Bauble color="#e2c06a" shade="#8a6a1f" size={30} string={96} className="sbc-bauble sbc-bauble--b" />
          <Bauble color="#2f8f63" shade="#0f3b2c" size={34} string={22} className="sbc-bauble sbc-bauble--c" />
          <Bauble color="#c0283f" shade="#6e1020" size={28} string={70} className="sbc-bauble sbc-bauble--d" />
          <Bauble color="#e2c06a" shade="#8a6a1f" size={34} string={34} className="sbc-bauble sbc-bauble--e" />
        </>
      ) : (
        <span className="sbc-hero-year">{newYear}</span>
      )}
    </div>
  );
}
