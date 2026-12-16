// Shared SVG helpers: escaping, the animation timeline, the embedded font and the card frame.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import subsetFont from 'subset-font';

const require = createRequire(import.meta.url);

export const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const r1 = (n) => Math.round(n * 10) / 10;

// ---------------------------------------------------------------------------
// Animation timeline.
// Every card has one loop of `period` seconds. An animated element gets a class
// whose keyframes say: hidden until `start`, appear over `dur`, stay until the
// card clears near the end of the loop, hidden again, repeat. Elements have no
// transform or opacity of their own, so with animations off (reduced motion,
// or a renderer without CSS animation) the finished card is what shows.
// ---------------------------------------------------------------------------
const KINDS = {
  // [hidden style, shown style, optional overshoot style]
  pop: ['opacity:0;transform:scale(0)', 'opacity:1;transform:scale(1)', 'opacity:1;transform:scale(1.25)'],
  drop: ['opacity:0;transform:translateY(-60px)', 'opacity:1;transform:translateY(0)', 'opacity:1;transform:translateY(3px)'],
  flip: ['opacity:0;transform:scaleX(0)', 'opacity:1;transform:scaleX(1)', 'opacity:1;transform:scaleX(1.12)'],
  grow: ['transform:scaleY(0)', 'transform:scaleY(1)'],
  growx: ['transform:scaleX(0)', 'transform:scaleX(1)'],
  fade: ['opacity:0', 'opacity:1'],
  rise: ['opacity:0;transform:translateY(8px)', 'opacity:1;transform:translateY(0)'],
};

const PREFIX = { pop: 'p', drop: 'd', flip: 'f', grow: 'g', growx: 'x', fade: 'o', rise: 'r' };

export class Timeline {
  constructor(period) {
    this.period = period;
    this.clearAt = period - 1.3; // everything is gone by period - 0.6
    this.rules = new Map();
    this.extra = [];
  }

  pct(t) {
    return `${+Math.max(0, Math.min(100, (t / this.period) * 100)).toFixed(2)}%`;
  }

  /** Class name for an element of `kind` that appears at `start` seconds. */
  cls(kind, start, dur = 0.45) {
    const s = Math.round(start * 20) / 20; // 50ms buckets keep the CSS small
    const d = Math.round(dur * 20) / 20;
    const name = `${PREFIX[kind]}${Math.round(s * 20)}${d === 0.45 ? '' : `_${Math.round(d * 20)}`}`;
    if (!this.rules.has(name)) {
      const [hide, show, over] = KINDS[kind];
      dur = d;
      const clear = this.clearAt + s * 0.12; // the clear ripples in the same order as the build
      const p = (t) => this.pct(t);
      const frames = [`0%,${p(s)}{${hide}}`];
      if (over) frames.push(`${p(s + dur * 0.65)}{${over}}`);
      frames.push(`${p(s + dur)},${p(clear)}{${show}}`);
      frames.push(`${p(clear + 0.35)},100%{${hide}}`);
      this.rules.set(name,
        `@keyframes ${name}{${frames.join('')}}.${name}{animation:${name} ${this.period}s cubic-bezier(.3,.7,.4,1) infinite}`);
    }
    return name;
  }

  /** Raw CSS for one-off animations (e.g. the light sweep). */
  add(css) { this.extra.push(css); }

  css() {
    return [...this.rules.values(), ...this.extra].join('\n');
  }
}

// ---------------------------------------------------------------------------
// Font: JetBrains Mono, cut down to the characters each card uses.
// ---------------------------------------------------------------------------
const fontFiles = {
  400: require.resolve('@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2'),
  700: require.resolve('@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2'),
};
const fontCache = {};

const decode = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&amp;/g, '&');

function textByWeight(body) {
  const out = { 400: new Set(), 700: new Set() };
  // Every <text> element; bold ones carry class "b".
  for (const m of body.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)) {
    const weight = /\bclass="[^"]*\bb\b/.test(m[1]) ? 700 : 400;
    const inner = decode(m[2].replace(/<[^>]+>/g, ''));
    for (const ch of inner) out[weight].add(ch);
  }
  return out;
}

async function fontFaces(body) {
  const used = textByWeight(body);
  const faces = [];
  for (const weight of [400, 700]) {
    if (!used[weight].size) continue;
    fontCache[weight] ??= await readFile(fontFiles[weight]);
    const text = [...used[weight]].sort().join('');
    const sub = await subsetFont(fontCache[weight], text, { targetFormat: 'woff2' });
    faces.push(`@font-face{font-family:JBM;font-weight:${weight};src:url(data:font/woff2;base64,${sub.toString('base64')}) format('woff2')}`);
  }
  return faces.join('\n');
}

// ---------------------------------------------------------------------------
// The card itself.
// ---------------------------------------------------------------------------
export async function card({ w, h, theme, title, desc, body, tl, sample = false, defs = '' }) {
  const c = theme;
  let label = '';
  if (sample) {
    const lw = 108;
    label = `<g><rect x="${w - lw - 16}" y="14" width="${lw}" height="22" rx="4" fill="${c.squares[0]}" stroke="${c.border}"/>`
      + `<text x="${w - lw / 2 - 16}" y="29" text-anchor="middle" class="s" fill="${c.muted}">Sample data</text></g>`;
  }
  const inner = body + label;
  const css = [
    await fontFaces(inner),
    `text{font-family:JBM,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:16px}`,
    `.b{font-weight:700}.s{font-size:12px}`,
    `.t{transform-box:fill-box;transform-origin:center}.to{transform-box:fill-box;transform-origin:50% 0}.tl{transform-box:fill-box;transform-origin:0 50%}.tb{transform-box:fill-box;transform-origin:50% 100%}`,
    tl.css(),
    `@media (prefers-reduced-motion:reduce){*{animation:none!important}.sweep{display:none}}`,
  ].join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="t d">
<title id="t">${esc(title)}</title>
<desc id="d">${esc(desc)}</desc>
<style>
${css}
</style>
${defs ? `<defs>${defs}</defs>\n` : ''}<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="12" fill="${c.bg}" stroke="${c.border}"/>
${inner}
</svg>
`;
}

/** A small "$ command" heading drawn with a square prompt. */
export function heading(x, y, text, c, tl, start = 0) {
  return `<g class="${tl.cls('fade', start, 0.3)}"><rect x="${x}" y="${y - 12}" width="12" height="12" rx="2" fill="${c.squares[3]}"/>`
    + `<text x="${x + 22}" y="${y}" class="b" fill="${c.text}">${esc(text)}</text></g>`;
}
