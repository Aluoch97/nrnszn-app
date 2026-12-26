// The welcome e-mail (mailing-welcome.js) and the NuRenaissance newsletter (mailing-news.js). Until Dec 26, 2026 they used the black
// "Studio Neon" look (Nick's pick on Dec 20); since Dec 26 (Nick: "I like the layout of the holiday emails. Can we add that to our
// general emails as well? Along with the support button?") they are drawn in the NuRenaissance look (email-look.js): purple header,
// gold label, all-caps headline, ring-bullet sections, gold pill buttons, "The NuRenaissance Team", and the Support us button.
// The name `neonEmail` is kept so callers did not change. Every e-mail still shows a few Artist Bible tips (src/data/bible-tips.js),
// each linking to the chapter it comes from. Every bit of text is escaped; links must be https.
import { nrnEmail, esc as escLook, https, linkify as linkLook, para, title, pill, outlineLinks, tile, C, SANS } from './email-look.js';

export const esc = escLook;
export const linkify = (escaped, color = C.purple) => linkLook(escaped, color);

// A list line with a YouTube video link becomes a card with the video's thumbnail (Dec 20, 2026, Nick: "show the YouTube Thumbnail").
// hqdefault always exists for a public video; the picture and the title both open the video.
export const YT_LINK = /https:\/\/(?:www\.|m\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{11})[^\s<>"]*/;
export const thumbUrl = (id) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
export function videoCard(t) {
  const m = YT_LINK.exec(t); if (!m) return '';
  const id = m[1], watch = `https://www.youtube.com/watch?v=${id}`;
  const label = t.replace(m[0], '').replace(/\s+/g, ' ').replace(/[\s:,-]+$/, '').trim() || 'Watch the video';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:4px 0 14px;"><tr><td bgcolor="${C.tile}" style="background:${C.tile};border-radius:14px;overflow:hidden;">`
    + `<a href="${esc(watch)}" style="display:block;text-decoration:none;"><img src="${thumbUrl(id)}" width="520" alt="${esc(label)}" style="display:block;width:100%;height:auto;border:0;border-radius:14px 14px 0 0;"></a>`
    + `<a href="${esc(watch)}" style="display:block;padding:12px 16px;text-decoration:none;"><span style="font-family:${SANS};font-size:15px;font-weight:700;line-height:1.4;color:${C.ink};">&#9654;&nbsp; ${esc(label)}</span><br><span style="font-family:${SANS};font-size:13px;color:${C.purple};">Watch on YouTube</span></a>`
    + `</td></tr></table>`;
}
const item = (t) => videoCard(t) || `<p style="margin:0 0 8px;padding-left:16px;text-indent:-16px;font-family:${SANS};font-size:15px;line-height:1.6;color:${C.body};text-align:left;"><span aria-hidden="true" style="color:${C.ring};font-weight:700;">&#8226;</span>&nbsp; ${linkify(esc(t))}</p>`;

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
 * One e-mail in the NuRenaissance look. Returns { subject, html, text }.
 * { subject, preheader, kicker, heading, blocks: [{text} | {title, items[]}], services: [[name, price]], button: {label, url},
 *   links: [{label, url}], tips: [{tip, page, from}], foot, manage }
 * These go to people on the mailing list, so the footer carries the mailing address and the manage link, and Support us shows.
 */
export function neonEmail({ subject, preheader = '', kicker = '', heading, blocks = [], services = [], button = null, links = [], tips = [], foot = '', manage = '' }) {
  const okLinks = links.filter((l) => l && l.label && https(l.url));
  const okTips = tips.filter((t) => t && t.tip && https(t.page));
  const body = blocks.map((b) => (b.items ? title(b.title) + b.items.map(item).join('') : para(b.text))).join('')
    + (services.length ? title('Services') + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:0 0 6px;"><tr><td bgcolor="${C.tile}" style="background:${C.tile};border-radius:14px;padding:4px 16px;">${services.map(([n, v], i) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;"><tr><td style="padding:12px 10px 12px 0;${i ? `border-top:1px solid ${C.line};` : ''}font-family:${SANS};font-size:15px;line-height:1.4;font-weight:700;color:${C.ink};text-align:left;">${esc(n)}</td><td align="right" style="padding:12px 0;${i ? `border-top:1px solid ${C.line};` : ''}font-family:${SANS};font-size:14px;line-height:1.4;color:${C.purple};text-align:right;">${esc(v)}</td></tr></table>`).join('')}</td></tr></table>` : '')
    + (button && https(button.url) ? pill(button.label, button.url, { margin: '18px auto 6px' }) : '')
    + outlineLinks(okLinks)
    + (okTips.length ? title('From The Artist Bible') + okTips.map((t) => tile(t.tip, `Read ${t.from}`, t.page)).join('') : '');
  const bodyText = [
    ...blocks.flatMap((b) => (b.items ? [`${b.title}:`, ...b.items.map((i) => `- ${i}`), ''] : [b.text, ''])),
    ...(services.length ? [...services.map(([n, v]) => `${n}: ${v}`), ''] : []),
    ...(button && https(button.url) ? [`${button.label}: ${button.url}`, ''] : []),
    ...okLinks.map((l) => `${l.label}: ${l.url}`), ...(okLinks.length ? [''] : []),
    ...(okTips.length ? ['From The Artist Bible:', ...okTips.flatMap((t) => [`- ${t.tip}`, `  Read ${t.from}: ${t.page}`])] : []),
  ].join('\n');
  const { html, text } = nrnEmail({
    subject, preheader, kicker, heading, body, bodyText, support: true, why: foot, address: true,
    manage: manage && https(manage) ? { url: manage, label: 'Change your e-mails or unsubscribe' } : null,
  });
  return { subject: String(subject == null ? '' : subject).replace(/[\r\n]+/g, ' ').trim().slice(0, 150), html, text };
}
