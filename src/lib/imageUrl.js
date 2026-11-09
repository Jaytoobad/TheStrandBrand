// Every photo uploaded to the `product-images` bucket also gets a small copy
// (640px wide, ~60 KB) saved next to it as `<name>.thumb.jpg`. Cards and
// category tiles use the small copy; product pages use the full photo.
export const BUCKET_PATH = '/storage/v1/object/public/product-images/';

export const THUMB_WIDTH = 640;

export function thumbPath(path) {
  return path.replace(/\.[^./]+$/, '') + '.thumb.jpg';
}

export function thumbUrl(url) {
  if (!url || !url.includes(BUCKET_PATH) || url.includes('.thumb.')) return url;
  return thumbPath(url);
}

// Supabase Storage can serve an on-the-fly resized copy at
// /storage/v1/render/image/public/<path>?width=W&quality=Q. When a stored
// thumbnail is missing this produces a small image instead of forcing the
// browser to download the full-resolution original. The render endpoint
// counts against the same cached egress, but a 640px-wide copy is a fraction
// of the bytes.
export function thumbTransformUrl(url, width = THUMB_WIDTH, quality = 75) {
  if (!url || !url.includes(BUCKET_PATH)) return url;
  const path = url.split(BUCKET_PATH)[1];
  return `${BUCKET_PATH}render/image/public/${path}?width=${width}&quality=${quality}&format=webp`;
}

// onError handler: if the small copy is missing (e.g. an image added before
// thumbnails existed), fall back to the full photo, then to the placeholder.
export function imageFallback(fullUrl, placeholder) {
  return (e) => {
    const img = e.currentTarget;
    if (fullUrl && img.src !== fullUrl) { img.src = fullUrl; return; }
    img.onerror = null;
    img.src = placeholder;
  };
}
