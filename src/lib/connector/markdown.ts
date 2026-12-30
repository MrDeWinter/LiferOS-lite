/**
 * Pages are HTML (the Workspace's Tiptap editor); AI apps read and write them as Markdown. What a page usually holds
 * goes both ways: headings, paragraphs, lists (nested, numbered, to-do), quotes, callouts (`> [!💡]`), code, tables,
 * rules, links, bold, italic, strikethrough and pictures. A picture kept in the page itself shows as
 * `![…](picture:1)`, so its data never travels; written back, it stays the same picture. Anything else becomes plain
 * text, so what an agent writes can't carry a script or an event handler onto a page.
 */

import { withoutNulChars } from '../jsonText';
import { moduleFromAttributes, moduleHref, moduleHtml, parseModuleHref } from '../worlds/modules';

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The pictures kept in a page's HTML, by the names Markdown gives them (picture:1, picture:2…). */
export function picturesIn(html: string): Map<string, string> {
  const pictures = new Map<string, string>();
  if (!html) return pictures;
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  doc.body.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') ?? '';
    if (src.startsWith('data:')) pictures.set(`picture:${pictures.size + 1}`, src);
  });
  return pictures;
}

const webAddress = (href: string) => /^(https?:\/\/|mailto:)[^\s"<>]+$/i.test(href);

function picture(alt: string, src: string, pictures: Map<string, string>): string {
  const real = pictures.get(src) ?? (/^https?:\/\//i.test(src) && webAddress(src) ? src : null);
  return real ? `<img src="${real.replace(/"/g, '&quot;')}" alt="${alt}">` : '';
}

/** Bold, italic, code, links and pictures inside one line of Markdown. */
function inline(text: string, pictures: Map<string, string>): string {
  const kept: string[] = [];
  const keep = (html: string) => {
    kept.push(html);
    return `\u0000${kept.length - 1}\u0000`;
  };
  let out = escapeHtml(text).replace(/`([^`]+)`/g, (_m, code: string) => keep(`<code>${code}</code>`));
  out = out
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_m, alt: string, src: string) => keep(picture(alt, src.replace(/&amp;/g, '&'), pictures)))
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label: string, href: string) => {
      const real = href.replace(/&amp;/g, '&');
      // A world's card.
      const card = /^worldcard:([A-Za-z0-9_.:-]{1,80}\/[A-Za-z0-9_.:-]{1,80})$/.exec(real);
      if (card) return `<span data-world-ref="${escapeHtml(card[1]!)}">${label}</span>`;
      return webAddress(real) ? `<a href="${escapeHtml(real)}" target="_blank" rel="noopener noreferrer nofollow">${label}</a>` : m;
    })
    .replace(/&lt;((?:https?:\/\/|mailto:)[^\s&]+)&gt;/g, (_m, href: string) => `<a href="${href}" target="_blank" rel="noopener noreferrer nofollow">${href}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/(^|[^_\w])_([^_\s][^_]*)_(?!\w)/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<s>$1</s>');
  // eslint-disable-next-line no-control-regex
  return out.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => kept[Number(i)] ?? '');
}

type ListLine = { indent: number; kind: 'ul' | 'ol' | 'task'; checked: boolean; text: string };
const LIST_LINE = /^(\s*)([-*+]|\d+[.)])\s+(\[( |x|X)\]\s+)?(.*)$/;

function listLine(line: string): ListLine | null {
  const m = LIST_LINE.exec(line);
  if (!m) return null;
  const ordered = /\d/.test(m[2]!);
  const task = !ordered && m[3] !== undefined;
  return { indent: m[1]!.replace(/\t/g, '    ').length, kind: task ? 'task' : ordered ? 'ol' : 'ul', checked: task && m[4] !== ' ', text: m[5]! };
}

/** One list (and the lists inside its items), from items[start] while they're at its indent and of its kind. */
function listHtml(items: ListLine[], start: number, pictures: Map<string, string>): { html: string; next: number } {
  const { indent, kind } = items[start]!;
  const lis: string[] = [];
  let i = start;
  while (i < items.length && items[i]!.indent === indent && items[i]!.kind === kind) {
    const item = items[i++]!;
    let inner = '';
    while (i < items.length && items[i]!.indent > indent) {
      const sub = listHtml(items, i, pictures);
      inner += sub.html;
      i = sub.next;
    }
    const text = `<p>${inline(item.text, pictures)}</p>`;
    lis.push(
      kind === 'task'
        ? `<li data-type="taskItem" data-checked="${item.checked}"><label><input type="checkbox"${item.checked ? ' checked="checked"' : ''}><span></span></label><div>${text}${inner}</div></li>`
        : `<li>${text}${inner}</li>`,
    );
  }
  const html = kind === 'task' ? `<ul data-type="taskList">${lis.join('')}</ul>` : kind === 'ol' ? `<ol>${lis.join('')}</ol>` : `<ul>${lis.join('')}</ul>`;
  return { html, next: i };
}

const TABLE_RULE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const tableCells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, '|'));

const BLOCK_START = /^(#{1,6}\s|```|>|\s*([-*+]|\d+[.)])\s+|\|)/;

/** Markdown as page HTML. `pictures` are the page's own (picturesIn), so `![…](picture:1)` stays the same picture. */
export function markdownToHtml(markdown: string, pictures: Map<string, string> = new Map()): string {
  // A NUL in what an agent wrote can't be stored online, and `inline` uses NULs as its own markers: neither is let in.
  const lines = withoutNulChars(markdown).replace(/\r\n?/g, '\n').split('\n');
  const html: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = /^```([\w+-]*)\s*$/.exec(line.trim());
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i]!.trim())) body.push(lines[i++]!);
      i++;
      html.push(`<pre><code${fence[1] ? ` class="language-${escapeHtml(fence[1])}"` : ''}>${escapeHtml(body.join('\n'))}</code></pre>`);
      continue;
    }
    // A world shown live in the page, on a line of its own: `![words](worldmodule:<world>/<show>/<item>)`.
    const worldModule = /^\s*!\[([^\]]*)\]\((worldmodule:[^)\s]+)\)\s*$/.exec(line);
    if (worldModule) {
      const m = parseModuleHref(worldModule[2]!, worldModule[1]!);
      if (m) {
        html.push(moduleHtml(m));
        i++;
        continue;
      }
    }
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      const level = Math.min(3, heading[1]!.length);
      html.push(`<h${level}>${inline(heading[2]!, pictures)}</h${level}>`);
      i++;
      continue;
    }
    if (/^(\*\s*){3,}$|^(-\s*){3,}$|^(_\s*){3,}$/.test(line.trim())) {
      html.push('<hr>');
      i++;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i]!)) quote.push(lines[i++]!.replace(/^\s*>\s?/, ''));
      const callout = /^\[!([^\]\s]{1,8})\]\s*(.*)$/.exec(quote[0] ?? '');
      if (callout) {
        const body = [callout[2] ?? '', ...quote.slice(1)].join('\n');
        html.push(`<div data-type="callout" data-icon="${escapeHtml(callout[1]!)}">${markdownToHtml(body, pictures) || '<p></p>'}</div>`);
      } else {
        html.push(`<blockquote>${markdownToHtml(quote.join('\n'), pictures)}</blockquote>`);
      }
      continue;
    }
    if (listLine(line)) {
      const items: ListLine[] = [];
      while (i < lines.length) {
        const item = listLine(lines[i]!);
        if (item) {
          items.push(item);
          i++;
        } else if (!lines[i]!.trim() && i + 1 < lines.length && listLine(lines[i + 1]!)) {
          i++; // a blank line between items keeps the list going
        } else if (lines[i]!.trim() && /^\s{2,}\S/.test(lines[i]!) && items.length) {
          items[items.length - 1]!.text += ` ${lines[i++]!.trim()}`; // the item's text going on
        } else break;
      }
      for (let j = 0; j < items.length; ) {
        const list = listHtml(items, j, pictures);
        html.push(list.html);
        j = list.next;
      }
      continue;
    }
    if (line.trim().startsWith('|') && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1]!)) {
      const head = tableCells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.trim().startsWith('|')) rows.push(tableCells(lines[i++]!));
      const cell = (tag: 'th' | 'td', text: string) => `<${tag}><p>${inline(text, pictures)}</p></${tag}>`;
      const body = rows.map((row) => `<tr>${head.map((_h, c) => cell('td', row[c] ?? '')).join('')}</tr>`).join('');
      html.push(`<table><tbody><tr>${head.map((h) => cell('th', h)).join('')}</tr>${body}</tbody></table>`);
      continue;
    }
    const alone = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(line.trim());
    // A world's map shown in a card's text (Pages → Worlds): kept as the block it was.
    const worldMap = alone ? /^world(map|timeline|tree):([A-Za-z0-9_.:-]{1,80})$/.exec(alone[2]!) : null;
    if (worldMap) {
      html.push(`<div data-world-${worldMap[1]}="${escapeHtml(worldMap[2]!)}"></div>`);
      i++;
      continue;
    }
    if (alone) {
      html.push(picture(escapeHtml(alone[1]!), alone[2]!, pictures));
      i++;
      continue;
    }
    const paragraph: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !BLOCK_START.test(lines[i]!)) paragraph.push(inline(lines[i++]!.trim(), pictures));
    if (paragraph.length) html.push(`<p>${paragraph.join('<br>')}</p>`);
    else html.push(`<p>${inline(lines[i++]!.trim(), pictures)}</p>`);
  }
  return html.join('');
}

/** Page HTML as Markdown, for an agent to read (and change, and send back with the same pictures). */
export function htmlToMarkdown(html: string): string {
  if (!html.trim()) return '';
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  let kept = 0;
  const walk = (node: Node, indent = '', inList = false): string => {
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(/\s+/g, ' ');
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    const inner = () => [...el.childNodes].map((child) => walk(child, indent, inList)).join('');
    const block = (text: string) => `\n\n${text}\n\n`;
    switch (tag) {
      case 'h1':
        return block(`# ${inner().trim()}`);
      case 'h2':
        return block(`## ${inner().trim()}`);
      case 'h3':
      case 'h4':
      case 'h5':
      case 'h6':
        return block(`### ${inner().trim()}`);
      case 'p': {
        // A line of a world's conversation: who says it, then what they say.
        const who = el.hasAttribute('data-speaker') ? el.getAttribute('data-name') || (el.getAttribute('data-speaker') ?? '').replace(/^name:/, '') : '';
        if (who) return `\n**${who}:** ${inner().trim()}\n`;
        return inList ? `${inner().trim()}\n` : block(inner().trim());
      }
      case 'br':
        return '\n';
      case 'strong':
      case 'b': {
        const text = inner();
        return text.trim() ? `**${text}**` : text;
      }
      case 'em':
      case 'i': {
        const text = inner();
        return text.trim() ? `*${text}*` : text;
      }
      case 's':
      case 'del':
        return `~~${inner()}~~`;
      case 'code':
        return el.parentElement?.tagName.toLowerCase() === 'pre' ? (el.textContent ?? '') : `\`${el.textContent ?? ''}\``;
      case 'pre': {
        const language = /language-([\w+-]+)/.exec(el.querySelector('code')?.className ?? '')?.[1] ?? '';
        return block(`\`\`\`${language}\n${(el.textContent ?? '').replace(/\n$/, '')}\n\`\`\``);
      }
      case 'span': {
        const ref = el.getAttribute('data-world-ref');
        if (ref && /^[A-Za-z0-9_.:-]{1,80}\/[A-Za-z0-9_.:-]{1,80}$/.test(ref)) return `[${inner()}](worldcard:${ref})`;
        return inner();
      }
      case 'a': {
        const href = el.getAttribute('href');
        const text = inner();
        return href && webAddress(href) ? `[${text || href}](${href})` : text;
      }
      case 'img': {
        const src = el.getAttribute('src') ?? '';
        const alt = (el.getAttribute('alt') ?? '').replace(/[[\]]/g, '');
        if (src.startsWith('data:')) return `![${alt}](picture:${++kept})`;
        return webAddress(src) ? `![${alt}](${src})` : '';
      }
      case 'blockquote':
        return block(
          inner()
            .trim()
            .split('\n')
            .map((l) => (l ? `> ${l}` : '>'))
            .join('\n'),
        );
      case 'hr':
        return block('---');
      case 'ul':
      case 'ol': {
        const tasks = el.getAttribute('data-type') === 'taskList';
        const items = [...el.children].filter((c) => c.tagName.toLowerCase() === 'li');
        const lines = items.map((li, n) => {
          const mark = tasks ? `- [${li.getAttribute('data-checked') === 'true' ? 'x' : ' '}] ` : tag === 'ol' ? `${n + 1}. ` : '- ';
          const body = [...li.childNodes]
            .filter((c) => !(c instanceof Element && c.tagName.toLowerCase() === 'label'))
            .map((c) => walk(c, `${indent}  `, true))
            .join('')
            .trim()
            .replace(/\n{2,}/g, '\n');
          return `${indent}${mark}${body}`;
        });
        return inList ? `\n${lines.join('\n')}\n` : block(lines.join('\n'));
      }
      case 'table': {
        const rows = [...el.querySelectorAll('tr')].map((tr) => [...tr.children].map((td) => (td.textContent ?? '').trim().replace(/\s+/g, ' ').replace(/\|/g, '\\|')));
        if (!rows.length) return '';
        const width = Math.max(...rows.map((r) => r.length));
        const line = (r: string[]) => `| ${Array.from({ length: width }, (_x, c) => r[c] ?? '').join(' | ')} |`;
        return block([line(rows[0]!), `| ${Array.from({ length: width }, () => '---').join(' | ')} |`, ...rows.slice(1).map(line)].join('\n'));
      }
      case 'div': {
        if (el.hasAttribute('data-world-module')) {
          const m = moduleFromAttributes((name) => el.getAttribute(name));
          return m ? block(`![${m.label.replace(/[[\]]/g, '')}](${moduleHref(m)})`) : '';
        }
        for (const kind of ['map', 'timeline', 'tree']) {
          const id = el.getAttribute(`data-world-${kind}`);
          if (id) return block(`![${kind}](world${kind}:${id})`);
        }
        if (el.getAttribute('data-type') !== 'callout') return inner();
        const icon = el.getAttribute('data-icon') || '💡';
        const content = el.querySelector(':scope > .doc-callout-content') ?? el;
        const text = [...content.childNodes]
          .filter((c) => !(c instanceof Element && c.classList.contains('doc-callout-icon')))
          .map((c) => walk(c, indent, false))
          .join('')
          .trim();
        return block([`[!${icon}]`, ...text.split('\n')].map((l) => (l ? `> ${l}` : '>')).join('\n'));
      }
      case 'label':
      case 'input':
      case 'script':
      case 'style':
        return '';
      default:
        return inner();
    }
  };
  return walk(doc.body)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** A page's text, as people read it (for searching). */
export function plainText(html: string): string {
  if (!html) return '';
  return new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

/** Text nodes of a page, in order. */
function textNodes(root: Node): Text[] {
  const walker = root.ownerDocument!.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  return nodes;
}

/**
 * Small changes in a page's text that keep everything else (formatting, pictures, comments): each `find` is replaced
 * where it first appears, inside one run of text. Answers the new HTML, or which `find` wasn't there.
 */
export function replaceInPage(html: string, changes: { find: string; replace: string }[]): { html: string } | { missing: string } {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  for (const change of changes) {
    const node = textNodes(doc.body).find((t) => (t.data ?? '').includes(change.find));
    if (!node) return { missing: change.find };
    node.data = node.data.replace(change.find, () => change.replace);
  }
  return { html: doc.body.innerHTML };
}

/**
 * Marks where a comment is about (as the editor's Comment does), at the first place the text appears inside one run
 * of text. Answers the new HTML, or null when the text isn't there as written.
 */
export function anchorComment(html: string, text: string, commentId: string): string | null {
  if (!text) return null;
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const node = textNodes(doc.body).find((t) => t.data.includes(text));
  if (!node) return null;
  const start = node.data.indexOf(text);
  const middle = node.splitText(start);
  middle.splitText(text.length);
  const mark = doc.createElement('span');
  mark.setAttribute('data-comment-id', commentId);
  mark.className = 'doc-comment-anchor';
  middle.parentNode!.replaceChild(mark, middle);
  mark.appendChild(middle);
  return doc.body.innerHTML;
}
