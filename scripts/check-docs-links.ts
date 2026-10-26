/**
 * Checks the relative links and anchors of the documentation: every Markdown file under `docs/` and the
 * root `README.md` by default, or the Markdown files and folders given as arguments.
 *
 *   pnpm exec tsx scripts/check-docs-links.ts                  # docs/ and README.md
 *   pnpm exec tsx scripts/check-docs-links.ts docs/runbooks    # one folder (or single files)
 *
 * A link is broken when its file or folder does not exist (case-sensitive, as on GitHub and Linux),
 * when a folder it names is empty (git does not keep empty folders), when it leaves the repository, or
 * when its `#anchor` matches no heading or HTML id of the target Markdown file. External links (any
 * URL scheme, protocol-relative URLs) are not fetched. Code blocks, inline code and HTML comments are
 * ignored. Exits with 1 when a link is broken.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** A link as written in a document, with its 1-based line number. */
export interface LinkRef {
  readonly target: string;
  readonly line: number;
}

/** The local part of a link: a path relative to the document (empty: the document itself) and an anchor. */
export interface LinkTarget {
  readonly path: string;
  readonly anchor: string | null;
}

export interface Problem {
  readonly file: string;
  readonly line: number;
  readonly target: string;
  readonly reason: string;
}

/** What the checker needs from a file system; paths are absolute. */
export interface DocsFileSystem {
  /** `file` or `dir` when the path exists with exactly this spelling, else null. */
  kind(path: string): 'file' | 'dir' | null;
  read(path: string): string;
  list(path: string): readonly string[];
}

const FENCE_OPEN = /^\s*(`{3,}|~{3,})/;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const INLINE_LINK = /!?\[((?:[^[\]\\]|\\.|\[(?:[^[\]\\]|\\.)*\])*)\]\(/g;
const REFERENCE_DEFINITION = /^ {0,3}\[([^\]^][^\]]*)\]:[ \t]*(<[^>]*>|\S+)/;
const HTML_LINK = /<(?:a|img)\b[^>]*?\s(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const HTML_ID = /<[a-z][a-z0-9-]*\b[^>]*?\s(?:id|name)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const ATX_HEADING = /^ {0,3}(#{1,6})(?=[ \t]|$)(.*)$/;
const SETEXT_UNDERLINE = /^ {0,3}(=+|-+)[ \t]*$/;
const NOT_A_PARAGRAPH = /^\s*($|#|>|[-*+][ \t]|\d+[.)][ \t]|\||```|~~~|<)/;
const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
};

/** Replaces every character but newlines in `text[from, to)` with a space, so line numbers survive. */
function blankRange(chars: string[], from: number, to: number): void {
  for (let i = from; i < to; i += 1) if (chars[i] !== '\n') chars[i] = ' ';
}

/**
 * Blanks fenced code blocks and HTML comments: nothing inside them is a link or a heading. Inline code
 * is left alone (headings keep their code text); `blankInlineCode` removes it before links are read.
 */
export function blankBlocks(markdown: string): string {
  const lines = markdown.split('\n');
  let fence: { char: string; length: number } | null = null;
  const kept = lines.map((line) => {
    const open = FENCE_OPEN.exec(line);
    if (fence === null) {
      if (open?.[1] !== undefined) {
        fence = { char: open[1].charAt(0), length: open[1].length };
        return '';
      }
      return line;
    }
    const current = fence;
    const close = new RegExp(`^\\s*${current.char === '`' ? '`' : '~'}{${current.length},}\\s*$`);
    if (close.test(line)) fence = null;
    return '';
  });
  const joined = kept.join('\n');
  const chars = joined.split('');
  for (const match of joined.matchAll(/<!--[\s\S]*?-->/g)) {
    blankRange(chars, match.index, match.index + match[0].length);
  }
  return chars.join('');
}

/** Blanks inline code spans (matching backtick runs within one paragraph); escaped backticks stay. */
export function blankInlineCode(text: string): string {
  const chars = text.split('');
  let i = 0;
  while (i < text.length) {
    const c = text.charAt(i);
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c !== '`') {
      i += 1;
      continue;
    }
    let run = 0;
    while (text.charAt(i + run) === '`') run += 1;
    let j = i + run;
    let close = -1;
    while (j < text.length) {
      if (text.charAt(j) === '\n' && /^\n[ \t]*\n/.test(text.slice(j, j + 80))) break;
      if (text.charAt(j) === '`') {
        let other = 0;
        while (text.charAt(j + other) === '`') other += 1;
        if (other === run) {
          close = j;
          break;
        }
        j += other;
        continue;
      }
      j += 1;
    }
    if (close === -1) {
      i += run;
      continue;
    }
    blankRange(chars, i, close + run);
    i = close + run;
  }
  return chars.join('');
}

/**
 * Reads a link destination that starts at `start` (just after the opening parenthesis) and returns it,
 * or null when what follows is not a well-formed `(destination "optional title")`.
 */
export function readDestination(line: string, start: number): string | null {
  let i = start;
  while (line.charAt(i) === ' ' || line.charAt(i) === '\t') i += 1;
  let destination: string;
  if (line.charAt(i) === '<') {
    const end = line.indexOf('>', i + 1);
    if (end === -1) return null;
    destination = line.slice(i + 1, end);
    i = end + 1;
  } else {
    let depth = 0;
    let j = i;
    while (j < line.length) {
      const c = line.charAt(j);
      if (c === '\\') {
        j += 2;
        continue;
      }
      if (c === ' ' || c === '\t') break;
      if (c === '(') depth += 1;
      if (c === ')') {
        if (depth === 0) break;
        depth -= 1;
      }
      j += 1;
    }
    destination = line.slice(i, j);
    i = j;
  }
  while (line.charAt(i) === ' ' || line.charAt(i) === '\t') i += 1;
  const opener = line.charAt(i);
  if (opener === '"' || opener === "'" || opener === '(') {
    const closer = opener === '(' ? ')' : opener;
    const end = line.indexOf(closer, i + 1);
    if (end === -1) return null;
    i = end + 1;
    while (line.charAt(i) === ' ' || line.charAt(i) === '\t') i += 1;
  }
  return line.charAt(i) === ')' ? destination : null;
}

/** Every link target of a document: inline links and images, reference definitions, HTML href/src. */
export function extractLinks(markdown: string): LinkRef[] {
  const text = blankInlineCode(blankBlocks(markdown));
  const links: LinkRef[] = [];
  text.split('\n').forEach((line, index) => {
    const lineNumber = index + 1;
    for (const match of line.matchAll(INLINE_LINK)) {
      if (match.index > 0 && line.charAt(match.index - 1) === '\\') continue;
      const destination = readDestination(line, match.index + match[0].length);
      if (destination !== null) links.push({ target: destination, line: lineNumber });
    }
    const definition = REFERENCE_DEFINITION.exec(line);
    if (definition?.[2] !== undefined) {
      links.push({ target: definition[2].replace(/^<|>$/g, ''), line: lineNumber });
    }
    for (const match of line.matchAll(HTML_LINK)) {
      links.push({ target: match[1] ?? match[2] ?? '', line: lineNumber });
    }
  });
  return links;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** The local part of a link target, or null for an external link (any URL scheme) or an empty one. */
export function parseTarget(raw: string): LinkTarget | null {
  const target = raw.trim();
  if (target === '' || SCHEME.test(target) || target.startsWith('//')) return null;
  const hash = target.indexOf('#');
  const beforeHash = hash === -1 ? target : target.slice(0, hash);
  const path = beforeHash.split('?')[0] ?? '';
  return {
    path: safeDecode(path),
    anchor: hash === -1 ? null : safeDecode(target.slice(hash + 1)),
  };
}

/**
 * GitHub's heading slug: lower case, every character that is not a letter, mark, number, connector
 * (`_`), hyphen or space removed, then each space turned into a hyphen (github-slugger rules).
 */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replace(/ /g, '-');
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith('#x') || name.startsWith('#X'))
      return String.fromCodePoint(parseInt(name.slice(2), 16));
    if (name.startsWith('#')) return String.fromCodePoint(parseInt(name.slice(1), 10));
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

function stripMarkup(segment: string): string {
  return decodeEntities(
    segment
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]*)\]\[[^\]]*\]/g, '$1')
      .replace(/<\/?[a-z][^>]*>/gi, '')
      .replace(/\*\*|\*|~~/g, '')
      .replace(/(^|[^\p{L}\p{N}\\])_+(?=\S)/gu, '$1')
      .replace(/(?<=[^\s\\])_+(?=$|[^\p{L}\p{N}])/gu, '')
      .replace(/\\([!-/:-@[-`{-~])/g, '$1'),
  );
}

/** The text GitHub renders for a heading's raw content: markup removed, code kept verbatim. */
export function headingText(raw: string): string {
  const parts = raw.split(/(`+[^`]*?`+)/);
  return parts
    .map((part) =>
      /^`+[^`]*?`+$/.test(part) ? part.replace(/^`+|`+$/g, '').trim() : stripMarkup(part),
    )
    .join('')
    .trim();
}

/** Every anchor a document offers: heading slugs (duplicates numbered `-1`, `-2`) and HTML ids. */
export function collectAnchors(markdown: string): Set<string> {
  const lines = blankBlocks(markdown).split('\n');
  const slugs = new Set<string>();
  const ids = new Set<string>();
  const occurrences = new Map<string, number>();
  const addHeading = (raw: string): void => {
    const base = slugify(headingText(raw));
    let slug = base;
    while (slugs.has(slug)) {
      const next = (occurrences.get(base) ?? 0) + 1;
      occurrences.set(base, next);
      slug = `${base}-${next}`;
    }
    occurrences.set(slug, occurrences.get(slug) ?? 0);
    slugs.add(slug);
  };
  lines.forEach((line, index) => {
    const atx = ATX_HEADING.exec(line);
    if (atx) {
      addHeading((atx[2] ?? '').replace(/(?:^|[ \t]+)#+[ \t]*$/, '').trim());
    } else {
      const previous = index > 0 ? (lines[index - 1] ?? '') : '';
      if (SETEXT_UNDERLINE.test(line) && !NOT_A_PARAGRAPH.test(previous))
        addHeading(previous.trim());
    }
    for (const match of line.matchAll(HTML_ID)) ids.add(match[1] ?? match[2] ?? '');
  });
  return new Set([...slugs, ...ids]);
}

function isInside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}

/** Checks one document's links against the file system; `root` is the repository root. */
export function checkDocument(
  file: string,
  markdown: string,
  fs: DocsFileSystem,
  root: string,
  anchorCache: Map<string, Set<string>> = new Map(),
): Problem[] {
  const anchorsOf = (path: string, content?: string): Set<string> => {
    const cached = anchorCache.get(path);
    if (cached) return cached;
    const anchors = collectAnchors(content ?? fs.read(path));
    anchorCache.set(path, anchors);
    return anchors;
  };
  const problems: Problem[] = [];
  const report = (link: LinkRef, reason: string): void => {
    problems.push({ file, line: link.line, target: link.target, reason });
  };
  for (const link of extractLinks(markdown)) {
    const target = parseTarget(link.target);
    if (target === null) continue;
    const resolved = resolve(
      target.path.startsWith('/') ? join(root, target.path) : join(dirname(file), target.path),
    );
    if (target.path !== '' && !isInside(root, resolved)) {
      report(link, 'points outside the repository');
      continue;
    }
    const kind = target.path === '' ? 'file' : fs.kind(resolved);
    if (kind === null) {
      report(link, 'no such file or folder');
      continue;
    }
    if (kind === 'dir' && fs.list(resolved).length === 0) {
      report(link, 'empty folder (git does not keep it)');
      continue;
    }
    const anchorFile = target.path === '' ? file : resolved;
    if (target.anchor === null || target.anchor === '' || !anchorFile.endsWith('.md')) continue;
    if (kind !== 'file') continue;
    const anchors = anchorsOf(anchorFile, target.path === '' ? markdown : undefined);
    if (!anchors.has(target.anchor) && !anchors.has(target.anchor.toLowerCase())) {
      report(link, `no heading or id for #${target.anchor}`);
    }
  }
  return problems;
}

/** The real file system, with case-sensitive existence checks below `root` (macOS is not). */
export function nodeFileSystem(root: string): DocsFileSystem {
  const listings = new Map<string, readonly string[]>();
  const entriesOf = (dir: string): readonly string[] => {
    const cached = listings.get(dir);
    if (cached) return cached;
    let entries: readonly string[] = [];
    try {
      entries = readdirSync(dir);
    } catch {
      entries = [];
    }
    listings.set(dir, entries);
    return entries;
  };
  const exactKind = (path: string): 'file' | 'dir' | null => {
    let current = root;
    for (const segment of relative(root, path).split(sep).filter(Boolean)) {
      if (segment === '..' || !entriesOf(current).includes(segment)) return null;
      current = join(current, segment);
    }
    const stats = statSync(current, { throwIfNoEntry: false });
    if (!stats) return null;
    return stats.isDirectory() ? 'dir' : 'file';
  };
  return {
    kind: exactKind,
    read: (path) => readFileSync(path, 'utf8'),
    list: entriesOf,
  };
}

/** Markdown files under the given files and folders, sorted; dot folders and node_modules skipped. */
export function collectMarkdownFiles(fs: DocsFileSystem, inputs: readonly string[]): string[] {
  const found = new Set<string>();
  const walk = (path: string): void => {
    const kind = fs.kind(path);
    if (kind === 'file' && path.endsWith('.md')) found.add(path);
    if (kind !== 'dir') return;
    for (const entry of fs.list(path)) {
      if (entry.startsWith('.') || entry === 'node_modules') continue;
      walk(join(path, entry));
    }
  };
  inputs.forEach(walk);
  return [...found].sort();
}

function main(args: readonly string[]): number {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const fs = nodeFileSystem(root);
  const inputs = (args.length > 0 ? args : ['docs', 'README.md']).map((p) => resolve(root, p));
  const missing = inputs.filter((p) => fs.kind(p) === null);
  if (missing.length > 0) {
    process.stderr.write(
      `No such file or folder: ${missing.map((p) => relative(root, p)).join(', ')}\n`,
    );
    return 2;
  }
  const files = collectMarkdownFiles(fs, inputs);
  const cache = new Map<string, Set<string>>();
  let links = 0;
  const problems: Problem[] = [];
  for (const file of files) {
    const markdown = fs.read(file);
    links += extractLinks(markdown).filter((l) => parseTarget(l.target) !== null).length;
    problems.push(...checkDocument(file, markdown, fs, root, cache));
  }
  for (const p of problems) {
    process.stdout.write(`${relative(root, p.file)}:${p.line}: ${p.reason}: ${p.target}\n`);
  }
  const summary = `check-docs-links: ${links} relative links in ${files.length} files, ${problems.length} broken`;
  process.stdout.write(`${summary}\n`);
  return problems.length === 0 ? 0 : 1;
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  process.exitCode = main(process.argv.slice(2));
}
