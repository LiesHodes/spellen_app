// Lijngrafiek met puntenverloop: kruisdraad, tooltip en labels aan het eind.
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (n) => Math.round(n).toLocaleString('nl-NL');
const W = 400, H = 260, L = 46, R = 88, T = 12, B = 30;

function ticks(min, max) {
  const raw = (max - min) / 4 || 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const out = [];
  for (let v = Math.floor(min / step) * step; v < max + step; v += step) out.push(v);
  return out;
}

/** series: [{ name, color (0-7), values: [stand na ronde 0, 1, ...] }] */
export function lineChart(series, label) {
  const shown = series.filter((s) => s.values.length > 1);
  if (!shown.length) return '<p class="muted">Nog geen verloop om te tonen.</p>';
  const all = shown.flatMap((s) => s.values);
  const ys = ticks(Math.min(0, ...all), Math.max(100, ...all));
  const lo = ys[0], hi = ys.at(-1);
  const rounds = Math.max(...shown.map((s) => s.values.length)) - 1;
  const x = (i) => L + (i / rounds) * (W - L - R);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const step = Math.ceil(rounds / 6);

  // Eindlabels uit elkaar duwen zodat ze niet overlappen.
  const ends = shown.map((s) => ({ s, y: y(s.values.at(-1)) })).sort((a, b) => a.y - b.y);
  ends.forEach((e, i) => { if (i) e.y = Math.max(e.y, ends[i - 1].y + 17); });
  const over = ends.at(-1).y - (H - B + 6);
  if (over > 0) for (const e of ends) e.y -= over;

  const table = `<details class="table-view"><summary>Bekijk als tabel</summary><div class="scroll"><table>
    <tr><th>Ronde</th>${shown.map((s) => `<th>${esc(s.name)}</th>`).join('')}</tr>
    ${Array.from({ length: rounds }, (_, i) => `<tr><th>${i + 1}</th>${shown.map((s) => `<td>${s.values[i + 1] === undefined ? '–' : fmt(s.values[i + 1])}</td>`).join('')}</tr>`).join('')}
  </table></div></details>`;

  return `<figure class="chart" data-chart='${esc(JSON.stringify({ shown, rounds }))}'>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
      ${ys.map((v) => `<line class="${v === 0 ? 'axis' : 'grid'}" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`).join('')}
      ${Array.from({ length: rounds + 1 }, (_, i) => i).filter((i) => i % step === 0).map((i) => `<text class="tick" x="${x(i)}" y="${H - 12}" text-anchor="middle">${i || 'start'}</text>`).join('')}
      <line class="cross" y1="${T}" y2="${H - B}" hidden/>
      ${shown.map((s) => `<polyline class="s${s.color}" points="${s.values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}"/><circle class="s${s.color}" r="4.5" cx="${x(s.values.length - 1)}" cy="${y(s.values.at(-1))}"/>`).join('')}
      ${ends.map((e) => `<circle class="s${e.s.color}" r="4" cx="${W - R + 12}" cy="${e.y}"/><text class="end" x="${W - R + 20}" y="${e.y + 4}">${esc(e.s.name.length > 10 ? `${e.s.name.slice(0, 9)}…` : e.s.name)}</text>`).join('')}
    </svg><div class="tip" hidden></div>${table}</figure>`;
}

/** Eén keer aanroepen; werkt voor alle grafieken in root. */
export function chartHover(root) {
  const hide = () => root.querySelectorAll('.chart .tip, .chart .cross').forEach((el) => el.setAttribute('hidden', ''));
  root.addEventListener('pointermove', show);
  root.addEventListener('pointerdown', show);
  root.addEventListener('pointerleave', hide);
  function show(e) {
    const svg = e.target.closest?.('.chart svg');
    if (!svg) return hide();
    const fig = svg.closest('.chart');
    const { shown, rounds } = JSON.parse(fig.dataset.chart);
    const box = svg.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    const i = Math.max(0, Math.min(rounds, Math.round(((px - L) / (W - L - R)) * rounds)));
    const cx = L + (i / rounds) * (W - L - R);
    const cross = fig.querySelector('.cross');
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.removeAttribute('hidden');
    const tip = fig.querySelector('.tip');
    tip.innerHTML = `<b>${i ? `Na ronde ${i}` : 'Start'}</b>${shown.filter((s) => s.values[i] !== undefined).sort((a, b) => b.values[i] - a.values[i])
      .map((s) => `<div><i class="dot c${s.color}"></i>${esc(s.name)}<span>${fmt(s.values[i])}</span></div>`).join('')}`;
    tip.removeAttribute('hidden');
    const left = (cx / W) * box.width;
    tip.style.left = `${Math.max(0, Math.min(box.width - tip.offsetWidth, left > box.width / 2 ? left - tip.offsetWidth - 10 : left + 10))}px`;
  }
}
