// Pricing rules for products whose category is sold by length.
//
// These products have no single real price: each length is a product variant
// carrying its own absolute `price` and its own stock. Products in every other
// category keep the original behaviour — a base price plus a signed
// `price_adjustment` per option.
//
// The rule lives here so the shop grid, the product page, the cart and the cart
// re-pricing cannot drift apart. The server re-prices independently in
// initialize-payment, so this is presentation, not trust.

export function isSoldByLength(product) {
  return Boolean(product?.categories?.sold_by_inches);
}

// The price of one variant, or null when it has no absolute price of its own.
export function variantPrice(variant) {
  if (!variant) return null;
  return variant.price == null ? null : Number(variant.price);
}

// How a length is written for customers. The admin form stores a bare number
// ("10", "10.5") so the value can be sorted and compared, which means the inch
// mark has to be added back on the way out. Values that already carry a mark or
// a word are left alone rather than being turned into "10"".
export function lengthLabel(variant) {
  const raw = String(variant?.option_value ?? '').trim();
  if (!raw) return '';
  if (/["”']|\bin\b/i.test(raw)) return raw;
  return `${raw}"`;
}

// Options that carry a real per-length price, cheapest first.
export function pricedVariants(product) {
  return (product?.product_variants || [])
    .filter((v) => variantPrice(v) != null)
    .sort((a, b) => variantPrice(a) - variantPrice(b));
}

// What a single unit costs for a given chosen variant, for any product.
export function unitPriceFor(product, variant) {
  const absolute = variantPrice(variant);
  if (absolute != null) return absolute;
  const base = Number(product?.sale_price ?? product?.price ?? 0);
  return base + Number(variant?.price_adjustment || 0);
}

// The lengths a customer can actually buy right now, cheapest first. A
// sold-by-length product whose cheapest length is sold out must not advertise
// that price: the grid showed "From GH₵300" and a "GH₵300 – GH₵900" range, the
// card was not even flagged out of stock, and the customer only discovered the
// only buyable length was GH₵900 after clicking through.
//
// A made-to-order product is exempt — every length is orderable regardless of
// its stock number, which is exactly how the product page and the server treat
// it — so there the full priced set is used.
export function buyableVariants(product) {
  const priced = pricedVariants(product);
  if (product?.allow_preorder) return priced;
  const inStock = priced.filter((v) => Number(v.stock) > 0);
  return inStock.length ? inStock : priced;
}

// The cheapest length a customer can actually buy, used for "from" prices.
export function cheapestAvailableVariant(product) {
  return buyableVariants(product)[0] || null;
}

// The lowest price across the product: its cheapest length for a sold-by-length
// product, otherwise its normal price. Used for grid display and price sorting.
//
// A sale price only counts when it is genuinely lower. A stray sale_price set
// above price used to make the grid sort by one number while the card printed
// another, so "Low to High" put a product somewhere its own price contradicted.
export function displayPrice(product) {
  if (isSoldByLength(product)) {
    const cheapest = cheapestAvailableVariant(product);
    if (cheapest) return variantPrice(cheapest);
  }
  const base = Number(product?.price ?? 0);
  const sale = product?.sale_price == null ? null : Number(product.sale_price);
  return sale != null && sale < base ? sale : base;
}

// True when every length is sold out. The product row's own stock is not used
// for these products, because the real stock lives on each length.
export function isSoldOut(product) {
  if (isSoldByLength(product)) {
    const priced = pricedVariants(product);
    if (priced.length) return priced.every((v) => Number(v.stock) <= 0);
  }
  return Number(product?.stock) <= 0;
}

// Total stock across all lengths, for the grid's stock line.
export function totalStock(product) {
  if (isSoldByLength(product)) {
    const priced = pricedVariants(product);
    if (priced.length) return priced.reduce((sum, v) => sum + Number(v.stock || 0), 0);
  }
  return Number(product?.stock || 0);
}

// The spread of length prices, for "GHS 300 – GHS 900" style labels. Null when
// the product is not sold by length or has fewer than two prices to span, since
// a range from a number to itself reads like a mistake.
export function priceRange(product) {
  if (!isSoldByLength(product)) return null;
  const prices = buyableVariants(product).map(variantPrice);
  if (prices.length < 2) return null;
  return { min: Math.min(...prices), max: Math.max(...prices) };
}