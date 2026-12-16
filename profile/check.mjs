// Checks every card in profile/cards: well-formed XML, follows GitHub's image rules,
// and can be drawn by a real SVG renderer (librsvg through sharp).
// Usage: node profile/check.mjs [png-output-dir]
import { readFile, readdir, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, 'cards');
const pngDir = process.argv[2];
if (pngDir) await mkdir(pngDir, { recursive: true });

/** Minimal XML well-formedness check: balanced tags, quoted attributes, known entities. */
function wellFormed(xml) {
  const stack = [];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(\/?)([A-Za-z][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|<|&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g;
  let m;
  while ((m = re.exec(xml))) {
    if (m[0].startsWith('<!--') || m[0].startsWith('<?')) continue;
    if (m[0] === '<') return `stray "<" at ${m.index}`;
    if (m[0] === '&') return `bad entity at ${m.index}: ${xml.slice(m.index, m.index + 12)}`;
    const [, close, name, attrs, self] = m;
    const seen = new Set();
    for (const a of attrs.matchAll(/([\w:.-]+)\s*=/g)) {
      if (seen.has(a[1])) return `duplicate attribute ${a[1]} on <${name}>`;
      seen.add(a[1]);
    }
    if (close) {
      if (stack.pop() !== name) return `unexpected </${name}> at ${m.index}`;
    } else if (!self) stack.push(name);
  }
  return stack.length ? `unclosed <${stack.at(-1)}>` : null;
}

function rules(svg) {
  const problems = [];
  if (!/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(svg)) problems.push('root is not an <svg> with the SVG namespace');
  if (!/\bviewBox="/.test(svg.slice(0, 300))) problems.push('no viewBox');
  if (/<script\b/i.test(svg)) problems.push('contains <script>');
  if (/<foreignObject\b/i.test(svg)) problems.push('contains <foreignObject>');
  if (/\son[a-z]+\s*=/i.test(svg)) problems.push('contains an event handler attribute');
  if (/:hover\b/.test(svg)) problems.push('uses :hover');
  if (/<(?:a|image|use)\b[^>]*href="(?!#|data:)/i.test(svg)) problems.push('references an outside file');
  if (/url\((?!#|data:)/.test(svg)) problems.push('CSS url() to an outside file');
  if (/@import/.test(svg)) problems.push('CSS @import');
  if (!/@font-face\{font-family:JBM/.test(svg)) problems.push('no embedded font');
  if (!/prefers-reduced-motion/.test(svg)) problems.push('no reduced-motion rule');
  if (!/<title\b/.test(svg)) problems.push('no <title>');
  return problems;
}

const files = (await readdir(dir)).filter((f) => f.endsWith('.svg')).sort();
let failed = 0;
for (const f of files) {
  const svg = await readFile(path.join(dir, f), 'utf8');
  const problems = [];
  const wf = wellFormed(svg);
  if (wf) problems.push('not well-formed: ' + wf);
  problems.push(...rules(svg));
  try {
    const img = sharp(Buffer.from(svg), { density: 72 });
    const meta = await img.metadata();
    if (!meta.width || !meta.height) problems.push('renderer found no size');
    if (pngDir) await img.png().toFile(path.join(pngDir, f.replace(/\.svg$/, '.png')));
  } catch (e) {
    problems.push('renderer error: ' + e.message);
  }
  const kb = (Buffer.byteLength(svg) / 1024).toFixed(0);
  if (problems.length) {
    failed++;
    console.log(`FAIL ${f} (${kb} KB)\n  - ${problems.join('\n  - ')}`);
  } else console.log(`ok   ${f} (${kb} KB)`);
}
console.log(`\n${files.length - failed}/${files.length} cards passed`);
process.exit(failed ? 1 : 0);
