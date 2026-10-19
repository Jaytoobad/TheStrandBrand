import { useEffect, useMemo, useState } from 'react';
import { fetchInventoryPaged, updateProductStock, updateVariantStock } from '../../services/admin';
import { useToast } from '../../context/ToastContext';
import { formatMoney } from '../../config/siteConfig';
import { isSoldByLength, lengthLabel } from '../../lib/pricing';
import LoadError from '../components/LoadError';
import AdminPagination, { PaginationSkeleton } from '../components/AdminPagination';

const PAGE_SIZE = 25;

export default function AdminInventory() {
  // `products` is the current page; `allVariants` is the FULL variant list.
  // Variants are kept in full because a sold-by-length product's stock/status is
  // derived from the sum of its lengths, so every variant row is needed to render
  // any page of products correctly — paging the variants would make the products
  // table inconsistent.
  const [products, setProducts] = useState([]);
  const [allVariants, setAllVariants] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  // Stock boxes are controlled drafts. Remounting an input with defaultValue +
  // key={stock} whenever a save refetched the list made rapid edits revert.
  const [stockDrafts, setStockDraft] = useState({});
  const { showToast } = useToast();

  function load(p = page) {
    setLoadError(false);
    setLoading(true);
    fetchInventoryPaged({ page: p, pageSize: PAGE_SIZE })
      .then(({ rows, total: t, variants }) => { setProducts(rows); setTotal(t); setAllVariants(variants); })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }
  useEffect(() => { load(1); }, []);

  // A sold-by-length product holds no stock of its own, so its own row is not the
  // number to edit or trust: the stock is the sum of its lengths. Grouping the
  // variants once here keeps the products table honest.
  const lengthsByProduct = useMemo(() => {
    const map = new Map();
    for (const v of allVariants) {
      if (!map.has(v.product_id)) map.set(v.product_id, []);
      map.get(v.product_id).push(v);
    }
    return map;
  }, [allVariants]);

  function lengthTotals(productId) {
    const lengths = lengthsByProduct.get(productId) || [];
    return {
      count: lengths.length,
      units: lengths.reduce((sum, v) => sum + (Number(v.stock) || 0), 0),
      soldOutLengths: lengths.filter((v) => Number(v.stock) <= 0).length,
    };
  }

  // Saves on blur, and only when the number actually changed.
  async function handleProductStock(p, value) {
    const stock = Math.max(0, Math.floor(Number(value) || 0));
    if (stock === p.stock) return;
    try { await updateProductStock(p.id, stock); showToast(`Stock updated for ${p.name}`); load(); } catch { showToast('Could not update stock.', 'error'); }
  }
  async function handleVariantStock(v, value) {
    const stock = Math.max(0, Math.floor(Number(value) || 0));
    if (stock === v.stock) {
      // Nothing changed, so drop the draft rather than leaving a stale number behind.
      setStockDraft((d) => { const next = { ...d }; delete next[v.id]; return next; });
      return;
    }
    try {
      await updateVariantStock(v.id, stock);
      setStockDraft((d) => { const next = { ...d }; delete next[v.id]; return next; });
      showToast('Stock updated');
      load();
    } catch { showToast('Could not update stock.', 'error'); }
  }

  // Don't return <PageLoader /> on every page turn — the table header stays and
  // the rows show a skeleton instead, so the admin keeps their place.
  if (loadError && products.length === 0) return <LoadError what="inventory" onRetry={() => load(1)} />;

  return (
    <div>
      <div className="admin-header"><h1>Inventory</h1></div>

      {loadError && <LoadError what="inventory" onRetry={() => load(1)} />}

      <p className="admin-page-hint">Type a new number and click away to save.</p>
      <h3 className="admin-table-title">Products</h3>
      <div className="data-table-wrap admin-table-gap">
        <table className="data-table is-stacked">
          <thead><tr><th>Product</th><th>Stock</th><th>Status</th></tr></thead>
          {loading ? (
            <PaginationSkeleton colSpan={3} />
          ) : (
            <tbody>
{products.map((p) => {
                const byLength = isSoldByLength(p);
                const totals = lengthTotals(p.id);
                // Without any lengths yet the merchant has not finished setting the
                // product up, which is different from being out of stock.
                const missingLengths = byLength && totals.count === 0;
                const soldOut = byLength ? totals.units <= 0 : p.stock === 0;
                const low = byLength ? totals.units > 0 && totals.units <= 5 : p.stock > 0 && p.stock <= 5;

                return (
                  <tr key={p.id}>
                    <td className="cell-primary">{p.name}</td>
                    <td data-label="Stock">
                      {byLength ? (
                        <span className="stock-derived">
                          {missingLengths ? <span className="cell-muted">No lengths set</span> : `${totals.units} across ${totals.count} length${totals.count === 1 ? '' : 's'}`}
                        </span>
                      ) : (
                        <input className="stock-input" type="number" min="0" inputMode="numeric" aria-label={`Stock for ${p.name}`} defaultValue={p.stock} key={p.stock} onBlur={(e) => handleProductStock(p, e.target.value)} />
                      )}
                    </td>
                    <td data-label="Status">
                      {missingLengths ? <span className="admin-pill is-bad">Needs lengths</span>
                        : p.allow_preorder ? <span className="admin-pill is-neutral">Made to order</span>
                        : soldOut ? <span className="admin-pill is-bad">Out of stock</span>
                        : low ? <span className="admin-pill is-warn">Low stock</span>
                        : <span className="admin-pill is-good">In stock</span>}
                      {byLength && totals.soldOutLengths > 0 && !missingLengths && (
                        <span className="cell-muted stock-note">
                          {totals.soldOutLengths} length{totals.soldOutLengths === 1 ? '' : 's'} sold out
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          )}
        </table>
        {products.length === 0 && !loading && <p className="empty-state">No products yet.</p>}
      </div>

      <AdminPagination
        page={page}
        totalPages={Math.max(1, Math.ceil(total / PAGE_SIZE))}
        pageSize={PAGE_SIZE}
        sizeOptions={[10, 25, 50]}
        onChange={(p) => { setPage(p); load(p); }}
        disabled={loading}
      />

      <h3 className="admin-table-title">Variants</h3>
      <div className="data-table-wrap">
        <table className="data-table is-stacked">
          <thead><tr><th>Product</th><th>Option</th><th>Price</th><th>Stock</th></tr></thead>
          <tbody>
            {allVariants.map((v) => (
              <tr key={v.id}>
                <td className="cell-primary">{v.products?.name}</td>
                <td data-label="Option">{v.option_name}: {/length/i.test(v.option_name || '') ? lengthLabel(v) : v.option_value}</td>
                <td data-label="Price">
                  {v.price != null ? formatMoney(v.price) : <span className="cell-muted">—</span>}
                </td>
                <td data-label="Stock"><input className="stock-input" type="number" min="0" inputMode="numeric" aria-label={`Stock for ${v.products?.name} ${lengthLabel(v)}`} value={stockDrafts[v.id] ?? v.stock} onChange={(e) => setStockDraft((d) => ({ ...d, [v.id]: e.target.value }))} onBlur={(e) => handleVariantStock(v, e.target.value)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {allVariants.length === 0 && <p className="empty-state">No product variants yet.</p>}
      </div>
    </div>
  );
}
