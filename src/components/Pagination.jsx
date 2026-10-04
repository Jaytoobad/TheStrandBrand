/**
 * Page navigation for long product listings.
 *
 * Renders every page when the count is small, and collapses the middle into
 * gaps once a customer is deep into a long catalogue so the control never grows
 * wider than its container.
 */

function buildItems(page, pageCount) {
  const wanted = new Set([1, pageCount, page, page - 1, page + 1]);
  const pages = [...wanted].filter((p) => p >= 1 && p <= pageCount).sort((a, b) => a - b);

  const items = [];
  let previous = 0;
  for (const p of pages) {
    if (previous && p - previous > 1) items.push({ type: 'gap', key: `gap-${p}` });
    items.push({ type: 'page', key: `page-${p}`, page: p });
    previous = p;
  }
  return items;
}

export default function Pagination({ page, pageCount, onPageChange }) {
  if (pageCount <= 1) return null;

  const items = buildItems(page, pageCount);
  const atStart = page <= 1;
  const atEnd = page >= pageCount;

  return (
    <nav className="pagination" aria-label="Product pages">
      <button
        type="button"
        className="pagination-step"
        onClick={() => onPageChange(page - 1)}
        disabled={atStart}
        aria-label="Previous page"
      >
        <span aria-hidden="true">&larr;</span> Prev
      </button>

      <ul className="pagination-pages">
        {items.map((item) =>
          item.type === 'gap' ? (
            <li key={item.key} className="pagination-gap" aria-hidden="true">&hellip;</li>
          ) : (
            <li key={item.key}>
              <button
                type="button"
                className={`pagination-page${item.page === page ? ' is-current' : ''}`}
                onClick={() => onPageChange(item.page)}
                aria-label={`Page ${item.page}`}
                aria-current={item.page === page ? 'page' : undefined}
              >
                {item.page}
              </button>
            </li>
          )
        )}
      </ul>

      <button
        type="button"
        className="pagination-step"
        onClick={() => onPageChange(page + 1)}
        disabled={atEnd}
        aria-label="Next page"
      >
        Next <span aria-hidden="true">&rarr;</span>
      </button>

      <p className="visually-hidden" aria-live="polite">
        Page {page} of {pageCount}
      </p>
    </nav>
  );
}