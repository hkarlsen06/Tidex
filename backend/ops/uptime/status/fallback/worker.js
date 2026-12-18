// Serves the status pages through their home origin and shows a notice when it can't be reached.
import services from "../services.json" with { type: "json" };

const ORIGIN_TIMEOUT_MS = 8000;
// 502-504 come from the home proxy, 520-530 from Cloudflare when the tunnel is gone.
const ORIGIN_DOWN = new Set([502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 527, 530]);

const BRANDS = {
  tidex: { light: "#365cdb", dark: "#91b1ff" },
  paeonia: { light: "#b32761", dark: "#ff91bd" },
};

const COPY = {
  en: {
    title: (name) => `${name} status`,
    heading: "Status updates are paused",
    body: (name) =>
      `The system that monitors ${name} is offline, so this page can't show live results. ` +
      `This doesn't mean ${name} is down. The page will reload on its own when monitoring is back.`,
    link: "Go to",
  },
  nb: {
    title: (name) => `Status for ${name}`,
    heading: "Statusoppdateringer er satt på pause",
    body: (name) =>
      `Systemet som overvåker ${name}, er utilgjengelig, så denne siden kan ikke vise oppdatert status. ` +
      `Det betyr ikke at ${name} er nede. Siden lastes inn på nytt av seg selv når overvåkingen er tilbake.`,
    link: "Gå til",
  },
};

export default {
  async fetch(request) {
    const origin = await fetch(request, { signal: AbortSignal.timeout(ORIGIN_TIMEOUT_MS) }).catch(
      () => null,
    );
    if (origin !== null && !ORIGIN_DOWN.has(origin.status)) return origin;
    return fallback(request);
  },
};

export function fallback(request) {
  const url = new URL(request.url);
  const service = services.find((entry) => entry.domain === url.hostname);
  const headers = { "Cache-Control": "no-store", "Retry-After": "60", "X-Status-Fallback": "1" };
  const page = url.pathname === "/" || url.pathname.replace(/\/$/, "") === `/status/${service?.slug}`;
  if (service === undefined || !page || !["GET", "HEAD"].includes(request.method)) {
    return new Response("Status monitoring is temporarily offline.\n", {
      status: 503,
      headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  const html = render(service, language(service, request.headers.get("Accept-Language")));
  return new Response(request.method === "HEAD" ? null : html, {
    status: 503,
    headers: {
      ...headers,
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
    },
  });
}

export function language(service, acceptLanguage) {
  if (!(service.languages ?? []).includes("nb-NO")) return "en";
  const first = (acceptLanguage ?? "").split(",")[0].trim().slice(0, 2).toLowerCase();
  return ["nb", "nn", "no"].includes(first) ? "nb" : "en";
}

function render(service, lang) {
  const copy = COPY[lang];
  const brand = BRANDS[service.slug] ?? BRANDS.tidex;
  const site = new URL(service.website);
  return `<!doctype html>
<html lang="${lang === "nb" ? "nb-NO" : "en"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="60">
<meta name="robots" content="noindex">
<title>${escape(copy.title(service.name))}</title>
<style>
:root{color-scheme:light dark;--paper:#fff;--ink:#172039;--muted:#59677c;--hair:#e1e6ee;--brand:${brand.light};
font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--paper);color:var(--ink)}
@media (prefers-color-scheme:dark){:root{--paper:#0c1321;--ink:#f1f5ff;--muted:#a1b2cc;--hair:#29364c;--brand:${brand.dark}}}
body{margin:0;min-height:100vh;display:grid;place-items:center}
main{max-width:34rem;padding:2rem 1.5rem}
.name{margin:0 0 2rem;font-weight:650;color:var(--brand)}
h1{margin:0 0 .75rem;font-size:1.5rem;line-height:1.25}
p{margin:0 0 1.5rem;color:var(--muted)}
a{color:var(--brand);font-weight:600;text-decoration:none}
a:hover{text-decoration:underline}
</style>
</head>
<body>
<main>
<p class="name">${escape(service.name)}</p>
<h1>${escape(copy.heading)}</h1>
<p>${escape(copy.body(service.name))}</p>
<a href="${escape(site.href)}">${escape(copy.link)} ${escape(site.hostname)} →</a>
</main>
</body>
</html>
`;
}

function escape(text) {
  return String(text).replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char],
  );
}
