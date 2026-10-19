import { useEffect, useState } from 'react';
import { fetchAllCustomersPaged } from '../../services/admin';
import { formatMoney } from '../../config/siteConfig';
import PageLoader from '../../components/PageLoader';
import LoadError from '../components/LoadError';
import AdminPagination, { PaginationSkeleton } from '../components/AdminPagination';

const PAGE_SIZE = 25;

export default function AdminCustomers() {
  const [customers, setCustomers] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  function load(p = page) {
    setLoadError(false);
    setLoading(true);
    fetchAllCustomersPaged({ page: p, pageSize: PAGE_SIZE })
      .then(({ rows, total: t }) => { setCustomers(rows); setTotal(t); })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }

  useEffect(() => { load(1); }, []);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  if (loading && customers.length === 0) return <PageLoader />;

  return (
    <div>
      <div className="admin-header"><h1>Customers</h1></div>
      {loadError && <LoadError what="customers" onRetry={load} />}

      <div className="data-table-wrap">
        <table className="data-table is-stacked">
          <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Joined</th><th>Paid orders</th><th>Total Spent</th></tr></thead>
          {loading ? (
            <PaginationSkeleton colSpan={6} />
          ) : (
            <tbody>
              {customers.map((c) => (
                <tr key={c.id}>
                  <td className="cell-primary">
                    {c.first_name} {c.last_name}
                    {c.role !== 'customer' && <span className="role-badge staff">Staff</span>}
                    {c.isGuest && <span className="role-badge guest">Guest</span>}
                  </td>
                  <td data-label="Email"><a href={`mailto:${c.email}`}>{c.email}</a></td>
                  <td data-label="Phone">{c.phone ? <a href={`tel:${c.phone}`}>{c.phone}</a> : '—'}</td>
                  <td data-label="Joined">{new Date(c.created_at).toLocaleDateString()}</td>
                  <td data-label="Paid orders">{c.orderCount}</td>
                  <td data-label="Total spent">{formatMoney(c.totalSpent)}</td>
                </tr>
              ))}
            </tbody>
          )}
        </table>
        {customers.length === 0 && !loading && <p className="empty-state">No customers found.</p>}
      </div>

      <AdminPagination
        page={page}
        totalPages={totalPages}
        pageSize={PAGE_SIZE}
        sizeOptions={[10, 25, 50]}
        onChange={(p) => { setPage(p); load(p); }}
        disabled={loading}
      />
    </div>
  );
}