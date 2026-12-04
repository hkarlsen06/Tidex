// Same-origin copy of https://tidex.no/legal/* (version.json and the policy pages), so the app
// can read the legal manifest without a cross-origin request. Cached briefly at the edge.
const ORIGIN = "https://tidex.no";
const MAX_AGE = 300;

export const onRequestGet: PagesFunction = async ({ request }) => {
  const url = new URL(request.url);
  const upstream = await fetch(`${ORIGIN}${url.pathname}${url.search}`, {
    headers: { Accept: request.headers.get("Accept") ?? "*/*" },
    cf: { cacheTtl: MAX_AGE, cacheEverything: true },
  });
  const headers = new Headers();
  for (const name of ["Content-Type", "ETag", "Last-Modified"]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  headers.set("Cache-Control", upstream.ok ? `public, max-age=${MAX_AGE}` : "no-store");
  return new Response(upstream.body, { status: upstream.status, headers });
};
