// The shared CSV/PDF builders for the /admin subscriber lists (src/lib/listExport.js, Dec 25, 2026). Run: node --test tests/list-export.unit.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvText, listPdf, wrapText, textWidth } from '../src/lib/listExport.js';

test('CSV: UTF-8 mark, every cell quoted, CRLF, formulas defused, accents kept', () => {
  const out = csvText(['email', 'name'], [['=x@y.com', 'A "b"'], ['ok@x.com', 'José'], ['@a', '+1'], ['-2', '\tz']]);
  assert.ok(out.startsWith('\ufeff'));
  assert.deepEqual(out.slice(1).split('\r\n'), ['"email","name"', `"'=x@y.com","A ""b"""`, '"ok@x.com","José"', `"'@a","'+1"`, `"'-2","'\tz"`, '']);
});

test('PDF: well formed (objects where the xref table says, exact stream lengths), every row in it, page numbers, plain ASCII file', () => {
  const rows = Array.from({ length: 120 }, (_, i) => [`person${i}@example.com`, i % 7 ? 'Nicólas Soul' : 'NuRenaissance Media; NuDirectory; Nicólas Soul; a long list that has to wrap onto more lines', '2026-12-01']);
  const pdf = listPdf({ title: 'Mailing list', lines: ['Everyone - 120 people', 'Private'], cols: [{ head: 'Email', w: 200 }, { head: 'Lists', w: 250 }, { head: 'Since', w: 60 }], rows });
  assert.ok(pdf.startsWith('%PDF-1.4\n') && pdf.endsWith('%%EOF\n'));
  assert.ok(!/[^\x00-\x7f]/.test(pdf));
  const xref = Number(/startxref\n(\d+)\n/.exec(pdf)[1]); assert.equal(pdf.slice(xref, xref + 5), 'xref\n');
  const size = Number(/\/Size (\d+)/.exec(pdf)[1]);
  pdf.slice(xref).split('\n').slice(3, 2 + size).forEach((l, i) => assert.ok(pdf.startsWith(`${i + 1} 0 obj\n`, Number(l.slice(0, 10))), `object ${i + 1}`));
  for (const m of pdf.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) { const at = m.index + m[0].length; assert.equal(pdf.slice(at + Number(m[1]), at + Number(m[1]) + 10), '\nendstream'); }
  const pages = Number(/\/Count (\d+)/.exec(pdf)[1]); assert.ok(pages >= 3); assert.ok(pdf.includes(`(Page ${pages} of ${pages})`));
  for (let i = 0; i < 120; i += 11) assert.ok(pdf.includes(`(person${i}@example.com)`));
  assert.ok(pdf.includes('(Nic\\363las Soul)'), 'accented letters kept as WinAnsi escapes');
});

test('PDF text is escaped; long text wraps inside its column', () => {
  assert.ok(listPdf({ title: 'T', cols: [{ head: 'A', w: 300 }], rows: [['a(b)\\c “q” – ∑']] }).includes('(a\\(b\\)\\\\c "q" - ?)'));
  for (const l of wrapText('averyveryverylongemailaddress@averylongdomain.example.com', 9, 100, 4)) assert.ok(textWidth(l, 9) <= 100.01, l);
  const capped = wrapText(Array(40).fill('DJ').join('; '), 9, 60, 2); assert.equal(capped.length, 2); assert.ok(capped[1].endsWith('...'));
});
