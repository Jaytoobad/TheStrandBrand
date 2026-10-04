import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import ProductCard from '../components/ProductCard';
import { fetchCategories, fetchProducts } from '../services/products';
import { formatCategoryName } from '../config/siteConfig';
import usePageMeta from '../hooks/usePageMeta';

export default function Shop() {
  usePageMeta('Shop', 'Browse premium wigs, including body wave, bone straight, curly and more.');
  const [searchParams, setSearchParams] = useSearchParams();
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  // A failed fetch used to leave the previous result set on screen under the new
  // filter's heading, so tapping a category during a failed request showed the
  // last category's products labelled "Curly" and the customer clicked through
  // to something unrelated. Report the failure instead of showing stale results.
  const [loadError, setLoadError] = useState(false);
  // Bumped by the retry button, because re-setting a param to the value it
  // already has is a no-op and would never re-run the fetch.
  const [reloadKey, setReloadKey] = useState(0);

  const categorySlug = searchParams.get('category') || '';
  const filter = searchParams.get('filter') || '';
  const search = searchParams.get('search') || '';
  const sort = searchParams.get('sort') || 'newest';
  const hasActiveFilters = Boolean(categorySlug || filter || search);

  useEffect(() => {
    fetchCategories().then(setCategories).catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(false);
    fetchProducts({
      categorySlug: categorySlug || undefined,
      isNewArrival: filter === 'new' ? true : undefined,
      isFeatured: filter === 'bestsellers' ? true : undefined,
      search: search || undefined,
      sort,
    })
      .then((data) => { if (active) setProducts(data); })
      .catch(() => { if (active) setLoadError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [categorySlug, filter, search, sort, reloadKey]);

  const title = useMemo(() => {
    if (search) return `Results for "${search}"`;
    if (filter === 'new') return 'New Arrivals';
    if (filter === 'bestsellers') return 'Best Sellers';
    const cat = categories.find((c) => c.slug === categorySlug);
    return cat ? cat.name : 'Shop All';
  }, [search, filter, categorySlug, categories]);

  function updateParam(key, value) {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value); else next.delete(key);
    setSearchParams(next);
  }

  function clearFilters() {
    setSearchParams({});
  }

  return (
    <div className="container section">
      <h1 className="shop-title">{title}</h1>

      <div className="shop-layout">
        <aside className="shop-filters">
          <div className="filter-group">
            <h4>Category</h4>
            <button
              className={!categorySlug ? 'filter-active' : ''}
              aria-pressed={!categorySlug}
              onClick={() => updateParam('category', '')}
            >
              All
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                className={categorySlug === c.slug ? 'filter-active' : ''}
                aria-pressed={categorySlug === c.slug}
                onClick={() => updateParam('category', c.slug)}
              >
                {formatCategoryName(c.name)}
              </button>
            ))}
          </div>
        </aside>

        <div className="shop-main">
          <div className="shop-toolbar">
            <span aria-live="polite">
              {loading ? 'Loading…' : `${products.length} product${products.length === 1 ? '' : 's'}`}
            </span>
            <div className="shop-toolbar-controls">
              <select
                className="mobile-category-select"
                value={categorySlug}
                onChange={(e) => updateParam('category', e.target.value)}
                aria-label="Filter by category"
              >
                <option value="">All Categories</option>
                {categories.map((c) => <option key={c.id} value={c.slug}>{formatCategoryName(c.name)}</option>)}
              </select>
              <select value={sort} onChange={(e) => updateParam('sort', e.target.value)} aria-label="Sort products">
                <option value="newest">Newest</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="product-grid">
              {Array.from({ length: 8 }).map((_, i) => <div key={i} className="skeleton product-skeleton" />)}
            </div>
          ) : loadError ? (
            <div className="empty-state" role="alert">
              <p>We could not load these products. Please check your connection and try again.</p>
              <button className="btn btn-outline btn-sm" onClick={() => setReloadKey((n) => n + 1)}>
                Try again
              </button>
            </div>
          ) : products.length === 0 ? (
            <div className="empty-state">
              <p>No products found. Try a different category or search term.</p>
              {hasActiveFilters && (
                <button className="btn btn-outline btn-sm" onClick={clearFilters}>Clear filters</button>
              )}
            </div>
          ) : (
            <div className="product-grid">
              {products.map((p) => <ProductCard key={p.id} product={p} />)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}