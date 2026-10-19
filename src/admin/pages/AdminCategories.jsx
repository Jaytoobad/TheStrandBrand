import { useEffect, useState } from 'react';
import { fetchAllCategoriesPaged, saveCategory, setCategoryActive, uploadCategoryImage, reorderCategories } from '../../services/admin';
import { useToast } from '../../context/ToastContext';
import { compressImage } from '../../lib/imageCompression';
import PageLoader from '../../components/PageLoader';
import { formatCategoryName } from '../../config/siteConfig';
import LoadError from '../components/LoadError';
import AdminPagination, { PaginationSkeleton } from '../components/AdminPagination';

const PAGE_SIZE = 25;

const empty = { name: '', slug: '', description: '', image_url: '', sort_order: 0, is_active: true, sold_by_inches: false };

function slugify(str) { return str.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''); }

// Pasting a page link (instead of the image itself) is the usual reason an
// image URL "doesn't work". Explain how to grab the real image address.
function imageUrlHint(url) {
  if (/pinterest\.|pin\.it/i.test(url) && !/pinimg\.com/i.test(url)) {
    return 'That is a Pinterest page link, not the image. Open the pin, right-click the photo → "Copy image address" (it starts with https://i.pinimg.com).';
  }
  if (/amazon\.|amzn\./i.test(url) && !/media-amazon\.com|images-amazon\.com/i.test(url)) {
    return 'That is an Amazon product page link, not the image. Right-click the product photo → "Copy image address" (it starts with https://m.media-amazon.com).';
  }
  return 'This link does not load as an image. Right-click the picture → "Copy image address", or upload the image instead.';
}

export default function AdminCategories() {
  // `fullList` is the complete category list, fetched once. It is kept in state
  // because the drag-to-reorder feature sends the *complete* ordered ID list to
  // reorder_categories(), and because the stock/status of a sold-by-length
  // product is derived from the sum of its lengths — every variant row is
  // needed to render any page of products correctly. `page`/`total` slice only
  // what is rendered, so the table shows one page while reorder still works
  // across pages.
  const [fullList, setFullList] = useState([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [editing, setEditing] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [brokenUrl, setBrokenUrl] = useState(null);
  const { showToast } = useToast();

  function load() {
    setLoadError(false);
    setLoading(true);
    // pageSize 0 returns every row (see fetchAllCategoriesPaged), so the full
    // list is in memory for reorder and the display is sliced below.
    fetchAllCategoriesPaged({ page: 1, pageSize: 0 })
      .then(({ rows, total: t }) => { setFullList(rows); setTotal(t); })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }
  useEffect(load, []);

  // Page slice of the full list. Reorder mutates `fullList` and re-slices here,
  // so the visible rows always reflect the latest order without a refetch.
  const from = (page - 1) * PAGE_SIZE;
  const categories = fullList.slice(from, from + PAGE_SIZE);

  const imageUrl = editing?.image_url?.trim() || '';
  const imageBroken = Boolean(imageUrl) && brokenUrl === imageUrl;

  async function handleImageUpload(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { showToast(`${file.name} is not an image.`, 'error'); return; }
    if (file.size > 15 * 1024 * 1024) { showToast(`${file.name} is larger than 15MB.`, 'error'); return; }
    setUploading(true);
    try {
      const compressed = await compressImage(file);
      const url = await uploadCategoryImage(compressed);
      // The form may have been cancelled while uploading — don't reopen it.
      setEditing((prev) => (prev ? { ...prev, image_url: url } : prev));
    } catch {
      showToast('Image upload failed.', 'error');
    } finally {
      setUploading(false);
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    if (imageBroken) { showToast('The image link does not load. Fix it, upload an image, or clear the field.', 'error'); return; }
    // Without an in-flight guard two rapid submits both reached the insert
    // branch: the first succeeded, the second hit the unique constraint on
    // categories.slug, and the admin saw "Category saved" and "Could not save
    // category. The name may already be in use." at the same time for one
    // category. Set the flag before the first await, like the product and order
    // forms do.
    if (saving) return;
    setSaving(true);
    try {
      await saveCategory({ ...editing, sold_by_inches: Boolean(editing.sold_by_inches), image_url: imageUrl || null, slug: slugify(editing.name) }, editing.id);
      showToast('Category saved');
      setEditing(null);
      load();
    } catch {
      showToast('Could not save category. The name may already be in use.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(c) {
    try {
      await setCategoryActive(c.id, !c.is_active);
      load();
    } catch {
      showToast('Could not update category.', 'error');
    }
  }

  async function moveCategory(c, direction) {
    // Search the FULL list, not the page slice: a category on page 2 would not
    // be found in the page-1 array, and the up/down buttons would silently
    // disable. Reorder still sends the complete ordered ID list to the server.
    const current = allCategories.findIndex((item) => item.id === c.id);
    if (current < 0) return;
    const target = direction === 'up' ? current - 1 : current + 1;
    if (target < 0 || target >= allCategories.length) return;

    const reordered = [...allCategories];
    [reordered[current], reordered[target]] = [reordered[target], reordered[current]];
    setAllCategories(reordered);

    try {
      setReordering(true);
      await reorderCategories(reordered.map((c) => c.id));
      await load();
    } catch {
      showToast('Could not reorder category.', 'error');
      load();
    } finally {
      setReordering(false);
    }
  }

  // Don't return <PageLoader /> on every page turn — the table header stays and
  // the rows show a skeleton instead, so the admin keeps their place. The
  // reorder form below stays visible too, which is fine: it is empty until the
  // admin opens it.
  if (loading && allCategories.length === 0) return <PageLoader />;

  return (
    <div>
      <div className="admin-header">
        <h1>Categories</h1>
        <button className="btn btn-primary btn-sm" onClick={() => setEditing({ ...empty })}>+ Add Category</button>
      </div>

      {loadError && <LoadError what="categories" onRetry={load} />}

      <div className="data-table-wrap">
        <table className="data-table is-stacked">
          <thead><tr><th>#</th><th>Name</th><th>Description</th><th>Status</th><th>Type</th><th>Actions</th></tr></thead>
<tbody>
            {categories.map((c) => {
              // Disable against the FULL-list position, not the page index: a
              // category on page 2 should still be able to move above the last
              // row of page 1. `moveCategory` searches the full list too.
              const fullIndex = allCategories.findIndex((item) => item.id === c.id);
              return (
                <tr key={c.id}>
                  <td data-label="Order" className="cell-narrow">
                    <span className="text-muted">{c.sort_order}</span>
                    <div className="reorder-controls">
                      <button className="btn btn-xs btn-outline" onClick={() => moveCategory(c, 'up')} disabled={fullIndex === 0 || reordering} title="Move up">↑</button>
                      <button className="btn btn-xs btn-outline" onClick={() => moveCategory(c, 'down')} disabled={fullIndex === allCategories.length - 1 || reordering} title="Move down">↓</button>
                    </div>
                  </td>
                  <td className="cell-primary">{formatCategoryName(c.name)}</td>
                  <td data-label="Description" className="cell-wide">{c.description || '—'}</td>
                  <td data-label="Status"><span className={`admin-pill ${c.is_active ? 'is-good' : 'is-neutral'}`}>{c.is_active ? 'Active' : 'Hidden'}</span></td>
                  <td data-label="Type">{c.sold_by_inches ? <span className="admin-pill is-good">By length</span> : <span className="cell-muted">Standard</span>}</td>
                  <td className="table-actions">
                    <button className="btn btn-sm btn-outline" onClick={() => setEditing(c)}>Edit</button>
                    <button className="btn btn-sm btn-outline" onClick={() => toggleActive(c)}>{c.is_active ? 'Deactivate' : 'Activate'}</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <AdminPagination
        page={page}
        totalPages={Math.max(1, Math.ceil(total / PAGE_SIZE))}
        pageSize={PAGE_SIZE}
        sizeOptions={[10, 25, 50]}
        onChange={(p) => { setPage(p); }}
        disabled={loading}
      />

      {editing && (
        <form className="admin-form" onSubmit={handleSave} style={{ marginTop: 24 }}>
          <h3>{editing.id ? 'Edit Category' : 'New Category'}</h3>
          <div className="form-group"><label htmlFor="category-name">Name</label><input id="category-name" required value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></div>
          <div className="form-group"><label htmlFor="category-description">Description</label><textarea id="category-description" rows={2} value={editing.description || ''} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></div>

          <div className="form-group">
            <label htmlFor="category-image-url">Image</label>
            <input
              id="category-image-url"
              type="url"
              placeholder="Paste a direct image address, or upload below"
              value={editing.image_url || ''}
              onChange={(e) => setEditing({ ...editing, image_url: e.target.value })}
              aria-invalid={imageBroken}
              aria-describedby="category-image-help"
            />
            <div className="category-image-upload">
              <label className="btn btn-sm btn-outline">
                {uploading ? 'Uploading…' : 'Upload image'}
                <input type="file" accept="image/*" className="visually-hidden" onChange={handleImageUpload} disabled={uploading} />
              </label>
              {imageUrl && (
                <button type="button" className="btn btn-sm btn-outline" onClick={() => setEditing({ ...editing, image_url: '' })}>Clear</button>
              )}
            </div>
            {imageUrl && (
              <div className={`category-image-preview${imageBroken ? ' is-broken' : ''}`}>
                {!imageBroken && (
                  <img
                    src={imageUrl}
                    alt="Category preview"
                    referrerPolicy="no-referrer"
                    onError={() => setBrokenUrl(imageUrl)}
                  />
                )}
              </div>
            )}
            <p id="category-image-help" className={imageBroken ? 'form-error' : 'form-hint'}>
              {imageBroken ? imageUrlHint(imageUrl) : 'Tip: right-click any online image → "Copy image address". Uploading is the most reliable option.'}
            </p>
          </div>

          <div className="form-group"><label htmlFor="category-sort">Sort Order</label><input id="category-sort" type="number" value={editing.sort_order} onChange={(e) => setEditing({ ...editing, sort_order: Number(e.target.value) })} /></div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={Boolean(editing.sold_by_inches)}
              onChange={(e) => setEditing({ ...editing, sold_by_inches: e.target.checked })}
            />
            Sold strictly by length (inches)
          </label>
          <p className="form-hint">
            Products in this category are priced and stocked per length instead of at one price. The
            product form then asks for a price and stock for each length, customers must pick a length
            before paying, and shop cards show &ldquo;from&rdquo; the cheapest length. Leave this off for
            every other category — those keep their single price and &ldquo;price +/&minus;&rdquo; options.
          </p>
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="btn btn-outline" onClick={() => setEditing(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={uploading || saving}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
