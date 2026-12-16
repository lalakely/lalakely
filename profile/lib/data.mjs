// Loads fetched GitHub data, or builds clearly-labelled sample data when there is none.
import { readFile } from 'node:fs/promises';

export function rng(seed) {
  let s = 0;
  for (const ch of String(seed)) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const iso = (d) => d.toISOString().slice(0, 10);

function sampleData(login) {
  const rand = rng('sample:' + login);
  const end = new Date();
  end.setUTCHours(0, 0, 0, 0);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 364 - end.getUTCDay());
  const weeks = [];
  const days = [];
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const r = rand();
    const count = r < 0.35 ? 0 : Math.floor(r * r * 14);
    const day = { date: iso(d), count, weekday: d.getUTCDay() };
    if (day.weekday === 0 || !weeks.length) weeks.push([]);
    weeks.at(-1).push(day);
    days.push({ date: day.date, count });
  }
  const max = Math.max(...days.map((d) => d.count));
  for (const w of weeks) for (const d of w) d.level = d.count ? Math.min(4, 1 + Math.floor((d.count / (max + 1)) * 4)) : 0;
  return {
    sample: true,
    login,
    followers: 12,
    repos: 24,
    stars: 9,
    commits: 640,
    pullRequests: 31,
    issues: 7,
    languages: [
      { name: 'JavaScript', color: '#f1e05a', size: 420 },
      { name: 'TypeScript', color: '#3178c6', size: 260 },
      { name: 'Python', color: '#3572A5', size: 120 },
      { name: 'C', color: '#555555', size: 90 },
      { name: 'CSS', color: '#663399', size: 60 },
      { name: 'HTML', color: '#e34c26', size: 50 },
    ],
    calendar: { total: days.reduce((a, d) => a + d.count, 0), weeks },
    days,
  };
}

export async function loadData(file, login) {
  try {
    const data = JSON.parse(await readFile(file, 'utf8'));
    if (data.login !== login) throw new Error('data is for another user');
    return { ...data, sample: false };
  } catch {
    console.log('render: no fetched data, drawing with sample data.');
    return sampleData(login);
  }
}

/** Runs of consecutive days with at least one contribution. */
function runs(days) {
  const out = [];
  let cur = null;
  for (const d of days) {
    if (d.count > 0) {
      if (cur) { cur.end = d.date; cur.length++; } else { cur = { start: d.date, end: d.date, length: 1 }; out.push(cur); }
    } else cur = null;
  }
  return out;
}

export function streaks(data) {
  const days = data.days;
  const all = runs(days);
  const longest = all.reduce((a, r) => (r.length > (a?.length ?? 0) ? r : a), null);
  // Current streak: the run that touches the last day, or the day before it (today may still be empty).
  let current = null;
  const last = all.at(-1);
  if (last && days.length) {
    const tail = days.at(-1);
    const prev = days.at(-2);
    if (last.end === tail.date || (tail.count === 0 && prev && last.end === prev.date)) current = last;
  }
  const windowDays = data.calendar.weeks.flat();
  const inWindow = runs(windowDays).reduce((a, r) => (r.length > (a?.length ?? 0) ? r : a), null);
  const total = days.reduce((a, d) => a + d.count, 0);
  return { longest, current, inWindow, total, since: days[0]?.date };
}
