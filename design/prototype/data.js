/* Stint prototype — fake data + domain helpers. Mirrors contract shapes (Project, TimeEntry, TimerState, WeekSummary).
   Classic script, global namespace window.Stint. No IO. */
(function () {
  'use strict';
  var S = (window.Stint = window.Stint || { views: {} });

  /* ---------- formatting / dates ---------- */
  var DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  var DOW_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parse(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(s, n) { var d = parse(s); d.setDate(d.getDate() + n); return ymd(d); }
  function dow(s) { return (parse(s).getDay() + 6) % 7; } // 0 = Monday
  function weekStart(s) { return addDays(s, -dow(s)); }
  function isoWeek(s) {
    var d = parse(s); d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
    var w1 = new Date(d.getFullYear(), 0, 4);
    return 1 + Math.round(((d - w1) / 86400000 - 3 + ((w1.getDay() + 6) % 7)) / 7);
  }
  function hm(m) { return pad(Math.floor(m / 60)) + ':' + pad(m % 60); }
  function dur(m) { var h = Math.floor(m / 60), r = m % 60; return h === 0 ? r + ' min' : r === 0 ? h + ' h' : h + ' h ' + pad(r); }
  function hhmm(m) { return Math.floor(m / 60) + ':' + pad(m % 60); }
  function hours(m) { return (Math.round(m / 6) / 10).toFixed(1); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function dayLabel(s) { var d = parse(s); return DOW[dow(s)] + ' ' + d.getDate() + ' ' + MON[d.getMonth()]; }
  function dayLong(s) { var d = parse(s); return DOW_LONG[dow(s)] + ', ' + d.getDate() + ' ' + MON[d.getMonth()] + ' ' + d.getFullYear(); }
  function today() { return ymd(new Date()); }
  function nowMin() { var d = new Date(); return d.getHours() * 60 + d.getMinutes(); }
  S.fmt = { DOW: DOW, DOW_LONG: DOW_LONG, MON: MON, pad: pad, ymd: ymd, parse: parse, addDays: addDays, dow: dow, weekStart: weekStart, isoWeek: isoWeek, hm: hm, dur: dur, hhmm: hhmm, hours: hours, esc: esc, dayLabel: dayLabel, dayLong: dayLong, today: today, nowMin: nowMin };

  /* ---------- user + projects ---------- */
  var user = { id: 'u1', email: 'mia@northwind.example', displayName: 'Mia Novak', weeklyTargetMinutes: 2400 };

  // `pal` = palette slot (theme-aware token); no pal = arbitrary hex (contract HexColor) — ink/white picked by luminance.
  var projects = [
    { id: 'p_atlas', name: 'Atlas', clientName: 'Northwind', color: '#00CAE1', pal: 1, archived: false },
    { id: 'p_orion', name: 'Orion', clientName: 'Halcyon Labs', color: '#FE8C2C', pal: 2, archived: false },
    { id: 'p_nebula', name: 'Nebula', clientName: null, color: '#C78FFF', pal: 3, archived: false },
    { id: 'p_pitwall', name: 'Pitwall', clientName: 'Apex Racing', color: '#53CA6D', pal: 4, archived: false },
    { id: 'p_meridian', name: 'Meridian', clientName: 'Lumen & Co', color: '#7BA8FF', pal: 6, archived: false },
    { id: 'p_admin', name: 'Admin & meetings', clientName: null, color: '#DAA500', pal: 7, archived: false },
    { id: 'p_learn', name: 'Learning', clientName: null, color: '#00CFA1', pal: 8, archived: false },
    { id: 'p_skunk', name: 'Skunkworks', clientName: null, color: '#E8D44D', pal: 0, archived: false },
    { id: 'p_legacy', name: 'Legacy migration', clientName: 'Northwind', color: '#FF7D76', pal: 9, archived: true }
  ];
  function project(id) { for (var i = 0; i < projects.length; i++) if (projects[i].id === id) return projects[i]; return null; }
  function activeProjects() { return projects.filter(function (p) { return !p.archived; }); }
  function lum(hex) {
    var h = hex.replace('#', ''), c = [0, 2, 4].map(function (i) { var v = parseInt(h.substr(i, 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function onHex(hex) { return lum(hex) > 0.179 ? '#07080c' : '#ffffff'; } // equal-contrast crossover of ink vs white
  function colorOf(p) { return p && p.pal ? 'var(--st-proj-' + p.pal + ')' : (p ? p.color : 'var(--st-text-3)'); }
  function onColorOf(p) { return p && p.pal ? 'var(--st-on-proj)' : (p ? onHex(p.color) : 'var(--st-on-proj)'); }
  function cssVars(p) { return '--c:' + colorOf(p) + ';--oc:' + onColorOf(p); }
  var nextProj = 100;
  function addProject(o) { var p = { id: 'p_' + (nextProj++), name: o.name, clientName: o.clientName || null, color: o.color, pal: o.pal || 0, archived: false }; projects.push(p); return p; }

  /* ---------- seeded history ---------- */
  function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rng(seed) { var a = seed; return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  var NOTES = {
    p_atlas: ['Review PR for auth flow', 'Fix token refresh race', 'Pair on API pagination', 'Write migration for sessions', 'Standup follow-ups'],
    p_orion: ['Sprint planning prep', 'Onboarding flow copy pass', 'Spike: offline queue', 'Bug triage', 'Design handoff review'],
    p_nebula: ['Prototype realtime cursor', 'Explore WebGPU renderer', 'Notes from research call'],
    p_pitwall: ['Telemetry dashboard polish', 'Lap-time chart perf', 'Weekly sync with Apex', 'Sector delta widget'],
    p_meridian: ['Invoice export bugfix', 'Review contract change', 'Estimate phase 2'],
    p_admin: ['Inbox zero', 'Team sync', 'Expense report', '1:1 with Tomáš'],
    p_learn: ['Reading: distributed systems', 'Course: Dart isolates', 'Conference talk notes'],
    p_skunk: ['Hack day', 'Idea: keyboard-first timesheet'],
    p_legacy: ['Cut-over rehearsal', 'Data mapping', 'Old schema cleanup']
  };
  var WEIGHTS = [['p_atlas', 30], ['p_orion', 20], ['p_pitwall', 15], ['p_meridian', 12], ['p_nebula', 8], ['p_admin', 8], ['p_learn', 4], ['p_skunk', 3]];
  function pick(r, date, last) {
    var list = WEIGHTS.slice();
    if (date < addDays(today(), -21)) list.push(['p_legacy', 10]);
    list = list.filter(function (w) { return w[0] !== last; });
    var total = list.reduce(function (a, w) { return a + w[1]; }, 0), x = r() * total;
    for (var i = 0; i < list.length; i++) { x -= list[i][1]; if (x < 0) return list[i][0]; }
    return list[0][0];
  }
  function note(r, pid) { var n = NOTES[pid] || ['']; return r() < 0.78 ? n[Math.floor(r() * n.length)] : ''; }

  var byDate = {}; // date -> entries[]
  var seq = 1;
  function mk(o) { return { id: 'e' + (seq++), projectId: o.projectId, date: o.date, startMinute: o.startMinute, durationMinutes: o.durationMinutes, note: o.note || '', source: o.source || 'manual' }; }
  function gen(date) {
    var out = [], w = dow(date);
    if (w >= 5) return out;
    var r = rng(hash('stint' + date));
    var start = 480 + Math.floor(r() * 5) * 15;
    var lunchS = 720 + Math.floor(r() * 3) * 15;
    var lunchE = lunchS + 45 + Math.floor(r() * 2) * 15;
    var end = (w === 4 ? 960 : 1020) + Math.floor(r() * 4) * 15 - Math.floor(r() * 3) * 15;
    var last = '';
    function fill(a, b) {
      var cur = a;
      while (cur < b) {
        var len = (3 + Math.floor(r() * 7)) * 15;
        if (b - cur - len < 30) len = b - cur;
        len = Math.min(len, b - cur);
        var pid = pick(r, date, last); last = pid;
        out.push(mk({ projectId: pid, date: date, startMinute: cur, durationMinutes: len, note: note(r, pid) }));
        cur += len;
        if (cur < b - 30 && r() < 0.14) cur += 15;
      }
    }
    fill(start, lunchS); fill(lunchE, end);
    return out;
  }

  /* ---------- timer ---------- */
  var timer = { running: false, projectId: 'p_atlas', note: '', startedAt: null };
  function startTimer(pid, note) { timer.running = true; timer.projectId = pid; timer.note = note || ''; timer.startedAt = Date.now(); }
  function floor15(m) { return Math.floor(m / 15) * 15; }
  function minutesOfDay(ms) { var d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); }
  function dayOf(ms) { return ymd(new Date(ms)); }
  // Booking rule (ARCHITECTURE.md): start floored to 15, duration rounded to nearest 15 (min 15), split at midnight, minus occupied slots.
  function bookingPlan(now) {
    var sd = dayOf(timer.startedAt), s0 = floor15(minutesOfDay(timer.startedAt));
    var raw = (now - timer.startedAt) / 60000;
    var d = Math.max(15, Math.round(raw / 15) * 15);
    var segs = [], absS = s0, absE = s0 + d;
    for (var dayIdx = 0; absS < absE; dayIdx++) {
      var date = addDays(sd, dayIdx), a = Math.max(absS, dayIdx * 1440) - dayIdx * 1440, b = Math.min(absE, (dayIdx + 1) * 1440) - dayIdx * 1440;
      if (b > a) segs.push({ date: date, start: a, end: b });
      absS = (dayIdx + 1) * 1440;
    }
    // subtract occupied slots
    var res = [];
    segs.forEach(function (sg) {
      var occ = {}; entriesOn(sg.date).forEach(function (e) { for (var m = e.startMinute; m < e.startMinute + e.durationMinutes; m += 15) occ[m] = 1; });
      var cur = null;
      for (var m = sg.start; m < sg.end; m += 15) {
        if (occ[m]) { if (cur) { res.push(cur); cur = null; } }
        else if (cur) cur.end = m + 15; else cur = { date: sg.date, start: m, end: m + 15 };
      }
      if (cur) res.push(cur);
    });
    return { segments: res, startMinute: s0, durationMinutes: d, date: sd };
  }
  function bookTimer(now) {
    var plan = bookingPlan(now), created = [];
    plan.segments.forEach(function (sg) { created.push(addEntry({ projectId: timer.projectId, date: sg.date, startMinute: sg.start, durationMinutes: sg.end - sg.start, note: timer.note, source: 'timer' })); });
    timer.running = false; timer.note = ''; timer.startedAt = null;
    return created;
  }

  /* ---------- entries ---------- */
  function ensure(date) {
    if (byDate[date]) return;
    var t = today(), list = [];
    if (date < t) list = gen(date);
    else if (date === t) {
      list = gen(date);
      var cut = timer.running && timer.startedAt && dayOf(timer.startedAt) === t ? floor15(minutesOfDay(timer.startedAt)) : floor15(nowMin());
      list = list.filter(function (e) { return e.startMinute < cut; }).map(function (e) { if (e.startMinute + e.durationMinutes > cut) e.durationMinutes = cut - e.startMinute; return e; });
    }
    byDate[date] = list;
  }
  function entriesOn(date) { ensure(date); return byDate[date].slice().sort(function (a, b) { return a.startMinute - b.startMinute; }); }
  function isFree(date, start, d, ignoreId) {
    if (start < 0 || start + d > 1440) return false;
    return entriesOn(date).every(function (e) { return e.id === ignoreId || e.startMinute + e.durationMinutes <= start || e.startMinute >= start + d; });
  }
  function addEntry(o) { ensure(o.date); var e = mk(o); byDate[o.date].push(e); return e; }
  function removeEntry(id) { Object.keys(byDate).forEach(function (k) { byDate[k] = byDate[k].filter(function (e) { return e.id !== id; }); }); }
  function entry(id) { var f = null; Object.keys(byDate).forEach(function (k) { byDate[k].forEach(function (e) { if (e.id === id) f = e; }); }); return f; }
  function updateEntry(id, patch) { var e = entry(id); if (e) Object.keys(patch).forEach(function (k) { e[k] = patch[k]; }); return e; }
  function eraseRange(date, start, d) {
    ensure(date); var end = start + d, out = [];
    byDate[date].forEach(function (e) {
      var es = e.startMinute, ee = es + e.durationMinutes;
      if (ee <= start || es >= end) { out.push(e); return; }
      if (es < start) { var l = mk(e); l.id = e.id; l.durationMinutes = start - es; out.push(l); }
      if (ee > end) { var r = mk(e); r.startMinute = end; r.durationMinutes = ee - end; out.push(r); }
    });
    byDate[date] = out;
  }
  function snapshot(date) { return JSON.parse(JSON.stringify(entriesOn(date))); }
  function restore(date, snap) { byDate[date] = JSON.parse(JSON.stringify(snap)); }
  function dayTotal(date) { return entriesOn(date).reduce(function (a, e) { return a + e.durationMinutes; }, 0); }
  function byProject(list) {
    var m = {}; list.forEach(function (e) { m[e.projectId] = (m[e.projectId] || 0) + e.durationMinutes; });
    return Object.keys(m).map(function (k) { return { projectId: k, minutes: m[k] }; }).sort(function (a, b) { return b.minutes - a.minutes; });
  }
  function weekSummary(anyDate) {
    var ws = weekStart(anyDate), days = [], all = [];
    for (var i = 0; i < 7; i++) {
      var d = addDays(ws, i), es = entriesOn(d); all = all.concat(es);
      days.push({ date: d, totalMinutes: es.reduce(function (a, e) { return a + e.durationMinutes; }, 0), byProject: byProject(es) });
    }
    return { weekStart: ws, weekEnd: addDays(ws, 6), totalMinutes: all.reduce(function (a, e) { return a + e.durationMinutes; }, 0), targetMinutes: user.weeklyTargetMinutes, days: days, byProject: byProject(all) };
  }
  function range(from, to) { var out = []; for (var d = from; d <= to; d = addDays(d, 1)) out = out.concat(entriesOn(d)); return out; }

  S.data = {
    user: user, projects: projects, project: project, activeProjects: activeProjects, addProject: addProject,
    colorOf: colorOf, onColorOf: onColorOf, cssVars: cssVars, onHex: onHex,
    entriesOn: entriesOn, isFree: isFree, addEntry: addEntry, removeEntry: removeEntry, entry: entry, updateEntry: updateEntry, eraseRange: eraseRange,
    snapshot: snapshot, restore: restore, dayTotal: dayTotal, weekSummary: weekSummary, range: range, byProject: byProject,
    timer: timer, startTimer: startTimer, bookingPlan: bookingPlan, bookTimer: bookTimer, floor15: floor15
  };

  // Timer is already running ~38 min when the prototype opens (never before local midnight).
  timer.running = true; timer.projectId = 'p_atlas'; timer.note = 'Review PR for auth flow';
  timer.startedAt = Math.max(parse(today()).getTime(), Date.now() - 38 * 60000);

  S.state = { date: today(), activeProject: 'p_atlas', tool: 'paint', paintMode: false, sim: null, authed: true };
})();
