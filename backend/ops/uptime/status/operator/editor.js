"use strict";
const $ = (id) => document.getElementById(id);
const product = () => $("product").value;
const app = () => $("product").selectedOptions[0].text;
const selected = () => historyByApp[product()].find((item) => item.id === $("incident").value);
let historyByApp, pending;
function showEditor() {
  $("fields").hidden = false;
  $("preview").hidden = true;
  $("product").disabled = $("incident").disabled = false;
  pending = null;
}
function selectIncident() {
  const existing = selected();
  $("title-field").hidden = $("title").disabled = !!existing;
  $("stage").querySelector("[value=resolved]").disabled = !existing;
  $("message").value = $("title").value = "";
  $("stage").value = existing?.items[0].stage || "investigating";
  $("result").textContent = "";
}
function selectApp() {
  $("live").href = "https://status." + product() + ".no/";
  const list = historyByApp[product()];
  $("incident").replaceChildren(new Option("New incident", ""));
  const recent = $("recent");
  recent.replaceChildren();
  for (const item of list) {
    if (item.items[0].stage !== "resolved") $("incident").add(new Option(item.title, item.id));
    const card = document.createElement("article");
    const title = document.createElement("h2");
    title.textContent = item.title;
    card.append(title);
    for (const update of item.items) {
      const stamp = document.createElement("span"),
        body = document.createElement("p");
      stamp.textContent = update.stage + " · " + new Date(update.time * 1000).toLocaleString();
      body.textContent = update.body;
      card.append(stamp, body);
    }
    recent.append(card);
  }
  selectIncident();
}
async function load() {
  const response = await fetch("/api", { cache: "no-store" });
  if (!response.ok) throw new Error("Cannot load updates");
  historyByApp = await response.json();
  $("fields").disabled = false;
  $("product").onchange = selectApp;
  $("incident").onchange = selectIncident;
  selectApp();
}
$("form").onsubmit = (event) => {
  event.preventDefault();
  const existing = selected();
  pending = {
    product: product(),
    id: existing?.id || crypto.randomUUID(),
    title: existing?.title || $("title").value.trim(),
    message: $("message").value.trim(),
    stage: $("stage").value,
    version: existing?.items.length || 0,
  };
  if (!pending.message || !pending.title) {
    $("result").textContent = "Enter a title and a message.";
    return;
  }
  $("fields").hidden = true;
  $("product").disabled = $("incident").disabled = true;
  $("preview").hidden = false;
  $("target").textContent = app() + " · " + $("stage").selectedOptions[0].text;
  $("heading").textContent = pending.title;
  $("body").textContent = pending.message;
  $("publish").textContent = "Publish on " + app();
  $("result").textContent = "";
};
$("edit").onclick = showEditor;
$("publish").onclick = async () => {
  $("edit").disabled = $("publish").disabled = true;
  try {
    const response = await fetch("/api", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(pending),
    });
    if (!response.ok) throw new Error("Request rejected");
    await load();
    showEditor();
    $("result").textContent = "Saved. The public page and RSS feed should update within a minute.";
  } catch {
    $("result").textContent = "Could not confirm this update. Check the public page and reload before posting again.";
  }
  $("edit").disabled = $("publish").disabled = false;
};
load().catch(() => {
  $("result").textContent = "Unable to load your incidents. Reload to retry.";
});
