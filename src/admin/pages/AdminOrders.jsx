import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchAllOrdersPaged, previewExpiredFailedOrders, clearExpiredFailedOrders } from '../../services/admin';
import { formatMoney, formatOrderStatus } from '../../config/siteConfig';
import StatusPill from '../components/StatusPill';
import LoadError from '../components/LoadError';
import ConfirmDialog from '../../components/ConfirmDialog';
import { useToast } from '../../context/ToastContext';
import { notifyOrdersCleared } from '../orderEvents';
import AdminPagination, { PaginationSkeleton } from '../components/AdminPagination';

const PAGE_SIZE = 25;
const STATUS_HIDDEN = '__hidden__';
const STATUSES = ['pending_payment', 'paid', 'processing', 'packaged', 'delivered', 'cancelled', 'expired', 'refunded'];

export default function AdminOrders() {
  const [orders, setOrders] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [search, setSearch] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [preview, setPreview] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const { showToast } = useToast();

  function load(p = page) {
    setLoading(true);
    setLoadError(false);
    const includeHidden = status === STATUS_HIDDEN;
    const statusQuery = includeHidden ? '' : status;
    fetchAllOrdersPaged({ status: statusQuery || undefined, paymentStatus: paymentStatus || undefined, search: search || undefined, includeHidden, page: p, pageSize: PAGE_SIZE })
      .then(({ rows, total: t }) => { setOrders(rows); setTotal(t); })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }

  // Filters and search reset the page; page changes alone keep the filters.
  useEffect(() => { setPage(1); load(1); }, [status, paymentStatus, search]);

  async function loadPreview() {
    setClearing(true);
    try {
      const p = await previewExpiredFailedOrders();
      setPreview(p);
      setConfirmOpen(true);
    } catch (err) {
      showToast(err?.message || 'Could not load the preview.', 'error');
    } finally {
      setClearing(false);
    }
  }

  async function confirmClear() {
    setConfirmOpen(false);
    setClearing(true);
    try {
      const result = await clearExpiredFailedOrders();
      showToast(`Cleared ${result.orders_cleared} order(s).`, 'success');
      notifyOrdersCleared();
      load();
    } catch (err) {
      showToast(err?.message || 'Could not clear expired and failed orders.', 'error');
    } finally {
      setClearing(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <div className="admin-header"><h1>Orders</h1></div>
      {loadError && orders.length === 0 && <LoadError what="orders" onRetry={() => load(1)} />}

      <div className="admin-toolbar">
        <input type="search" aria-label="Search orders" placeholder="Search order #, customer, email…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value={STATUS_HIDDEN}>Cancelled / expired (older)</option>
          {STATUSES.map((s) => <option key={s} value={s}>{formatOrderStatus(s)}</option>)}
        </select>
        <select value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)}>
          <option value="">All payments</option>
          <option value="pending">Pending</option>
          <option value="paid">Paid</option>
          <option value="failed">Failed</option>
          <option value="refunded">Refunded</option>
        </select>
        <button className="btn btn-sm btn-outline" onClick={load}>Search</button>
        <button className="btn btn-sm btn-danger" onClick={loadPreview} disabled={clearing}>
          Clear Expired &amp; Failed Orders
        </button>
      </div>

      <div className="data-table-wrap">
        <table className="data-table is-stacked">
          <thead><tr><th>Order #</th><th>Customer</th><th>Items</th><th>Total</th><th>Payment</th><th>Status</th><th>Date</th></tr></thead>
          {loading ? (
            <PaginationSkeleton colSpan={7} />
          ) : (
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td className="cell-primary"><Link to={`/admin/orders/${o.id}`}>{o.order_number}</Link></td>
                  <td data-label="Customer"><span className="cell-value">{o.customer_name}<span className="table-subtext">{o.customer_email}</span></span></td>
                  <td data-label="Items">{o.order_items?.length}</td>
                  <td data-label="Total">{formatMoney(o.total)}</td>
                  <td data-label="Payment"><StatusPill status={o.payment_status} /></td>
                  <td data-label="Status"><StatusPill status={o.status} /></td>
                  <td data-label="Date">{new Date(o.created_at).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          )}
        </table>
        {orders.length === 0 && !loading && <p className="empty-state">No orders match your filters.</p>}
      </div>

      <AdminPagination
        page={page}
        totalPages={totalPages}
        pageSize={PAGE_SIZE}
        sizeOptions={[10, 25, 50]}
        onChange={(p) => { setPage(p); load(p); }}
        disabled={loading}
      />

      <ConfirmDialog
        open={confirmOpen}
        title="Clear expired &amp; failed orders"
        message={preview ? buildConfirmMessage(preview) : 'Loading…'}
        confirmLabel="Yes, clear them"
        cancelLabel="Cancel"
        onConfirm={confirmClear}
        onCancel={() => { setConfirmOpen(false); setPreview(null); }}
      />
    </div>
  );
}

function buildConfirmMessage(p) {
  if (p.total_count === 0) return 'Nothing to clear — no expired or failed orders match the allow-list.';
  const oldest = p.oldest_created_at ? new Date(p.oldest_created_at).toLocaleDateString() : 'unknown';
  const newest = p.newest_created_at ? new Date(p.newest_created_at).toLocaleDateString() : 'unknown';
  return [
    `This will permanently delete ${p.total_count} order(s) and cannot be undone.`,
    `Expired (status "expired"): ${p.expired_count}.`,
    `Failed (status "pending_payment" with payment "failed"): ${p.failed_count}.`,
    `Note: these two groups overlap — an expired order also has payment "failed", so the total is not the sum of the two.`,
    `Oldest order: ${oldest}. Newest: ${newest}.`,
    `Paid, processing, shipped, delivered, cancelled and refunded orders are never touched.`,
  ].join('\n');
}