// Shared admin pager.
//
// One component, used by every admin tab (categories, products, orders,
// customers, inventory). It is deliberately small and dependency-free: prev /
// next buttons, a compact page-number strip with an ellipsis, and an optional
// page-size selector. It does not know how rows are fetched — the page just
// calls onChange(page, pageSize) and the parent decides what to load.
//
// Props:
//   page        current 1-based page
//   totalPages  total page count (0 when nothing is loaded)
//   pageSize    current rows per page
//   sizeOptions array of allowed page sizes, e.g. [10, 25, 50]
//   onChange(page, pageSize)  called whenever the user picks a page or size
//   disabled    grey out controls while a fetch is in flight

const SKELETON_PAGES = 5;

// Builds the list of page numbers to render, with a gap marker between
// non-adjacent pages. [1, '…', 9, 10] instead of printing every number once a
// tab holds hundreds of rows.
function pageList(page, totalPages) {
  if (totalPages <= 1) return [];
  const out = [];
  const around = 1; // pages either side of the current one
  for (let i = 1; i <= totalPages; i += 1) {
    if (i === 1 || i === totalPages || (i >= page - around && i <= page + around)) {
      out.push(i);
    } else if (out[out.length - 1] !== '…') {
      out.push('…');
    }
  }
  return out;
}

export default function AdminPagination({ page, totalPages, pageSize, sizeOptions, onChange, disabled }) {
  const pages = pageList(page, totalPages);
  const canPrev = page > 1;
  const canNext = page < totalPages;

  if (totalPages <= 1 && !sizeOptions) return null;

  return (
    <div className="admin-pagination">
      {sizeOptions && (
        <label className="admin-pagination-size">
          <span>Per page</span>
          <select
            value={pageSize}
            disabled={disabled}
            onChange={(e) => onChange(1, Number(e.target.value))}
          >
            {sizeOptions.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      )}

      <div className="admin-pagination-controls">
        <button
          type="button"
          className="btn btn-sm btn-outline"
          disabled={!canPrev || disabled}
          onClick={() => onChange(page - 1, pageSize)}
          aria-label="Previous page"
        >
          ‹ Prev
        </button>

        {pages.map((p, i) =>
          p === '…' ? (
            <span key={`gap-${i}`} className="admin-pagination-ellipsis" aria-hidden="true">…</span>
          ) : (
            <button
              key={p}
              type="button"
              className={`btn btn-sm ${p === page ? 'btn-primary' : 'btn-outline'}`}
              disabled={disabled}
              onClick={() => onChange(p, pageSize)}
              aria-current={p === page ? 'page' : undefined}
            >
              {p}
            </button>
          )
        )}

        <button
          type="button"
          className="btn btn-sm btn-outline"
          disabled={!canNext || disabled}
          onClick={() => onChange(page + 1, pageSize)}
          aria-label="Next page"
        >
          Next ›
        </button>
      </div>

      <span className="admin-pagination-status" aria-live="polite">
        {totalPages === 0 ? 'No rows' : `Page ${page} of ${totalPages}`}
      </span>
    </div>
  );
}

// A row of placeholder table rows, shown while a page is loading so the admin
// sees a table skeleton rather than a spinner under the header.
export function PaginationSkeleton({ count = SKELETON_PAGES, colSpan }) {
  return (
    <tbody>
      {Array.from({ length: count }).map((_, i) => (
        <tr key={i} className="is-loading">
          <td colSpan={colSpan}>
            <span className="skeleton" style={{ display: 'inline-block', width: '60%' }} />
          </td>
        </tr>
      ))}
    </tbody>
  );
}