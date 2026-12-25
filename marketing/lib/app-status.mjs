// The live maintenance switch. `scripts/app-status` writes it to the KV key `status` in the
// `APP_STATUS` namespace, and `functions/app-config.json.js` lays it over app-config.json, so it
// reaches every app without a deploy. Both check it with `parseLiveStatus`, so they agree on what is valid.

const words = (value) => (typeof value === "string" && value.trim() !== "" ? value : undefined);

/**
 * The switch in KV's text: `{ maintenance: true }`, with `maintenanceMessage: { en, nb }` when both
 * texts have words. Anything else is null, so a bad value leaves app-config.json as committed.
 */
export function parseLiveStatus(text) {
  let value;
  try {
    value = JSON.parse(text ?? "");
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || value.maintenance !== true) return null;
  const message = typeof value.maintenanceMessage === "object" ? value.maintenanceMessage : null;
  const en = words(message?.en);
  const nb = words(message?.nb);
  return { maintenance: true, ...(en && nb && { maintenanceMessage: { en, nb } }) };
}

/** app-config.json with the switch on top. The switch only turns maintenance on, never off. */
export function applyLiveStatus(config, live) {
  if (!live) return config;
  const { maintenanceMessage: _, ...rest } = config;
  return { ...rest, ...live };
}
