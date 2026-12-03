import type { APIRoute } from 'astro';

// robots.txt: preview and test builds disallow all crawling.
export const GET: APIRoute = () => {
  // PUBLIC_SITE_NOINDEX=true is for test/staging deploys only (see
  // BaseLayout.astro); it must stay unset on the real cgcontrols.ie build.
  const noindex =
    process.env.GITHUB_PAGES_PREVIEW === 'true' || import.meta.env.PUBLIC_SITE_NOINDEX === 'true';

  const body = noindex
    ? 'User-agent: *\nDisallow: /\n'
    : 'User-agent: *\nAllow: /\nDisallow: /keystatic/\nDisallow: /api/keystatic/\n\nSitemap: https://cgcontrols.ie/sitemap-index.xml\n';

  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
