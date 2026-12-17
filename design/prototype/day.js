/* Stint prototype — Day view: 96 × 15-min grid, drag-to-paint, resize, move, keyboard cursor, side panel. */
(function () {
  'use strict';
  var S = window.Stint, D = S.data, F = S.fmt, $ = S.$, esc = F.esc;

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function render(main, signal) {
    var st = S.state, date = st.date, isToday = date === F.today();
    var ws = F.weekStart(date);

    main.innerHTML =
      '<div class="page-head reveal">' +
        '<div><div class="eyebrow">' + F.DOW_LONG[F.dow(date)] + ' · Week ' + F.isoWeek(date) + (isToday ? ' · Today' : '') + '</div>' +
        '<h1 class="h1 display" id="page-title">' + F.dayLabel(date) + '</h1></div>' +
        '<div class="daynav"><a class="st-btn icon" href="#/day/' + F.addDays(date, -1) + '" aria-label="Previous day">' + S.icon('cl') + '</a>' +
        '<a class="st-btn" href="#/day/' + F.today() + '"' + (isToday ? ' aria-disabled="true" tabindex="-1"' : '') + '>Today</a>' +
        '<a class="st-btn icon" href="#/day/' + F.addDays(date, 1) + '" aria-label="Next day">' + S.icon('cr') + '</a></div>' +
      '</div>' +
      '<nav class="weekstrip reveal" style="--i:1" aria-label="Days of this week" id="strip"></nav>' +
      '<div class="brush reveal" style="--i:2" role="group" aria-label="Brush" id="brush"></div>' +
      '<div id="err"></div>' +
      '<div class="daygrid reveal" style="--i:3">' +
        '<div class="card gridcard"><div class="gridscroll" id="gs"><div class="ginner">' +
          '<div class="hours" aria-hidden="true" id="hours"></div>' +
          '<div class="gbody" id="gb" role="application" tabindex="0" aria-label="Day grid, 96 fifteen-minute slots. Arrow keys move the cursor, Shift extends a selection, Enter paints or opens an entry, Delete removes, 1 to 9 pick a project, 0 selects the eraser.">' +
            '<div class="off" style="top:0;height:25%"></div><div class="off" style="top:91.6667%;height:8.3333%"></div>' +
            '<div class="hov" id="hov"><b></b></div>' +
            '<div class="ents" id="ents"></div>' +
            '<div class="ghost-empty" id="ghost" hidden><div class="glyph" aria-hidden="true"><i></i><i></i><i></i></div><h2 class="display" style="font-size:var(--st-text-2xl)">Nothing logged</h2><p>Drag across the grid to paint a block of time. A single tap is 15 minutes.</p></div>' +
            '<div class="kc" id="kc"></div>' +
          '</div></div></div></div>' +
        '<aside class="side" id="side" aria-label="Day summary"></aside>' +
      '</div>';

    var gs = $('#gs'), gb = $('#gb'), ents = $('#ents'), hov = $('#hov'), kcEl = $('#kc'), ghost = $('#ghost'), sel = null;
    var sh = function () { return gb.getBoundingClientRect().height / 96; };

    // hour labels
    var hrs = '';
    for (var h = 0; h < 24; h++) hrs += '<span style="top:calc(var(--st-slot-h) * 4 * ' + h + ')">' + F.pad(h) + ':00</span>';
    $('#hours').innerHTML = hrs;

    /* ----- data access ----- */
    function entries() { return st.sim === 'empty' ? [] : D.entriesOn(date); }
    function occ() { var o = []; for (var i = 0; i < 96; i++) o.push(false); entries().forEach(function (e) { for (var m = e.startMinute; m < e.startMinute + e.durationMinutes; m += 15) o[m / 15] = true; }); return o; }
    function entryAt(slot) { var m = slot * 15, f = null; entries().forEach(function (e) { if (m >= e.startMinute && m < e.startMinute + e.durationMinutes) f = e; }); return f; }
    function busy() { return st.sim === 'loading' || st.sim === 'error'; }

    /* ----- render pieces ----- */
    function entHtml(e) {
      var p = D.project(e.projectId), end = e.startMinute + e.durationMinutes;
      return '<div class="ent" data-id="' + e.id + '" role="button" tabindex="-1" aria-label="' + esc(p.name) + ', ' + F.hm(e.startMinute) + ' to ' + F.hm(end) + ', ' + F.dur(e.durationMinutes) + (e.note ? ', ' + esc(e.note) : '') + '. Press to edit." style="--s:' + e.startMinute + ';--d:' + e.durationMinutes + ';' + D.cssVars(p) + '">' +
        '<div class="hd t"></div><div class="in"><b>' + esc(p.name) + '</b><span class="m">' + F.hm(e.startMinute) + '–' + F.hm(end) + ' · ' + F.dur(e.durationMinutes) + '</span><span class="nt">' + esc(e.note) + '</span></div><div class="hd b"></div></div>';
    }
    function runHtml() {
      var t = D.timer;
      if (!isToday || !t.running) return '';
      var s0 = D.floor15(new Date(t.startedAt).getHours() * 60 + new Date(t.startedAt).getMinutes()), n = F.nowMin(), e = Math.max(s0 + 15, Math.ceil((n + 1) / 15) * 15), p = D.project(t.projectId);
      return '<div class="runblock" style="--s:' + s0 + ';--d:' + (e - s0) + ';' + D.cssVars(p) + '"><span><i></i>Recording · ' + esc(p.name) + '</span></div>';
    }
    function renderEntries(freshId) {
      if (busy()) {
        ents.innerHTML = [[480, 120], [615, 60], [690, 45], [795, 90], [900, 135], [1050, 60]].map(function (x) { return '<div class="skel" style="position:absolute;left:4px;right:12px;top:calc(' + x[0] + ' / 1440 * 100%);height:calc(' + x[1] + ' / 1440 * 100%)"></div>'; }).join('');
        gb.classList.add('disabled'); ghost.hidden = true; return;
      }
      gb.classList.remove('disabled');
      var list = entries();
      ents.innerHTML = list.map(entHtml).join('') + runHtml();
      if (freshId) { var el = $('[data-id="' + freshId + '"]', ents); if (el) el.classList.add('fresh'); }
      ghost.hidden = list.length > 0 || (isToday && D.timer.running);
      var n = $('.now', gb); if (n) n.remove();
      if (isToday) {
        n = document.createElement('div'); n.className = 'now'; n.setAttribute('aria-hidden', 'true');
        n.style.setProperty('--m', F.nowMin()); n.innerHTML = '<b>' + F.hm(F.nowMin()) + '</b>'; gb.appendChild(n);
      }
    }
    function renderStrip() {
      var out = '';
      for (var i = 0; i < 7; i++) {
        var d = F.addDays(ws, i), tot = D.dayTotal(d), t = F.today() === d;
        out += '<a class="wd" href="#/day/' + d + '"' + (d === date ? ' aria-current="page"' : '') + (t ? ' data-today' : '') + ' aria-label="' + F.dayLong(d) + (t ? ', today' : '') + ', ' + (tot ? F.dur(tot) + ' logged' : 'nothing logged') + '">' +
          '<span class="t">' + F.DOW[i].toUpperCase() + '</span><span class="n">' + F.parse(d).getDate() + '</span><span class="t num">' + (tot ? F.hhmm(tot) : '–') + '</span><span class="tick" style="--o:' + Math.min(1, tot / 480) + '"></span></a>';
      }
      $('#strip').innerHTML = out;
    }
    function renderBrush() {
      var out = '<span class="eyebrow lbl">Brush</span>';
      D.activeProjects().forEach(function (p, i) {
        out += '<button type="button" class="chip" data-p="' + p.id + '" aria-pressed="' + (st.tool === 'paint' && st.activeProject === p.id) + '" style="' + D.cssVars(p) + '"><span class="dot"></span>' + esc(p.name) + (i < 9 ? ' <kbd>' + (i + 1) + '</kbd>' : '') + '</button>';
      });
      out += '<span class="sepv"></span><button type="button" class="chip" data-tool="erase" aria-pressed="' + (st.tool === 'erase') + '" style="--c:var(--st-danger);--oc:var(--st-on-danger)">' + S.icon('eraser', 16) + 'Erase <kbd>0</kbd></button>';
      out += '<button type="button" class="chip only-m" data-paintmode aria-pressed="' + st.paintMode + '">' + S.icon('brush', 16) + 'Paint mode</button>';
      $('#brush').innerHTML = out;
      gb.classList.toggle('paint-on', st.paintMode);
      gb.classList.toggle('erasing', st.tool === 'erase');
    }
    function renderSide() {
      var list = entries(), total = list.reduce(function (a, e) { return a + e.durationMinutes; }, 0), goal = D.user.weeklyTargetMinutes / 5;
      if (busy()) { $('#side').innerHTML = '<div class="card"><div class="skel" style="height:72px"></div><div class="skel" style="height:18px;margin-top:16px"></div></div><div class="card"><div class="skel" style="height:96px"></div></div>'; return; }
      var blocks = Math.floor(goal / 15 / 1), on = Math.min(32, Math.floor(total / goal * 32)), h = Math.floor(total / 60), m = total % 60;
      var bp = D.byProject(list), rows = bp.map(function (x) { var p = D.project(x.projectId); return '<li class="row" style="' + D.cssVars(p) + '"><i></i><span>' + esc(p.name) + '</span><span class="v">' + F.hhmm(x.minutes) + '</span></li>'; }).join('');
      var gaps = [], prevEnd = null;
      list.forEach(function (e) { if (prevEnd != null && e.startMinute - prevEnd >= 15) gaps.push([prevEnd, e.startMinute]); prevEnd = Math.max(prevEnd || 0, e.startMinute + e.durationMinutes); });
      var meter = ''; for (var i = 0; i < 32; i++) meter += '<i class="' + (i < on ? 'on' : '') + '"></i>';
      var left = goal - total;
      $('#side').innerHTML =
        '<div class="card hero"><div class="eyebrow">Logged · ' + (isToday ? 'today' : F.dayLabel(date)) + '</div>' +
        '<div class="display big" style="margin-top:14px" aria-label="' + F.dur(total) + '">' + h + '<small>h</small> ' + F.pad(m) + '<small>m</small></div>' +
        '<div class="meter' + (total >= goal ? ' done' : '') + '" aria-hidden="true">' + meter + '</div>' +
        '<div class="help num">' + (total >= goal ? 'Daily pace reached · +' + F.dur(total - goal) : F.dur(left) + ' to daily pace (' + F.hhmm(goal) + ')') + '</div></div>' +
        '<div class="card"><div class="card-h"><h2 class="eyebrow">By project</h2></div>' + (rows ? '<ul class="rows">' + rows + '</ul>' : '<p class="help">No entries yet.</p>') + '</div>' +
        (gaps.length ? '<div class="card"><div class="card-h"><h2 class="eyebrow">Gaps</h2></div>' + gaps.slice(0, 5).map(function (g) { return '<div class="kv"><span class="num">' + F.hm(g[0]) + '–' + F.hm(g[1]) + '</span><span class="dim num">' + F.dur(g[1] - g[0]) + '</span></div>'; }).join('') + '</div>' : '');
    }
    function renderError() {
      $('#err').innerHTML = st.sim === 'error' ? '<div class="banner" role="alert">' + S.icon('alert') + '<div><h3>Couldn’t load this day</h3><p>The server answered 500 · <code>INTERNAL</code>. Your painted blocks are safe — try again.</p></div><button type="button" class="st-btn sm" data-retry>Retry</button></div>' : '';
    }
    function all(fresh) { renderError(); renderStrip(); renderBrush(); renderEntries(fresh); renderSide(); }
    function after(fresh) { all(fresh); S.bus.emit('entries'); }

    S.on($('#err'), 'click', '[data-retry]', function () { st.sim = null; S.bus.emit('sim'); all(); });

    /* ----- brush ----- */
    function setProject(id) { st.activeProject = id; st.tool = 'paint'; renderBrush(); var p = D.project(id); S.say('Brush: ' + p.name); }
    S.on($('#brush'), 'click', '.chip', function () {
      if (this.dataset.p) setProject(this.dataset.p);
      else if (this.dataset.tool) { st.tool = st.tool === 'erase' ? 'paint' : 'erase'; renderBrush(); S.say(st.tool === 'erase' ? 'Eraser' : 'Brush'); }
      else if (this.hasAttribute('data-paintmode')) { st.paintMode = !st.paintMode; renderBrush(); S.toast(st.paintMode ? 'Paint mode on — drag on the grid to paint' : 'Paint mode off — drag scrolls the page', { ttl: 2600 }); }
    });

    /* ----- selection box ----- */
    function drawSel(lo, hi, erase, pid) {
      if (!sel) { sel = document.createElement('div'); sel.innerHTML = '<div class="badge"><strong></strong><span></span></div>'; gb.appendChild(sel); }
      sel.className = 'selbox' + (erase ? ' erase' : '');
      var p = D.project(pid || st.activeProject);
      sel.style.cssText = '--s:' + lo * 15 + ';--d:' + (hi - lo + 1) * 15 + ';' + (erase ? '' : D.cssVars(p));
      sel.querySelector('strong').textContent = F.dur((hi - lo + 1) * 15);
      sel.querySelector('span').textContent = F.hm(lo * 15) + '–' + F.hm((hi + 1) * 15);
    }
    function clearSel() { if (sel) { sel.remove(); sel = null; } }
    function flashSel() { if (sel) { sel.classList.remove('flash'); void sel.offsetWidth; sel.classList.add('flash'); } }
    function span(anchor, cur, erase, o) {
      if (erase) return [Math.min(anchor, cur), Math.max(anchor, cur), false];
      var step = cur >= anchor ? 1 : -1, end = anchor, hit = false;
      for (var s = anchor + step; step > 0 ? s <= cur : s >= cur; s += step) { if (o[s]) { hit = true; break; } end = s; }
      return step > 0 ? [anchor, end, hit] : [end, anchor, hit];
    }

    /* ----- commit ----- */
    function undoable(msg, snap, kind) {
      S.toast(msg, { kind: kind || 'live', action: 'Undo', onAction: function () { D.restore(date, snap); after(); S.say('Undone'); } });
    }
    function commit(lo, hi, erase) {
      var snap = D.snapshot(date), start = lo * 15, d = (hi - lo + 1) * 15;
      if (erase) {
        var hit = entries().some(function (e) { return e.startMinute < start + d && e.startMinute + e.durationMinutes > start; });
        if (!hit) return;
        D.eraseRange(date, start, d); after();
        undoable('Erased ' + F.hm(start) + '–' + F.hm(start + d) + ' · ' + F.dur(d), snap, 'warn'); S.say('Erased ' + F.dur(d));
      } else {
        if (!D.isFree(date, start, d)) return;
        if (st.sim === 'empty') st.sim = null;
        var p = D.project(st.activeProject), e = D.addEntry({ projectId: p.id, date: date, startMinute: start, durationMinutes: d, note: '' });
        after(e.id);
        undoable('Painted <strong>' + esc(p.name) + '</strong> ' + F.hm(start) + '–' + F.hm(start + d) + ' · ' + F.dur(d), snap); S.say('Painted ' + p.name + ', ' + F.dur(d));
      }
    }

    /* ----- pointer ----- */
    var drag = null, suppressClick = false, lastY = 0, raf = 0;
    function slotAt(y) { var r = gb.getBoundingClientRect(); return clamp(Math.floor((y - r.top) / (r.height / 96)), 0, 95); }
    function stopAuto() { cancelAnimationFrame(raf); raf = 0; }
    function auto() {
      if (!drag) return;
      var r = gs.getBoundingClientRect(), dy = 0;
      if (lastY < r.top + 48) dy = -Math.ceil((r.top + 48 - lastY) / 4); else if (lastY > r.bottom - 48) dy = Math.ceil((lastY - (r.bottom - 48)) / 4);
      if (dy) { gs.scrollTop += dy; update(); }
      raf = requestAnimationFrame(auto);
    }
    function update() {
      if (!drag) return;
      var s = slotAt(lastY);
      if (drag.type === 'paint') {
        var r = span(drag.anchor, s, drag.erase, drag.o);
        if (r[2] && !drag.hit) { drag.hit = true; flashSel(); } if (!r[2]) drag.hit = false;
        drag.range = r; drawSel(r[0], r[1], drag.erase, drag.pid);
      } else if (drag.type === 'resize') {
        var lo = drag.lo, hi = drag.hi;
        if (drag.edge === 't') lo = clamp(s, drag.minS, drag.hi); else hi = clamp(s, drag.lo, drag.maxE - 1);
        drag.nlo = lo; drag.nhi = hi; paintEl(drag.el, lo, hi);
      } else if (drag.type === 'move') {
        var dy = (lastY - drag.startY) + (gs.scrollTop - drag.startScroll);
        if (!drag.moved && Math.abs(dy) < 4) return;
        if (!drag.moved) { drag.moved = true; drag.el.style.zIndex = 4; drag.el.style.cursor = 'grabbing'; }
        var c = clamp(drag.lo + Math.round(dy / sh()), 0, 96 - drag.len), dir = c > drag.lo ? -1 : 1;
        while (c !== drag.lo && !D.isFree(date, c * 15, drag.len * 15, drag.id)) c += dir;
        drag.nlo = c; paintEl(drag.el, c, c + drag.len - 1);
      }
    }
    function paintEl(el, lo, hi) {
      el.style.setProperty('--s', lo * 15); el.style.setProperty('--d', (hi - lo + 1) * 15);
      var m = $('.m', el); if (m) m.textContent = F.hm(lo * 15) + '–' + F.hm((hi + 1) * 15) + ' · ' + F.dur((hi - lo + 1) * 15);
    }
    function end(commitIt) {
      var d = drag; drag = null; stopAuto(); clearSel(); gb.style.cursor = '';
      document.removeEventListener('keydown', escDrag, true);
      if (!d) return;
      if (d.type === 'paint') {
        if (d.onEnt) { suppressClick = true; setTimeout(function () { suppressClick = false; }, 0); }
        if (commitIt) commit(d.range[0], d.range[1], d.erase);
      } else if (d.type === 'resize') {
        suppressClick = true; setTimeout(function () { suppressClick = false; }, 0);
        if (commitIt && (d.nlo !== d.lo || d.nhi !== d.hi) && d.nlo != null) {
          var snap = D.snapshot(date); D.updateEntry(d.id, { startMinute: d.nlo * 15, durationMinutes: (d.nhi - d.nlo + 1) * 15 }); after(); undoable('Resized to ' + F.dur((d.nhi - d.nlo + 1) * 15), snap);
        } else renderEntries();
      } else if (d.type === 'move') {
        if (d.moved) { suppressClick = true; setTimeout(function () { suppressClick = false; }, 0); }
        else if (commitIt) { var r0 = d.el.getBoundingClientRect(); openEditor(d.id, { left: d.cx, right: d.cx, top: r0.top + r0.height / 2 - 10, bottom: r0.top + r0.height / 2 + 10 }); return; }
        if (commitIt && d.moved && d.nlo != null && d.nlo !== d.lo) {
          var sn = D.snapshot(date); D.updateEntry(d.id, { startMinute: d.nlo * 15 }); after(d.id); undoable('Moved to ' + F.hm(d.nlo * 15), sn);
        } else if (d.moved) renderEntries();
      }
    }
    function escDrag(e) { if (e.key === 'Escape') { e.stopPropagation(); end(false); S.say('Cancelled'); } }

    gb.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || busy() || drag) return;
      S.closePopover();
      var erase = st.tool === 'erase' || e.altKey, t = e.target.closest('.ent'), touch = e.pointerType === 'touch';
      lastY = e.clientY;
      if (t && !erase) {
        if (touch && !t.querySelector('.hd:hover') && !e.target.closest('.hd')) return; // taps open the editor via click
        var en = D.entry(t.dataset.id), lo = en.startMinute / 15, hi = lo + en.durationMinutes / 15 - 1;
        if (e.target.closest('.hd')) {
          var minS = 0, maxE = 96;
          entries().forEach(function (x) { if (x.id === en.id) return; var xs = x.startMinute / 15, xe = xs + x.durationMinutes / 15; if (xe <= lo) minS = Math.max(minS, xe); if (xs > hi) maxE = Math.min(maxE, xs); });
          drag = { type: 'resize', edge: e.target.closest('.hd').classList.contains('t') ? 't' : 'b', id: en.id, lo: lo, hi: hi, minS: minS, maxE: maxE, el: t };
        } else if (!touch) {
          drag = { type: 'move', id: en.id, lo: lo, len: hi - lo + 1, startY: e.clientY, startScroll: gs.scrollTop, el: t, moved: false, cx: e.clientX };
        } else return;
      } else {
        if (touch && !st.paintMode) return;
        var s = slotAt(e.clientY), o = occ();
        if (!erase && o[s]) return;
        drag = { type: 'paint', erase: erase, anchor: s, o: o, pid: st.activeProject, range: [s, s, false], onEnt: !!t };
        drawSel(s, s, erase, drag.pid); e.preventDefault();
      }
      hov.classList.remove('on');
      gb.setPointerCapture(e.pointerId); document.addEventListener('keydown', escDrag, true); raf = requestAnimationFrame(auto);
      if (drag.type !== 'move') e.preventDefault();
    });
    gb.addEventListener('pointermove', function (e) {
      if (drag) { lastY = e.clientY; update(); return; }
      if (e.pointerType !== 'mouse' || busy()) return;
      var s = slotAt(e.clientY), o = occ();
      if (o[s] && st.tool !== 'erase') { hov.classList.remove('on'); return; }
      hov.style.top = s * sh() + 'px'; hov.firstChild.textContent = F.hm(s * 15); hov.classList.add('on');
    });
    gb.addEventListener('pointerleave', function () { hov.classList.remove('on'); });
    gb.addEventListener('pointerup', function () { end(true); });
    gb.addEventListener('pointercancel', function () { end(false); });
    gb.addEventListener('lostpointercapture', function () { if (drag) end(false); });

    /* ----- editor popover ----- */
    function openEditor(id, rect) {
      var en = D.entry(id); if (!en) return;
      var chips = D.activeProjects().concat(D.project(en.projectId).archived ? [D.project(en.projectId)] : []).map(function (p) {
        return '<button type="button" class="chip" data-p="' + p.id + '" aria-pressed="' + (en.projectId === p.id) + '" style="' + D.cssVars(p) + '"><span class="dot"></span>' + esc(p.name) + '</button>';
      }).join('');
      var pop = S.popover(rect, '<div class="eyebrow num">' + F.hm(en.startMinute) + '–' + F.hm(en.startMinute + en.durationMinutes) + ' · ' + F.dur(en.durationMinutes) + (en.source === 'timer' ? ' · from timer' : '') + '</div>' +
        '<div class="field"><span class="lbl">Project</span><div class="chips">' + chips + '</div></div>' +
        '<div class="field"><label for="pe-note">Note</label><input id="pe-note" class="st-input" maxlength="500" value="' + esc(en.note) + '" placeholder="What did you work on?" autocomplete="off"></div>' +
        '<div class="foot"><button type="button" class="st-btn danger-o" data-del>' + S.icon('trash', 16) + 'Delete</button><button type="button" class="st-btn primary" data-done>Done</button></div>', { label: 'Edit entry', focus: false, returnFocus: gb });
      var inp = $('#pe-note', pop.el); inp.focus();
      inp.addEventListener('input', function () { D.updateEntry(id, { note: inp.value }); renderEntries(); });
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { pop.close(); gb.focus(); } });
      S.on(pop.el, 'click', '.chip', function () {
        D.updateEntry(id, { projectId: this.dataset.p }); S.$$('.chip', pop.el).forEach(function (c) { c.setAttribute('aria-pressed', c === this); }, this); after();
      });
      $('[data-done]', pop.el).onclick = function () { pop.close(); gb.focus(); };
      $('[data-del]', pop.el).onclick = function () { var snap = D.snapshot(date); D.removeEntry(id); pop.close(); after(); undoable('Deleted entry', snap, 'warn'); S.say('Entry deleted'); gb.focus(); };
    }
    ents.addEventListener('click', function (e) {
      if (suppressClick) return;
      var t = e.target.closest('.ent'); if (!t || e.target.closest('.hd') || busy()) return;
      openEditor(t.dataset.id, { left: e.clientX, right: e.clientX, top: e.clientY - 10, bottom: e.clientY + 10 });
    });

    /* ----- keyboard ----- */
    var kc = { slot: null, anchor: null };
    function describe(slot) {
      var e = entryAt(slot), t = F.hm(slot * 15);
      return e ? t + ', ' + D.project(e.projectId).name + (e.note ? ', ' + e.note : '') + ', ' + F.hm(e.startMinute) + ' to ' + F.hm(e.startMinute + e.durationMinutes) : t + ', free';
    }
    function setKc(slot, extend) {
      slot = clamp(slot, 0, 95);
      if (extend) { if (kc.anchor == null) kc.anchor = kc.slot; } else kc.anchor = null;
      if (kc.anchor != null) {
        var o = occ(); if (o[kc.anchor]) { kc.anchor = null; }
        else { var r = span(kc.anchor, slot, false, o); slot = slot >= kc.anchor ? r[1] : r[0]; drawSel(r[0], r[1], false); }
      }
      if (kc.anchor == null) clearSel();
      kc.slot = slot; kcEl.style.top = slot * sh() + 'px';
      var top = slot * sh() + 14, vis0 = gs.scrollTop, vis1 = vis0 + gs.clientHeight;
      if (top < vis0 + 24) gs.scrollTop = top - 48; else if (top + sh() > vis1 - 24) gs.scrollTop = top + sh() - gs.clientHeight + 48;
      S.say(kc.anchor != null ? 'Selected ' + F.hm(Math.min(kc.anchor, slot) * 15) + ' to ' + F.hm((Math.max(kc.anchor, slot) + 1) * 15) : describe(slot));
    }
    gb.addEventListener('focus', function () { if (kc.slot == null) kc.slot = isToday ? clamp(Math.floor(F.nowMin() / 15), 0, 95) : 36; setKc(kc.slot, false); });
    gb.addEventListener('blur', function () { kc.anchor = null; clearSel(); });
    gb.addEventListener('keydown', function (e) {
      if (e.ctrlKey || e.metaKey || busy()) return;
      var k = e.key, handled = true;
      var isArrow = k === 'ArrowUp' || k === 'ArrowDown' || k === 'ArrowLeft' || k === 'ArrowRight';
      if (isArrow && (e.altKey || (e.shiftKey && (k === 'ArrowLeft' || k === 'ArrowRight')))) {
        /* entry under the cursor: Alt+↑/↓ move · Shift+←/→ end edge · Alt+Shift+←/→ start edge (15 min steps) */
        var en = entryAt(kc.slot);
        if (!en) { S.say('No entry here'); e.preventDefault(); return; }
        var s0 = en.startMinute, d0 = en.durationMinutes, s1 = s0, d1 = d0, dl = (k === 'ArrowUp' || k === 'ArrowLeft') ? -15 : 15;
        if (k === 'ArrowUp' || k === 'ArrowDown') s1 = s0 + dl;
        else if (e.altKey) { s1 = s0 + dl; d1 = d0 - dl; } else d1 = d0 + dl;
        if (s1 < 0 || s1 + d1 > 1440 || d1 < 15 || !D.isFree(date, s1, d1, en.id)) { S.say('Cannot go further'); e.preventDefault(); e.stopPropagation(); return; }
        D.updateEntry(en.id,{ startMinute: s1, durationMinutes: d1 }); after(en.id);
        kc.slot = clamp(Math.floor((k === 'ArrowUp' || k === 'ArrowDown' ? s1 : (e.altKey ? s1 : s1 + d1 - 15)) / 15), 0, 95); setKc(kc.slot, false);
        S.say(F.hm(s1) + ' to ' + F.hm(s1 + d1) + ', ' + F.dur(d1));
        e.preventDefault(); e.stopPropagation(); return;
      }
      if (e.altKey) return;
      if (k === 'ArrowDown') setKc(kc.slot + 1, e.shiftKey);
      else if (k === 'ArrowUp') setKc(kc.slot - 1, e.shiftKey);
      else if (k === 'PageDown') setKc(kc.slot + 4, e.shiftKey);
      else if (k === 'PageUp') setKc(kc.slot - 4, e.shiftKey);
      else if (k === 'Home') setKc(24, e.shiftKey);
      else if (k === 'End') setKc(clamp(Math.floor(F.nowMin() / 15), 0, 95), e.shiftKey);
      else if (k === 'Escape') { if (kc.anchor != null) { kc.anchor = null; clearSel(); S.say('Selection cleared'); } else handled = false; }
      else if (k === 'Enter' || k === ' ') {
        if (kc.anchor != null) { var lo = Math.min(kc.anchor, kc.slot), hi = Math.max(kc.anchor, kc.slot); kc.anchor = null; clearSel(); commit(lo, hi, st.tool === 'erase'); }
        else {
          var e1 = entryAt(kc.slot);
          if (e1) { var el = $('[data-id="' + e1.id + '"]', ents); openEditor(e1.id, el.getBoundingClientRect()); }
          else commit(kc.slot, kc.slot, st.tool === 'erase');
        }
      } else if (k === 'Delete' || k === 'Backspace') {
        if (kc.anchor != null) { var l2 = Math.min(kc.anchor, kc.slot), h2 = Math.max(kc.anchor, kc.slot); kc.anchor = null; clearSel(); commit(l2, h2, true); }
        else { var e2 = entryAt(kc.slot); if (e2) { var snap = D.snapshot(date); D.removeEntry(e2.id); after(); undoable('Deleted entry', snap, 'warn'); S.say('Entry deleted'); } }
      } else if (/^[1-9]$/.test(k)) { var pl = D.activeProjects()[+k - 1]; if (pl) setProject(pl.id); else handled = false; }
      else if (k === '0') { st.tool = 'erase'; renderBrush(); S.say('Eraser'); }
      else handled = false;
      if (handled) { e.preventDefault(); e.stopPropagation(); }
    });

    /* ----- live updates ----- */
    var iv = setInterval(function () { if (!drag) renderEntries(); }, 20000);
    signal.addEventListener('abort', function () { clearInterval(iv); stopAuto(); S.closePopover(); });
    S.bus.on('timer', function () { renderEntries(); renderStrip(); renderSide(); }, signal);
    S.bus.on('sim', function () { all(); }, signal);
    S.bus.on('theme', function () { all(); }, signal);

    all();
    requestAnimationFrame(function () { gs.scrollTop = isToday && F.nowMin() > 420 && F.nowMin() < 1260 ? Math.max(0, F.nowMin() / 15 * sh() - gs.clientHeight * 0.4) : 7 * 4 * sh() - 6; });
  }

  S.views.day = { render: render, title: 'Day' };
})();
