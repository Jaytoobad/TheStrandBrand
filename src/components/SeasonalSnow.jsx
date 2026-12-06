/* ============================================================================
   SeasonalSnow — gentle falling snow (Christmas) or champagne confetti
   (New Year) on a fixed canvas. Never captures clicks, pauses when the tab
   is hidden and is skipped entirely for visitors who prefer reduced motion.
   ============================================================================ */
import { useEffect, useRef } from 'react';
import { useSeasonalTheme } from '../hooks/useSeasonalTheme';

const CONFETTI_COLORS = ['#d8b560', '#f1e2b0', '#c9d1dc', '#ffffff', '#e7c9a9', '#9fb4d6'];

function particleCount(width, height) {
  const base = Math.round((width * height) / 24000);
  const cores = navigator.hardwareConcurrency || 4;
  return Math.max(22, Math.min(cores <= 2 ? 34 : 64, base));
}

/**
 * Gentle falling snow (Christmas) or champagne confetti (New Year) on a fixed
 * canvas. It never captures clicks, pauses when the tab is hidden and is
 * skipped entirely for visitors who prefer reduced motion.
 */
export default function SeasonalSnow() {
  const { season } = useSeasonalTheme();
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || season === 'none') return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reduceMotion.matches) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isSnow = season === 'christmas';
    let width = 0;
    let height = 0;
    let dpr = 1;
    const particles = [];
    let raf = 0;
    let last = 0;

    const spawn = (randomY) => {
      const r = isSnow ? 1.4 + Math.random() * 2.8 : 2.2 + Math.random() * 3;
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : -10 - Math.random() * 40,
        r,
        vy: isSnow ? 14 + r * 7 + Math.random() * 10 : 22 + Math.random() * 26,
        drift: 6 + Math.random() * 14,
        phase: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 4,
        angle: Math.random() * Math.PI,
        color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
      };
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const target = particleCount(width, height);
      if (particles.length > target) particles.length = target;
      while (particles.length < target) particles.push(spawn(true));
    };

    const draw = (time) => {
      const dt = Math.min((time - last) / 1000 || 0.016, 0.05);
      last = time;
      ctx.clearRect(0, 0, width, height);

      for (const p of particles) {
        p.phase += dt * 0.9;
        p.angle += p.spin * dt;
        p.y += p.vy * dt;
        p.x += Math.sin(p.phase) * p.drift * dt;

        if (p.y > height + 12) Object.assign(p, spawn(false));
        if (p.x < -12) p.x = width + 12;
        if (p.x > width + 12) p.x = -12;

        if (isSnow) {
          ctx.shadowColor = 'rgba(40, 70, 62, 0.35)';
          ctx.shadowBlur = 4;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.shadowBlur = 0;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          ctx.fillStyle = p.color;
          ctx.globalAlpha = 0.9;
          ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r);
          ctx.restore();
        }
      }
      raf = window.requestAnimationFrame(draw);
    };

    const start = () => {
      if (raf || document.hidden) return;
      last = performance.now();
      raf = window.requestAnimationFrame(draw);
    };
    const stop = () => {
      if (raf) window.cancelAnimationFrame(raf);
      raf = 0;
    };
    const onVisibility = () => (document.hidden ? stop() : start());
    const onMotionChange = () => {
      if (reduceMotion.matches) {
        stop();
        ctx.clearRect(0, 0, width, height);
      } else {
        start();
      }
    };

    resize();
    start();
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);
    reduceMotion.addEventListener('change', onMotionChange);

    return () => {
      stop();
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
      reduceMotion.removeEventListener('change', onMotionChange);
      ctx.clearRect(0, 0, width, height);
    };
  }, [season]);

  if (season === 'none') return null;
  return <canvas ref={canvasRef} className="sbc-snow" aria-hidden="true" />;
}
