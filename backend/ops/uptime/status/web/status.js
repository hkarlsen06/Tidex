"use strict";
const $ = (id) => document.getElementById(id);
const brand = document.documentElement.dataset.brand;
const layers = {
  info: '<path d="M12 6v7m0 4v.2"/>',
  ok: '<path d="m5 12 5 5L19 7"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  website: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  app: '<rect x="3" y="3" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 6.5h1M7 17.5h1"/>',
  media: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m5 20 9-9 7 7"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18"/>',
  signed: '<path d="M4 10a8 8 0 0 1 14-4l2 2M20 4v4h-4M20 14a8 8 0 0 1-14 4l-2-2m0 4v-4h4"/>',
  sign: '<rect x="4" y="10" width="16" height="11" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3m-5 5v2"/>',
  empty: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
};
function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  if (name === "chevron") svg.setAttribute("class", name);
  svg.innerHTML = layers[name];
  return svg;
}
function make(tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value != null) element.textContent = value;
  return element;
}
const saved = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
function store(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}
const primary = navigator.languages.map((x) => x.slice(0, 2)).find((x) => ["no", "nb", "en"].includes(x));
let lang = saved("locale") || (["no", "nb"].includes(primary) ? "nb" : "en");
const t = (en, nb) => (lang === "nb" ? nb : en);
const locale = () => t("en-GB", "nb-NO");
const ranges = { "24h": 1, "7d": 7, "30d": 30, "90d": 90 };
const requested = new URL(location.href).searchParams.get("range") || saved("range");
let period = Object.hasOwn(ranges, requested) ? requested : "30d";
let current,
  failed = false,
  offset = 0;
const now = () => Date.now() / 1000 + offset;
const stale = (time) => now() - time > 210 || now() - time < -90;
const number = (v, options) => v.toLocaleString(locale(), options);
function rate(up, total) {
  if (!total) return "—";
  const percent = up === total ? 100 : Math.min(99.99, Math.round((10000 * up) / total) / 100);
  return number(percent, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%";
}
function date(time, precision = "full", language = locale()) {
  const options = precision === "clock" ? {} : { month: "short", day: "numeric" };
  if (precision !== "date") Object.assign(options, { hour: "2-digit", minute: "2-digit" });
  if (precision === "full") options.year = "numeric";
  return new Date(time * 1000).toLocaleString(language, options);
}
function artwork() {
  const petal = brand === "paeonia";
  let lines = '<g stroke="currentColor" stroke-width=".95" fill="none">';
  for (let i = 0; i < 33; i++) {
    const d = petal
      ? `M ${36 - i * 4} 228 C 133 ${180 - i * 4} ${309 - i * 3} ${324 - i * 6} ${348 + i * 1.5} ${96 + i * 5} S ${518 + i * 2} ${-70 + i * 10} 595 ${110 + i * 5}`
      : `M -10 ${144 + i * 2} C 143 ${48 + i * 6} ${229 - i * 1.7} ${239 - i * 2} 354 ${100 + i * 3.4} S 524 ${33 + i * 7} 604 ${128 + i * 3}`;
    lines += `<path opacity="${0.44 - i * 0.008}" d="${d}"/>`;
  }
  const x = petal ? 348 : 354,
    y = petal ? 96 : 100;
  lines += `</g><g transform="translate(${x} ${y})" fill="currentColor">
    <circle r="65" opacity=".06"/><circle r="36" opacity=".09"/><circle r="17" opacity=".15"/>
    <circle r="7" stroke="var(--paper)" stroke-width="3"/></g>`;
  $("art").innerHTML = lines;
}
function health(s) {
  if (stale(s.last) || (!s.sync && stale(current.time))) return ["unknown", t("Unknown", "Ukjent")];
  return (
    [
      ["down", t("Unavailable", "Utilgjengelig")],
      ["ok", t("Operational", "I drift")],
      ["warn", t("Checking", "Sjekker")],
      ["warn", t("Maintenance", "Vedlikehold")],
    ][s.state] || ["unknown", t("Unknown", "Ukjent")]
  );
}
function banner(active) {
  const states = current?.services.map((s) => health(s)[0]) || [];
  let tone = "ok",
    title = t("All systems operational", "Alle systemer er i drift");
  if (states.includes("down")) {
    tone = "down";
    title = t("Service disruption", "Driftsproblemer");
  } else if (!states.length || states.includes("unknown") || failed) {
    tone = "unknown";
    title = t("Live status unavailable", "Sanntidsstatus er utilgjengelig");
  } else if (active.length || states.includes("warn")) {
    tone = "warn";
    title = active.length ? t("Ongoing incident", "Pågående hendelse") : t("Checking services", "Sjekker tjenester");
    if (active.length && active.every((e) => e.items[0].stage === "maintenance"))
      title = t("Maintenance in progress", "Vedlikehold pågår");
  }
  $("hero").dataset.tone = tone;
  $("mark").innerHTML = layers[tone === "ok" ? "ok" : "info"];
  $("headline").textContent = title;
  const last = current ? Math.min(...current.services.map((s) => s.last)) : null;
  $("checked").textContent = last
    ? t("Last checked ", "Sist sjekket ") +
      date(last, stale(last) ? "full" : "clock") +
      "  ·  " +
      t("Updates automatically", "Oppdateres automatisk")
    : t("Trying again shortly", "Prøver igjen snart");
}
function describe(range, i) {
  const start = range.start + i * range.width,
    end = Math.min(range.end || current.time || now(), start + range.width);
  const slot = range.bins[i];
  const heading =
    date(start, "minute") + " – " + date(end, date(start, "date") === date(end, "date") ? "clock" : "minute");
  if (!slot) return heading + "\n" + t("No recorded checks", "Ingen registrerte sjekker");
  const [up, down, ping] = slot;
  return (
    heading +
    "\n" +
    rate(up, up + down) +
    "  ·  " +
    number(up + down) +
    t(" checks", " sjekker") +
    (down ? "\n" + number(down) + t(" failed", " mislyktes") : "") +
    (ping !== null ? "\n" + t("Average ", "Gjennomsnitt ") + ping + " ms" : "")
  );
}
function hideHint() {
  $("hint").hidden = true;
  document.querySelector(".strip .selected")?.classList.remove("selected");
}
function strip(s, range) {
  const el = make("div", "strip");
  const count = range.bins.length;
  el.dataset.count = count;
  el.tabIndex = 0;
  el.setAttribute("role", "slider");
  el.setAttribute("aria-label", s[lang] + " " + t("availability history", "tilgjengelighet"));
  el.setAttribute("aria-valuemin", "1");
  el.setAttribute("aria-valuemax", count);
  for (const slot of range.bins) {
    const bar = make("i");
    bar.dataset.level = !slot ? "gap" : !slot[1] ? "ok" : slot[0] ? "partial" : "down";
    el.append(bar);
  }
  let i = count - 1;
  function select(index, show = true) {
    i = Math.min(count - 1, Math.max(0, index));
    const info = describe(range, i);
    el.setAttribute("aria-valuenow", i + 1);
    el.setAttribute("aria-valuetext", info);
    if (!show) return;
    hideHint();
    const cell = el.children[i];
    cell.classList.add("selected");
    const hint = $("hint");
    hint.textContent = info;
    hint.hidden = false;
    const box = cell.getBoundingClientRect();
    hint.style.left =
      Math.max(12, Math.min(innerWidth - hint.offsetWidth - 12, box.x + box.width / 2 - hint.offsetWidth / 2)) + "px";
    hint.style.top = (box.top < hint.offsetHeight + 16 ? box.bottom + 10 : box.top - hint.offsetHeight - 10) + "px";
  }
  select(i, false);
  el.select = select;
  el.onfocus = () => select(i);
  el.onpointerdown = el.onpointermove = (e) =>
    select(Math.floor((count * (e.clientX - el.getBoundingClientRect().left)) / el.offsetWidth));
  el.onblur = hideHint;
  el.onpointerleave = (e) => {
    if (e.pointerType !== "touch") hideHint();
  };
  el.onkeydown = (e) => {
    const keys = { ArrowLeft: i - 1, ArrowDown: i - 1, ArrowRight: i + 1, ArrowUp: i + 1, Home: 0, End: count - 1 };
    if (e.key === "Escape") hideHint();
    if (Object.hasOwn(keys, e.key)) {
      e.preventDefault();
      select(keys[e.key]);
    }
  };
  return el;
}
const expanded = new Set();
function metrics(range, count, service) {
  const { ping } = service;
  const panel = make("div", "metrics");
  const timed = range.bins.filter((b) => b && b[2] !== null);
  const total = timed.reduce((n, b) => n + b[0], 0);
  const avg = total ? Math.round(timed.reduce((n, b) => n + b[2] * b[0], 0) / total) : null;
  const details = service.sync
    ? [
        [t("Last checked", "Sist sjekket"), service.last ? date(service.last, "minute") : "—"],
        [t("Checks recorded", "Antall sjekker"), number(count)],
        [t("Failed checks", "Mislykkede sjekker"), number(range.bins.reduce((n, b) => n + (b?.[1] || 0), 0))],
      ]
    : [
        [t("Last response", "Siste svartid"), ping === null ? "—" : ping + " ms"],
        [t("Average response", "Snittsvartid"), avg === null ? "—" : avg + " ms"],
        [t("Checks recorded", "Antall sjekker"), number(count)],
      ];
  for (const [label, value] of details) {
    const metric = make("div", "metric");
    metric.append(make("span", null, label), make("b", null, value));
    panel.append(metric);
  }
  if (service.sync) {
    panel.append(
      make(
        "p",
        "explanation",
        t(
          "A test account checks that a signed-in request and a live subscription both work.",
          "En testkonto sjekker at både en innlogget forespørsel og sanntidsoppdateringer virker.",
        ),
      ),
    );
  }
  if (timed.length) {
    const graph = icon("info");
    graph.setAttribute("viewBox", "0 0 200 48");
    graph.setAttribute("preserveAspectRatio", "none");
    const top = Math.max(1, ...timed.map((b) => b[2]));
    let path = "",
      gap = true;
    range.bins.forEach((b, i) => {
      if (!b || b[2] === null) {
        gap = true;
        return;
      }
      path += (gap ? "M" : "L") + (200 * i) / (range.bins.length - 1) + " " + (46 - (b[2] / top) * 44);
      gap = false;
    });
    graph.innerHTML = `<path d="${path}" vector-effect="non-scaling-stroke"/>`;
    graph.setAttribute("aria-hidden", "false");
    graph.setAttribute(
      "aria-label",
      t("Average response time, peak ", "Gjennomsnittlig svartid, høyeste verdi ") + top + " ms",
    );
    panel.append(graph);
  }
  return panel;
}
function row(s) {
  const range = { ...s.ranges[period], end: s.sync ? now() : current.time },
    el = make("article", "service"),
    button = make("button", "row");
  const [tone, label] = health(s);
  const good = range.bins.reduce((sum, b) => sum + (b?.[0] || 0), 0);
  const total = good + range.bins.reduce((sum, b) => sum + (b?.[1] || 0), 0);
  const badge = make("span", "health", label);
  badge.dataset.tone = tone;
  badge.title = label;
  button.append(
    icon(s.en.split(" ")[0].split("-")[0].toLowerCase()),
    make("b", null, s[lang]),
    badge,
    make("span", "rate", rate(good, total)),
    icon("chevron"),
  );
  const scale = make("div", "scale");
  scale.append(
    make("span", null, date(range.start, period === "24h" ? "clock" : "date")),
    make("span", null, !range.end ? "—" : stale(range.end) ? date(range.end) : t("Now", "Nå")),
  );
  const panel = metrics(range, total, s);
  function toggle() {
    button.setAttribute("aria-expanded", expanded.has(s.en));
    panel.hidden = !expanded.has(s.en);
  }
  toggle();
  button.onclick = () => {
    if (expanded.has(s.en)) expanded.delete(s.en);
    else expanded.add(s.en);
    toggle();
  };
  el.append(button, strip(s, range), scale, panel);
  return el;
}
const isDrill = (event) => String(event.title).startsWith("[TEST] ");
function incident(e, pinned) {
  const drill = isDrill(e);
  const card = make("details", drill ? "event drill" : "event"),
    summary = make("summary");
  card.id = "incident-" + e.id;
  card.lang = "en";
  card.open = document.getElementById(card.id)?.open ?? (pinned || location.hash === "#" + card.id);
  function meta(item) {
    const line = make("div", "meta");
    line.dataset.tone = item.stage === "resolved" ? "ok" : "warn";
    line.append(make("strong", null, item.stage.charAt(0).toUpperCase() + item.stage.slice(1)));
    if (item.time) line.append(make("time", null, date(item.time, "full", "en-GB")));
    return line;
  }
  const title = make("div");
  title.append(make("h3", null, e.title), meta(e.items[0]));
  if (drill) {
    title.append(make("p", "meta", "This drill does not affect service."));
  }
  summary.append(title, icon("chevron"));
  const updates = make("ol", "updates");
  card.append(summary, updates);
  for (const item of e.items) {
    const post = make("li", "update");
    post.dataset.tone = item.stage === "resolved" ? "ok" : "warn";
    const message = drill ? item.body.replace(/^\[TEST\] /, "") : item.body;
    post.append(meta(item), make("p", null, message));
    updates.append(post);
  }
  return card;
}
function render() {
  hideHint();
  document.documentElement.lang = lang;
  $("code").textContent = lang === "nb" ? "NO" : "EN";
  $("lang").value = lang;
  $("rss").textContent = t("RSS feed", "RSS-strøm");
  $("rss").parentNode.setAttribute("aria-label", $("rss").textContent);
  $("refresh").setAttribute("aria-label", t("Refresh status", "Oppdater status"));
  $("policy").textContent = t("Times in your local time zone", "Tider vises i din tidssone");
  if (!current) {
    if (failed) banner([]);
    return;
  }
  const active = current.events.filter((e) => e.items[0].stage !== "resolved");
  banner(active.filter((e) => !isDrill(e)));
  active.sort((a, b) => isDrill(a) - isDrill(b));
  $("active").hidden = !active.length;
  $("active").replaceChildren(...active.map((e) => incident(e, true)));
  $("monitors").hidden = $("events").hidden = false;
  $("history").textContent = t("Service history", "Tjenestehistorikk");
  $("periods").setAttribute("aria-label", t("History period", "Tidsrom"));
  for (const b of $("periods").children) {
    b.setAttribute("aria-pressed", period === b.value);
    b.setAttribute(
      "aria-label",
      b.value === "24h" ? t("24 hours", "24 timer") : ranges[b.value] + t(" days", " dager"),
    );
    b.textContent = b.value === "24h" ? t("24h", "24t") : b.value;
  }
  const previous = document.activeElement;
  const focus = [...$("services").querySelectorAll(".row,.strip")].indexOf(previous);
  const selected = previous?.getAttribute("aria-valuenow");
  $("services").replaceChildren(...current.services.map(row));
  const next = $("services").querySelectorAll(".row,.strip")[focus];
  next?.focus({ preventScroll: true });
  if (selected && focus >= 0) next?.select(selected - 1);
  $("method").textContent = t(
    "Availability is the share of successful checks.",
    "Tilgjengelighet viser andelen vellykkede sjekker.",
  );
  $("legend").replaceChildren(
    ...[
      ["bar", t("Up", "I drift")],
      ["warnbar", t("Some failures", "Enkelte feil")],
      ["downbar", t("Down", "Nede")],
      ["gap", t("No data", "Ingen data")],
    ].map(([key, label]) => {
      const entry = make("i", null, label);
      entry.style.setProperty("--tone", "var(--" + key + ")");
      return entry;
    }),
  );
  $("past").textContent = t("Past incidents", "Tidligere hendelser");
  const days = ranges[period];
  $("scope").textContent =
    days === 1 ? t("Last 24 hours", "Siste 24 timer") : t("Last ", "Siste ") + days + t(" days", " dager");
  const past = current.events.filter(
    (e) =>
      e.items[0].stage === "resolved" &&
      (e.items[0].time >= now() - days * 86400 || location.hash === "#incident-" + e.id),
  );
  const empty = make("div", "empty"),
    message = make("div");
  message.append(
    make("h3", null, t("No resolved incidents", "Ingen løste hendelser")),
    make(
      "p",
      null,
      t(
        "Brief check failures can appear in the charts without a published incident.",
        "Korte feil kan vises i grafene uten at det er publisert en hendelse.",
      ),
    ),
  );
  empty.append(icon("empty"), message);
  $("timeline").replaceChildren(...(past.length ? past.map((e) => incident(e, false)) : [empty]));
}
async function refresh() {
  if ($("refresh").disabled) return;
  $("refresh").disabled = true;
  const first = !current;
  try {
    const response = await fetch("/availability.json", { cache: "no-store", signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error("Unavailable");
    const data = await response.json();
    if (!data.services.length || !Array.isArray(data.events)) throw new Error("Invalid");
    const serverTime = Date.parse(response.headers.get("date")) / 1000;
    offset = Number.isFinite(serverTime) ? serverTime - Date.now() / 1000 : 0;
    current = data;
    failed = false;
  } catch {
    failed = true;
  }
  $("refresh").disabled = false;
  render();
  if (first && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
for (const key of Object.keys(ranges)) {
  const b = make("button");
  b.value = key;
  b.onclick = () => {
    period = key;
    store("range", key);
    const url = new URL(location.href);
    url.searchParams.set("range", key);
    history.replaceState(null, "", url);
    render();
  };
  $("periods").append(b);
}
$("lang").onchange = (e) => {
  lang = e.target.value;
  store("locale", lang);
  render();
};
$("refresh").onclick = refresh;
addEventListener("scroll", hideHint, { passive: true });
addEventListener("pointerdown", (e) => {
  if (!e.target.closest(".strip")) hideHint();
});
addEventListener("visibilitychange", () => {
  if (!document.hidden) refresh();
});
artwork();
render();
refresh();
setInterval(() => {
  if (!document.hidden) refresh();
}, 30000);
