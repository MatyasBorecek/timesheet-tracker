/* Stint prototype — Projects: card list, create/edit dialog, archive. */
(function () {
  'use strict';
  var S = window.Stint, D = S.data, F = S.fmt, $ = S.$, esc = F.esc;
  var PAL = ['#00CAE1', '#FE8C2C', '#C78FFF', '#53CA6D', '#FF7AA5', '#7BA8FF', '#DAA500', '#00CFA1', '#FF7D76', '#F17FD3', '#A5BB16', '#00BAFF'];
  var HEX = /^#[0-9a-fA-F]{6}$/;

  function weekMinutes(pid, ws) {
    var out = [];
    for (var i = 0; i < 7; i++) { var d = F.addDays(ws, i), m = 0; D.entriesOn(d).forEach(function (e) { if (e.projectId === pid) m += e.durationMinutes; }); out.push(m); }
    return out;
  }

  function render(main, signal) {
    var st = S.state, showArch = !!st.showArchived;
    main.innerHTML =
      '<div class="page-head reveal"><div><div class="eyebrow">Workspace</div><h1 class="h1 display" id="page-title">Projects</h1></div>' +
      '<div class="daynav"><label class="seg-check"><input type="checkbox" id="arch"' + (showArch ? ' checked' : '') + '> Show archived</label>' +
      '<button type="button" class="st-btn primary" id="new">' + S.icon('plus', 18) + 'New project</button></div></div><div id="pl"></div>';

    function draw() {
      var pl = $('#pl');
      if (st.sim === 'loading') { pl.innerHTML = '<div class="plist">' + [1, 2, 3].map(function () { return '<div class="card"><div class="skel" style="height:140px"></div></div>'; }).join('') + '</div>'; return; }
      if (st.sim === 'error') { pl.innerHTML = '<div class="banner" role="alert">' + S.icon('alert') + '<div><h3>Couldn’t load projects</h3><p>The server answered 500 · <code>INTERNAL</code>.</p></div><button type="button" class="st-btn sm" data-retry>Retry</button></div>'; S.on(pl, 'click', '[data-retry]', function () { st.sim = null; S.bus.emit('sim'); }); return; }
      var ws = F.weekStart(F.today()), list = (st.sim === 'empty' ? [] : D.projects).filter(function (p) { return showArch || !p.archived; });
      if (!list.length) {
        pl.innerHTML = '<div class="card emptyst"><div class="glyph" aria-hidden="true"><i></i><i></i><i></i></div><h2>No projects yet</h2><p>Projects colour your time blocks. Create the first one to start painting.</p><button type="button" class="st-btn primary" data-new>' + S.icon('plus', 18) + 'Create project</button></div>';
        S.on(pl, 'click', '[data-new]', function () { edit(null); }); return;
      }
      pl.innerHTML = '<ul class="plist" role="list">' + list.map(function (p, i) {
        var wm = weekMinutes(p.id, ws), tot = wm.reduce(function (a, b) { return a + b; }, 0), mx = Math.max.apply(null, wm.concat([60]));
        return '<li class="reveal" style="--i:' + i + '"><button type="button" class="card pcard' + (p.archived ? ' arch' : '') + '" data-id="' + p.id + '" style="position:relative;' + D.cssVars(p) + '" aria-label="Edit ' + esc(p.name) + '">' +
          '<span class="top"><span class="sw" aria-hidden="true">' + esc(p.name.charAt(0).toUpperCase()) + '</span><span style="min-width:0;flex:1"><h3>' + esc(p.name) + '</h3><span class="cl">' + (p.clientName ? esc(p.clientName) : 'No client') + '</span></span>' +
          (p.archived ? '<span class="chip status">Archived</span>' : '') + '</span>' +
          '<span class="stat"><span class="display num">' + F.hhmm(tot) + '</span><span class="eyebrow">this week</span></span>' +
          '<span class="spark" aria-hidden="true">' + wm.map(function (m) { return '<i style="height:' + Math.max(8, m / mx * 100) + '%"></i>'; }).join('') + '</span></button></li>';
      }).join('') + '</ul>';
    }

    function edit(id) {
      var p = id ? D.project(id) : null, sel = p ? (p.pal || 0) : 1, custom = p && !p.pal ? p.color : '', archived = p ? p.archived : false;
      var sw = PAL.map(function (h, i) {
        return '<button type="button" role="radio" aria-checked="' + (sel === i + 1) + '" aria-label="Palette colour ' + (i + 1) + '" data-pal="' + (i + 1) + '" style="--c:var(--st-proj-' + (i + 1) + ');--oc:var(--st-on-proj)">' + S.icon('check', 18) + '</button>';
      }).join('');
      S.dialog({
        title: p ? 'Edit project' : 'New project', width: 520,
        body: '<form id="pf" novalidate>' +
          '<div class="field"><label for="pf-name">Name</label><input id="pf-name" class="st-input" maxlength="80" value="' + esc(p ? p.name : '') + '" autocomplete="off" aria-describedby="pf-name-h"><div class="help err" id="pf-name-h" role="alert"></div></div>' +
          '<div class="field"><label for="pf-client">Client <span class="dim">(optional)</span></label><input id="pf-client" class="st-input" maxlength="80" value="' + esc(p && p.clientName || '') + '" autocomplete="off"></div>' +
          '<div class="field"><span class="lbl" id="pf-col-l">Colour</span><div class="swatches" role="radiogroup" aria-labelledby="pf-col-l" id="pf-sw">' + sw + '</div></div>' +
          '<div class="field"><label for="pf-hex">Custom colour <span class="dim">(#RRGGBB)</span></label><input id="pf-hex" class="st-input num" maxlength="7" placeholder="#E8D44D" value="' + esc(custom) + '" autocomplete="off" aria-describedby="pf-hex-h"><div class="help err" id="pf-hex-h" role="alert"></div></div>' +
          '<div class="prev" id="pf-prev"></div>' +
          (p ? '<div class="field"><label class="seg-check"><input type="checkbox" id="pf-arch"' + (archived ? ' checked' : '') + '> Archived — hidden from the brush and timer, history stays</label></div>' : '') +
          '</form>',
        footer: '<button type="button" class="st-btn ghost" data-close>Cancel</button><button type="submit" form="pf" class="st-btn primary" id="pf-save">' + (p ? 'Save changes' : 'Create project') + '</button>',
        focus: '#pf-name'
      });
      var d = $('#dlg'), name = $('#pf-name', d), hex = $('#pf-hex', d), prev = $('#pf-prev', d);
      function curr() { return HEX.test(hex.value.trim()) ? { pal: 0, color: hex.value.trim().toUpperCase() } : { pal: sel, color: PAL[sel - 1] }; }
      function paintPrev() {
        var c = curr(), fake = { pal: c.pal, color: c.color };
        prev.setAttribute('style', D.cssVars(fake));
        prev.innerHTML = '<span class="chip" style="' + D.cssVars(fake) + '"><span class="dot"></span>' + esc(name.value.trim() || 'Project name') + '</span><span class="help">Preview on the brush</span>';
      }
      S.on($('#pf-sw', d), 'click', 'button', function () {
        sel = +this.dataset.pal; hex.value = ''; $('#pf-hex-h', d).textContent = '';
        S.$$('#pf-sw button', d).forEach(function (b) { b.setAttribute('aria-checked', String(+b.dataset.pal === sel)); }); paintPrev();
      });
      hex.addEventListener('input', function () {
        var v = hex.value.trim(); if (v && v.charAt(0) !== '#') { v = '#' + v; hex.value = v; }
        if (HEX.test(v)) { S.$$('#pf-sw button', d).forEach(function (b) { b.setAttribute('aria-checked', 'false'); }); $('#pf-hex-h', d).textContent = ''; }
        paintPrev();
      });
      name.addEventListener('input', function () { name.removeAttribute('aria-invalid'); $('#pf-name-h', d).textContent = ''; paintPrev(); });
      paintPrev();
      $('#pf', d).addEventListener('submit', function (e) {
        e.preventDefault();
        var v = name.value.trim(), err = '', hv = hex.value.trim();
        if (!v) err = 'Name is required · VALIDATION_FAILED';
        else if (D.projects.some(function (q) { return q.id !== id && q.name.toLowerCase() === v.toLowerCase(); })) err = 'A project with this name already exists · PROJECT_NAME_TAKEN';
        if (err) { name.setAttribute('aria-invalid', 'true'); $('#pf-name-h', d).textContent = err; name.focus(); return; }
        if (hv && !HEX.test(hv)) { hex.setAttribute('aria-invalid', 'true'); $('#pf-hex-h', d).textContent = 'Use six hex digits, like #E8D44D · VALIDATION_FAILED'; hex.focus(); return; }
        var c = curr(), cl = $('#pf-client', d).value.trim() || null, ar = $('#pf-arch', d) ? $('#pf-arch', d).checked : false;
        if (p) { p.name = v; p.clientName = cl; p.pal = c.pal; p.color = c.color; p.archived = ar; if (ar && st.activeProject === p.id) st.activeProject = D.activeProjects()[0] ? D.activeProjects()[0].id : null; }
        else { var np = D.addProject({ name: v, clientName: cl, color: c.color, pal: c.pal }); st.activeProject = st.activeProject || np.id; }
        S.closeDialog(); draw(); S.bus.emit('projects');
        S.toast(p ? '<strong>' + esc(v) + '</strong> saved' : '<strong>' + esc(v) + '</strong> created', { kind: 'live' });
      });
    }

    S.on($('#pl'), 'click', '.pcard', function () { edit(this.dataset.id); });
    $('#new').addEventListener('click', function () { edit(null); });
    $('#arch').addEventListener('change', function () { st.showArchived = this.checked; draw(); });
    S.bus.on('sim', draw, signal);
    draw();
  }

  S.views.projects = { render: render, title: 'Projects' };
})();
