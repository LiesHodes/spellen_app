// Leest een scoreblad op de achtergrond, zodat het scherm niet stilstaat.
import { findPapers, flatten, readSheet, layout } from './ink.js';
import { solve } from './sheet.js';

let photo = null, papers = [];
export function handle({ kind, image, page, names, quarter }) {
  if (kind === 'photo') { photo = image; papers = findPapers(photo); return { pages: papers.length }; }
  const flat = flatten(photo, papers[page]);
  const found = quarter ?? layout(flat);
  const { sheet, columns } = readSheet(flat, found, names);
  // Zonder herkenbare kolommen heeft oplossen geen zin; dan vult de speler het zelf in.
  const solved = columns.length > 1 && columns.length <= 10 && columns.every((c) => c.rows.some((r) => r.alts.length)) ? solve(columns.map((c) => c.rows)) : null;
  return {
    sheet, quarter: found ?? 0,
    columns: columns.map((c, i) => ({
      head: c.head, look: c.look, names: c.names,
      rows: (solved ? solved.cols[i] : []).map(({ row, value }) => {
        const { alts, box, drop } = c.rows[row], other = alts.find(([v]) => v !== value);
        return { value, box, doubt: drop < 1 || alts[0][0] !== value || (other && other[1] < 0.9) };
      }),
    })),
  };
}
if (typeof document === 'undefined' && typeof self !== 'undefined' && self.postMessage) {
  self.onmessage = ({ data }) => {
    let answer;
    try { answer = handle(data); } catch (e) { answer = { error: String(e) }; }
    self.postMessage({ id: data.id, ...answer }, answer.sheet ? [answer.sheet.data.buffer] : []);
  };
}
