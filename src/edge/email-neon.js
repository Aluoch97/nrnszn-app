// The "Studio Neon" e-mail look (Dec 20, 2026, Nick picked it from five options): black, a pink-to-violet bar, mono labels, cards,
// like the Artist Bible app. Used by the welcome e-mail (mailing-welcome.js) and the NuRenaissance newsletter (mailing-news.js), so a
// new subscriber's welcome and every issue look the same. Every e-mail shows a few Artist Bible tips (src/data/bible-tips.js), each
// linking to the chapter it comes from.
// Table layout and inline styles (e-mail safe). The site's own fonts load where the mail app allows it (Apple Mail); elsewhere the
// fallbacks (Helvetica/Arial, Menlo/Consolas) are used. Every bit of text is escaped; links must be https.
const SITE = 'https://www.nrnszn.com';
const C = { bg: '#08080c', panel: '#121219', line: '#26262f', ink: '#f2f2f7', body: '#d6d6e2', mute: '#9a9aad', pink: '#ff4fa0', violet: '#8b5cf6', lime: '#c6ff4d' };
const SANS = "'NRN Inter',Helvetica,Arial,sans-serif";
const MONO = "'SFMono-Regular',Menlo,Consolas,'Courier New',monospace";
export const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const https = (u) => /^https:\/\/[^\s<>"]+$/.test(String(u || ''));
const one = (s, n) => String(s == null ? '' : s).replace(/[\r\n]+/g, ' ').trim().slice(0, n);
const T = (extra = '') => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;${extra}">`;

const label = (t, color = C.mute) => `<p style="margin:24px 0 10px;font-family:${MONO};font-size:12px;letter-spacing:1px;color:${color};">// ${esc(String(t).toUpperCase())}</p>`;
// https addresses typed in the text become links (after escaping, so nothing else can turn into HTML); a trailing . , ) stays outside.
export const linkify = (escaped, color = C.violet) => escaped.replace(/https:\/\/[^\s<>"]+/g, (u) => {
  const m = /^(.*?)([.,;:!?)]*)$/.exec(u);
  return `<a href="${m[1]}" style="color:${color};text-decoration:underline;word-break:break-all;">${m[1].replace(/^https:\/\/(www\.)?/, '')}</a>${m[2]}`;
});
const para = (t) => `<p style="margin:0 0 14px;font-family:${SANS};font-size:16px;line-height:1.6;color:${C.body};">${linkify(esc(t)).replace(/\n/g, '<br>')}</p>`;
// A list line with a YouTube video link becomes a card with the video's thumbnail (Dec 20, 2026, Nick: "show the YouTube Thumbnail").
// hqdefault always exists for a public video (4:3 with black bars on wide videos, so the card is black too); the picture and the title
// both open the video.
export const YT_LINK = /https:\/\/(?:www\.|m\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{11})[^\s<>"]*/;
export const thumbUrl = (id) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
export function videoCard(t) {
  const m = YT_LINK.exec(t); if (!m) return '';
  const id = m[1], watch = `https://www.youtube.com/watch?v=${id}`;
  const label = t.replace(m[0], '').replace(/\s+/g, ' ').replace(/[\s:,-]+$/, '').trim() || 'Watch the video';
  return `${T('margin:4px 0 12px;')}<tr><td bgcolor="#000000" style="background:#000000;border:1px solid ${C.line};border-radius:12px;overflow:hidden;">`
    + `<a href="${esc(watch)}" style="display:block;text-decoration:none;"><img src="${thumbUrl(id)}" width="546" alt="${esc(label)}" style="display:block;width:100%;height:auto;border:0;border-radius:12px 12px 0 0;"></a>`
    + `<a href="${esc(watch)}" style="display:block;padding:12px 14px;text-decoration:none;background:${C.panel};border-radius:0 0 12px 12px;"><span style="font-family:${SANS};font-size:16px;font-weight:bold;line-height:1.4;color:${C.ink};">&#9654;&nbsp; ${esc(label)}</span><br><span style="font-family:${MONO};font-size:12px;color:${C.violet};">Watch on YouTube &#8599;</span></a>`
    + `</td></tr></table>`;
}
const item = (t) => videoCard(t) || `<p style="margin:0 0 8px;font-family:${SANS};font-size:15px;line-height:1.55;color:${C.body};"><span style="font-family:${MONO};color:${C.pink};">&gt;</span> ${linkify(esc(t))}</p>`;

/** Splits plain text into blocks: a block whose first line ends with ":" and whose other lines start with "- " is a section (label + items). */
export function blocksFrom(text) {
  return String(text || '').split(/\n{2,}/).map((b) => b.trim()).filter(Boolean).map((b) => {
    const lines = b.split('\n');
    if (lines.length > 1 && /:\s*$/.test(lines[0]) && lines.slice(1).every((l) => /^\s*[-•]\s+/.test(l))) {
      return { title: lines[0].replace(/:\s*$/, ''), items: lines.slice(1).map((l) => l.replace(/^\s*[-•]\s+/, '')) };
    }
    return { text: b };
  });
}

/**
 * One e-mail in the Studio Neon look. Returns { subject, html, text }.
 * { subject, preheader, kicker, heading, blocks: [{text} | {title, items[]}], services: [[name, price]], button: {label, url},
 *   links: [{label, url}], tips: [{tip, page, from}], foot, manage }
 */
export function neonEmail({ subject, preheader = '', kicker = '', heading, blocks = [], services = [], button = null, links = [], tips = [], foot = '', manage = '' }) {
  const okLinks = links.filter((l) => l && l.label && https(l.url));
  const okTips = tips.filter((t) => t && t.tip && https(t.page));
  const body = blocks.map((b) => (b.items ? label(b.title) + b.items.map(item).join('') : para(b.text))).join('');
  const svc = services.length ? label('Services') + `${T('border-collapse:separate;border-spacing:6px 0;')}<tr>${services.map(([n, v]) => `<td valign="top" width="${Math.floor(100 / services.length)}%" style="background:${C.panel};border:1px solid ${C.line};border-radius:12px;padding:12px;"><span style="font-family:${SANS};font-size:15px;font-weight:bold;color:${C.ink};">${esc(n)}</span><br><span style="font-family:${MONO};font-size:12px;color:${C.lime};">${esc(v)}</span></td>`).join('')}</tr></table>` : '';
  const btn = button && https(button.url) ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 6px;"><tr><td bgcolor="${C.pink}" style="background:${C.pink};border-radius:10px;"><a href="${esc(button.url)}" style="display:inline-block;padding:15px 30px;font-family:${SANS};font-size:16px;font-weight:bold;color:#0b0b0f;text-decoration:none;border-radius:10px;">${esc(button.label)}</a></td></tr></table>` : '';
  const linkRow = okLinks.length ? `<p style="margin:12px 0 0;">${okLinks.map((l) => `<a href="${esc(l.url)}" style="display:inline-block;margin:0 6px 8px 0;border:1px solid ${C.line};border-radius:8px;padding:7px 12px;font-family:${MONO};font-size:13px;color:${C.ink};text-decoration:none;">${esc(l.label)} &rarr;</a>`).join('')}</p>` : '';
  const tipCards = okTips.length ? label('Artist Bible · tips', C.lime) + okTips.map((t) => `${T('margin:0 0 10px;')}<tr><td style="background:${C.panel};border:1px solid ${C.line};border-radius:12px;padding:14px 16px;"><a href="${esc(t.page)}" style="text-decoration:none;"><span style="font-family:${SANS};font-size:16px;line-height:1.5;color:${C.ink};">${esc(t.tip)}</span><br><span style="font-family:${MONO};font-size:12px;color:${C.violet};">Read ${esc(t.from)} &#8599;</span></a></td></tr></table>`).join('') : '';
  const manageA = manage && https(manage) ? ` <a href="${esc(manage)}" style="color:${C.mute};">Change your e-mails or unsubscribe</a>` : '';
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark only"><meta name="supported-color-schemes" content="dark"><title>${esc(subject)}</title>
<style>@font-face{font-family:'NRN Inter';src:url('${SITE}/fonts/inter-latin-wght-normal.woff2') format('woff2');font-weight:100 900;}</style></head>
<body style="margin:0;padding:0;background:${C.bg};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.bg};">${esc(preheader)}</div>
${T(`background:${C.bg};`)}<tr><td align="center" bgcolor="${C.bg}" style="padding:20px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;width:100%;background:${C.bg};">
<tr><td bgcolor="${C.pink}" style="height:6px;line-height:6px;font-size:0;background:${C.pink};background-image:linear-gradient(90deg,${C.pink},${C.violet});border-radius:6px;">&nbsp;</td></tr>
<tr><td style="padding:20px 6px 4px;"><img src="${SITE}/email/mascot.png" width="34" height="34" alt="" style="width:34px;height:34px;display:inline-block;vertical-align:middle;border:0;"> <span style="font-family:${MONO};font-size:14px;color:${C.ink};vertical-align:middle;letter-spacing:1px;">NURENAISSANCE_MEDIA</span>${kicker ? `<br><span style="font-family:${MONO};font-size:12px;color:${C.mute};">// ${esc(kicker.toUpperCase())}</span>` : ''}</td></tr>
<tr><td style="padding:10px 6px 8px;">
<h1 style="margin:0 0 16px;font-family:${SANS};font-size:32px;line-height:1.15;font-weight:800;letter-spacing:-1px;color:${C.ink};">${esc(heading)}</h1>
${body}${svc}${btn}${linkRow}${tipCards}
</td></tr>
<tr><td style="padding:16px 6px 8px;border-top:1px solid ${C.line};font-family:${SANS};font-size:12px;line-height:1.6;color:${C.mute};">${esc(foot)}${manageA}
<p style="margin:14px 0 0;font-family:${SANS};font-size:12px;line-height:1.7;color:#6b6b7d;">NuRenaissance Media · Reply to this e-mail to reach us<br><a href="${SITE}" style="color:#6b6b7d;">nrnszn.com</a> · <a href="${SITE}/terms" style="color:#6b6b7d;">Terms</a> · <a href="${SITE}/privacy-policy" style="color:#6b6b7d;">Privacy policy</a></p></td></tr>
</table></td></tr></table></body></html>`;
  const text = [heading, '',
    ...blocks.flatMap((b) => (b.items ? [`${b.title}:`, ...b.items.map((i) => `- ${i}`), ''] : [b.text, ''])),
    ...(services.length ? [...services.map(([n, v]) => `${n}: ${v}`), ''] : []),
    ...(button && https(button.url) ? [`${button.label}: ${button.url}`, ''] : []),
    ...okLinks.map((l) => `${l.label}: ${l.url}`), ...(okLinks.length ? [''] : []),
    ...(okTips.length ? ['From The Artist Bible:', ...okTips.flatMap((t) => [`- ${t.tip}`, `  Read ${t.from}: ${t.page}`]), ''] : []),
    ...(foot ? [foot] : []), ...(manageA ? [`Change your e-mails or unsubscribe: ${manage}`] : []), '', 'NuRenaissance Media', 'nrnszn.com'].join('\n');
  return { subject: one(subject, 150), html, text };
}
