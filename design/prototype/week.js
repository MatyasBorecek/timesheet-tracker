/* Stint prototype — Week dashboard: target ring, stacked day bars, project breakdown, stat tiles. */
(function () {
  'use strict';
  var S = window.Stint, D = S.data, F = S.fmt, $ = S.$, esc = F.esc;
  var R = 88, C = 2 * Math.PI * R;

  function render(main, signal) {
    var st = S.state, anchor = st.weekAnchor || F.today(), reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    st.weekAnchor = anchor;
    var ws = F.weekStart(anchor), isThis = ws === F.weekStart(F.today());
    var focusProject = null, countRaf = 0;

    main.innerHTML =
      '<div class="page-head reveal">' +
        '<div><div class="eyebrow">Week ' + F.isoWeek(ws) + ' · ' + F.dayLabel(ws) + ' – ' + F.dayLabel(F.addDays(ws, 6)) + (isThis ? ' · This week' : '') + '</div>' +
        '<h1 class="h1 display" id="page-title">Week</h1></div>' +
        '<div class="daynav"><button type="button" class="st-btn icon" data-w="-7" aria-label="Previous week">' + S.icon('cl') + '</button>' +
        '<button type="button" class="st-btn" data-w="0"' + (isThis ? ' aria-disabled="true" tabindex="-1"' : '') + '>This week</button>' +
        '<button type="button" class="st-btn icon" data-w="7" aria-label="Next week">' + S.icon('cr') + '</button></div>' +
      '</div><div id="wk"></div>';

    S.on(main, 'click', '[data-w]', function () {
      var n = +this.dataset.w; st.weekAnchor = n === 0 ? F.today() : F.addDays(ws, n); S.route();
    });

    function sum() {
      var s = D.weekSummary(ws);
      if (st.sim === 'empty') { s.totalMinutes = 0; s.byProject = []; s.days.forEach(function (d) { d.totalMinutes = 0; d.byProject = []; }); }
      return s;
    }

    function draw(first) {
      var wk = $('#wk');
      if (st.sim === 'loading') {
        wk.innerHTML = '<div class="wk"><div class="card ringcard"><div class="skel" style="height:300px"></div></div><div class="card barscard"><div class="skel" style="height:300px"></div></div><div class="card brk"><div class="skel" style="height:200px"></div></div></div>';
        return;
      }
      if (st.sim === 'error') {
        wk.innerHTML = '<div class="banner" role="alert">' + S.icon('alert') + '<div><h3>Couldn’t load this week</h3><p>The server answered 500 · <code>INTERNAL</code>. Try again.</p></div><button type="button" class="st-btn sm" data-retry>Retry</button></div>';
        S.on(wk, 'click', '[data-retry]', function () { st.sim = null; S.bus.emit('sim'); });
        return;
      }
      var s = sum(), target = s.targetMinutes, total = s.totalMinutes, pct = target ? total / target : 0;
      var today = F.today(), elapsed = 0, maxDay = 0, busiest = null;
      s.days.forEach(function (d) { if (d.date <= today) elapsed++; if (d.totalMinutes > maxDay) { maxDay = d.totalMinutes; busiest = d; } });
      var workdays = s.days.filter(function (d, i) { return i < 5 && d.date <= today; }).length || 1;
      var avg = Math.round(total / workdays / 15) * 15, remain = Math.max(0, target - total);
      var daily = target / 5, scale = Math.max(daily * 1.25, maxDay * 1.12, 60);

      // ring
      var arc = Math.min(1, pct), lap = Math.max(0, Math.min(1, pct - 1)), done = pct >= 1;
      var ticks = ''; for (var i = 0; i < 5; i++) { var a = i / 5 * 2 * Math.PI; ticks += '<line x1="' + (100 + Math.cos(a) * (R - 9)) + '" y1="' + (100 + Math.sin(a) * (R - 9)) + '" x2="' + (100 + Math.cos(a) * (R + 9)) + '" y2="' + (100 + Math.sin(a) * (R + 9)) + '"/>'; }
      var ring = '<div class="ringwrap"><svg viewBox="0 0 200 200" aria-hidden="true"><circle class="ring-track" cx="100" cy="100" r="' + R + '" stroke-width="14"/>' +
        '<circle class="ring-val' + (done ? ' over' : '') + '" id="rv" cx="100" cy="100" r="' + R + '" stroke-width="14" stroke-dasharray="' + C + '" stroke-dashoffset="' + (first && !reduce ? C : C * (1 - arc)) + '"/>' +
        (lap ? '<circle class="ring-over" cx="100" cy="100" r="' + (R - 14) + '" stroke-width="6" stroke-dasharray="' + (2 * Math.PI * (R - 14)) + '" stroke-dashoffset="' + (2 * Math.PI * (R - 14) * (1 - lap)) + '"/>' : '') +
        '<g class="ring-ticks">' + ticks + '</g></svg>' +
        '<div class="ringc"><div class="eyebrow">Logged</div><div class="display big" id="rn" aria-label="' + F.dur(total) + ' of ' + F.dur(target) + '">' + Math.floor(total / 60) + '<small>h</small></div>' +
        '<div class="stat-line"><span class="num muted">' + F.hhmm(total) + ' / ' + F.hhmm(target) + '</span>' + (done ? '<span class="chip status live">Target reached</span>' : '<span class="chip status">' + Math.round(pct * 100) + '%</span>') + '</div></div></div>';

      // bars
      var cols = s.days.map(function (d, i) {
        var future = d.date > today, v = d.totalMinutes / scale, segs = d.byProject.slice().reverse().map(function (x) { var p = D.project(x.projectId); return '<i style="--m:' + x.minutes + ';' + D.cssVars(p) + '"></i>'; }).join('');
        return '<a class="col' + (d.date === today ? ' today' : '') + (future ? ' future' : '') + '" href="#/day/' + d.date + '" data-i="' + i + '" aria-label="' + F.dayLong(d.date) + ': ' + (d.totalMinutes ? F.dur(d.totalMinutes) : 'nothing logged') + '. Open day.">' +
          '<div class="stack" style="--v:' + v.toFixed(4) + ';--i:' + i + '">' + segs + '</div>' +
          (d.totalMinutes ? '<span class="val" style="--v:' + v.toFixed(4) + ';--i:' + i + '">' + F.hhmm(d.totalMinutes) + '</span>' : '') + '</a>';
      }).join('');
      var bars = '<div class="card-h"><h2 class="eyebrow">Hours per day</h2><span class="help num">Dashed = ' + F.hhmm(daily) + ' pace</span></div>' +
        '<div class="plot" id="plot" role="group" aria-label="Hours per day, stacked by project">' + cols + '<div class="tline" style="--tv:' + (daily / scale).toFixed(4) + '"><span>' + F.hhmm(daily) + '</span></div></div>' +
        '<div class="xl" aria-hidden="true">' + s.days.map(function (d, i) { return '<span class="' + (d.date === today ? 'today' : '') + '">' + F.DOW[i] + ' ' + F.parse(d.date).getDate() + '</span>'; }).join('') + '</div>';

      // breakdown
      var rows = s.byProject.length ? s.byProject.map(function (x) {
        var p = D.project(x.projectId), pc = total ? x.minutes / total * 100 : 0;
        return '<button type="button" class="pb" data-p="' + p.id + '" aria-pressed="false" style="' + D.cssVars(p) + ';--p:' + pc.toFixed(1) + '"><i></i><span class="nm">' + esc(p.name) + (p.clientName ? '<small>' + esc(p.clientName) + '</small>' : '') + '</span>' +
          '<span class="bar"><b></b></span><span class="v">' + F.hhmm(x.minutes) + '</span><span class="p">' + Math.round(pc) + '%</span></button>';
      }).join('') : '<div class="emptyst"><h2>No time yet</h2><p>Paint some blocks on the day view or start the timer. This week will fill in.</p><a class="st-btn primary" href="#/day/' + F.today() + '">Go to today</a></div>';

      var tiles = '<div class="tile"><div class="eyebrow">Remaining</div><div class="val num">' + Math.floor(remain / 60) + '<small>h ' + F.pad(remain % 60) + '</small></div><div class="delta ' + (remain ? 'down' : 'up') + '">' + (remain ? 'to reach ' + F.hhmm(target) : 'Target reached') + '</div></div>' +
        '<div class="tile"><div class="eyebrow">Avg / workday</div><div class="val num">' + Math.floor(avg / 60) + '<small>h ' + F.pad(avg % 60) + '</small></div><div class="delta ' + (avg >= daily ? 'up' : 'down') + ' num">' + (avg >= daily ? '+' : '−') + F.dur(Math.abs(Math.round((avg - daily) / 15) * 15)) + ' vs pace</div></div>' +
        '<div class="tile"><div class="eyebrow">Busiest day</div><div class="val num">' + (busiest ? F.DOW[F.dow(busiest.date)] : '–') + '</div><div class="delta muted num">' + (busiest ? F.hhmm(busiest.totalMinutes) : 'no data') + '</div></div>' +
        '<div class="tile"><div class="eyebrow">Projects</div><div class="val num">' + s.byProject.length + '</div><div class="delta muted">' + (s.byProject[0] ? 'top: ' + esc(D.project(s.byProject[0].projectId).name) : 'none yet') + '</div></div>';

      wk.innerHTML = '<div class="wk">' +
        '<div class="card hero ringcard reveal" style="--i:1"><div class="card-h"><h2 class="eyebrow">Weekly target</h2><a class="st-btn sm ghost" href="#/projects" aria-label="Weekly target is ' + F.dur(target) + '. Edit in profile">' + F.hhmm(target) + '</a></div>' + ring + '</div>' +
        '<div class="card barscard reveal" style="--i:2">' + bars + '</div>' +
        '<div class="card brk reveal" style="--i:3"><div class="card-h"><h2 class="eyebrow">By project</h2><span class="help">Hover a row to highlight its blocks</span></div><div id="pbl">' + rows + '</div></div>' +
        '<div class="tiles reveal" style="--i:4">' + tiles + '</div></div>';

      // animate ring + count-up
      var rv = $('#rv'), rn = $('#rn');
      if (first && !reduce) {
        requestAnimationFrame(function () { requestAnimationFrame(function () { rv.style.strokeDashoffset = C * (1 - arc); }); });
        var h = Math.floor(total / 60), t0 = performance.now();
        (function step(t) { var k = Math.min(1, (t - t0) / 900), e = 1 - Math.pow(1 - k, 3); rn.firstChild.nodeValue = Math.round(h * e); if (k < 1) countRaf = requestAnimationFrame(step); })(t0);
      }

      // tooltip on bars
      var plot = $('#plot'), tip = null;
      function hideTip() { if (tip) { tip.remove(); tip = null; } }
      function showTip(col) {
        hideTip(); var d = s.days[+col.dataset.i]; if (!d.totalMinutes) return;
        tip = document.createElement('div'); tip.className = 'tip'; tip.setAttribute('aria-hidden', 'true');
        tip.innerHTML = '<h4>' + F.dayLong(d.date) + ' · ' + F.hhmm(d.totalMinutes) + '</h4><div class="rows">' + d.byProject.map(function (x) { var p = D.project(x.projectId); return '<div class="row" style="' + D.cssVars(p) + '"><i></i><span>' + esc(p.name) + '</span><span class="v">' + F.hhmm(x.minutes) + '</span></div>'; }).join('') + '</div>';
        plot.appendChild(tip);
        var pr = plot.getBoundingClientRect(), cr = col.getBoundingClientRect(), x = cr.left - pr.left + cr.width / 2, w = tip.offsetWidth;
        x = Math.max(w / 2, Math.min(pr.width - w / 2, x));
        tip.style.left = x + 'px'; tip.style.top = Math.max(0, (cr.bottom - pr.top) - cr.height * (d.totalMinutes / scale) - 8) + 'px';
        if (parseFloat(tip.style.top) < tip.offsetHeight) tip.style.top = tip.offsetHeight + 8 + 'px';
      }
      S.on(plot, 'pointerover', '.col', function () { showTip(this); });
      S.on(plot, 'focusin', '.col', function () { showTip(this); });
      plot.addEventListener('pointerleave', hideTip); plot.addEventListener('focusout', hideTip);

      // project highlight on bars
      function highlight(pid) {
        S.$$('.stack i', plot).forEach(function (i, n) { i.style.opacity = ''; });
        if (!pid) return;
        S.$$('.col', plot).forEach(function (col, ci) {
          var d = s.days[ci], rev = d.byProject.slice().reverse();
          S.$$('.stack i', col).forEach(function (el, k) { el.style.opacity = rev[k] && rev[k].projectId === pid ? '1' : '.22'; });
        });
      }
      var pbl = $('#pbl');
      S.on(pbl, 'pointerover', '.pb', function () { if (!focusProject) highlight(this.dataset.p); });
      pbl.addEventListener('pointerleave', function () { if (!focusProject) highlight(null); });
      S.on(pbl, 'click', '.pb', function () {
        var same = focusProject === this.dataset.p; focusProject = same ? null : this.dataset.p;
        S.$$('.pb', pbl).forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.p === focusProject)); });
        highlight(focusProject);
      });
    }

    draw(true);
    S.bus.on('timer', function () { if (isThis) draw(false); }, signal);
    S.bus.on('entries', function () { draw(false); }, signal);
    S.bus.on('sim', function () { draw(false); }, signal);
    signal.addEventListener('abort', function () { cancelAnimationFrame(countRaf); });
  }

  S.views.week = { render: render, title: 'Week' };
})();
