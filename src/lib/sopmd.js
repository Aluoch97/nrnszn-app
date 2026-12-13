// A tiny Markdown reader for the team SOPs (/team). It returns plain data (blocks and inline pieces); the page turns it into
// elements with textContent, so nothing in an SOP can ever run as HTML. Supported on purpose, nothing more:
//   ## Heading / ### Smaller heading        paragraphs (lines joined)            --- (a dividing line)
//   - list item      1. numbered item      - [ ] a step to tick off            > Note: a highlighted note
//   **bold**   `code or exact words`   [link text](https://… or /path)
//   ``` lines kept exactly as written ```  (a box with a Copy button, for text to paste somewhere, like a message to Claude)
// Links: https:// or a path on this site only; anything else stays plain text.

const SAFE_HREF = /^(https:\/\/[^\s]+|\/(?![/\\])[^\s]*|#[\w-]+)$/;

/** Inline pieces of one line: [{t:'text'|'b'|'code'|'a', v, href?}] */
export function inline(s) {
  const out = [];
  const re = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ t: 'text', v: s.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ t: 'b', v: m[1] });
    else if (m[2] !== undefined) out.push({ t: 'code', v: m[2] });
    else if (SAFE_HREF.test(m[4])) out.push({ t: 'a', v: m[3], href: m[4] });
    else out.push({ t: 'text', v: m[3] });
    last = re.lastIndex;
  }
  if (last < s.length) out.push({ t: 'text', v: s.slice(last) });
  return out;
}

/** Blocks of a whole SOP: h2 / h3 / p / ul / ol / check / note / hr / pre (`text`, kept exactly). List-like blocks hold `items` (each an inline array). */
export function parseSop(md) {
  const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let para = null, list = null, pre = null;
  const endPara = () => { if (para) { blocks.push({ type: 'p', inl: inline(para.join(' ')) }); para = null; } };
  const endList = () => { if (list) { blocks.push(list); list = null; } };
  for (const raw of lines) {
    if (pre) { if (/^\s*```\s*$/.test(raw)) { blocks.push({ type: 'pre', text: pre.join('\n') }); pre = null; } else pre.push(raw.trimEnd()); continue; }
    if (/^\s*```/.test(raw)) { endPara(); endList(); pre = []; continue; }
    const line = raw.trimEnd();
    const t = line.trim();
    let m;
    if (!t) { endPara(); endList(); continue; }
    if ((m = /^(#{2,3})\s+(.*)$/.exec(t))) { endPara(); endList(); blocks.push({ type: m[1].length === 2 ? 'h2' : 'h3', inl: inline(m[2]) }); continue; }
    if (/^-{3,}$/.test(t)) { endPara(); endList(); blocks.push({ type: 'hr' }); continue; }
    if ((m = /^>\s?(.*)$/.exec(t))) { endPara(); endList(); const last = blocks[blocks.length - 1]; if (last && last.type === 'note' && last.open) last.text.push(m[1]); else blocks.push({ type: 'note', text: [m[1]], open: true }); continue; }
    const kind = (m = /^[-*]\s+\[( |x)\]\s+(.*)$/i.exec(t)) ? 'check' : (m = /^[-*]\s+(.*)$/.exec(t)) ? 'ul' : (m = /^\d+[.)]\s+(.*)$/.exec(t)) ? 'ol' : '';
    if (kind) {
      endPara();
      if (!list || list.type !== kind) { endList(); list = { type: kind, items: [] }; }
      list.items.push(inline(kind === 'check' ? m[2] : m[1]));
      continue;
    }
    if (list && /^\s{2,}/.test(raw)) { const it = list.items[list.items.length - 1]; it.push({ t: 'text', v: ' ' }, ...inline(t)); continue; }   // an indented line continues the item above
    endList();
    (para = para || []).push(t);
  }
  endPara(); endList();
  if (pre) blocks.push({ type: 'pre', text: pre.join('\n') });
  for (const b of blocks) if (b.type === 'note') { b.inl = inline(b.text.join(' ')); delete b.text; delete b.open; }
  return blocks;
}

/** The front block of an SOP file (title, summary, updated, order) and its body. */
export function splitFront(src) {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(String(src).replace(/\r\n?/g, '\n'));
  if (!m) throw new Error('An SOP must start with a --- front block (title, summary, updated, order).');
  const meta = {};
  for (const l of m[1].split('\n')) { const k = /^(\w+):\s*(.*)$/.exec(l.trim()); if (k) meta[k[1]] = k[2]; }
  return { meta, body: m[2] };
}
