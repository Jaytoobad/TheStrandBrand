import { useEffect } from 'react';

// Injects a schema.org JSON-LD block into <head> for the current page.
//
// The payload includes merchant-supplied text (product names and descriptions
// come from the database), and JSON-LD is embedded inside a <script> element.
// A name containing "</script>" would otherwise terminate the tag early and turn
// the rest of the payload into markup, so every "<" is escaped to its unicode
// equivalent. That is valid JSON, so parsers see the original character, and it
// cannot break out of the script element.
//
// Blocks are keyed by `id`, so navigating between pages replaces the block for
// that id rather than accumulating duplicates, and removes it when the page
// that owns it unmounts.
export default function useJsonLd(id, data) {
  useEffect(() => {
    if (!id || !data) return undefined;

    const script = document.createElement('script');
    script.type = 'application/ld+json';
    script.id = id;
    script.textContent = JSON.stringify(data).replace(/</g, '\\u003c');

    const existing = document.getElementById(id);
    if (existing) existing.remove();
    document.head.appendChild(script);

    return () => {
      const current = document.getElementById(id);
      if (current) current.remove();
    };
  }, [id, data]);
}