// Draws every card in light and dark into profile/cards/ and writes README.md.
import { readFile, writeFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Timeline, card, heading, esc } from './lib/svg.mjs';
import { pixelText } from './lib/pixelfont.mjs';
import { icon } from './lib/icons.mjs';
import { photoGrid } from './lib/photo.mjs';
import { loadData, streaks, rng } from './lib/data.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const cfg = JSON.parse(await readFile(path.join(here, 'config.json'), 'utf8'));
const data = await loadData(path.join(here, 'data', 'github.json'), cfg.username);
const LOOP = cfg.animation?.loopSeconds ?? 12;
const HEADER_LOOP = cfg.animation?.headerLoopSeconds ?? 14;
const CW = 9.6; // JetBrains Mono advance at 16px

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => '#' + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * t).toString(16).padStart(2, '0')).join('').toUpperCase();
/** n colours spread evenly along the non-empty squares (level 1 to 4). */
function ramp(squares, n) {
  const stops = squares.slice(1);
  return Array.from({ length: n }, (_, i) => {
    const t = (i / (n - 1)) * (stops.length - 1);
    const k = Math.min(stops.length - 2, Math.floor(t));
    return mix(stops[k], stops[k + 1], t - k);
  });
}
const fmt = (n) => Number(n).toLocaleString('en-US');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fdate = (s, year = true) => {
  const [y, m, d] = s.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}${year ? `, ${y}` : ''}`;
};
const shortHash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 7);
const sq = (x, y, s, fill, cls = '', rx = 2, extra = '') =>
  `<rect x="${+x.toFixed(2)}" y="${+y.toFixed(2)}" width="${+s.toFixed(2)}" height="${+s.toFixed(2)}" rx="${rx}" fill="${fill}"${cls ? ` class="${cls}"` : ''}${extra}/>`;
const text = (x, y, s, { fill, cls = '', anchor, size, extra = '' } = {}) =>
  `<text x="${+x.toFixed(1)}" y="${+y.toFixed(1)}"${anchor ? ` text-anchor="${anchor}"` : ''}${cls ? ` class="${cls}"` : ''}${size ? ` font-size="${size}"` : ''} fill="${fill}"${extra}>${esc(s)}</text>`;
function wrap(s, max) {
  const lines = [];
  let line = '';
  for (const word of s.split(/\s+/)) {
    if ((line + ' ' + word).trim().length > max && line) { lines.push(line); line = word; } else line = (line + ' ' + word).trim();
  }
  if (line) lines.push(line);
  return lines;
}

const photo = await photoGrid(path.resolve(root, cfg.photo.file), cfg.photo.crop, cfg.photo.face, 40);
const st = streaks(data);

// ---------------------------------------------------------------------------
// 1. Header
// ---------------------------------------------------------------------------
async function header(c, mode) {
  const W = 1280, H = 420;
  const tl = new Timeline(HEADER_LOOP);
  const parts = [];

  // Photo: 40x40 squares, 7 shades. Light mode: dark pixels = strong colour; dark mode flips it.
  const shades = ramp(c.squares, photo.shades);
  const N = photo.size, px = 40, py = 40, box = 340, pitch = box / N, cell = pitch - 1.4;
  const rand = rng('photo');
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const lv = photo.levels[j * N + i];
    const fill = lv ? shades[mode === 'light' ? lv - 1 : photo.shades - lv] : c.squares[0];
    const dist = Math.hypot(i - N / 2, j - N * 0.42) / (N * 0.72);
    const start = 0.15 + dist * 1.5 + rand() * 0.25;
    parts.push(sq(px + i * pitch, py + j * pitch, cell, fill, `t ${tl.cls('pop', start, 0.4)}`, 1.5));
  }

  // Name: a contribution graph where the name's squares light up.
  const name = pixelText(cfg.name);
  const cols = name.width + 4, rows = 9;
  const gx = 420, gy = 44, gw = W - 40 - gx;
  const gp = Math.min(16, gw / cols), gc = gp - 3;
  const lit = new Set(name.cells.map((p) => `${p.col + 2},${p.row + 1}`));
  const graph = rng('header:' + cfg.username);
  for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) {
    const r = graph();
    const lv = r < 0.6 ? 0 : r < 0.95 ? 1 : 2;
    parts.push(sq(gx + x * gp, gy + y * gp, gc, c.squares[lv], `t ${tl.cls('pop', 0.2 + x * 0.025 + graph() * 0.2, 0.35)}`, 2));
  }
  const nameRects = [];
  for (const p of name.cells) {
    const x = gx + (p.col + 2) * gp, y = gy + (p.row + 1) * gp;
    parts.push(sq(x, y, gc, c.squares[4], `t ${tl.cls('pop', 1.9 + p.col * 0.03, 0.4)}`, 2));
    nameRects.push(sq(x, y, gc, '#fff', '', 2));
  }
  // A soft light sweeps across the lit squares once they are all on.
  const sweepW = 180, travel = cols * gp + sweepW;
  const s0 = 3.6, s1 = 5.0;
  const pct = (t) => `${+((t / HEADER_LOOP) * 100).toFixed(2)}%`;
  tl.add(`.sweep{opacity:0}@keyframes sweep{0%,${pct(s0)}{opacity:0;transform:translateX(0)}${pct(s0 + 0.1)}{opacity:1}${pct(s1 - 0.1)}{opacity:1}${pct(s1)},100%{opacity:0;transform:translateX(${travel}px)}}.sweep{animation:sweep ${HEADER_LOOP}s cubic-bezier(.45,0,.55,1) infinite}`);
  const defs = `<clipPath id="nm">${nameRects.join('')}</clipPath>`
    + `<linearGradient id="sw" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.5" stop-color="#fff" stop-opacity="${mode === 'light' ? 0.75 : 0.6}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`;
  parts.push(`<g clip-path="url(#nm)"><rect class="sweep" x="${gx - sweepW}" y="${gy}" width="${sweepW}" height="${rows * gp}" fill="url(#sw)"/></g>`);

  // Roles and location.
  const ty = gy + rows * gp + 48;
  cfg.roles.forEach((role, i) => {
    parts.push(`<g class="${tl.cls('rise', 2.6 + i * 0.2, 0.5)}">${sq(gx, ty + i * 34 - 13, 12, c.squares[3 - (i % 2)], '', 2)}${text(gx + 24, ty + i * 34, role, { fill: c.text, size: 21 })}</g>`);
  });
  const ly = ty + cfg.roles.length * 34 + 16;
  // A pin made of squares.
  const pin = [[1, 0], [2, 0], [0, 1], [3, 1], [0, 2], [3, 2], [1, 3], [2, 3], [1, 4], [2, 4]]
    .map(([a, b]) => sq(gx + a * 3.5, ly - 15 + b * 3.5, 3, c.muted, '', 0.5)).join('');
  parts.push(`<g class="${tl.cls('rise', 3.3, 0.5)}">${pin}${text(gx + 24, ly, cfg.location, { fill: c.muted })}${text(W - 40, ly, '@' + cfg.username, { fill: c.muted, anchor: 'end' })}</g>`);

  return card({
    w: W, h: H, theme: c, tl, defs,
    title: `${cfg.name}`,
    desc: `${cfg.name}: ${cfg.roles.join('; ')}. ${cfg.location}. Portrait and name drawn in squares.`,
    body: parts.join('\n'),
  });
}

// ---------------------------------------------------------------------------
// 2. About: git log --graph
// ---------------------------------------------------------------------------
async function about(c) {
  const items = cfg.about;
  const W = 1280, row = 46, top = 96, H = top + items.length * row + 12;
  const tl = new Timeline(LOOP);
  const parts = [heading(40, 50, 'git log --graph --oneline', c, tl, 0)];
  const gx = 58, step = 0.38, s0 = 0.4;
  const yAt = (i) => top + i * row;
  // The branch line grows down as the commits appear.
  if (items.length > 1) {
    const y0 = yAt(0) - 5, y1 = yAt(items.length - 1) - 5;
    parts.push(`<rect x="${gx - 1.5}" y="${y0}" width="3" height="${y1 - y0}" fill="${c.squares[2]}" class="to ${tl.cls('grow', s0, step * (items.length - 1))}"/>`);
  }
  items.forEach((it, i) => {
    const y = yAt(i), t = s0 + i * step;
    const hash = shortHash(`${it.message}\n${it.date}`);
    parts.push(sq(gx - 8, y - 13, 16, i === 0 ? c.squares[4] : c.squares[3], `t ${tl.cls('pop', t, 0.4)}`, 3));
    let x = 90;
    const line = [text(x, y, hash, { fill: c.squares[mode(c) === 'dark' ? 4 : 3] })];
    x += 8 * CW;
    if (i === 0) {
      line.push(`<text x="${x}" y="${y}" class="b" fill="${c.text}">(<tspan fill="${c.squares[mode(c) === 'dark' ? 4 : 3]}">HEAD</tspan> -&gt; <tspan fill="${c.squares[mode(c) === 'dark' ? 4 : 3]}">main</tspan>)</text>`);
      x += 16 * CW;
    }
    line.push(text(x, y, it.message, { fill: c.text, cls: i === 0 ? 'b' : '' }));
    line.push(text(W - 40, y, it.date, { fill: c.muted, anchor: 'end' }));
    parts.push(`<g class="${tl.cls('rise', t + 0.1, 0.4)}">${line.join('')}</g>`);
  });
  return card({
    w: W, h: H, theme: c, tl,
    title: 'About',
    desc: 'About me, newest first: ' + items.map((it) => `${it.message} (${it.date})`).join('; '),
    body: parts.join('\n'),
  });
}
const mode = (c) => (c === cfg.theme.dark ? 'dark' : 'light');

// ---------------------------------------------------------------------------
// 3. Stack
// ---------------------------------------------------------------------------
async function stack(c) {
  const W = 1280, per = 8, tw = 138, th = 112, gapX = (W - 80 - per * tw) / (per - 1), gapY = 14;
  const rowsN = Math.ceil(cfg.stack.length / per);
  const top = 80, H = top + rowsN * (th + gapY) + 26;
  const tl = new Timeline(LOOP);
  const parts = [heading(40, 50, 'cat stack.txt', c, tl, 0)];
  cfg.stack.forEach((s, i) => {
    const x = 40 + (i % per) * (tw + gapX), y = top + Math.floor(i / per) * (th + gapY);
    const t = 0.35 + i * 0.16;
    parts.push(`<g class="t ${tl.cls('flip', t, 0.5)}">`
      + `<rect x="${x}" y="${y}" width="${tw}" height="${th}" rx="8" fill="${c.squares[0]}" stroke="${c.border}"/>`
      + sq(x + 8, y + 8, 7, c.squares[3], '', 1.5)
      + icon(s.icon, x + tw / 2 - 20, y + 20, 40, c.text)
      + text(x + tw / 2, y + 90, s.name, { fill: c.text, anchor: 'middle', size: s.name.length > 11 ? 13 : 15 })
      + '</g>');
  });
  return card({
    w: W, h: H, theme: c, tl,
    title: 'Stack',
    desc: 'Tools I use: ' + cfg.stack.map((s) => s.name).join(', '),
    body: parts.join('\n'),
  });
}

// ---------------------------------------------------------------------------
// 4. Stats towers (log scale)
// ---------------------------------------------------------------------------
async function stats(c) {
  const W = 630, H = 380;
  const tl = new Timeline(LOOP);
  const parts = [heading(30, 46, 'git stats', c, tl, 0)];
  parts.push(`<g class="${tl.cls('fade', 0.2, 0.3)}">${text(W - 30, 46, `${fmt(data.followers)} followers`, { fill: c.muted, anchor: 'end', size: 14 })}</g>`);
  const items = [
    ['commits', data.commits], ['PRs', data.pullRequests], ['issues', data.issues], ['stars', data.stars], ['repos', data.repos],
  ];
  const MAXB = 12, bh = 12, bg = 3, bw = 66;
  const max = Math.max(1, ...items.map((i) => i[1]));
  const blocks = (n) => (n > 0 ? Math.max(1, Math.round(1 + (MAXB - 1) * (Math.log10(n + 1) / Math.log10(max + 1)))) : 0);
  const base = 296, colW = (W - 60) / items.length;
  items.forEach(([label, n], k) => {
    const cx = 30 + colW * k + colW / 2, x = cx - bw / 2;
    const b = blocks(n);
    const t0 = 0.35 + k * 0.32;
    // ground square, so an empty tower still has a footprint
    parts.push(`<rect x="${x}" y="${base + 2}" width="${bw}" height="3" rx="1" fill="${c.border}"/>`);
    for (let i = 0; i < b; i++) {
      const lv = 1 + Math.min(3, Math.floor((i / MAXB) * 4));
      parts.push(`<rect x="${x}" y="${base - (i + 1) * (bh + bg)}" width="${bw}" height="${bh}" rx="2" fill="${c.squares[lv]}" class="t ${tl.cls('drop', t0 + i * 0.07, 0.4)}"/>`);
    }
    const topY = base - b * (bh + bg) - 12;
    parts.push(`<g class="${tl.cls('rise', t0 + b * 0.07 + 0.2, 0.4)}">${text(cx, topY, fmt(n), { fill: c.text, anchor: 'middle', cls: 'b', size: 20 })}</g>`);
    parts.push(`<g class="${tl.cls('fade', t0, 0.3)}">${text(cx, base + 30, label, { fill: c.muted, anchor: 'middle', size: 15 })}</g>`);
  });
  parts.push(`<g class="${tl.cls('fade', 2.6, 0.4)}">${text(30, H - 18, 'height: log scale', { fill: c.muted, cls: 's' })}</g>`);
  return card({
    w: W, h: H, theme: c, tl, sample: data.sample,
    title: 'GitHub stats',
    desc: `${data.sample ? 'Sample data. ' : ''}${items.map(([l, n]) => `${fmt(n)} ${l}`).join(', ')}; ${fmt(data.followers)} followers.`,
    body: parts.join('\n'),
  });
}

// ---------------------------------------------------------------------------
// 5. Languages: 10x10, one square per percent
// ---------------------------------------------------------------------------
function languageShares() {
  const ignore = new Set((cfg.ignoreLanguages ?? []).map((l) => l.toLowerCase()));
  const langs = data.languages.filter((l) => l.size > 0 && !ignore.has(l.name.toLowerCase()));
  const total = langs.reduce((a, l) => a + l.size, 0) || 1;
  const top = langs.slice(0, 4);
  const rest = langs.slice(4).reduce((a, l) => a + l.size, 0);
  const groups = [...top.map((l) => ({ name: l.name, size: l.size }))];
  if (rest > 0) groups.push({ name: 'Other', size: rest });
  // Largest remainder so the squares add up to exactly 100.
  const raw = groups.map((g) => (g.size / total) * 100);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  raw.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { out[i]++; left--; } });
  return groups.map((g, i) => ({ ...g, pct: out[i] }));
}

async function languages(c) {
  const W = 630, H = 380;
  const tl = new Timeline(LOOP);
  const parts = [heading(30, 46, 'languages --by-size', c, tl, 0)];
  const shares = languageShares();
  const colors = [c.squares[4], c.squares[3], c.squares[2], c.squares[1], c.squares[0]];
  const gx = 30, gy = 78, p = 25, s = 22;
  let idx = 0;
  const firstAt = [];
  shares.forEach((g, gi) => {
    firstAt[gi] = idx;
    for (let k = 0; k < g.pct; k++, idx++) {
      const x = gx + (idx % 10) * p, y = gy + Math.floor(idx / 10) * p;
      const stroke = gi === 4 ? ` stroke="${c.border}"` : '';
      parts.push(sq(x, y, s, colors[gi], `t ${tl.cls('pop', 0.35 + idx * 0.022, 0.35)}`, 3, stroke));
    }
  });
  const lx = 320, ly = 100;
  shares.forEach((g, gi) => {
    const y = ly + gi * 44;
    const stroke = gi === 4 ? ` stroke="${c.border}"` : '';
    parts.push(`<g class="${tl.cls('rise', 0.35 + firstAt[gi] * 0.022, 0.4)}">`
      + sq(lx, y - 14, 16, colors[gi], '', 3, stroke)
      + text(lx + 28, y, g.name, { fill: c.text })
      + text(W - 30, y, `${g.pct}%`, { fill: c.muted, anchor: 'end', cls: 'b' })
      + '</g>');
  });
  parts.push(`<g class="${tl.cls('fade', 2.8, 0.4)}">${text(30, H - 18, '1 square = 1% of code in public repos', { fill: c.muted, cls: 's' })}</g>`);
  return card({
    w: W, h: H, theme: c, tl, sample: data.sample,
    title: 'Languages',
    desc: `${data.sample ? 'Sample data. ' : ''}Languages by code size: ${shares.map((g) => `${g.name} ${g.pct}%`).join(', ')}.`,
    body: parts.join('\n'),
  });
}

// ---------------------------------------------------------------------------
// 6. Streak: the year graph, then the longest run lights up day by day
// ---------------------------------------------------------------------------
async function streak(c) {
  const W = 1280, H = 300;
  const tl = new Timeline(LOOP);
  const parts = [heading(40, 50, 'git log --since="1 year ago" | streak', c, tl, 0)];
  const weeks = data.calendar.weeks;
  const p = 15, s = 12, gx = 76, gy = 104;
  const highlight = st.inWindow;
  const inRun = (d) => highlight && d.date >= highlight.start && d.date <= highlight.end && d.count > 0;
  const lit = [];
  let lastMonth = -1, lastLabelX = -100;
  weeks.forEach((week, w) => {
    const first = week[0];
    const m = Number(first.date.slice(5, 7)) - 1;
    const x = gx + w * p;
    if (m !== lastMonth) {
      if (x - lastLabelX > 34 && (w > 0 || Number(first.date.slice(8)) <= 7)) {
        parts.push(`<g class="${tl.cls('fade', 0.2 + w * 0.025, 0.3)}">${text(x, gy - 10, MONTHS[m], { fill: c.muted, cls: 's' })}</g>`);
        lastLabelX = x;
      }
      lastMonth = m;
    }
    for (const d of week) {
      const y = gy + d.weekday * p;
      parts.push(sq(x, y, s, c.squares[d.level], `t ${tl.cls('pop', 0.2 + w * 0.025 + d.weekday * 0.012, 0.35)}`, 2));
      if (inRun(d)) lit.push({ x, y, d });
    }
  });
  ['Mon', 'Wed', 'Fri'].forEach((dname, i) => {
    parts.push(`<g class="${tl.cls('fade', 0.2, 0.3)}">${text(gx - 10, gy + (1 + i * 2) * p + 10, dname, { fill: c.muted, cls: 's', anchor: 'end' })}</g>`);
  });
  // Light the run one day at a time.
  lit.sort((a, b) => a.d.date.localeCompare(b.d.date));
  const stepT = lit.length ? Math.min(0.12, 1.8 / lit.length) : 0;
  lit.forEach((l, i) => {
    parts.push(sq(l.x - 1, l.y - 1, s + 2, c.squares[4], `t ${tl.cls('pop', 1.7 + i * stepT, 0.3)}`, 2.5, ` stroke="${c.text}" stroke-width="1.5"`));
  });
  const capY = gy + 7 * p + 30;
  if (highlight) {
    const cap = `longest run in this graph: ${fdate(highlight.start)} – ${fdate(highlight.end)} (${highlight.length} day${highlight.length === 1 ? '' : 's'})`;
    parts.push(`<g class="${tl.cls('fade', 1.7, 0.4)}">${sq(gx, capY - 11, 12, c.squares[4], '', 2, ` stroke="${c.text}" stroke-width="1.5"`)}${text(gx + 22, capY, cap, { fill: c.muted, size: 14 })}</g>`);
  }
  parts.push(`<g class="${tl.cls('fade', 0.3, 0.4)}">${text(gx + weeks.length * p - 3, 50, `${fmt(data.calendar.total)} contributions in the last year`, { fill: c.muted, size: 14, anchor: 'end' })}</g>`);

  // Numbers on the right.
  const rx = 920;
  const since = (data.createdAt ?? st.since ?? '').slice(0, 10);
  const days = (r) => `${r ? r.length : 0} day${r?.length === 1 ? '' : 's'}`;
  const range = (r) => (r ? (r.start === r.end ? fdate(r.start) : `${fdate(r.start)} – ${fdate(r.end)}`) : 'no streak right now');
  const rowsR = [
    ['Total contributions', fmt(st.total), since ? `${fdate(since)} – today` : ''],
    ['Current streak', days(st.current), range(st.current)],
    ['Longest streak', days(st.longest), range(st.longest)],
  ];
  rowsR.forEach(([label, value, sub], i) => {
    const y = 96 + i * 66;
    parts.push(`<g class="${tl.cls('rise', 0.5 + i * 0.3, 0.4)}">`
      + sq(rx, y - 12, 10, c.squares[4 - i], '', 2)
      + text(rx + 20, y, label, { fill: c.muted, size: 14 })
      + text(W - 40, y + 2, value, { fill: c.text, cls: 'b', anchor: 'end', size: 22 })
      + text(rx + 20, y + 24, sub, { fill: c.muted, cls: 's' })
      + '</g>');
  });
  return card({
    w: W, h: H, theme: c, tl, sample: data.sample,
    title: 'Contribution streak',
    desc: `${data.sample ? 'Sample data. ' : ''}${fmt(data.calendar.total)} contributions in the last year. Total ${fmt(st.total)}. Current streak ${days(st.current)}. Longest streak ${days(st.longest)} (${range(st.longest)}).`,
    body: parts.join('\n'),
  });
}

// ---------------------------------------------------------------------------
// 7. Projects
// ---------------------------------------------------------------------------
async function projectsHeading(c) {
  const W = 1280, H = 84;
  const tl = new Timeline(LOOP);
  const parts = [heading(40, 50, 'ls ~/projects', c, tl, 0)];
  const n = cfg.projects.length;
  const rand = rng('projects');
  for (let i = 0; i < 40; i++) {
    const lv = 1 + Math.floor(rand() * 4);
    parts.push(sq(W - 40 - (40 - i) * 16, 37, 12, c.squares[lv], `t ${tl.cls('pop', 0.3 + i * 0.04, 0.35)}`, 2));
  }
  return card({ w: W, h: H, theme: c, tl, title: 'Projects', desc: `${n} projects: ${cfg.projects.map((p) => p.name).join(', ')}`, body: parts.join('\n') });
}

const LANG_COLORS = { JavaScript: '#f1e05a', TypeScript: '#3178c6', Python: '#3572A5', C: '#555555', 'C++': '#f34b7d', Java: '#b07219', HTML: '#e34c26', CSS: '#663399', PHP: '#4F5D95' };

async function project(c, p, i) {
  const W = 630, H = 210;
  const tl = new Timeline(LOOP);
  const parts = [];
  const t0 = 0.3 + i * 0.25;
  // A 3x3 block logo in the accent shades.
  for (let k = 0; k < 9; k++) {
    const lv = [4, 3, 4, 3, 2, 3, 4, 3, 4][k];
    parts.push(sq(30 + (k % 3) * 9, 28 + Math.floor(k / 3) * 9, 7, c.squares[lv], `t ${tl.cls('pop', t0 + k * 0.05, 0.3)}`, 1.5));
  }
  const host = p.url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  parts.push(`<g class="${tl.cls('rise', t0 + 0.3, 0.4)}">${text(70, 49, p.name, { fill: c.text, cls: 'b', size: 22 })}${text(W - 30, 48, host + ' ↗', { fill: c.muted, anchor: 'end', size: 13 })}</g>`);
  wrap(p.description, 50).slice(0, 2).forEach((line, k) => {
    parts.push(`<g class="${tl.cls('rise', t0 + 0.45 + k * 0.1, 0.4)}">${text(30, 96 + k * 28, line, { fill: c.muted, size: 19 })}</g>`);
  });
  const by = H - 34;
  let x = 30;
  if (p.language) {
    const lc = data.languages.find((l) => l.name === p.language)?.color ?? LANG_COLORS[p.language] ?? c.squares[3];
    parts.push(`<g class="${tl.cls('fade', t0 + 0.7, 0.3)}"><circle cx="${x + 8}" cy="${by - 6}" r="8" fill="${lc}"/>${text(x + 24, by, p.language, { fill: c.text, size: 17 })}</g>`);
    x += 24 + p.language.length * 10.2 + 20;
  }
  (p.tags ?? []).forEach((tag, k) => {
    const w = tag.length * 8.4 + 22;
    if (x + w > W - 30) return;
    parts.push(`<g class="t ${tl.cls('pop', t0 + 0.8 + k * 0.1, 0.35)}"><rect x="${x}" y="${by - 20}" width="${w}" height="28" rx="4" fill="${c.squares[0]}" stroke="${c.border}"/>${text(x + w / 2, by - 1, tag, { fill: c.squares[4], anchor: 'middle', size: 14 })}</g>`);
    x += w + 8;
  });
  return card({
    w: W, h: H, theme: c, tl,
    title: p.name,
    desc: `${p.name}: ${p.description}${p.language ? ` Language: ${p.language}.` : ''} Tags: ${(p.tags ?? []).join(', ')}.`,
    body: parts.join('\n'),
  });
}

// ---------------------------------------------------------------------------
// 8. Link buttons
// ---------------------------------------------------------------------------
async function linkButton(c, l, i) {
  const W = 300, H = 84;
  const tl = new Timeline(LOOP);
  const host = l.url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const t0 = 0.3 + i * 0.2;
  const parts = [
    `<rect x="16" y="16" width="52" height="52" rx="8" fill="${c.squares[0]}" stroke="${c.border}" class="t ${tl.cls('pop', t0, 0.4)}"/>`,
    `<g class="t ${tl.cls('pop', t0 + 0.15, 0.4)}">${icon(l.icon, 28, 28, 28, c.squares[4])}</g>`,
    `<g class="${tl.cls('rise', t0 + 0.3, 0.4)}">${text(84, 39, l.label, { fill: c.text, cls: 'b', size: 20 })}${text(84, 62, host.length > 25 ? host.slice(0, 24) + '…' : host, { fill: c.muted, size: host.length > 20 ? 13 : 15 })}</g>`,
  ];
  return card({ w: W, h: H, theme: c, tl, title: l.label, desc: `${l.label}: ${host}`, body: parts.join('\n') });
}

// ---------------------------------------------------------------------------
// 9. Footer
// ---------------------------------------------------------------------------
async function footer(c) {
  const W = 1280, H = 170;
  const tl = new Timeline(LOOP);
  const parts = [heading(40, 50, 'git push origin main', c, tl, 0)];
  const n = 60, p = (W - 80 - 70) / n, s = p - 4;
  for (let i = 0; i < n; i++) {
    const lv = 1 + Math.min(3, Math.floor((i / n) * 4));
    parts.push(sq(40 + i * p, 76, s, c.squares[lv], `t ${tl.cls('pop', 0.5 + i * 0.03, 0.3)}`, 2));
  }
  parts.push(`<g class="${tl.cls('fade', 0.5 + n * 0.03, 0.3)}">${text(W - 40, 91, '100%', { fill: c.text, cls: 'b', anchor: 'end' })}</g>`);
  parts.push(`<g class="${tl.cls('rise', 0.7 + n * 0.03, 0.4)}">${text(40, 136, 'Everything up-to-date', { fill: c.text })}${text(W - 40, 136, `github.com/${cfg.username}`, { fill: c.muted, anchor: 'end', size: 14 })}</g>`);
  return card({ w: W, h: H, theme: c, tl, title: 'git push origin main', desc: 'git push origin main: Everything up-to-date', body: parts.join('\n') });
}

// ---------------------------------------------------------------------------
// Write everything
// ---------------------------------------------------------------------------
const outDir = path.join(here, 'cards');
await mkdir(outDir, { recursive: true });
for (const f of await readdir(outDir)) if (f.endsWith('.svg')) await unlink(path.join(outDir, f));

const cards = [
  ['header', (c, m) => header(c, m)],
  ['about', about],
  ['stack', stack],
  ['stats', stats],
  ['languages', languages],
  ['streak', streak],
  ['projects', projectsHeading],
  ...cfg.projects.map((p, i) => [`project-${i + 1}`, (c) => project(c, p, i)]),
  ...cfg.links.map((l, i) => [`link-${i + 1}`, (c) => linkButton(c, l, i)]),
  ['footer', footer],
];
for (const [name, draw] of cards) {
  for (const m of ['light', 'dark']) {
    await writeFile(path.join(outDir, `${name}-${m}.svg`), await draw(cfg.theme[m], m));
  }
}

// README.md
const pic = (name, alt, width) => `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(alt)}"></picture>`;
const linked = (url, inner) => `<a href="${esc(url)}">${inner}</a>`;
const sampleNote = data.sample ? ' (sample data)' : '';
const readme = `<!-- Generated by profile/render.mjs from profile/config.json. Edit the config, not this file. -->
<div align="center">

${linked(`https://github.com/${cfg.username}`, pic('header', `${cfg.name}: ${cfg.roles.join(', ')}. ${cfg.location}.`, '100%'))}

${pic('about', 'About me as a git log: ' + cfg.about.map((a) => `${a.message} (${a.date})`).join(', '), '100%')}

${pic('stack', 'My stack: ' + cfg.stack.map((s) => s.name).join(', '), '100%')}

${pic('stats', `GitHub stats${sampleNote}: ${fmt(data.commits)} commits, ${fmt(data.pullRequests)} pull requests, ${fmt(data.issues)} issues, ${fmt(data.stars)} stars, ${fmt(data.repos)} repos`, '49%')} ${pic('languages', `Languages${sampleNote}: ` + languageShares().map((g) => `${g.name} ${g.pct}%`).join(', '), '49%')}

${pic('streak', `Contributions${sampleNote}: ${fmt(data.calendar.total)} in the last year, current streak ${st.current?.length ?? 0} days, longest streak ${st.longest?.length ?? 0} days`, '100%')}

${pic('projects', 'Projects', '100%')}

${cfg.projects.map((p, i) => linked(p.url, pic(`project-${i + 1}`, `${p.name}: ${p.description}`, '49%'))).join(' ')}

${cfg.links.map((l, i) => linked(l.url, pic(`link-${i + 1}`, `${l.label}: ${l.url.replace(/^https?:\/\//, '')}`, '23%'))).join(' ')}

${pic('footer', 'git push origin main: Everything up-to-date', '100%')}

</div>
`;
await writeFile(path.join(root, 'README.md'), readme);
console.log(`render: wrote ${cards.length * 2} cards${data.sample ? ' (sample data)' : ''} and README.md`);
