import React, { useEffect, useMemo, useRef, useState } from 'react';
import Markdown, { defaultUrlTransform, type Components, type Options } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy } from 'lucide-react';
import { openCompanyPage } from '../../lib/chat/panel';

/**
 * An agent chat's message as The Company draws it (Paperclip's MarkdownBody):
 * GitHub-flavoured Markdown with line breaks kept, HTML comments left out,
 * task numbers (ACQA-29) linked, and Paperclip's own links (/ACQA/agents/…,
 * agent://…, project://…) opening that page in The Company.
 */

type MdNode = { type?: string; value?: string; url?: string; children?: MdNode[]; data?: Record<string, unknown> };

/** Paperclip's mention links (agent://id, project://id…) and the pages they open. */
const MENTION_PAGES: Record<string, string> = { agent: '/agents/', project: '/projects/', skill: '/skills/', routine: '/routines/', issue: '/issues/' };

function mentionPage(href: string): string | null {
  const scheme = /^([a-z]+):\/\/:?([^?#\s]*)/i.exec(href.trim());
  if (!scheme) return null;
  const kind = scheme[1]!.toLowerCase();
  if (kind === 'user') return '/company/settings/access';
  const base = MENTION_PAGES[kind];
  const id = scheme[2]!.replace(/^\/+/, '');
  return base && id ? `${base}${id}` : null;
}

/** A page inside The Company: a path on this site that isn't LiferOS's own API. */
const companyPath = (href: string) => href.startsWith('/') && !href.startsWith('//') && !href.startsWith('/api/');

function remarkDropHtmlComments() {
  return (tree: MdNode) => {
    const visit = (node: MdNode) => {
      if (!node.children) return;
      node.children = node.children.filter((c) => !(c.type === 'html' && /^<!--[\s\S]*-->$/.test((c.value ?? '').trim())));
      node.children.forEach(visit);
    };
    visit(tree);
  };
}

/** A line break in a paragraph stays a line break (Paperclip's remarkSoftBreaks). */
function remarkSoftBreaks() {
  return (tree: MdNode) => {
    const visit = (node: MdNode) => {
      if (!node.children) return;
      node.children = node.children.flatMap((child) => {
        if (child.type !== 'text' || !child.value?.includes('\n')) {
          visit(child);
          return [child];
        }
        return child.value.split('\n').flatMap((part, i): MdNode[] => [...(i > 0 ? [{ type: 'break' }] : []), ...(part ? [{ type: 'text', value: part }] : [])]);
      });
    };
    visit(tree);
  };
}

/** Bare task numbers (ACQA-29) become links, for the organizations' own prefixes only (not COVID-19 or UTF-8). */
function remarkTaskNumbers(options: { prefixes: string[] }) {
  const pattern = /\b([A-Z][A-Z0-9]*)-(\d+)\b/g;
  return (tree: MdNode) => {
    if (options.prefixes.length === 0) return;
    const visit = (node: MdNode) => {
      if (!node.children || node.type === 'link' || node.type === 'linkReference' || node.type === 'code' || node.type === 'inlineCode') return;
      node.children = node.children.flatMap((child): MdNode[] => {
        if (child.type !== 'text' || !child.value) {
          visit(child);
          return [child];
        }
        const out: MdNode[] = [];
        let from = 0;
        for (const m of child.value.matchAll(pattern)) {
          if (!options.prefixes.includes(m[1]!)) continue;
          const at = m.index ?? 0;
          if (at > from) out.push({ type: 'text', value: child.value.slice(from, at) });
          out.push({ type: 'link', url: `/issues/${m[0]}`, children: [{ type: 'text', value: m[0] }] });
          from = at + m[0].length;
        }
        if (out.length === 0) return [child];
        if (from < child.value.length) out.push({ type: 'text', value: child.value.slice(from) });
        return out;
      });
    };
    visit(tree);
  };
}

/** "@Name" for the given names is marked (the CRM's comment mentions). */
function remarkMentions(options: { names: string[] }) {
  return (tree: MdNode) => {
    if (options.names.length === 0) return;
    const pattern = new RegExp(`@(?:${options.names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
    const visit = (node: MdNode) => {
      if (!node.children || node.type === 'link' || node.type === 'code' || node.type === 'inlineCode') return;
      node.children = node.children.flatMap((child): MdNode[] => {
        if (child.type !== 'text' || !child.value) {
          visit(child);
          return [child];
        }
        const out: MdNode[] = [];
        let from = 0;
        for (const m of child.value.matchAll(pattern)) {
          const at = m.index ?? 0;
          if (at > from) out.push({ type: 'text', value: child.value.slice(from, at) });
          out.push({ type: 'mention', data: { hName: 'mark', hProperties: { className: ['crm-mention'] } }, children: [{ type: 'text', value: m[0] }] } as MdNode);
          from = at + m[0].length;
        }
        if (out.length === 0) return [child];
        if (from < child.value.length) out.push({ type: 'text', value: child.value.slice(from) });
        return out;
      });
    };
    visit(tree);
  };
}

const textOf = (value: React.ReactNode): string => {
  if (value == null || typeof value === 'boolean') return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(textOf).join('');
  if (React.isValidElement(value)) return textOf((value.props as { children?: React.ReactNode }).children);
  return '';
};

const CodeBlock: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = () => {
    void navigator.clipboard
      ?.writeText(textOf(children).replace(/\n$/, ''))
      .then(() => {
        setCopied(true);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => undefined);
  };
  return (
    <div className="chat-md__code">
      <pre>{children}</pre>
      <button type="button" className="chat-md__copy" onClick={copy} aria-label="Copy" title={copied ? 'Copied' : 'Copy'}>
        {copied ? <Check size={12} /> : <Copy size={12} />}
      </button>
    </div>
  );
};

const urlTransform = (url: string) => (mentionPage(url) ? url : defaultUrlTransform(url));

/**
 * Also LiferOS's reader for anything written in Markdown elsewhere (CRM notes,
 * comments, long fields): `className` adds that place's sizing, `mentions`
 * marks "@Name" for those names.
 */
export const ChatMarkdown: React.FC<{ text: string; prefixes?: string[]; mentions?: string[]; className?: string }> = ({ text, prefixes, mentions, className }) => {
  const known = (prefixes ?? []).join(',');
  const named = (mentions ?? []).join('\n');
  const plugins = useMemo<NonNullable<Options['remarkPlugins']>>(
    () => [
      remarkGfm,
      remarkDropHtmlComments,
      [remarkTaskNumbers, { prefixes: known ? known.split(',') : [] }],
      [remarkMentions, { names: named ? named.split('\n') : [] }],
      remarkSoftBreaks,
    ],
    [known, named],
  );
  const components = useMemo<Components>(
    () => ({
      pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
      table: ({ children }) => (
        <div className="chat-md__table" role="region" aria-label="Table" tabIndex={0}>
          <table>{children}</table>
        </div>
      ),
      img: ({ src, alt }) => (typeof src === 'string' && src ? <img src={src} alt={alt ?? ''} loading="lazy" /> : null),
      a: ({ href, children }) => {
        const page = href ? (mentionPage(href) ?? (companyPath(href) ? href : null)) : null;
        if (page) {
          const mention = href ? Boolean(mentionPage(href)) : false;
          return (
            <a
              href={page}
              className={mention ? 'chat-md__mention' : undefined}
              onClick={(e) => {
                if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                openCompanyPage(page);
              }}
            >
              {children}
            </a>
          );
        }
        return (
          <a href={href} target="_blank" rel="noreferrer noopener">
            {children}
          </a>
        );
      },
    }),
    [],
  );
  return (
    <div className={className ? `chat-md ${className}` : 'chat-md'}>
      <Markdown remarkPlugins={plugins} components={components} urlTransform={urlTransform}>
        {text}
      </Markdown>
    </div>
  );
};
