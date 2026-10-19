import { Link } from 'react-router-dom';
import { formatCategoryName } from '../config/siteConfig';
import useScrollRail from '../hooks/useScrollRail';
import { THUMB_WIDTH, imageFallback, thumbUrl } from '../lib/imageUrl';

const PLACEHOLDER = '/assets/placeholder-category.jpg';

// Swipeable row of category tiles. Phones show one and a half tiles (so it's
// obvious there's more to swipe); larger screens show three or four with arrow
// buttons. A thin gold bar shows how far along the row you are.
export default function CategoryCarousel({ categories, loading }) {
  // Coerce null/undefined to []: the Home page passes the result of
  // fetchCategories(), which is null when the categories table is empty, and
  // `.length` below threw "Cannot read properties of null" on the homepage.
  const safeCategories = categories || [];
  const items = loading ? Array.from({ length: 4 }) : safeCategories;
  const { ref, canPrev, canNext, progress, visible, scrollByPage } = useScrollRail(items.length);
  const scrollable = canPrev || canNext;

  function handleKeyDown(e) {
    if (e.key === 'ArrowRight') { e.preventDefault(); scrollByPage(1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); scrollByPage(-1); }
  }

  if (!loading && safeCategories.length === 0) return null;

  return (
    <div className="category-carousel">
      <div
        ref={ref}
        className="category-rail"
        role="region"
        aria-roledescription="carousel"
        aria-label="Shop by category"
        tabIndex={0}
        onKeyDown={handleKeyDown}
      >
        {loading
          ? items.map((_, i) => <div key={i} className="skeleton category-skeleton" aria-hidden="true" />)
          : safeCategories.map((c, i) => (
            <Link
              key={c.id}
              to={`/shop?category=${c.slug}`}
              className="category-tile"
              aria-label={`${formatCategoryName(c.name)}, category ${i + 1} of ${safeCategories.length}`}
            >
              <img
                src={thumbUrl(c.image_url) || PLACEHOLDER}
                alt=""
                referrerPolicy="no-referrer"
                loading={i < 4 ? 'eager' : 'lazy'}
                decoding="async"
                width={THUMB_WIDTH}
                height={Math.round(THUMB_WIDTH * 4 / 3)}
                onError={imageFallback(c.image_url, PLACEHOLDER)}
              />
              <span className="category-tile-index" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
              <span className="category-tile-body">
                <span className="category-tile-name">{formatCategoryName(c.name)}</span>
                <span className="category-tile-cta" aria-hidden="true">Shop now →</span>
              </span>
            </Link>
          ))}
      </div>

      {!loading && scrollable && (
        <div className="category-carousel-controls">
          <div className="category-progress" aria-hidden="true">
            <span style={{ width: `${visible * 100}%`, transform: `translateX(${(progress * (1 - visible) / visible) * 100}%)` }} />
          </div>
          <div className="category-arrows">
            <button type="button" className="carousel-arrow" onClick={() => scrollByPage(-1)} disabled={!canPrev} aria-label="Previous categories">←</button>
            <button type="button" className="carousel-arrow" onClick={() => scrollByPage(1)} disabled={!canNext} aria-label="Next categories">→</button>
          </div>
        </div>
      )}
    </div>
  );
}
