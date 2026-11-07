import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Pagination from '../components/Pagination';
import ProductCard from '../components/ProductCard';
import { fetchCategories, fetchProductsPaged, resolveCategorySlug } from '../services/products';
import { formatCategoryName } from '../config/siteConfig';
import usePageMeta from '../hooks/usePageMeta';

// Twelve keeps a four-across grid to three tidy rows on desktop without hiding
// so much of the catalogue that browsing feels like paging through a phone book.
const PAGE_SIZE = 12;

export default function Shop() {
  usePageMeta('Shop', 'Browse premium wigs, including body wave, bone straight, curly and more.');
  const [searchParams, setSearchParams] = useSearchParams();
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  // A failed fetch used to leave the previous result set on screen under the new
  // filter's heading, so tapping a category during a failed request showed the
  // last category's products labelled "Curly" and the customer clicked through
  // to something unrelated. Report the failure instead of showing stale results.
  const [loadError, setLoadError] = useState(false);
  // Bumped by the retry button, because re-setting a param to the value it
  // already has is a no-op and would never re-run the fetch.
  const [reloadKey, setReloadKey] = useState(0);
  const resultsRef = useRef(null);

  const categorySlug = searchParams.get('category') || '';
  const filter = searchParams.get('filter') || '';
  const search = searchParams.get('search') || '';
  const sort = searchParams.get('sort') || 'newest';
  const hasActiveFilters = Boolean(categorySlug || filter || search);

  const requestedPage = Number.parseInt(searchParams.get('page') || '1', 10);
  const page = Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1;

  useEffect(() => {
    fetchCategories().then(setCategories).catch(() => {});
  }, []);

  // A renamed category leaves the old slug in shared links. Rewrite the address
  // bar to the current slug so the filter the customer chose is the one that
  // loads, and so copying the URL afterwards shares something that still works.
  useEffect(() => {
    if (!categorySlug || categories.some((c) => c.slug === categorySlug)) return;
    let active = true;
    resolveCategorySlug(categorySlug)
      .then((moved) => {
        if (!active || !moved) return;
        const next = new URLSearchParams(searchParams);
        next.set('category', moved);
        next.delete('page');
        setSearchParams(next, { replace: true });
      })
      .catch(() => {});
    return () => { active = false; };
  }, [categorySlug, categories, searchParams, setSearchParams]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(false);
    fetchProductsPaged({
      categorySlug: categorySlug || undefined,
      isNewArrival: filter === 'new' ? true : undefined,
      isFeatured: filter === 'bestsellers' ? true : undefined,
      search: search || undefined,
      sort,
      page,
      pageSize: PAGE_SIZE,
    })
      .then(({ rows, total: t }) => { if (active) { setProducts(rows); setTotal(t); } })
      .catch(() => { if (active) setLoadError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [categorySlug, filter, search, sort, page, reloadKey]);

  const title = useMemo(() => {
    if (search) return `Results for "${search}"`;
    if (filter === 'new') return 'New Arrivals';
    if (filter === 'bestsellers') return 'Best Sellers';
    const cat = categories.find((c) => c.slug === categorySlug);
    return cat ? cat.name : 'Shop All';
  }, [search, filter, categorySlug, categories]);

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const firstIndex = (currentPage - 1) * PAGE_SIZE;
  const visibleProducts = products;

  function updateParam(key, value) {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== 'page') next.delete('page');
    setSearchParams(next);
  }

  function goToPage(nextPage) {
    const target = Math.min(Math.max(nextPage, 1), pageCount);
    updateParam('page', target > 1 ? String(target) : '');
  }

  const firstRenderPage = useRef(currentPage);

  useEffect(() => {
    if (loading) return;
    if (firstRenderPage.current !== currentPage) {
      firstRenderPage.current = currentPage;
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      resultsRef.current?.scrollIntoView({
        behavior: reduced ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  }, [currentPage, loading]);

  useEffect(() => {
    if (loading || page === currentPage) return;
    const next = new URLSearchParams(searchParams);
    next.set('page', String(currentPage));
    setSearchParams(next, { replace: true });
  }, [page, currentPage, loading, searchParams, setSearchParams]);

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
          <div className="shop-toolbar" ref={resultsRef}>
            <span aria-live="polite">
              {loading
                ? 'Loading…'
                : `Showing ${firstIndex + 1}–${firstIndex + visibleProducts.length} of ${products.length} product${products.length === 1 ? '' : 's'}`}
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
            <>
              <div className="product-grid">
                {visibleProducts.map((p) => <ProductCard key={p.id} product={p} />)}
              </div>
              <Pagination page={currentPage} pageCount={pageCount} onPageChange={goToPage} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}