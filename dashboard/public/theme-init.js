// Paste inside <head> as an INLINE <script> BEFORE your CSS/JS bundle.
// Prevents the flash of the wrong theme. Stored values: "light" | "dark" | "system".
(function () {
  try {
    // Same key as src/hooks/useTheme.ts ("theme" kept as a fallback for older saves).
    var pref = localStorage.getItem('housr-theme') || localStorage.getItem('theme') || 'light';
    var d = localStorage.getItem('density');
    if (pref === 'light' || pref === 'dark') document.documentElement.setAttribute('data-theme', pref);
    else document.documentElement.setAttribute('data-theme',
      matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    if (d) document.documentElement.setAttribute('data-density', d);
  } catch {}
})();
