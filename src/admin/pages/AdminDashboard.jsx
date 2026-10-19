import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchDashboardStats, fetchRecentOrders } from '../../services/admin';
import { formatMoney } from '../../config/siteConfig';
import PageLoader from '../../components/PageLoader';
import StatusPill from '../components/StatusPill';
import { subscribe } from '../orderEvents';

export default function AdminDashboard() {
  const [stats, setStats] = useState(null);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);

  function refresh() {
    Promise.all([fetchDashboardStats(), fetchRecentOrders()])
      .then(([s, o]) => { setStats(s); setOrders(o); })
      .catch(() => setStats(null))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    refresh();
    // The Orders page can clear expired/failed orders, which changes the order
    // counts and recent-orders list here. The subscriber set survives route
    // changes, so navigating back to this page fires the refresh automatically.
    return subscribe(refresh);
  }, []);

  if (loading) return <PageLoader />;
  if (!stats) return <p className="empty-state">Could not load the dashboard. Please refresh the page.</p>;

  return (
    <div>
      <div className="admin-header"><h1>Dashboard</h1></div>

      <div className="admin-stat-cards">
        <div className="admin-stat-card"><span>{formatMoney(stats.totalSales)}</span><label>Total Sales</label></div>
        <div className="admin-stat-card"><span>{formatMoney(stats.todaySales)}</span><label>Today's Sales</label></div>
        <div className="admin-stat-card"><span>{stats.totalOrders}</span><label>Total Orders</label></div>
        <div className="admin-stat-card"><span>{stats.pendingOrders}</span><label>Paid, to prepare</label></div>
        <div className="admin-stat-card"><span>{stats.deliveredOrders}</span><label>Delivered Orders</label></div>
        <div className="admin-stat-card"><span>{stats.totalCustomers}</span><label>Total Customers</label></div>
        <div className="admin-stat-card"><span>{stats.totalProducts}</span><label>Total Products</label></div>
        <div className="admin-stat-card"><span>{stats.lowStockCount}</span><label>Low Stock Products</label></div>
      </div>

      <div className="admin-section-title">
        <h2>Recent Orders</h2>
        <Link to="/admin/orders" className="account-inline-link">View all</Link>
      </div>
      <div className="data-table-wrap">
        <table className="data-table is-stacked">
          <thead>
            <tr><th>Order #</th><th>Customer</th><th>Amount</th><th>Payment</th><th>Status</th><th>Date</th></tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <td className="cell-primary"><Link to={`/admin/orders/${o.id}`}>{o.order_number}</Link></td>
                <td data-label="Customer">{o.customer_name}</td>
                <td data-label="Amount">{formatMoney(o.total)}</td>
                <td data-label="Payment"><StatusPill status={o.payment_status} /></td>
                <td data-label="Status"><StatusPill status={o.status} /></td>
                <td data-label="Date">{new Date(o.created_at).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {orders.length === 0 && <p className="empty-state">No orders yet.</p>}
      </div>
    </div>
  );
}
