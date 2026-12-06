/* Runs before first paint so the saved theme never flashes. Classic script, no inline code (CSP). */
(function () {
  var t = 'auto';
  try { var s = localStorage.getItem('tandem.theme'); if (s === 'light' || s === 'dark') t = s; } catch (e) { /* private mode */ }
  document.documentElement.setAttribute('data-theme', t);
  if (t === 'auto') return;
  var c = t === 'dark' ? '#1A1714' : '#FBF7F0';
  var metas = document.querySelectorAll('meta[name="theme-color"]');
  for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', c);
})();
