// Subscriber list exports (Dec 25, 2026, Nick: "Can you make the NuDirectory list able to be export via CSV or PDF", then "Add that to
// every app with a subscriber list actually"). Both files are made in the browser from the list the signed-in admin page already has:
// nothing new is fetched, stored or sent. Same code in NuDirectory, nrnszn.com, Soul Vault and Luoh.
//   csvText(header, rows)  RFC 4180 CSV: every cell quoted, CRLF lines, a UTF-8 mark so Excel reads accents, and a cell that starts
//                          with = + - @ or a tab gets a leading ' so a spreadsheet never runs it as a formula.
//   listPdf({ title, lines, cols, rows })  a small hand-written PDF 1.4 (no library): US Letter, the built-in Helvetica fonts, a title,
//                          up to 3 lines under it, a table (cols = [{ head, w }] in points, 532 across in all), long cells wrapped,
//                          a page number on every page. Accented Latin letters are kept; other characters become "?".
//   downloadFile(name, type, text)  hands the file to the browser; the blob is let go a minute later.

export function csvCell(v) {
  let t = String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ');
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
  return '"' + t.replace(/"/g, '""') + '"';
}
export function csvText(header, rows) {
  return '\ufeff' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

const HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,
  1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,
  333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
// Plain text the built-in fonts can show: curly quotes and dashes become plain ones, Latin-1 letters (é, ó, ñ...) stay, anything else is "?".
const ascii = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
  .replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...').normalize('NFC').replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
const charW = (c) => { const n = c.charCodeAt(0); if (n < 127) return HELV[n - 32] || 556; const b = c.normalize('NFD').charCodeAt(0); return b < 127 ? HELV[b - 32] || 556 : 556; };
export function textWidth(t, size, bold) {
  let w = 0; for (const c of t) w += charW(c);
  return w * size / 1000 * (bold ? 1.06 : 1);
}
// Lines no wider than max points: break at spaces and after ; / @ . - , when it can, mid-word when it must; at most `most` lines.
export function wrapText(t, size, max, most) {
  const out = []; let line = '';
  for (let p of ascii(t).match(/[^ ;/@.,\-]*[ ;/@.,\-]?/g).filter(Boolean)) {
    if (textWidth(line + p, size) <= max) { line += p; continue; }
    if (line.trim()) out.push(line.replace(/ +$/, ''));
    line = '';
    while (textWidth(p, size) > max) { let k = p.length; while (k > 1 && textWidth(p.slice(0, k), size) > max) k--; out.push(p.slice(0, k)); p = p.slice(k); }
    line = p;
  }
  if (line.replace(/ +$/, '')) out.push(line.replace(/ +$/, ''));
  if (!out.length) out.push('');
  if (most && out.length > most) {
    out.length = most; let last = out[most - 1];
    while (last && textWidth(last + '...', size) > max) last = last.slice(0, -1);
    out[most - 1] = last + '...';
  }
  return out;
}
// The file itself stays plain ASCII (so character counts are byte counts): Latin-1 letters go in as octal escapes, which Helvetica's
// WinAnsi encoding draws as the right letter.
const pdfStr = (t) => '(' + ascii(t).replace(/[\\()]/g, '\\$&').replace(/[\xa0-\xff]/g, (c) => '\\' + c.charCodeAt(0).toString(8)) + ')';

export function listPdf({ title, lines = [], cols, rows }) {
  const W = 612, H = 792, M = 40, SIZE = 9, LEAD = 12, GAP = 8;
  let x = M; const at = cols.map((c) => { const p = x; x += c.w + GAP; return p; });
  const pages = []; let ops = null, y = 0;
  const put = (px, py, t, size, bold) => ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${px.toFixed(2)} ${py.toFixed(2)} Td ${pdfStr(t)} Tj ET`);
  const rule = (py, grey) => ops.push(`${grey} G 0.5 w ${M} ${py.toFixed(2)} m ${W - M} ${py.toFixed(2)} l S`);
  const head = () => {
    ops = []; pages.push(ops); y = H - M;
    if (pages.length === 1) {
      put(M, y - 16, title, 18, true); y -= 34;
      for (const l of lines) { put(M, y, l, 9.5, false); y -= 14; }
      y -= 8;
    }
    cols.forEach((c, i) => put(at[i], y, c.head, SIZE, true));
    y -= 5; rule(y, '0'); y -= LEAD;
  };
  head();
  for (const r of rows) {
    const cells = cols.map((c, i) => wrapText(r[i], SIZE, c.w, c.most || 4));
    const n = Math.max(...cells.map((c) => c.length));
    if (y - (n - 1) * LEAD < M + 24) head();
    cells.forEach((cell, i) => cell.forEach((t, k) => put(at[i], y - k * LEAD, t, SIZE, false)));
    y -= (n - 1) * LEAD + 5; rule(y, '0.8'); y -= LEAD;
  }
  if (!rows.length) put(M, y, 'Nobody here.', SIZE, false);
  pages.forEach((p, i) => { const t = `Page ${i + 1} of ${pages.length}`; p.push(`BT /F1 8 Tf ${(W - M - textWidth(t, 8)).toFixed(2)} 24 Td ${pdfStr(t)} Tj ET`); });
  // Objects: 1 catalog, 2 page tree, 3 + 4 fonts, a page and its contents for each page, last the document info.
  const objs = [];
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  const kids = pages.map((p, i) => {
    const pid = 5 + i * 2, body = p.join('\n');
    objs[pid] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pid + 1} 0 R >>`;
    objs[pid + 1] = `<< /Length ${body.length} >>\nstream\n${body}\nendstream`;
    return `${pid} 0 R`;
  });
  objs[2] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages.length} >>`;
  const infoId = objs.length;
  objs[infoId] = `<< /Title ${pdfStr(title)} /Producer (NuRenaissance admin) >>`;
  let out = '%PDF-1.4\n'; const offs = [];
  for (let i = 1; i < objs.length; i++) { offs[i] = out.length; out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objs.length; i++) out += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
  return out + `trailer\n<< /Size ${objs.length} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

export function downloadFile(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener'; a.hidden = true;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export const today = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
export const madeOn = () => new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
