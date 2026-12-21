// GitHub Pages has no server-side routing: /b/<slug> is served by 404.html with an
// HTTP 404 status, which link previews and some browsers treat as an error.
// Shared links therefore point at the app root (HTTP 200) and carry the board in ?b=.

const SLUG = /^[a-z0-9]{4,32}$/;

/** The link we copy when someone shares a board. */
export function shareUrl(origin: string, base: string, slug: string): string {
  const root = base.endsWith("/") ? base : `${base}/`;
  return `${origin}${root}?b=${encodeURIComponent(slug)}`;
}

/** If the page was opened from a shared link, the path the router should show instead. */
export function boardPathFromSearch(search: string, base: string): string | null {
  const slug = new URLSearchParams(search).get("b");
  if (!slug || !SLUG.test(slug)) return null;
  const root = base.endsWith("/") ? base : `${base}/`;
  return `${root}b/${slug}`;
}
