// Runs before first paint so a saved dark or light theme never flashes the other one.
// Kept as a file because the CSP allows no inline scripts. Mirrors src/app/theme.tsx.
(function () {
  var pref = "system";
  try {
    pref = localStorage.getItem("tidex.theme") || "system";
  } catch (e) {}
  var dark = pref === "dark" || (pref !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  var root = document.documentElement;
  root.dataset.theme = dark ? "dark" : "light";
  root.style.colorScheme = dark ? "dark" : "light";
})();
