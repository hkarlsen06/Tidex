/** A new row id: lowercase UUID v4, made on the client like the iOS app does. */
export const newId = (): string => crypto.randomUUID().toLowerCase();
