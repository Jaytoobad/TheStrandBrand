import { useEffect } from 'react';
import { siteConfig, getPublicSiteUrl } from '../config/siteConfig';
import { metaText } from '../lib/structuredData';

// Sets the browser tab title and the page's meta description.
// Call it once near the top of any page component, e.g.:
//   usePageMeta('Shop All', 'Browse premium wigs — body wave, bone straight, curly and more.');
//
// The third argument describes a page that is more than a title and a sentence.
// A product page passes its own photo, so a link shared on WhatsApp previews the
// wig rather than the logo, and its real address, because the page can be
// reached at a slug an old link still points at:
//   usePageMeta(name, description, { image, canonical })

const DEFAULT_TITLE = `${siteConfig.brandName} | ${siteConfig.tagline}`;
const DEFAULT_IMAGE = '/assets/og-image.jpg';
// What a search result shows before it truncates. Anything longer is cut in the
// results anyway, and a description that overruns it is truncated mid-word.
const SUMMARY_LIMIT = 160;

function absolute(url) {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  return `${getPublicSiteUrl()}${url.startsWith('/') ? '' : '/'}${url}`;
}

function setMeta(key, name, content) {
  if (!content) return;
  let tag = document.head.querySelector(`meta[${key}="${name}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(key, name);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
}

function removeMeta(key, name) {
  document.head.querySelector(`meta[${key}="${name}"]`)?.remove();
}

function setCanonical(url) {
  let link = document.head.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', url);
}

// The address this page should be indexed under, when the caller does not name
// one. Only the page number survives: a filter, a sort or a search term is a view
// of /shop rather than a document of its own, and letting those into the
// canonical would tell a crawler the shop is a different page every time
// somebody changes the sort. Keeping the page number keeps paginated listings
// from being collapsed onto each other.
function locationUrl() {
  const { pathname, search } = window.location;
  const page = new URLSearchParams(search).get('page');
  return absolute(`${pathname}${page && page !== '1' ? `?page=${encodeURIComponent(page)}` : ''}`);
}

export default function usePageMeta(title, description, { image, canonical, noindex = false } = {}) {
  useEffect(() => {
    const pageTitle = title ? `${title} | ${siteConfig.brandName}` : DEFAULT_TITLE;
    document.title = pageTitle;

    const pageUrl = canonical ? absolute(canonical) : locationUrl();
    setCanonical(pageUrl);

    // A page that does not exist still answers 200 with the app shell, so without
    // this a crawler files every dead link as a page of its own and follows the
    // links out of it.
    if (noindex) setMeta('name', 'robots', 'noindex, follow');
    else removeMeta('name', 'robots');

    const summary = metaText(description, SUMMARY_LIMIT);
    if (summary) setMeta('name', 'description', summary);

    // Link previews. og: and twitter: are kept identical on purpose: WhatsApp,
    // Facebook and X each read a different subset of them, and a page that fills
    // in one set but not the other previews differently depending on where the
    // customer shared the link.
    const previewImage = absolute(image) || absolute(DEFAULT_IMAGE);
    setMeta('property', 'og:url', pageUrl);
    setMeta('property', 'og:title', pageTitle);
    setMeta('property', 'og:image', previewImage);
    setMeta('name', 'twitter:title', pageTitle);
    setMeta('name', 'twitter:image', previewImage);
    if (summary) {
      setMeta('property', 'og:description', summary);
      setMeta('name', 'twitter:description', summary);
    }

    if (previewImage === absolute(DEFAULT_IMAGE)) return;
    // The 1200×630 dimensions and the logo alt text describe the default card
    // only. Left in place they would misdescribe a product photo as a
    // 1200×630 image of the logo.
    removeMeta('property', 'og:image:width');
    removeMeta('property', 'og:image:height');
    setMeta('property', 'og:image:alt', title || siteConfig.brandName);
  }, [title, description, image, canonical, noindex]);
}
