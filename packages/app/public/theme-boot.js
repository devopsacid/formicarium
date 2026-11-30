// Theme before first paint (UX-S1). A classic, blocking script in <head>: the CSP forbids inline
// script, so it is a file. It only copies a saved manual choice onto <html data-theme>; with no
// choice the CSS follows prefers-color-scheme. Keep the key and the values in step with
// packages/ui/src/theme/theme.ts (a unit test checks both).
(function () {
  try {
    var pref = globalThis.localStorage.getItem('formicarium.theme.v1');
    if (pref === 'light' || pref === 'dark')
      globalThis.document.documentElement.setAttribute('data-theme', pref);
  } catch {
    // storage blocked: follow the system setting
  }
})();
