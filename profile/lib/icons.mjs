// Logos from simple-icons, or a simple line icon when simple-icons has none.
import * as simpleIcons from 'simple-icons';

// Line icons on a 24x24 box, drawn with stroke only.
const LINE = {
  cup: 'M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z M16 11h2a2 2 0 0 1 0 4h-2 M8 3c-1 1.5 1 2.5 0 4 M12 3c-1 1.5 1 2.5 0 4 M4 21h14',
  globe: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M3 12h18 M12 3c3 3 3 15 0 18 M12 3c-3 3-3 15 0 18',
  user: 'M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8z M4 21c0-4 4-6 8-6s8 2 8 6',
  server: 'M4 4h16v6H4z M4 14h16v6H4z M7 7h2 M7 17h2',
  bag: 'M5 8h14l-1 13H6z M9 8V6a3 3 0 0 1 6 0v2',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M6 11a6 6 0 0 0 12 0 M12 17v4 M9 21h6',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1 M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
};

function simpleIcon(slug) {
  const key = 'si' + slug.charAt(0).toUpperCase() + slug.slice(1);
  return simpleIcons[key];
}

/** SVG markup for an icon of `size` px at (x, y), coloured `color`. */
export function icon(spec, x, y, size, color) {
  if (spec.startsWith('line:') || !simpleIcon(spec)) {
    const d = LINE[spec.replace(/^line:/, '')] ?? LINE.link;
    const k = size / 24;
    return `<g transform="translate(${x} ${y}) scale(${k})"><path d="${d}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter"/></g>`;
  }
  const si = simpleIcon(spec);
  return `<g transform="translate(${x} ${y}) scale(${size / 24})"><path d="${si.path}" fill="${color}"/></g>`;
}
