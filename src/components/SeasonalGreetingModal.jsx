/* ============================================================================
   SeasonalGreetingModal — festive welcome card, shown once per visitor per
   season on public landing pages. It never appears on booking, payment or
   admin routes, so it can't interrupt a task.
   ============================================================================ */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSeasonalTheme } from '../hooks/useSeasonalTheme';
import {
  greetingStorageKey,
  hasSeenGreeting,
  isThemeSuppressedPath,
  markGreetingSeen,
} from '../lib/season';
import { getSeasonCopy } from '../lib/season-copy';
import { CardGarland, Snowflake, Sparkle } from './SeasonalArt';

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function SeasonalGreetingModal() {
  const { season, phase, isPreview, daysUntilChristmas, newYear, now } = useSeasonalTheme();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const dialogRef = useRef(null);
  const returnFocusRef = useRef(null);
  // Open at most once per page load, so closing it (even in preview) never brings it back.
  const shownRef = useRef(false);

  const suppressed = season === 'none' || isThemeSuppressedPath(pathname);
  const storageKey = greetingStorageKey(season, now);

  // Decide whether to open, a moment after the page settles.
  useEffect(() => {
    if (suppressed || shownRef.current) return;
    if (!isPreview && hasSeenGreeting(storageKey)) return;

    const timer = window.setTimeout(() => {
      shownRef.current = true;
      returnFocusRef.current = document.activeElement;
      setIsOpen(true);
      if (!isPreview) markGreetingSeen(storageKey);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [suppressed, isPreview, storageKey]);

  // Close if the visitor navigates somewhere the card shouldn't be.
  useEffect(() => {
    if (suppressed) setIsOpen(false);
  }, [suppressed]);

  const close = useCallback(() => {
    setIsOpen(false);
    returnFocusRef.current?.focus?.();
  }, []);

  // Lock page scroll and move focus into the dialog while it is open.
  useEffect(() => {
    if (!isOpen) return;
    document.body.classList.add('sbc-modal-open');
    dialogRef.current?.querySelector('.sbc-modal-cta')?.focus();
    return () => document.body.classList.remove('sbc-modal-open');
  }, [isOpen]);

  // Escape closes; Tab stays inside the dialog.
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        close();
        return;
      }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const items = Array.from(dialogRef.current.querySelectorAll(FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, close]);

  if (suppressed || !isOpen) return null;

  const copy = getSeasonCopy({ season, phase, daysUntilChristmas, newYear });

  return (
    <div className="sbc-modal-backdrop" onClick={close} role="presentation">
      <div
        ref={dialogRef}
        className="sbc-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sbc-seasonal-title"
        aria-describedby="sbc-seasonal-body"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sbc-modal-snow" aria-hidden="true" />
        <CardGarland season={season} />

        <button type="button" className="sbc-modal-close" onClick={close} aria-label="Close">
          ×
        </button>

        <div className="sbc-modal-content">
          <span className="sbc-modal-eyebrow">
            <Sparkle size={9} /> {copy.eyebrow} <Sparkle size={9} />
          </span>
          <h2 id="sbc-seasonal-title" className="sbc-modal-title">
            {copy.title}
          </h2>
          <p className="sbc-modal-subtitle">{copy.subtitle}</p>

          <div className="sbc-modal-divider" aria-hidden="true">
            <span />
            {season === 'christmas' ? <Snowflake size={16} /> : <Sparkle size={12} />}
            <span />
          </div>

          <p id="sbc-seasonal-body" className="sbc-modal-body">
            {copy.body}
          </p>

          <span className="sbc-modal-pill">{copy.pill}</span>

          <div className="sbc-modal-actions">
            <button
              type="button"
              className="sbc-modal-cta"
              onClick={() => {
                setIsOpen(false);
                navigate('/book');
              }}
            >
              {copy.primaryCta}
            </button>
            <button type="button" className="sbc-modal-skip" onClick={close}>
              {copy.secondaryCta}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
