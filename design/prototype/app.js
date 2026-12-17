/* Stint prototype — shell: router, rail/tabbar/topbar, timer dock, export dialog, auth, shortcuts, theme, cross-tab sync. */
(function () {
  'use strict';
  var S = window.Stint, D = S.data, F = S.fmt, $ = S.$, esc = F.esc, st = S.state;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* ------------------------------------------------------------------ shell */
  var NAV = [
    { id: 'day', label: 'Day', icon: 'day', href: '#/day', tip: 'Day (G D)' },
    { id: 'week', label: 'Week', icon: 'week', href: '#/week', tip: 'Week (G W)' },
    { id: 'projects', label: 'Projects', icon: 'folder', href: '#/projects', tip: 'Projects (G P)' }
  ];
  function navItem(n) {
    return '<a class="nav-i" href="' + n.href + '" data-nav="' + n.id + '" data-tip="' + n.tip + '">' + S.icon(n.icon) + '<span>' + n.label + '</span></a>';
  }
  function buildShell() {
    var brand = S.logo(28) + '<span class="word">STINT</span>';
    $('#rail').innerHTML = '<a class="logo" href="#/day" aria-label="Stint — day view">' + brand + '</a>' + NAV.map(navItem).join('') +
      '<div class="sp"></div>' +
      '<button type="button" class="nav-i" id="rail-keys" data-tip="Shortcuts (?)">' + S.icon('kbd') + '<span>Shortcuts</span></button>';
    $('#tabbar').innerHTML = NAV.map(navItem).join('') +
      '<button type="button" class="nav-i" id="tab-export">' + S.icon('download') + '<span>Export</span></button>';
    $('#topbar .brand').innerHTML = brand;
    $('#btn-export').innerHTML = S.icon('download', 16) + '<span>Export</span>';
    $('#btn-user').textContent = initials(D.user.displayName);
  }
  function initials(n) { return n.split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0]; }).join('').toUpperCase() || '?'; }

  /* ----------------------------------------------------------------- router */
  var ctrl = null, lastName = null;
  function parseHash() {
    var p = location.hash.replace(/^#\/?/, '').split('/');
    return { name: p[0] || 'day', arg: p[1] || '' };
  }
  S.route = function () {
    var r = parseHash(), name = r.name, auth = name === 'login' || name === 'register';
    if (!st.authed && !auth) { location.replace('#/login'); return; }
    if (st.authed && auth) { location.replace('#/day'); return; }
    if (!auth && !S.views[name]) { location.replace('#/day'); return; }
    S.closePopover(); S.closeDialog();
    if (ctrl) ctrl.abort();
    ctrl = new AbortController();
    var changed = name !== lastName;

    if (auth) {
      document.body.dataset.shell = 'auth';
      document.title = (name === 'login' ? 'Sign in' : 'Create account') + ' — Stint';
      authView(name);
      lastName = name;
      return;
    }
    document.body.dataset.shell = 'app';
    $('#authroot').innerHTML = '';
    if (name === 'day') st.date = /^\d{4}-\d\d-\d\d$/.test(r.arg) ? r.arg : F.today();
    if (name === 'week' && changed) st.weekAnchor = F.today();
    var main = $('#main'), box = document.createElement('div');
    box.className = 'view';
    main.innerHTML = ''; main.appendChild(box);
    S.views[name].render(box, ctrl.signal);
    document.title = S.views[name].title + ' — Stint';
    $('[data-nav]', document); // keep lookup cheap
    S.$$('[data-nav]').forEach(function (a) {
      if (a.dataset.nav === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    if (changed) {
      window.scrollTo(0, 0);
      if (lastName) { var h = $('.h1', main); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); } else main.focus({ preventScroll: true }); }
      S.say(S.views[name].title);
    }
    if (!D.timer.running) drawDock();
    lastName = name;
  };

  /* ------------------------------------------------------------ connection */
  function drawConn() {
    var c = $('#conn'), off = st.sim === 'offline';
    c.className = 'chip status ' + (off ? 'warn' : 'live');
    c.innerHTML = '<i class="dot"></i><span>' + (off ? 'Reconnecting…' : 'Live') + '</span>';
  }

  /* ------------------------------------------------------------------ theme */
  function setTheme(pref) {
    try { localStorage.setItem('stint.theme', pref); } catch (e) { /* sandboxed */ }
    var r = pref === 'auto' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : pref;
    document.documentElement.setAttribute('data-theme', r);
    document.documentElement.setAttribute('data-theme-pref', pref);
    S.bus.emit('theme');
  }
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', function () {
    if (document.documentElement.getAttribute('data-theme-pref') === 'auto') setTheme('auto');
  });

  /* ------------------------------------------------------------ avatar menu */
  function openMenu() {
    var btn = $('#btn-user');
    if (btn.getAttribute('aria-expanded') === 'true') { S.closePopover(); return; }
    var pref = document.documentElement.getAttribute('data-theme-pref') || 'dark';
    var themes = [['dark', 'moon', 'Dark'], ['light', 'sun', 'Light'], ['auto', 'auto', 'Auto']];
    var sims = [['', 'Normal'], ['loading', 'Loading'], ['empty', 'Empty'], ['error', 'Server error'], ['offline', 'Offline']];
    var html =
      '<div class="eyebrow">' + esc(D.user.displayName) + '</div><div class="help" style="padding:0 10px 4px">' + esc(D.user.email) + '</div><hr>' +
      '<div class="eyebrow">Theme</div><div class="seg" role="radiogroup" aria-label="Theme">' +
      themes.map(function (t) { return '<button type="button" role="radio" aria-checked="' + (pref === t[0]) + '" data-theme-set="' + t[0] + '" title="' + t[2] + '">' + S.icon(t[1], 16) + t[2] + '</button>'; }).join('') + '</div><hr>' +
      '<div class="eyebrow">Prototype states</div>' +
      sims.map(function (s) { return '<button type="button" class="mi" aria-pressed="' + ((st.sim || '') === s[0]) + '" data-sim="' + s[0] + '"><span style="width:18px">' + ((st.sim || '') === s[0] ? S.icon('check', 16) : '') + '</span>' + s[1] + '</button>'; }).join('') + '<hr>' +
      '<button type="button" class="mi" data-act="keys">' + S.icon('kbd', 18) + 'Keyboard shortcuts</button>' +
      '<button type="button" class="mi" data-act="out">' + S.icon('logout', 18) + 'Sign out</button>';
    var pop = S.popover(btn, html, { cls: 'menu', role: 'dialog', label: 'Account', align: 'right', onClose: function () { btn.setAttribute('aria-expanded', 'false'); } });
    btn.setAttribute('aria-expanded', 'true');
    S.on(pop.el, 'click', '[data-theme-set]', function () {
      setTheme(this.dataset.themeSet);
      S.$$('[data-theme-set]', pop.el).forEach(function (b) { b.setAttribute('aria-checked', String(b === this)); }, this);
    });
    S.on(pop.el, 'click', '[data-sim]', function () {
      st.sim = this.dataset.sim || null; pop.close(); drawConn(); S.bus.emit('sim');
      S.say(st.sim ? 'Simulating ' + st.sim + ' state' : 'Normal state');
    });
    S.on(pop.el, 'click', '[data-act]', function () {
      var a = this.dataset.act; pop.close();
      if (a === 'keys') openHelp();
      if (a === 'out') { st.authed = false; st.sim = null; drawConn(); location.hash = '#/login'; }
    });
  }

  /* -------------------------------------------------------------- timer dock */
  var dock = $('#dock'), clockEl = null, lastSec = -1;
  function digits(sec) {
    var h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
    return F.pad(h) + ':' + F.pad(m) + ':' + F.pad(s);
  }
  function clockHtml() {
    var t = '00:00:00', out = '';
    for (var i = 0; i < t.length; i++) out += t[i] === ':' ? '<span class="c">:</span>' : '<span class="d' + (i > 5 ? ' s' : '') + '">0</span>';
    return out;
  }
  function paintClock(sec, animate) {
    if (!clockEl) return;
    var str = digits(sec), ds = clockEl.querySelectorAll('.d'), idx = [0, 1, 3, 4, 6, 7];
    for (var i = 0; i < ds.length; i++) {
      var ch = str[idx[i]];
      if (ds[i].textContent !== ch) {
        ds[i].textContent = ch;
        if (animate && !reduce.matches) { ds[i].classList.remove('tick'); void ds[i].offsetWidth; ds[i].classList.add('tick'); }
      }
    }
    clockEl.setAttribute('aria-label', 'Elapsed ' + str);
  }
  function bookingText(now) {
    var plan = D.bookingPlan(now);
    if (!plan.segments.length) return 'no free slots — nothing would be booked';
    var total = 0;
    var parts = plan.segments.map(function (s) { total += s.end - s.start; return F.hm(s.start) + '–' + F.hm(s.end % 1440 === 0 ? 1440 : s.end); });
    return '→ books ' + parts.join(', ') + ' · ' + F.dur(total);
  }
  function projOptions(sel) {
    var list = D.activeProjects();
    return list.map(function (p) { return '<option value="' + p.id + '"' + (p.id === sel ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('');
  }
  function drawDock() {
    var t = D.timer;
    dock.dataset.running = String(!!t.running);
    if (t.running) {
      var p = D.project(t.projectId);
      dock.innerHTML =
        '<i class="pulse" aria-hidden="true"></i>' +
        '<div class="who"><div class="l1"><i style="' + D.cssVars(p) + '"></i><span>' + esc(p.name) + (p.clientName ? ' · ' + esc(p.clientName) : '') + '</span><span class="bk" id="d-bk"></span></div>' +
        '<div class="l2"><input class="note-edit" id="d-note" value="' + esc(t.note) + '" placeholder="Add a note…" maxlength="500" aria-label="Note for running timer"></div></div>' +
        '<div class="clock" role="timer" id="d-clock">' + clockHtml() + '</div>' +
        '<div class="actions"><button type="button" class="st-btn danger lg" id="d-stop">' + S.icon('stop', 16) + 'Stop</button></div><i class="tail"></i>';
    } else {
      var sel = D.project(st.activeProject) && !D.project(st.activeProject).archived ? st.activeProject : D.activeProjects()[0].id;
      dock.innerHTML =
        '<i class="pulse" aria-hidden="true"></i>' +
        '<div class="sel"><select class="st-select" id="d-proj" aria-label="Project">' + projOptions(sel) + '</select></div>' +
        '<div class="note"><input class="st-input" id="d-note" placeholder="What are you working on?" maxlength="500" aria-label="Note"></div>' +
        '<div class="clock" id="d-clock" aria-hidden="true">' + clockHtml() + '</div>' +
        '<div class="actions"><button type="button" class="st-btn live lg" id="d-start">' + S.icon('play', 16) + 'Start</button></div><i class="tail"></i>';
    }
    clockEl = $('#d-clock'); lastSec = -1;
    tick(false);
  }
  function tick(animate) {
    var t = D.timer;
    if (!t.running) return;
    var now = Date.now(), sec = Math.max(0, Math.floor((now - t.startedAt) / 1000));
    if (sec !== lastSec) { lastSec = sec; paintClock(sec, animate !== false); var bk = $('#d-bk'); if (bk) bk.textContent = bookingText(now); }
  }
  setInterval(function () { tick(true); }, 250);

  function startTimer() {
    var pid = $('#d-proj').value, note = $('#d-note').value.trim();
    D.startTimer(pid, note); st.activeProject = pid;
    drawDock(); S.bus.emit('timer'); post({ type: 'start', pid: pid, note: note, at: D.timer.startedAt });
    S.say('Timer started on ' + D.project(pid).name);
  }
  function stopTimer(remote, now) {
    now = now || Date.now();
    var prev = { projectId: D.timer.projectId, note: D.timer.note, startedAt: D.timer.startedAt };
    var plan = D.bookingPlan(now), created = D.bookTimer(now);
    drawDock(); S.bus.emit('timer'); S.bus.emit('entries');
    if (!remote) post({ type: 'stop', now: now });
    var p = D.project(prev.projectId);
    if (!created.length) {
      S.toast('Nothing booked — those slots were already taken.', { kind: 'warn' });
      return;
    }
    var total = 0, parts = created.map(function (e) { total += e.durationMinutes; return F.hm(e.startMinute) + '–' + F.hm(Math.min(1440, e.startMinute + e.durationMinutes)); });
    S.toast('Booked <b>' + parts.join(', ') + '</b> · ' + esc(p.name) + ' · ' + F.dur(total), {
      kind: 'live', action: 'Undo', ttl: 7000,
      onAction: function () {
        created.forEach(function (e) { D.removeEntry(e.id); });
        D.timer.running = true; D.timer.projectId = prev.projectId; D.timer.note = prev.note; D.timer.startedAt = prev.startedAt;
        drawDock(); S.bus.emit('timer'); S.bus.emit('entries');
        post({ type: 'start', pid: prev.projectId, note: prev.note, at: prev.startedAt });
      }
    });
    S.say('Timer stopped. Booked ' + F.dur(total));
    void plan;
  }
  S.on(dock, 'click', '#d-start', startTimer);
  S.on(dock, 'click', '#d-stop', function () { stopTimer(false); });
  S.on(dock, 'change', '#d-proj', function () { st.activeProject = this.value; });
  S.on(dock, 'input', '#d-note', function () { if (D.timer.running) D.timer.note = this.value; });
  S.on(dock, 'keydown', '#d-note', function (e) { if (e.key === 'Enter' && !D.timer.running) startTimer(); });

  /* -------------------------------------------------- cross-tab sync (demo) */
  var bc = null;
  try { bc = new BroadcastChannel('stint-proto'); } catch (e) { bc = null; }
  function post(m) { try { if (bc) bc.postMessage(m); } catch (e) { /* ignore */ } }
  if (bc) {
    bc.onmessage = function (ev) {
      var m = ev.data || {};
      if (m.type === 'hello') post({ type: 'state', running: D.timer.running, pid: D.timer.projectId, note: D.timer.note, at: D.timer.startedAt });
      else if (m.type === 'state' || m.type === 'start') {
        if (m.type === 'state' && !m.running) { if (D.timer.running) { D.timer.running = false; D.timer.startedAt = null; drawDock(); S.bus.emit('timer'); } return; }
        D.startTimer(m.pid, m.note); D.timer.startedAt = m.at;
        drawDock(); S.bus.emit('timer');
        if (m.type === 'start') S.toast('Timer started in another tab', { kind: 'live', ttl: 2800 });
      } else if (m.type === 'stop') {
        if (D.timer.running) { stopTimer(true, m.now); }
      }
    };
    post({ type: 'hello' });
  }

  /* ----------------------------------------------------------------- export */
  function csvCell(v) { var s = String(v == null ? '' : v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function monthEnd(d) { var x = F.parse(d); return F.ymd(new Date(x.getFullYear(), x.getMonth() + 1, 0)); }
  function openExport() {
    var today = F.today(), ws = F.weekStart(today);
    var presets = {
      week: ['This week', ws, F.addDays(ws, 6)], last: ['Last week', F.addDays(ws, -7), F.addDays(ws, -1)],
      month: ['This month', today.slice(0, 8) + '01', monthEnd(today)], d30: ['Last 30 days', F.addDays(today, -29), today], custom: ['Custom range…']
    };
    var fmt = 'csv', noDl = !!window.STINT_NO_DOWNLOAD, text = '', rows = [], fname = '';
    var body =
      '<div class="field"><span class="lbl" id="x-fl">Format</span><div class="seg" role="radiogroup" aria-labelledby="x-fl">' +
        '<button type="button" role="radio" aria-checked="true" data-fmt="csv">CSV</button><button type="button" role="radio" aria-checked="false" data-fmt="json">JSON</button></div></div>' +
      '<div class="row2"><div class="field"><label for="x-range">Range</label><select class="st-select" id="x-range">' +
        Object.keys(presets).map(function (k) { return '<option value="' + k + '">' + presets[k][0] + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="x-proj">Project</label><select class="st-select" id="x-proj"><option value="">All projects</option>' +
        D.projects.map(function (p) { return '<option value="' + p.id + '">' + esc(p.name) + (p.archived ? ' (archived)' : '') + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="row2" id="x-custom" style="display:none"><div class="field"><label for="x-from">From</label><input class="st-input" type="date" id="x-from"></div>' +
        '<div class="field"><label for="x-to">To</label><input class="st-input" type="date" id="x-to"></div></div>' +
      '<div id="x-err"></div>' +
      '<div class="field"><span class="lbl">Preview · <span id="x-meta"></span></span><pre class="prev" id="x-prev" tabindex="0" aria-label="Export preview"></pre></div>';
    var footer = '<span class="help l" id="x-file"></span><button type="button" class="st-btn" data-close>Cancel</button>' +
      '<button type="button" class="st-btn' + (noDl ? ' primary' : '') + '" id="x-copy">' + S.icon('copy', 16) + 'Copy</button>' +
      (noDl ? '' : '<button type="button" class="st-btn primary" id="x-dl">' + S.icon('download', 16) + 'Download</button>');
    var dlg = S.dialog({ title: 'Export', body: body, footer: footer, width: 'min(600px, calc(100vw - 24px))' });
    var from = $('#x-from', dlg), to = $('#x-to', dlg);
    from.value = presets.week[1]; to.value = presets.week[2];

    function build() {
      var key = $('#x-range', dlg).value, f, t;
      if (key === 'custom') { f = from.value; t = to.value; $('#x-custom', dlg).style.display = ''; }
      else { f = presets[key][1]; t = presets[key][2]; from.value = f; to.value = t; $('#x-custom', dlg).style.display = 'none'; }
      var err = $('#x-err', dlg), ok = true;
      err.innerHTML = '';
      if (!f || !t || t < f) { ok = false; err.innerHTML = '<div class="err">' + S.icon('alert', 14) + 'Pick a start date that is on or before the end date.</div>'; }
      else if ((F.parse(t) - F.parse(f)) / 86400000 + 1 > 366) { ok = false; err.innerHTML = '<div class="banner" role="alert">' + S.icon('alert') + '<div><h3>Range too large</h3><p>Exports cover at most 366 days · <code>RANGE_TOO_LARGE</code></p></div></div>'; }
      var pid = $('#x-proj', dlg).value;
      rows = ok ? D.range(f, t).filter(function (e) { return !pid || e.projectId === pid; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.startMinute - b.startMinute; }) : [];
      var ext = fmt;
      fname = 'stint-' + f + '_' + t + '.' + ext;
      var objs = rows.map(function (e) {
        var p = D.project(e.projectId);
        return { date: e.date, start: F.hm(e.startMinute), end: F.hm(e.startMinute + e.durationMinutes), durationMinutes: e.durationMinutes, project: p.name, client: p.clientName || '', note: e.note || '' };
      });
      var cols = ['date', 'start', 'end', 'durationMinutes', 'project', 'client', 'note'], prev = '';
      if (fmt === 'csv') {
        var lines = [cols.join(',')].concat(objs.map(function (o) { return cols.map(function (c) { return csvCell(o[c]); }).join(','); }));
        text = '﻿' + lines.join('\r\n') + '\r\n';
        prev = '<span class="hd">' + esc(lines[0]) + '</span>\n' + lines.slice(1, 9).map(esc).join('\n') + (lines.length > 9 ? '\n… ' + (lines.length - 9) + ' more rows' : '');
      } else {
        text = JSON.stringify(objs, null, 2) + '\n';
        var pl = JSON.stringify(objs.slice(0, 2), null, 2);
        prev = esc(pl) + (objs.length > 2 ? '\n… ' + (objs.length - 2) + ' more entries' : '');
      }
      if (!rows.length && ok) prev = '<span class="help">No entries in this range.</span>';
      var mins = rows.reduce(function (a, e) { return a + e.durationMinutes; }, 0);
      $('#x-meta', dlg).textContent = rows.length + ' entries · ' + F.dur(mins);
      $('#x-prev', dlg).innerHTML = prev;
      $('#x-file', dlg).textContent = ok ? fname : '';
      var dis = !ok || !rows.length;
      [$('#x-copy', dlg), $('#x-dl', dlg)].forEach(function (b) { if (b) { b.disabled = dis; } });
    }
    S.$$('[data-fmt]', dlg).forEach(function (b) {
      b.onclick = function () { fmt = b.dataset.fmt; S.$$('[data-fmt]', dlg).forEach(function (x) { x.setAttribute('aria-checked', String(x === b)); }); build(); };
    });
    ['#x-range', '#x-proj', '#x-from', '#x-to'].forEach(function (s) { $(s, dlg).onchange = build; });
    $('#x-copy', dlg).onclick = function () {
      var done = function () { S.toast('Copied ' + rows.length + ' entries as ' + fmt.toUpperCase(), { kind: 'live', ttl: 2600 }); };
      try {
        navigator.clipboard.writeText(text.replace(/^﻿/, '')).then(done, function () { S.toast('Clipboard is blocked here — select the preview and copy it by hand.', { kind: 'warn' }); });
      } catch (e) { S.toast('Clipboard is blocked here — select the preview and copy it by hand.', { kind: 'warn' }); }
    };
    if ($('#x-dl', dlg)) $('#x-dl', dlg).onclick = function () {
      var blob = new Blob([text], { type: fmt === 'csv' ? 'text/csv;charset=utf-8' : 'application/json' }), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = fname; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
      S.toast('Exported ' + rows.length + ' entries to <b>' + esc(fname) + '</b>', { kind: 'live' });
      S.closeDialog();
    };
    build();
  }
  S.openExport = openExport;

  /* ------------------------------------------------------------------- help */
  function openHelp() {
    function row(keys, what) { return '<div class="kv"><span>' + what + '</span><span>' + keys.map(function (k) { return '<kbd class="k">' + k + '</kbd>'; }).join(' ') + '</span></div>'; }
    S.dialog({
      title: 'Shortcuts',
      body:
        '<div><div class="eyebrow">Everywhere</div>' +
        row(['G', 'D'], 'Day view') + row(['G', 'W'], 'Week view') + row(['G', 'P'], 'Projects') +
        row(['.'], 'Jump to today') + row(['[', ']'], 'Previous / next day or week') + row(['T'], 'Start or stop the timer') + row(['E'], 'Export') + row(['?'], 'This list') + '</div>' +
        '<div><div class="eyebrow">Day grid (focus the grid first)</div>' +
        row(['↑', '↓'], 'Move one slot') + row(['PgUp', 'PgDn'], 'Move one hour') + row(['Home', 'End'], 'Jump to 06:00 / now') + row(['Shift', '↑ ↓'], 'Extend selection') +
        row(['Shift', '← →'], 'Shorten / lengthen entry') + row(['Alt', '↑ ↓'], 'Move entry') +
        row(['1', '–', '9'], 'Pick a brush') + row(['0'], 'Eraser') + row(['Enter'], 'Paint selection, or open entry') + row(['Del'], 'Erase selection') + row(['Esc'], 'Cancel drag') + '</div>',
      footer: '<button type="button" class="st-btn primary" data-close>Done</button>'
    });
  }

  /* -------------------------------------------------------------- shortcuts */
  var gAt = 0;
  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || !st.authed) return;
    var t = e.target, tag = t && t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
    if ($('#dlg').open) return;
    var k = e.key, r = parseHash();
    if (gAt && Date.now() - gAt < 1100) {
      gAt = 0;
      var to = { d: '#/day', w: '#/week', p: '#/projects' }[k.toLowerCase()];
      if (to) { e.preventDefault(); location.hash = to; return; }
    }
    if (k === 'g') { gAt = Date.now(); return; }
    if (k === '.') { location.hash = r.name === 'week' ? '#/week' : '#/day/' + F.today(); if (r.name === 'week') { st.weekAnchor = F.today(); S.route(); } }
    else if (k === '[' || k === ']') {
      var n = k === '[' ? -1 : 1;
      if (r.name === 'day') location.hash = '#/day/' + F.addDays(st.date, n);
      else if (r.name === 'week') { st.weekAnchor = F.addDays(st.weekAnchor || F.today(), 7 * n); S.route(); }
    }
    else if (k === 'e') { e.preventDefault(); openExport(); }
    else if (k === '?') { e.preventDefault(); openHelp(); }
    else if (k === 't') { if (D.timer.running) stopTimer(false); else startTimer(); }
  });

  /* ------------------------------------------------------------------- auth */
  function authBrand() {
    var bars = ''; for (var i = 1; i <= 14; i++) bars += '<i style="--n:' + i + '"></i>';
    return '<section class="auth-brand"><div class="telemetry" aria-hidden="true"></div>' +
      '<a class="logo" href="#/login" aria-label="Stint">' + S.logo(32) + '<span class="word">STINT</span></a>' +
      '<div><div class="mega display" aria-hidden="true">96<span class="o">×</span>15</div><p class="tag">Every quarter hour, accounted for.</p></div>' +
      '<div class="steps" aria-hidden="true">' + bars + '</div></section>';
  }
  function authView(mode) {
    var login = mode === 'login';
    var fields = (login ? '' : fld('a-name', 'Display name', 'text', 'name')) + fld('a-email', 'Email', 'email', 'email') +
      '<div class="field"><label for="a-pw">Password</label><div class="pwrap"><input class="st-input" id="a-pw" type="password" autocomplete="' + (login ? 'current-password' : 'new-password') + '" aria-describedby="a-pw-e' + (login ? '' : ' a-rules') + '">' +
      '<button type="button" id="a-eye" aria-label="Show password" aria-pressed="false">' + S.icon('eye', 18) + '</button></div><div class="err" id="a-pw-e" hidden></div>' +
      (login ? '' : '<ul class="checks" id="a-rules"><li data-r="len">' + S.icon('check', 14) + '8 or more characters</li><li data-r="alpha">' + S.icon('check', 14) + 'A letter</li><li data-r="num">' + S.icon('check', 14) + 'A number</li></ul>') + '</div>';
    $('#authroot').innerHTML = '<div class="auth">' + authBrand() +
      '<section class="auth-form"><form class="card reveal" id="af" novalidate aria-labelledby="a-title">' +
      '<div><div class="eyebrow">' + (login ? 'Welcome back' : 'Create account') + '</div><h1 id="a-title">' + (login ? 'Sign in' : 'Start your stint') + '</h1></div>' +
      '<div id="a-banner"></div>' + fields +
      '<button class="st-btn primary lg" type="submit" id="a-go">' + (login ? 'Sign in' : 'Create account') + '</button>' +
      (login ? '<button type="button" class="st-btn" id="a-demo">Use demo account</button>' : '') +
      '<p class="help">' + (login ? 'New here? <a href="#/register" class="lnk">Create an account</a>' : 'Already have one? <a href="#/login" class="lnk">Sign in</a>') +
      '<br>' + (login ? 'Demo: any email works. Password <code>wrong</code> shows the error state.' : 'Demo: an email starting with <code>taken@</code> shows the duplicate state.') + '</p>' +
      '</form></section></div>';
    var form = $('#af'), signal = ctrl.signal;
    var V = {
      'a-name': function (v) { return v.trim() ? (v.length > 80 ? 'Keep it under 80 characters.' : '') : 'Tell us what to call you.'; },
      'a-email': function (v) { return !v.trim() ? 'Enter your email.' : /^\S+@\S+\.\S+$/.test(v.trim()) ? '' : 'That doesn’t look like an email address.'; },
      'a-pw': function (v) { return !v ? (login ? 'Enter your password.' : 'Choose a password.') : (!login && !(v.length >= 8 && /[A-Za-z]/.test(v) && /\d/.test(v)) ? 'Use 8+ characters with a letter and a number.' : ''); }
    };
    function setErr(id, msg) {
      var i = $('#' + id), e = $('#' + id + '-e');
      if (!i) return true;
      if (msg) { i.setAttribute('aria-invalid', 'true'); e.innerHTML = S.icon('alert', 14) + esc(msg); e.hidden = false; }
      else { i.removeAttribute('aria-invalid'); e.hidden = true; }
      return !msg;
    }
    function check(id) { return setErr(id, V[id]($('#' + id).value)); }
    function rules() {
      if (login) return; var v = $('#a-pw').value;
      var ok = { len: v.length >= 8, alpha: /[A-Za-z]/.test(v), num: /\d/.test(v) };
      S.$$('#a-rules li').forEach(function (li) { li.classList.toggle('ok', !!ok[li.dataset.r]); });
    }
    Object.keys(V).forEach(function (id) {
      var i = $('#' + id); if (!i) return;
      i.addEventListener('blur', function () { if (i.value || i.hasAttribute('aria-invalid')) check(id); });
      i.addEventListener('input', function () { if (i.hasAttribute('aria-invalid')) check(id); rules(); $('#a-banner').innerHTML = ''; });
    });
    $('#a-eye').onclick = function () {
      var pw = $('#a-pw'), show = pw.type === 'password';
      pw.type = show ? 'text' : 'password'; this.setAttribute('aria-pressed', String(show)); this.setAttribute('aria-label', show ? 'Hide password' : 'Show password'); this.innerHTML = S.icon(show ? 'eyeoff' : 'eye', 18);
    };
    function done(name) {
      st.authed = true; if (name) { D.user.displayName = name; }
      $('#btn-user').textContent = initials(D.user.displayName);
      location.hash = '#/day';
      setTimeout(function () { S.toast('Signed in as <b>' + esc(D.user.displayName) + '</b>', { kind: 'live', ttl: 2600 }); }, 250);
    }
    function submit(demo) {
      var ids = Object.keys(V).filter(function (id) { return $('#' + id); }), bad = ids.filter(function (id) { return !check(id); });
      if (bad.length) { $('#' + bad[0]).focus(); return; }
      var btn = $('#a-go'), pw = $('#a-pw').value, em = $('#a-email').value.trim(), nm = $('#a-name') ? $('#a-name').value.trim() : '';
      btn.setAttribute('aria-busy', 'true'); $('#a-banner').innerHTML = '';
      setTimeout(function () {
        if (signal.aborted) return;
        btn.removeAttribute('aria-busy');
        if (login && pw === 'wrong' && !demo) {
          $('#a-banner').innerHTML = '<div class="banner" role="alert">' + S.icon('alert') + '<div><h3>Wrong email or password</h3><p>The server answered 401 · <code>INVALID_CREDENTIALS</code></p></div></div>';
          $('#a-pw').focus(); $('#a-pw').select(); return;
        }
        if (!login && /^taken@/i.test(em)) { setErr('a-email', 'That email is already registered. (EMAIL_TAKEN)'); $('#a-email').focus(); return; }
        done(login ? '' : nm);
      }, 700);
    }
    form.addEventListener('submit', function (e) { e.preventDefault(); submit(false); });
    if ($('#a-demo')) $('#a-demo').onclick = function () { $('#a-email').value = D.user.email; $('#a-pw').value = 'demo-pass-1'; submit(true); };
    $('#a-email').focus({ preventScroll: true });
  }
  function fld(id, label, type, ac) {
    return '<div class="field"><label for="' + id + '">' + label + '</label><input class="st-input" id="' + id + '" type="' + type + '" autocomplete="' + ac + '" aria-describedby="' + id + '-e"><div class="err" id="' + id + '-e" hidden></div></div>';
  }

  /* ------------------------------------------------------------------- boot */
  buildShell();
  drawConn();
  drawDock();
  S.on(document, 'click', '#btn-export, #tab-export', openExport);
  S.on(document, 'click', '#rail-keys', openHelp);
  $('#btn-user').addEventListener('click', openMenu);
  window.addEventListener('hashchange', S.route);
  S.bus.on('projects', function () { if (!D.timer.running) drawDock(); });
  S.bus.on('sim', drawConn);
  S.route();
})();
