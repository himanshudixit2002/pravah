import { Fragment, type ReactNode } from 'react';

/**
 * The small Markdown dialect product descriptions use: headings (`#`, `##`, `###`), paragraphs,
 * bulleted (`-`, `*`) and numbered (`1.`) lists, **bold**, _italic_, `code` and links to http(s)
 * addresses. Rendered to React elements, never to HTML strings, so a description can carry no
 * markup or script of its own.
 */
type Block =
  | { readonly kind: 'heading'; readonly level: 1 | 2; readonly text: string }
  | { readonly kind: 'paragraph'; readonly lines: readonly string[] }
  | { readonly kind: 'list'; readonly ordered: boolean; readonly items: readonly string[] };

const HEADING = /^(#{1,3})\s+(.*)$/;
const BULLET = /^\s*[-*]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (paragraph.length > 0) blocks.push({ kind: 'paragraph', lines: paragraph });
    if (list !== null) blocks.push({ kind: 'list', ordered: list.ordered, items: list.items });
    paragraph = [];
    list = null;
  };
  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    const heading = HEADING.exec(line);
    const bullet = BULLET.exec(line);
    const numbered = NUMBERED.exec(line);
    if (line.trim() === '') {
      flush();
    } else if (heading) {
      flush();
      blocks.push({
        kind: 'heading',
        level: (heading[1]?.length ?? 1) >= 3 ? 2 : 1,
        text: heading[2] ?? '',
      });
    } else if (bullet || numbered) {
      const ordered = numbered !== null && bullet === null;
      const text = (bullet ?? numbered)?.[1] ?? '';
      if (paragraph.length > 0 || (list !== null && list.ordered !== ordered)) flush();
      list ??= { ordered, items: [] };
      list.items.push(text);
    } else {
      if (list !== null) flush();
      paragraph.push(line.trim());
    }
  }
  flush();
  return blocks;
}

const INLINE =
  /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|_([^_]+)_|\*([^*\s][^*]*)\*/g;

/** Inline emphasis, code and links; everything else is plain text. */
export function renderInline(text: string, keyPrefix = 'i'): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  let index = 0;
  for (const match of text.matchAll(INLINE)) {
    const start = match.index;
    if (start > last) nodes.push(text.slice(last, start));
    const key = `${keyPrefix}-${index}`;
    const [, bold, code, label, href, underscore, star] = match;
    if (bold !== undefined) nodes.push(<strong key={key}>{bold}</strong>);
    else if (code !== undefined) {
      nodes.push(
        <code key={key} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
          {code}
        </code>,
      );
    } else if (label !== undefined && href !== undefined) {
      nodes.push(
        <a
          key={key}
          href={href}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="text-primary underline underline-offset-2"
        >
          {label}
        </a>,
      );
    } else nodes.push(<em key={key}>{underscore ?? star}</em>);
    last = start + match[0].length;
    index += 1;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export function Markdown({ source, className }: { readonly source: string; readonly className?: string }) {
  const blocks = parseMarkdown(source);
  return (
    <div className={className}>
      {blocks.map((block, index) => {
        const key = `b-${index}`;
        if (block.kind === 'heading') {
          const Tag = block.level === 1 ? 'h3' : 'h4';
          return (
            <Tag key={key} className="mt-4 mb-2 font-display font-semibold first:mt-0">
              {renderInline(block.text, key)}
            </Tag>
          );
        }
        if (block.kind === 'list') {
          const Tag = block.ordered ? 'ol' : 'ul';
          return (
            <Tag
              key={key}
              className={`my-2 space-y-1 pl-5 ${block.ordered ? 'list-decimal' : 'list-disc'}`}
            >
              {block.items.map((item, itemIndex) => (
                <li key={`${key}-${itemIndex}`}>{renderInline(item, `${key}-${itemIndex}`)}</li>
              ))}
            </Tag>
          );
        }
        return (
          <p key={key} className="my-2 leading-relaxed first:mt-0">
            {block.lines.map((line, lineIndex) => (
              <Fragment key={`${key}-${lineIndex}`}>
                {lineIndex > 0 ? <br /> : null}
                {renderInline(line, `${key}-${lineIndex}`)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}

export type MarkdownFormat = 'bold' | 'italic' | 'heading' | 'bullets' | 'numbers' | 'link';

export interface FormattedText {
  readonly value: string;
  readonly selectionStart: number;
  readonly selectionEnd: number;
}

function lineBounds(value: string, start: number, end: number): { from: number; to: number } {
  const from = value.lastIndexOf('\n', start - 1) + 1;
  const next = value.indexOf('\n', end);
  return { from, to: next === -1 ? value.length : next };
}

/**
 * Applies a toolbar format to the selection: wraps it for inline formats, prefixes every selected
 * line for block formats. Returns the new text and where the selection should be.
 */
export function applyFormat(
  value: string,
  start: number,
  end: number,
  format: MarkdownFormat,
): FormattedText {
  const selected = value.slice(start, end);
  const wrap = (before: string, after: string): FormattedText => ({
    value: `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`,
    selectionStart: start + before.length,
    selectionEnd: end + before.length,
  });
  if (format === 'bold') return wrap('**', '**');
  if (format === 'italic') return wrap('_', '_');
  if (format === 'link') {
    const url = 'https://';
    const text = `[${selected}](${url})`;
    const urlStart = start + selected.length + 3;
    return {
      value: `${value.slice(0, start)}${text}${value.slice(end)}`,
      selectionStart: urlStart,
      selectionEnd: urlStart + url.length,
    };
  }
  const { from, to } = lineBounds(value, start, end);
  const lines = value.slice(from, to).split('\n');
  const prefixed = lines
    .map((line, index) => {
      const bare = line.replace(/^(#{1,3}\s+|\s*[-*]\s+|\s*\d+[.)]\s+)/, '');
      if (format === 'heading') return `## ${bare}`;
      if (format === 'bullets') return `- ${bare}`;
      return `${index + 1}. ${bare}`;
    })
    .join('\n');
  return {
    value: `${value.slice(0, from)}${prefixed}${value.slice(to)}`,
    selectionStart: from,
    selectionEnd: from + prefixed.length,
  };
}
