// ProfileSettingsViewModel+Helpers: the username rules the server enforces again.

/** Lowercase ASCII letters, digits and underscores only; what typing keeps live. */
export const sanitizeUsernameInput = (value: string) => value.toLowerCase().replace(/[^a-z0-9_]/g, "");

export const normalizeUsername = (value: string) => sanitizeUsernameInput(value.trim());

/** 3 to 20 characters, at least one letter. The empty name is valid too: it clears the username. */
export const isValidUsername = (value: string) =>
  value === "" || (/^[a-z0-9_]{3,20}$/.test(value) && /[a-z]/.test(value));
