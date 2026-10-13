import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { fetchAdminOrderById, updateOrderStatus, updateOrderShipping } from '../../services/admin';
import { formatMoney, formatOrderStatus } from '../../config/siteConfig';
import { COURIERS, buildTrackingUrl, findCourierByName } from '../../config/couriers';
import { safeExternalUrl } from '../../lib/safeUrl';
import { useToast } from '../../context/ToastContext';
import PageLoader from '../../components/PageLoader';
import StatusPill from '../components/StatusPill';
import { THUMB_WIDTH, imageFallback, thumbUrl } from '../../lib/imageUrl';

const STATUSES = ['pending_payment', 'paid', 'processing', 'packaged', 'delivered', 'cancelled', 'expired', 'refunded'];

const PRODUCT_PLACEHOLDER = '/assets/placeholder-product.jpg';

// "0241234567" -> "233241234567" for wa.me links
function toWhatsAppNumber(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.startsWith('0') ? `233${digits.slice(1)}` : digits;
}

export default function AdminOrderDetails() {
  const { id } = useParams();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [newStatus, setNewStatus] = useState('');
  const [note, setNote] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);
  const [savingShipping, setSavingShipping] = useState(false);
  const [shipping, setShipping] = useState({ courier_name: '', tracking_number: '', external_tracking_url: '', estimated_delivery: '' });
  const [courierId, setCourierId] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const { showToast } = useToast();

  function load() {
    setLoadError(false);
    setNotFound(false);
    // Distinguish "no such order" from "could not read it". `fetchAdminOrderById`
    // uses .single(), which REJECTS on zero rows, so a bad id arrives here as
    // the same error as a dropped connection — and reporting that as a network
    // problem offers a Retry button that can never succeed.
    fetchAdminOrderById(id)
      .then((o) => {
      setOrder(o);
      setNewStatus(o.status);
      setShipping({
        courier_name: o.courier_name || '', tracking_number: o.tracking_number || '',
        external_tracking_url: o.external_tracking_url || '', estimated_delivery: o.estimated_delivery || '',
      });
      setCourierId(findCourierByName(o.courier_name)?.id || 'other');
      })
      .catch((err) => {
        // PostgREST reports "0 rows" for a missing id in the error message.
        const missing = err?.code === 'PGRST116' || /0 rows/i.test(err?.message || '');
        if (missing) {
          setOrder(null);
          setNotFound(true);
        } else {
          setLoadError(true);
        }
      })
      .finally(() => setLoading(false));
  }
  useEffect(load, [id]);

  async function handleStatusUpdate(e) {
    e.preventDefault();
    setSavingStatus(true);
    try {
      await updateOrderStatus(id, newStatus, note);
      showToast('Order status updated');
      setNote('');
      load();
    } catch {
      showToast('Could not update status.', 'error');
    } finally {
      setSavingStatus(false);
    }
  }

  async function handleShippingSave(e) {
    e.preventDefault();
    setSavingShipping(true);
    try {
      // An empty date field must be saved as null, not '' (Postgres rejects '').
      await updateOrderShipping(id, { ...shipping, estimated_delivery: shipping.estimated_delivery || null });
      showToast('Shipping details saved');
      load();
    } catch (err) {
      // updateOrderShipping writes a specific message when the tracking link is
      // not a full http(s) address. Swallowing it replaced that with a generic
      // one, so an admin who pasted a bad link was told "Could not save
      // shipping details", had no way to learn the URL format was the problem,
      // and just retried the same input.
      showToast(err?.message || 'Could not save shipping details.', 'error');
    } finally {
      setSavingShipping(false);
    }
  }

  const backLink = <Link to="/admin/orders" className="account-back-link">← Back to orders</Link>;

  if (loading) return <PageLoader />;
  // Only on the INITIAL load. `load()` also runs after a successful status or
  // shipping save, and replacing the whole page because that refresh failed
  // would throw away the admin's form state with no retry and no way back —
  // strictly worse than the stale-but-usable view it replaced.
  if (loadError && !order) {
    return (
      <>
        {backLink}
        <p className="empty-state" role="alert">
          We could not load this order. Check your connection and try again.
        </p>
        <button type="button" className="btn btn-outline" onClick={load}>Try again</button>
      </>
    );
  }
  if (notFound) return <>{backLink}<p className="empty-state">Order not found.</p></>;
  if (!order) return <>{backLink}<p className="empty-state">Order not found.</p></>;

  const history = [...(order.order_status_history || [])].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const updateShipping = (field) => (e) => setShipping((s) => ({ ...s, [field]: e.target.value }));

  // Choosing a courier sets its name and rebuilds the tracking link from the
  // number already typed. The URL stays editable, because a courier sometimes
  // uses a different page for a particular parcel.
  function handleCourierChange(e) {
    const chosen = COURIERS.find((c) => c.id === e.target.value);
    setCourierId(chosen?.id || 'other');
    setShipping((s) => ({
      ...s,
      courier_name: chosen && chosen.id !== 'other' ? chosen.name : s.courier_name,
      external_tracking_url: buildTrackingUrl(chosen?.template, s.tracking_number) || (chosen?.id === 'other' ? s.external_tracking_url : ''),
    }));
  }

  // Keep the link in step as the number is typed, but only while it is still the
  // one this courier would generate — never overwrite a link the admin edited.
  function handleTrackingNumber(e) {
    const tracking_number = e.target.value;
    const chosen = COURIERS.find((c) => c.id === courierId);
    setShipping((s) => {
      const generated = buildTrackingUrl(chosen?.template, s.tracking_number);
      const keepEdited = s.external_tracking_url && s.external_tracking_url !== generated;
      return {
        ...s,
        tracking_number,
        external_tracking_url: keepEdited ? s.external_tracking_url : buildTrackingUrl(chosen?.template, tracking_number),
      };
    });
  }

  return (
    <div className="admin-order">
      {backLink}
      <div className="admin-header admin-order-header">
        <div>
          <h1>Order {order.order_number}</h1>
          <p className="admin-order-date">Placed {new Date(order.created_at).toLocaleString()}</p>
        </div>
        <div className="admin-order-pills">
          <StatusPill status={order.status} />
          <StatusPill status={order.payment_status} />
        </div>
      </div>

      <div className="admin-order-grid">
        <div className="admin-order-main">
          <section className="admin-panel">
            <h2>Items</h2>
            <div className="order-items-list">
              {order.order_items.map((item) => {
                const images = item.product_images || [];
                const image = images.find((entry) => entry.is_primary)?.url || images[0]?.url || PRODUCT_PLACEHOLDER;
                return (
                  <div key={item.id} className="order-item-row">
                    <img
                      className="order-item-image"
                      src={thumbUrl(image)}
                      alt={item.product_name}
                      width={THUMB_WIDTH}
                      height={Math.round(THUMB_WIDTH * 1.25)}
                      loading="lazy"
                      decoding="async"
                      onError={imageFallback(image, PRODUCT_PLACEHOLDER)}
                    />
                    <div className="order-item-details">
                      <div className="order-item-main">
                        <div className="order-item-name">
                          <span>{item.product_name} × {item.quantity}</span>
                          {item.variant_summary && <span className="order-item-variant">{item.variant_summary}</span>}
                        </div>
                        <span className="order-item-price">{formatMoney(item.subtotal)}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="summary-row"><span>Subtotal</span><span>{formatMoney(order.subtotal)}</span></div>
            <div className="summary-row"><span>Delivery ({order.delivery_region})</span><span>{formatMoney(order.delivery_fee)}</span></div>
            <div className="summary-row summary-total"><span>Total</span><span>{formatMoney(order.total)}</span></div>
          </section>

          <section className="admin-panel">
            <h2>Update status</h2>
            <form className="admin-inline-form" onSubmit={handleStatusUpdate}>
              <label className="visually-hidden" htmlFor="order-status">New status</label>
              <select id="order-status" value={newStatus} onChange={(e) => setNewStatus(e.target.value)}>
                {STATUSES.map((s) => <option key={s} value={s}>{formatOrderStatus(s)}</option>)}
              </select>
              <label className="visually-hidden" htmlFor="order-note">Internal note</label>
              <input id="order-note" placeholder="Internal note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
              <button className="btn btn-primary btn-sm" type="submit" disabled={savingStatus}>{savingStatus ? 'Updating…' : 'Update'}</button>
            </form>
          </section>

          <section className="admin-panel">
            <h2>Courier / tracking</h2>
            <p className="form-hint form-hint-lead">
              Pick the courier and the tracking link is built for you. Paste the customer&rsquo;s
              tracking number exactly as the courier gave it to you.
            </p>
            <form onSubmit={handleShippingSave}>
              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="ship-courier-picker">Courier</label>
                  <select id="ship-courier-picker" value={courierId} onChange={handleCourierChange}>
                    <option value="">Select a courier…</option>
                    {COURIERS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label htmlFor="ship-courier">Courier name (as shown to the customer)</label>
                  <input id="ship-courier" value={shipping.courier_name} onChange={updateShipping('courier_name')} />
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="ship-tracking">Tracking number</label>
                  <input id="ship-tracking" value={shipping.tracking_number} onChange={handleTrackingNumber} />
                </div>
                <div className="form-group">
                  <label htmlFor="ship-eta">Estimated delivery</label>
                  <input id="ship-eta" type="date" value={shipping.estimated_delivery || ''} onChange={updateShipping('estimated_delivery')} />
                </div>
              </div>
              <div className="form-group">
                <label htmlFor="ship-url">Tracking link</label>
                <input id="ship-url" type="url" value={shipping.external_tracking_url} onChange={updateShipping('external_tracking_url')} placeholder="Built from the courier and tracking number" />
                {safeExternalUrl(shipping.external_tracking_url) && (
                  <p className="form-hint">
                    <a href={safeExternalUrl(shipping.external_tracking_url)} target="_blank" rel="noreferrer">Open this link to check it</a>
                  </p>
                )}
              </div>
              <button className="btn btn-outline btn-sm" type="submit" disabled={savingShipping}>{savingShipping ? 'Saving…' : 'Save tracking'}</button>
            </form>
          </section>
        </div>

        <aside className="admin-order-side">
          <section className="admin-panel">
            <h2>Customer</h2>
            <dl className="admin-info-list">
              <div><dt>Name</dt><dd>{order.customer_name}</dd></div>
              <div><dt>Email</dt><dd><a href={`mailto:${order.customer_email}`}>{order.customer_email}</a></dd></div>
              <div><dt>Phone</dt><dd><a href={`tel:${order.customer_phone}`}>{order.customer_phone}</a></dd></div>
            </dl>
            <a className="btn btn-whatsapp btn-sm btn-block" href={`https://wa.me/${toWhatsAppNumber(order.customer_phone)}?text=${encodeURIComponent(`Hi ${order.customer_name}, this is TheStrandBrand about your order ${order.order_number}.`)}`} target="_blank" rel="noopener noreferrer">WhatsApp customer</a>
          </section>

          <section className="admin-panel">
            <h2>Delivery address</h2>
            <dl className="admin-info-list">
              <div><dt>Region</dt><dd>{order.delivery_region}</dd></div>
              <div><dt>City / town</dt><dd>{order.delivery_city}</dd></div>
              {order.delivery_area && <div><dt>Area</dt><dd>{order.delivery_area}</dd></div>}
              {order.delivery_digital_address && <div><dt>Digital address</dt><dd>{order.delivery_digital_address}</dd></div>}
              {order.delivery_directions && <div><dt>Directions</dt><dd>{order.delivery_directions}</dd></div>}
            </dl>
          </section>

          {history.length > 0 && (
            <section className="admin-panel">
              <h2>Status history</h2>
              <ul className="status-history-list">
                {history.map((h) => (
                  <li key={h.id}>
                    <span className="status-history-label">{formatOrderStatus(h.status)}</span>
                    <span>{new Date(h.created_at).toLocaleString()}</span>
                    {h.note && <span className="status-history-note">{h.note}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
