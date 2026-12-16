// Turns the profile photo into a grid of shade levels (0 = empty background).
import sharp from 'sharp';

const SHADES = 7;

function hsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) {
    if (mx === r) h = ((g - b) / d) * 60;
    else if (mx === g) h = (2 + (b - r) / d) * 60;
    else h = (4 + (r - g) / d) * 60;
  }
  if (h < 0) h += 360;
  return { h, s: mx ? d / mx : 0 };
}

// Rough "is this the person?" test: warm skin tones or dark hair/clothes,
// but not green foliage or pink flowers.
function isSubject(r, g, b) {
  const l = r * 0.299 + g * 0.587 + b * 0.114;
  const { h, s } = hsv(r, g, b);
  const flower = r > 150 && b > 90 && r - g > 60;
  const skin = (h <= 45 || h >= 340) && s > 0.18 && r > g && l > 40 && l < 200 && !flower;
  const dark = l < 70 && !(g > r + 6);
  return skin || dark;
}

const neighbours = (n, i, j, f) => {
  for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const a = i + di, b = j + dj;
    if (a >= 0 && b >= 0 && a < n && b < n) f(a, b);
  }
};

function morph(mask, n, keep) {
  // keep(count of set 4-neighbours + self) -> boolean
  const out = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let c = mask[j * n + i], t = 1;
    neighbours(n, i, j, (a, b) => { c += mask[b * n + a]; t++; });
    out[j * n + i] = keep(c, t, mask[j * n + i]) ? 1 : 0;
  }
  return out;
}

function largestComponent(mask, n) {
  const seen = new Int32Array(n * n).fill(-1);
  let best = -1, bestSize = 0, id = 0;
  for (let k = 0; k < n * n; k++) {
    if (!mask[k] || seen[k] >= 0) continue;
    const stack = [k]; seen[k] = id; let size = 0;
    while (stack.length) {
      const p = stack.pop(); size++;
      neighbours(n, p % n, Math.floor(p / n), (a, b) => {
        const q = b * n + a;
        if (mask[q] && seen[q] < 0) { seen[q] = id; stack.push(q); }
      });
    }
    if (size > bestSize) { bestSize = size; best = id; }
    id++;
  }
  return Uint8Array.from(seen, (v) => (v === best ? 1 : 0));
}

function fillHoles(mask, n) {
  // Background = everything reachable from the top/left/right edges without crossing the subject.
  const bg = new Uint8Array(n * n);
  const stack = [];
  for (let i = 0; i < n; i++) { stack.push(i); }
  for (let j = 0; j < n; j++) { stack.push(j * n); stack.push(j * n + n - 1); }
  for (const p of stack) bg[p] = mask[p] ? 0 : 1;
  const st = stack.filter((p) => bg[p]);
  while (st.length) {
    const p = st.pop();
    neighbours(n, p % n, Math.floor(p / n), (a, b) => {
      const q = b * n + a;
      if (!mask[q] && !bg[q]) { bg[q] = 1; st.push(q); }
    });
  }
  return Uint8Array.from(bg, (v) => (v ? 0 : 1));
}

/**
 * Returns { size, levels } where levels[j*size+i] is 0 for background and
 * 1..7 for the subject, 7 = darkest part of the photo.
 */
export async function photoGrid(file, crop, face, size = 40) {
  const sub = 2; // sample at 2x for a cleaner mask, then reduce
  const n = size * sub;
  const img = sharp(file).extract({ left: crop.x, top: crop.y, width: crop.size, height: crop.size });
  const { data } = await img.clone().resize(n, n, { kernel: 'cubic' }).removeAlpha().raw()
    .toBuffer({ resolveWithObject: true });

  // Where the person can be: the head ellipse, then neck and shoulders widening below the chin.
  const scale = crop.size / n;
  const allowed = (i, j) => {
    const x = crop.x + (i + 0.5) * scale, y = crop.y + (j + 0.5) * scale;
    const dx = (x - face.cx) / (face.rx * 1.25), dy = (y - face.cy) / (face.ry * 1.18);
    if (dx * dx + dy * dy <= 1) return 2; // inside the head
    const top = face.cy + face.ry * 0.55;
    if (y > top && Math.abs(x - face.cx) < face.rx * 0.55 + (y - top) * 1.7) return 1;
    return 0;
  };
  const core = (i, j) => {
    const x = crop.x + (i + 0.5) * scale, y = crop.y + (j + 0.5) * scale;
    const dx = (x - face.cx) / face.rx, dy = (y - face.cy) / face.ry;
    return dx * dx + dy * dy <= 1;
  };
  let mask = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    mask[k] = core(i, j) || (allowed(i, j) && isSubject(data[k * 3], data[k * 3 + 1], data[k * 3 + 2])) ? 1 : 0;
  }
  mask = morph(mask, n, (c, t) => c === t);          // erode: cut thin bridges to the background
  mask = largestComponent(mask, n);
  mask = morph(mask, n, (c) => c > 0);               // dilate back
  mask = morph(mask, n, (c) => c > 0);               // close small gaps
  mask = fillHoles(mask, n);
  mask = morph(mask, n, (c, t) => c === t);

  // Reduce to the final grid: a cell is subject when most of its samples are.
  const { data: small } = await img.clone().resize(size, size, { kernel: 'lanczos3' }).sharpen({ sigma: 0.8 }).greyscale().raw()
    .toBuffer({ resolveWithObject: true });
  const cellMask = new Uint8Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    let c = 0;
    for (let b = 0; b < sub; b++) for (let a = 0; a < sub; a++) c += mask[(j * sub + b) * n + i * sub + a];
    cellMask[j * size + i] = c * 2 >= sub * sub ? 1 : 0;
  }

  // Equalise brightness into 7 shades, measured on the face itself (hair and clothes
  // are mostly dark and would otherwise use up the shades), so the features show.
  const lums = [];
  const cellScale = crop.size / size;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = crop.x + (i + 0.5) * cellScale, y = crop.y + (j + 0.5) * cellScale;
    const dx = (x - face.cx) / face.rx, dy = (y - face.cy) / face.ry;
    if (cellMask[j * size + i] && dx * dx + dy * dy <= 1.2) lums.push(small[j * size + i]);
  }
  lums.sort((a, b) => a - b);
  const q = (t) => lums[Math.min(lums.length - 1, Math.floor(t * lums.length))] ?? 0;
  const cuts = Array.from({ length: SHADES - 1 }, (_, i) => q((i + 1) / SHADES));
  const levels = new Uint8Array(size * size);
  for (let k = 0; k < size * size; k++) {
    if (!cellMask[k]) continue;
    let s = 0;
    while (s < cuts.length && small[k] > cuts[s]) s++;
    levels[k] = SHADES - s; // darkest -> 7
  }
  return { size, levels, shades: SHADES };
}
