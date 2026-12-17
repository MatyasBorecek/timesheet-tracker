/* Stint prototype — icons, toast, dialog, popover, a11y announcer. */
(function () {
  'use strict';
  var S = window.Stint;

  S.$ = function (sel, root) { return (root || document).querySelector(sel); };
  S.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  S.on = function (root, type, sel, fn, opts) {
    root.addEventListener(type, function (e) {
      var t = e.target.closest ? e.target.closest(sel) : null;
      if (t && root.contains(t)) fn.call(t, e, t);
    }, opts);
  };

  /* tiny event bus; listeners can be bound to an AbortSignal (view teardown) */
  var subs = {};
  S.bus = {
    on: function (type, fn, signal) {
      (subs[type] = subs[type] || []).push(fn);
      if (signal) signal.addEventListener('abort', function () { S.bus.off(type, fn); });
    },
    off: function (type, fn) { subs[type] = (subs[type] || []).filter(function (f) { return f !== fn; }); },
    emit: function (type, arg) { (subs[type] || []).slice().forEach(function (f) { try { f(arg); } catch (e) { console.error(e); } }); }
  };

  /* ---------- icons (24 viewBox, 1.75 stroke, round) ---------- */
  var P = {
    day: '<path d="M4 6h10M4 12h16M4 18h12"/>',
    week: '<path d="M6 20v-8M12 20V5M18 20v-5"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
    play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
    pencil: '<path d="M4 20l1-4L16 5l3 3L8 19z"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    cl: '<path d="M15 5l-7 7 7 7"/>',
    cr: '<path d="M9 5l7 7-7 7"/>',
    cd: '<path d="M5 9l7 7 7-7"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
    auto: '<circle cx="12" cy="12" r="8"/><path d="M12 4v16" /><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>',
    wifi: '<path d="M4 9.5a12 12 0 0 1 16 0M7 13a8 8 0 0 1 10 0M10 16.4a4 4 0 0 1 4 0M12 19.5h.01"/>',
    off: '<path d="M4 9.5a12 12 0 0 1 16 0M7 13a8 8 0 0 1 10 0M12 19.5h.01M4 4l16 16"/>',
    logout: '<path d="M10 5H5v14h5M15 8l4 4-4 4M19 12H9"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    eraser: '<path d="M5 15l8-9 6 6-6 8H8zM9 20h11"/>',
    brush: '<path d="M4 20c3 0 4-1.5 4-3 0-2 2-2 2-2l9-9-3-3-9 9s0 2-2 2-2 4-1 6z"/>',
    alert: '<path d="M12 4l9 16H3zM12 10v4M12 17h.01"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7M12 17h.01"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeoff: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM4 4l16 16"/><circle cx="12" cy="12" r="3"/>',
    archive: '<path d="M4 7h16v3H4zM6 10v9h12v-9M10 14h4"/>',
    kbd: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M7 14h10"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>'
  };
  S.icon = function (name, size) {
    size = size || 20;
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + P[name] + '</svg>';
  };
  // Stepped bars: three quarters-of-an-hour climbing — the Stint mark.
  S.logo = function (size) {
    size = size || 28;
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 28 28" aria-hidden="true"><rect x="3" y="15" width="6" height="10" rx="1.5" fill="var(--st-accent)" opacity=".55"/><rect x="11" y="9" width="6" height="16" rx="1.5" fill="var(--st-accent)" opacity=".8"/><rect x="19" y="3" width="6" height="22" rx="1.5" fill="var(--st-accent)"/></svg>';
  };

  /* ---------- announcer ---------- */
  S.say = function (msg) { var el = S.$('#sr'); el.textContent = ''; setTimeout(function () { el.textContent = msg; }, 30); };

  /* ---------- toast ---------- */
  S.toast = function (msg, o) {
    o = o || {};
    var box = S.$('#toasts'), el = document.createElement('div');
    el.className = 'toast ' + (o.kind || '');
    var prevFocus = document.activeElement;
    if (o.kind === 'warn' || o.kind === 'error') el.setAttribute('role', 'alert');
    el.innerHTML = '<span class="msg">' + msg + '</span>' + (o.action ? '<button type="button" class="act">' + S.fmt.esc(o.action) + '</button>' : '') + '<button type="button" class="x" aria-label="Dismiss">' + S.icon('x', 16) + '</button>';
    var timer, left = o.ttl || 5000, started = Date.now();
    function close() { clearTimeout(timer); var had = el.contains(document.activeElement); el.remove(); if (had) { var t = prevFocus && document.contains(prevFocus) && prevFocus !== document.body ? prevFocus : S.$('#main'); if (t && t.focus) t.focus({ preventScroll: true }); } }
    function arm() { started = Date.now(); timer = setTimeout(close, left); }
    function pause() { clearTimeout(timer); left -= Date.now() - started; if (left < 1200) left = 1200; }
    el.addEventListener('mouseenter', pause); el.addEventListener('mouseleave', arm);
    el.addEventListener('focusin', pause); el.addEventListener('focusout', arm);
    el.querySelector('.x').onclick = close;
    if (o.action) el.querySelector('.act').onclick = function () { close(); if (o.onAction) o.onAction(); };
    box.appendChild(el);
    while (box.children.length > 3) box.firstChild.remove();
    arm();
    return { close: close };
  };

  /* ---------- dialog (native <dialog>: focus trap + Esc come from the platform) ---------- */
  var dlg;
  S.dialog = function (o) {
    dlg = S.$('#dlg');
    if (dlg.open) dlg.close();
    dlg.style.width = o.width || '';
    dlg.innerHTML = '<div class="dlg-h"><h2 id="dlg-title">' + o.title + '</h2><button type="button" class="st-btn ghost icon" data-close aria-label="Close">' + S.icon('x') + '</button></div>' +
      '<div class="dlg-b">' + o.body + '</div>' + (o.footer ? '<div class="dlg-f">' + o.footer + '</div>' : '');
    dlg.onclick = function (e) { if (e.target === dlg || (e.target.closest && e.target.closest('[data-close]'))) dlg.close(); };
    dlg.onclose = function () { dlg.innerHTML = ''; if (o.onClose) o.onClose(); };
    dlg.showModal();
    var f = S.$('[autofocus]', dlg) || S.$('.dlg-b input, .dlg-b select, .dlg-b button', dlg);
    if (f && o.focus !== false) f.focus();
    return dlg;
  };
  S.closeDialog = function () { if (dlg && dlg.open) dlg.close(); };

  /* ---------- popover ---------- */
  var openPop = null;
  S.popover = function (anchor, html, o) {
    o = o || {};
    S.closePopover();
    var el = document.createElement('div');
    el.className = 'pop ' + (o.cls || '');
    el.setAttribute('role', o.role || 'dialog');
    if (o.label) el.setAttribute('aria-label', o.label);
    el.innerHTML = html;
    document.body.appendChild(el);
    var r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : anchor, w = el.offsetWidth, h = el.offsetHeight;
    var left = Math.min(Math.max(12, (o.align === 'right' ? r.right - w : r.left)), innerWidth - w - 12);
    var top = r.bottom + 8; if (top + h > innerHeight - 12) top = Math.max(12, r.top - h - 8);
    if (top + h > innerHeight - 12) top = Math.max(12, innerHeight - h - 12);
    el.style.left = left + 'px'; el.style.top = top + 'px';
    function out(e) { if (!el.contains(e.target) && !(anchor.contains && anchor.contains(e.target))) close(); }
    function key(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); var rf = o.returnFocus || (anchor.focus ? anchor : null); if (rf && rf.focus) rf.focus(); } }
    function close() { document.removeEventListener('pointerdown', out, true); document.removeEventListener('keydown', key, true); el.remove(); if (openPop === api) openPop = null; if (o.onClose) o.onClose(); }
    setTimeout(function () { document.addEventListener('pointerdown', out, true); }, 0);
    document.addEventListener('keydown', key, true);
    var api = { el: el, close: close };
    openPop = api;
    var f = S.$('[autofocus]', el) || S.$('input, select, button', el);
    if (f && o.focus !== false) f.focus();
    return api;
  };
  S.closePopover = function () { if (openPop) openPop.close(); };
})();
