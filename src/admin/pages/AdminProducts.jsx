import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchAllProducts, setProductActive, generateMissingThumbnails } from '../../services/admin';
import { formatMoney, formatCategoryName } from '../../config/siteConfig';
import { displayPrice, isSoldByLength, pricedVariants, totalStock } from '../../lib/pricing';
import { useToast } from '../../context/ToastContext';
import PageLoader from '../../components/PageLoader';
import LoadError from '../components/LoadError';

export default function AdminProducts() {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [thumbProgress, setThumbProgress] = useState(null);
  const { showToast } = useToast();

  function load() {
    setLoadError(false);
    fetchAllProducts()
      .then(setProducts)
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }

  useEffect(load, []);

  async function toggleActive(p) {
    try {
      await setProductActive(p.id, !p.is_active);
      load();
    } catch {
      showToast('Could not update product.', 'error');
    }
  }

  async function handleGenerateThumbnails() {
    setThumbProgress({ processed: 0, total: 0, created: 0, existed: 0, failed: 0, details: [] });
    try {
      const summary = await generateMissingThumbnails(setThumbProgress);
      const msg = `Thumbnails: ${summary.created} created, ${summary.existed} already existed, ${summary.failed} failed.`;
      showToast(msg, summary.failed ? 'warning' : 'success');
    } catch (err) {
      showToast('Thumbnail generation failed: ' + err.message, 'error');
    } finally {
      // Keep progress visible for a moment, then clear
      setTimeout(() => setThumbProgress(null), 5000);
    }
  }

  if (loading) return <PageLoader />;

  return (
    <div>
      <div className="admin-header">
        <h1>Products</h1>
        <div className="admin-header-actions">
          <button
            className="btn btn-secondary btn-sm"
            onClick={handleGenerateThumbnails}
            disabled={!!thumbProgress}
          >
            {thumbProgress ? `Generating… ${thumbProgress.processed}/${thumbProgress.total}` : 'Generate missing thumbnails'}
          </button>
          <Link to="/admin/products/new" className="btn btn-primary btn-sm">+ Add Product</Link>
        </div>
      </div>

      {thumbProgress && (
        <div className="thumb-progress" style={{ margin: '12px 0', padding: '12px', background: '#f5f5f5', borderRadius: '4px', fontSize: '14px' }}>
          <div>Processed: {thumbProgress.processed} / {thumbProgress.total}</div>
          <div>Created: {thumbProgress.created} | Existed: {thumbProgress.existed} | Failed: {thumbProgress.failed}</div>
          {thumbProgress.details.length && (
            <details style={{ marginTop: '8px' }}>
              <summary style={{ cursor: 'pointer', color: '#666' }}>Details</summary>
              <ul style={{ margin: '8px 0 0', paddingLeft: '20px', maxHeight: '200px', overflow: 'auto' }}>
                {thumbProgress.details.map((d, idx) => (
                  <li key={idx} style={{ color: d.status === 'created' ? 'green' : d.status === 'failed' ? 'red' : '#666' }}>
                    {d.url} — {d.status}{d.error ? ': ' + d.error : ''}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {loadError && <LoadError what="products" onRetry={load} />}

      <div className="data-table-wrap">
        <table className="data-table is-stacked">
          <thead><tr><th>Image</th><th>Name</th><th>Category</th><th>Price</th><th>Stock</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id}>
                <td className="cell-media"><img src={p.product_images?.find((im) => im.is_primary)?.url || p.product_images?.[0]?.url || '/assets/placeholder-product.jpg'} alt="" width={40} height={40} className="admin-thumb" loading="lazy" /></td>
                <td className="cell-primary">{p.name}</td>
                <td data-label="Category">{formatCategoryName(p.categories?.name) || 'Uncategorized'}</td>
                <td data-label="Price">
                  {isSoldByLength(p) ? (
                    pricedVariants(p).length
                      ? <span>From {formatMoney(displayPrice(p))} <span className="cell-muted">· {pricedVariants(p).length} lengths</span></span>
                      : <span className="text-error">No lengths set</span>
                  ) : formatMoney(displayPrice(p))}
                </td>
                <td data-label="Stock">
                  {isSoldByLength(p) ? (
                    pricedVariants(p).length ? totalStock(p) : <span className="text-error">—</span>
                  ) : p.allow_preorder ? 'Made to order' : p.stock <= 5 ? <span className="text-error">{p.stock}</span> : p.stock}
                </td>
                <td data-label="Status"><span className={`admin-pill ${p.is_active ? 'is-good' : 'is-neutral'}`}>{p.is_active ? 'Active' : 'Hidden'}</span></td>
                <td className="table-actions">
                  <Link to={`/admin/products/${p.id}/edit`} className="btn btn-sm btn-outline">Edit</Link>
                  <button className="btn btn-sm btn-outline" onClick={() => toggleActive(p)}>{p.is_active ? 'Deactivate' : 'Activate'}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {products.length === 0 && <p className="empty-state">No products yet. Add your first product.</p>}
    </div>
  );
}
