// Tiny in-memory pub/sub for admin cross-page refresh signals.
//
// The admin layout renders one page at a time (dashboard, orders, ...), so a
// `window.dispatchEvent` fired from the Orders page would be missed by the
// Dashboard, which is unmounted while the user is on Orders. A module-level
// subscriber set survives route changes because the listeners are attached to
// the Dashboard component's effect and only fire while it is mounted — which is
// exactly when the user navigates back to it.
//
// Currently one event: 'orders-cleared', fired after the manual
// "Clear Expired & Failed Orders" run succeeds, so the dashboard's order counts
// and recent-orders list refresh without a full page reload.

const subscribers = new Set();

export function subscribe(callback) {
  subscribers.add(callback);
  return () => subscribers.delete(callback);
}

export function notifyOrdersCleared() {
  subscribers.forEach((fn) => {
    try { fn(); } catch (e) { console.error('Refresh subscriber threw:', e); }
  });
}