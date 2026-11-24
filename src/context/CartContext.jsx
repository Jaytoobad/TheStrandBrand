import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';
import { fetchCartPrices } from '../services/products';
import { unitPriceFor, lengthLabel } from '../lib/pricing';

// Guest carts persist in localStorage (a per-browser convenience, not
// sensitive data). For a logged-in customer this still works the same way;
// a Supabase-backed persistent cart can be layered in later by mirroring
// this same API onto a `cart_items` table.
const STORAGE_KEY = 'tsb_cart_v1';

const CartContext = createContext(null);

export { CartContext };

function loadCart() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    // The try/catch above only covers a value that fails to *parse*. A stored
    // `null` (from `JSON.parse('null')`) or an object parses fine and was then
    // handed straight to `items.reduce`, crashing the whole app on a value that
    // is re-read on every load — a refresh never recovered it.
    if (!Array.isArray(parsed)) return [];
    // Drop anything that is not a usable line, so one bad entry cannot break
    // subtotal() or the cart page. Values are normalised to numbers here too: a
    // stored `quantity: "3"` would otherwise survive the filter and then
    // concatenate on the next add ("3" + 1 = "31").
    return parsed
      .filter(
        (item) =>
          item &&
          typeof item === 'object' &&
          typeof item.productId === 'string' &&
          Number.isFinite(Number(item.unitPrice)) &&
          Number(item.quantity) >= 1,
      )
      .map((item) => ({
        ...item,
        unitPrice: Number(item.unitPrice),
        quantity: Math.floor(Number(item.quantity)),
      }));
  } catch {
    return [];
  }
}

// The most a single line may hold. A made-to-order product has no meaningful
// ceiling, so it uses the same generous cap the product page uses; everything
// else is held to the stock that is actually on hand. `UNKNOWN_CEILING` is
// returned when no usable stock figure came back, which must not be confused
// with a real zero — a line clamped to zero is a ghost line the cart page
// cannot repair and that blocks every other item at checkout.
const UNKNOWN_CEILING = 99;

function quantityCeiling(product, variant) {
  if (product?.allow_preorder) return UNKNOWN_CEILING;
  const available = Number(variant ? variant.stock : product?.stock);
  if (!Number.isFinite(available) || available < 0) return UNKNOWN_CEILING;
  return Math.floor(available);
}

export function CartProvider({ children }) {
  const [items, setItems] = useState(loadCart);
  const { user } = useAuth();

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(items)); } catch { /* storage unavailable, ignore */ }
  }, [items]);

  // Re-check prices whenever a new product enters the cart (and on first load),
  // and drop products that are no longer sold. Keeps the cart and checkout
  // total equal to what Paystack will actually charge.
  const productIdsKey = useMemo(() => [...new Set(items.map((i) => i.productId))].sort().join(','), [items]);
  useEffect(() => {
    if (!productIdsKey) return undefined;
    let active = true;
    fetchCartPrices(productIdsKey.split(','))
      .then((rows) => {
        if (!active) return;
        const byId = new Map(rows.map((p) => [p.id, p]));
        setItems((prev) => {
          let changed = false;
          const next = prev.flatMap((item) => {
            const p = byId.get(item.productId);
            if (!p || !p.is_active) { changed = true; return []; }
            const variant = item.variantId ? p.product_variants?.find((v) => v.id === item.variantId) : null;
            if (item.variantId && !variant) { changed = true; return []; }
            // Clamp to the stock we just read. This fetch always selected
            // `stock` but never compared it to the quantity, so a length with 2
            // left could sit in the cart at 6 and the customer only found out
            // after filling in the whole checkout form.
            const available = variant ? Number(variant.stock) : Number(p.stock);
            const allowsPreorder = Boolean(p.allow_preorder);
            // A made-to-order product has no meaningful ceiling, matching the
            // product page's 99 cap and the server's own check.
            const cap = allowsPreorder || !Number.isFinite(available) || available < 0
              ? UNKNOWN_CEILING
              : Math.floor(available);
            // Stock hit zero while this sat in the cart. Clamping to 0 would
            // leave a ghost line showing GH₵0.00 whose − and + buttons both do
            // nothing, and initialize-payment would then reject the WHOLE cart
            // with "Not enough stock" — blaming the wrong item. Drop the line.
            if (cap <= 0) { changed = true; return []; }
            const quantity = Math.min(Math.max(1, Number(item.quantity) || 1), cap);
            const unitPrice = unitPriceFor(p, variant);
            // Keep the ceiling on the line so `updateQuantity` can enforce it
            // without another round trip — the cart page's "+" button calls that
            // directly, and the re-pricing pass above only runs when a *product*
            // enters the cart, never when a quantity changes.
            if (unitPrice === item.unitPrice && quantity === item.quantity && item.ceiling === cap) return [item];
            changed = true;
            return [{ ...item, unitPrice, quantity, ceiling: cap }];
          });
          return changed ? next : prev;
        });
      })
      .catch(() => { /* offline or blocked: keep the saved prices, the server re-prices anyway */ });
    return () => { active = false; };
  }, [productIdsKey]);

  function addItem(product, variant, quantity = 1) {
    setItems((prev) => {
      const key = `${product.id}-${variant?.id ?? 'base'}`;
      const ceiling = quantityCeiling(product, variant);
      const existing = prev.find((i) => i.key === key);
      if (existing) {
        // Adding to a line already in the cart added without any ceiling, so
        // repeated taps pushed it past real stock. The clamp must never make the
        // cart *smaller* than it already was — tapping "Add to cart" has to add
        // something — so the existing quantity is the floor. Stock that has
        // since dropped is corrected by the re-pricing pass instead, which is
        // the thing that actually re-reads the database.
        const wanted = existing.quantity + Math.max(1, Number(quantity) || 1);
        const next = Math.max(existing.quantity, Math.min(wanted, ceiling));
        return prev.map((i) => (i.key === key ? { ...i, quantity: next, ceiling } : i));
      }
      // Nothing left to buy — leave the cart alone rather than inserting a line
      // that cannot be paid for.
      if (ceiling <= 0) return prev;
      return [
        ...prev,
        {
          key,
          productId: product.id,
          name: product.name,
          image: product.product_images?.find((im) => im.is_primary)?.url || product.product_images?.[0]?.url,
          unitPrice: unitPriceFor(product, variant),
          variantId: variant?.id ?? null,
          // lengthLabel adds the inch mark for a length, and leaves anything else
          // (a colour, a size) as the merchant wrote it, so the cart reads the
          // same way the product page does.
          variantLabel: variant
            ? `${variant.option_name}: ${/length/i.test(variant.option_name || '') ? lengthLabel(variant) : variant.option_value}`
            : null,
          quantity: Math.min(Math.max(1, Number(quantity) || 1), ceiling),
          ceiling,
        },
      ];
    });
  }

  // Enforces the ceiling stored on the line. Cart.jsx calls this straight from
  // its "+" button with no stock lookup, so without this the customer could
  // still hold a line past real stock — and the re-pricing effect above only
  // runs when a product enters the cart, not when a quantity changes.
  function updateQuantity(key, quantity) {
    setItems((prev) =>
      prev.map((i) => {
        if (i.key !== key) return i;
        const wanted = Math.max(1, Math.floor(Number(quantity) || 1));
        const ceiling = Number.isFinite(i.ceiling) ? i.ceiling : UNKNOWN_CEILING;
        return { ...i, quantity: Math.min(wanted, ceiling) };
      }),
    );
  }

  function removeItem(key) {
    setItems((prev) => prev.filter((i) => i.key !== key));
  }

  function clearCart() {
    setItems([]);
  }

  const subtotal = useMemo(() => items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0), [items]);
  const itemCount = useMemo(() => items.reduce((sum, i) => sum + i.quantity, 0), [items]);

  return (
    <CartContext.Provider value={{ items, addItem, updateQuantity, removeItem, clearCart, subtotal, itemCount, user }}>
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within CartProvider');
  return ctx;
}
