// ConnectAIPromoCard.dismissedKey: closed on this device only.
const KEY = "hasDismissedConnectAICard";

export const dismissedConnectAI = {
  get: () => {
    try {
      return localStorage.getItem(KEY) === "1";
    } catch {
      return false;
    }
  },
  set: () => {
    try {
      localStorage.setItem(KEY, "1");
    } catch {}
  },
};
