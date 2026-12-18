// Seeds a local dev API with a demo user, projects, a week of entries and a running timer.
// Usage: node scripts/seed-demo.mjs [baseUrl]   (default http://localhost:8080)
// Demo login (local dev only): demo@stint.local / stint-demo-2026
const base = (process.argv[2] ?? 'http://localhost:8080') + '/api/v1';
const email = 'demo@stint.local';
const password = 'stint-demo-2026';

async function call(method, path, body, token) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-client-type': 'native',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

let auth;
try {
  auth = await call('POST', '/auth/register', { email, password, displayName: 'Lando Demo' });
} catch {
  auth = await call('POST', '/auth/login', { email, password });
}
const token = auth.accessToken;

const wanted = [
  { name: 'Apex Platform', color: '#7655ff', clientName: 'McLaren Applied' },
  { name: 'Pit Wall Dashboard', color: '#ff8000', clientName: 'Papaya Racing' },
  { name: 'Telemetry API', color: '#2bf0a8', clientName: null },
  { name: 'Hiring & 1:1s', color: '#4cc9f0', clientName: null },
  { name: 'Research', color: '#f72585', clientName: 'Internal' },
];
const existing = await call('GET', '/projects?includeArchived=true', null, token);
const projects = [];
for (const p of wanted) {
  projects.push(existing.find((e) => e.name === p.name) ?? (await call('POST', '/projects', p, token)));
}

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = new Date();
const monday = new Date(today);
monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));

// [projectIndex, startHour, startMin, durationMinutes, note]
const day = [
  [[0, 8, 30, 90, 'Sprint planning & lap-time budget'], [2, 10, 15, 120, 'WS fan-out + auth handshake'], [3, 13, 0, 45, '1:1 with Oscar'], [1, 14, 0, 150, 'Sector timing widgets'], [4, 16, 45, 60, 'Tyre-deg model notes']],
  [[1, 9, 0, 180, 'Live gap chart'], [0, 12, 30, 60, 'Code review'], [2, 14, 0, 120, 'Export endpoint'], [4, 16, 15, 75, 'Reading: race strategy papers']],
  [[2, 8, 45, 135, 'drift migrations'], [3, 11, 15, 30, 'Interview debrief'], [0, 13, 0, 165, 'Grid math refactor'], [1, 16, 0, 90, 'Dark/light theme pass']],
  [[0, 9, 0, 120, 'Timer booking edge cases'], [1, 11, 30, 60, 'Pit wall a11y'], [2, 13, 30, 150, 'Rate limiting'], [3, 16, 15, 45, 'Team sync']],
  [[1, 8, 30, 120, 'Polish & motion'], [0, 11, 0, 90, 'Release notes']],
];
for (let i = 0; i < 5; i++) {
  const d = new Date(monday);
  d.setDate(monday.getDate() + i);
  if (d > today) break;
  const have = await call('GET', `/entries?from=${iso(d)}&to=${iso(d)}`, null, token);
  if (have.length) continue;
  for (const [pi, h, m, dur, note] of day[i]) {
    await call('POST', '/entries', { projectId: projects[pi].id, date: iso(d), startMinute: h * 60 + m, durationMinutes: dur, note }, token);
  }
}

const timer = await call('GET', '/timer', null, token);
if (!timer.running) {
  await call('POST', '/timer/start', { projectId: projects[2].id, note: 'Live telemetry demo', utcOffsetMinutes: -today.getTimezoneOffset() }, token);
}
console.log(`Seeded ${email} with ${projects.length} projects.`);
