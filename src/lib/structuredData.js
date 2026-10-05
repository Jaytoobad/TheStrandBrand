// Machine-readable metadata: schema.org JSON-LD for pages that have something
// worth describing, plus the text tidying both JSON-LD and meta tags need.
//
// Two rules run through all of it. Every URL must be absolute — this markup is
// read outside the page, where a root-relative path means nothing. And the
// site's own entities are referenced by @id rather than restated, so the
// Organization in index.html and the seller named on a product page are
// recognised as one business instead of two.

import { siteConfig, formatCategoryName, getPublicSiteUrl } from '../config/siteConfig';
import { buyableVariants, displayPrice, isSoldByLength, priceRange, totalStock } from './pricing';

export function absoluteUrl(url, siteUrl) {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  return `${siteUrl}${url.startsWith('/') ? '' : '/'}${url}`;
}

// Merchant-entered copy: product descriptions come out of an admin textarea and
// reviews out of a customer's keyboard, so both can carry pasted markup, line
// breaks and stray whitespace. Neither is valid inside an attribute or useful in
// a search result.
export function metaText(value, limit = 0) {
  const text = String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!limit || text.length <= limit) return text;
  const cut = text.slice(0, limit - 1);
  return `${cut.replace(/\s+\S*$/, '')}…`;
}

function money(amount) {
  return Number(amount).toFixed(2);
}

// The number of units a customer can buy before choosing an option. This is the
// same "before a length is picked" figure the product page shows, so the markup
// cannot claim stock the page contradicts.
function availableStock(product) {
  return isSoldByLength(product) ? totalStock(product) : Number(product.stock || 0);
}

// A made-to-order wig has no stock number but is still orderable, so it is
// PreOrder rather than OutOfStock — the same distinction ProductDetails draws
// when it decides whether to disable Add to Cart.
function availabilityFor(product) {
  if (product.allow_preorder) return 'https://schema.org/PreOrder';
  return availableStock(product) > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock';
}

function productOffer(product, url, siteUrl) {
  const common = {
    url,
    priceCurrency: siteConfig.currency,
    availability: availabilityFor(product),
    itemCondition: 'https://schema.org/NewCondition',
    seller: { '@id': `${siteUrl}/#organization` },
  };

  // A length-priced product has no single price, so it gets an AggregateOffer
  // spanning the lengths. Giving it a `price` instead would advertise the
  // cheapest length as the price of the whole product, which is the number the
  // grid deliberately labels "from".
  const range = priceRange(product);
  if (range) {
    return {
      '@type': 'AggregateOffer',
      ...common,
      lowPrice: money(range.min),
      highPrice: money(range.max),
      offerCount: buyableVariants(product).length,
    };
  }
  return { '@type': 'Offer', ...common, price: money(displayPrice(product)) };
}

// Only ever built from reviews the page is already showing, and only when there
// are some. A rating block with no reviews behind it — or invented ones — is a
// manual-action trigger in Google's structured data policies, and consumer
// protection rules in Ghana treat a fabricated review as an offence, not a
// formatting mistake.
function reviewNodes(reviews) {
  return reviews
    .filter((review) => Number(review.rating) >= 1)
    .map((review) => ({
      '@type': 'Review',
      author: {
        '@type': 'Person',
        name: review.profiles?.first_name || 'Verified Customer',
      },
      datePublished: review.created_at ? String(review.created_at).slice(0, 10) : undefined,
      reviewBody: metaText(review.comment) || undefined,
      reviewRating: {
        '@type': 'Rating',
        ratingValue: String(review.rating),
        bestRating: '5',
        worstRating: '1',
      },
    }));
}

function breadcrumbList({ product, url, siteUrl }) {
  const categoryName = formatCategoryName(product.categories?.name);
  const crumbs = [
    { name: 'Home', item: `${siteUrl}/` },
    { name: 'Shop', item: `${siteUrl}/shop` },
  ];
  if (categoryName) {
    crumbs.push({
      name: categoryName,
      item: `${siteUrl}/shop?category=${encodeURIComponent(product.categories.slug)}`,
    });
  }
  crumbs.push({ name: product.name, item: url });

  return {
    '@type': 'BreadcrumbList',
    '@id': `${url}#breadcrumb`,
    itemListElement: crumbs.map((crumb, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: crumb.name,
      item: crumb.item,
    })),
  };
}

// The Product itself, with the breadcrumb trail that leads to it. `images` are
// absolute URLs in gallery order — the first one is what a search result and a
// shared link both show.
export function productGraph({ product, reviews = [], images = [], siteUrl = getPublicSiteUrl() }) {
  const url = `${siteUrl}/product/${encodeURIComponent(product.slug)}`;
  const description = metaText(product.description);
  const categoryName = formatCategoryName(product.categories?.name);
  const node = {
    '@type': 'Product',
    '@id': `${url}#product`,
    name: product.name,
    url,
    description: description || undefined,
    image: images.length ? images : [`${siteUrl}/assets/placeholder-product.jpg`],
    sku: product.sku || undefined,
    category: categoryName || undefined,
    brand: { '@type': 'Brand', name: siteConfig.brandName },
    offers: productOffer(product, url, siteUrl),
  };

  if (Number(product.rating_count) > 0) {
    node.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: String(product.rating_average),
      reviewCount: String(product.rating_count),
      bestRating: '5',
      worstRating: '1',
    };
  }

  const published = reviewNodes(reviews);
  if (published.length) node.review = published;

  return {
    '@context': 'https://schema.org',
    '@graph': [node, breadcrumbList({ product, url, siteUrl })],
  };
}
