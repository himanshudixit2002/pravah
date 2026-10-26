/**
 * Unit tests for the documentation link checker. Run with:
 *   pnpm exec tsx --test scripts/check-docs-links.test.ts
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  blankBlocks,
  blankInlineCode,
  checkDocument,
  collectAnchors,
  collectMarkdownFiles,
  extractLinks,
  headingText,
  parseTarget,
  readDestination,
  slugify,
  type DocsFileSystem,
} from './check-docs-links';

/** An in-memory tree: keys are absolute paths of files; folders are implied by the paths. */
function memoryFs(files: Record<string, string>): DocsFileSystem {
  const paths = Object.keys(files);
  const children = (dir: string): string[] => {
    const prefix = dir.endsWith('/') ? dir : `${dir}/`;
    const names = paths
      .filter((p) => p.startsWith(prefix))
      .map((p) => p.slice(prefix.length).split('/')[0] ?? '');
    return [...new Set(names)].filter(Boolean).sort();
  };
  return {
    kind: (path) => {
      if (path in files) return 'file';
      return paths.some((p) => p.startsWith(`${path.replace(/\/$/, '')}/`)) ? 'dir' : null;
    },
    read: (path) => {
      const content = files[path];
      if (content === undefined) throw new Error(`no file ${path}`);
      return content;
    },
    list: children,
  };
}

describe('slugify', () => {
  it('follows GitHub: lower case, punctuation dropped, each space a hyphen', () => {
    assert.equal(slugify('Run it in under 10 minutes'), 'run-it-in-under-10-minutes');
    assert.equal(slugify('1. Restore drill: results'), '1-restore-drill-results');
    assert.equal(slugify('A & B'), 'a--b');
    assert.equal(slugify('app.append_event'), 'appappend_event');
    assert.equal(slugify('ADR-0085 (tax)'), 'adr-0085-tax');
  });

  it('keeps letters and marks of any script', () => {
    assert.equal(slugify('प्रवाह योजना'), 'प्रवाह-योजना');
  });
});

describe('headingText', () => {
  it('keeps code verbatim and drops emphasis, links and images', () => {
    assert.equal(headingText('The `app.append_event` **helper**'), 'The app.append_event helper');
    assert.equal(headingText('See [the HLD](../HLD.md) ![logo](x.png)'), 'See the HLD');
    assert.equal(
      headingText('snake_case stays, _emphasis_ goes'),
      'snake_case stays, emphasis goes',
    );
    assert.equal(headingText('Fish &amp; chips'), 'Fish & chips');
  });
});

describe('collectAnchors', () => {
  it('numbers duplicate headings and reads ATX, setext and HTML ids', () => {
    const anchors = collectAnchors(
      ['# Title', '## Steps', '## Steps', 'Setext heading', '---', '<a id="custom"></a>'].join(
        '\n',
      ),
    );
    assert.deepEqual(
      [...anchors].sort(),
      ['custom', 'setext-heading', 'steps', 'steps-1', 'title'].sort(),
    );
  });

  it('ignores headings inside fenced code and drops closing hashes', () => {
    const anchors = collectAnchors(['```bash', '# not a heading', '```', '## Real ##'].join('\n'));
    assert.deepEqual([...anchors], ['real']);
  });
});

describe('code blanking', () => {
  it('blanks fenced blocks and comments but keeps the line count', () => {
    const text = ['a', '~~~', '[x](missing.md)', '~~~', '<!-- [y](gone.md) -->', 'b'].join('\n');
    const blanked = blankBlocks(text);
    assert.equal(blanked.split('\n').length, 6);
    assert.ok(!blanked.includes('missing.md'));
    assert.ok(!blanked.includes('gone.md'));
  });

  it('blanks inline code spans with matching backtick runs only', () => {
    assert.ok(!blankInlineCode('use `[x](a.md)` here').includes('a.md'));
    assert.ok(!blankInlineCode('``a ` [x](b.md) ``').includes('b.md'));
    assert.ok(blankInlineCode('a lone ` then [x](c.md)').includes('c.md'));
  });
});

describe('extractLinks', () => {
  it('finds inline links, images, reference definitions and HTML links with line numbers', () => {
    const links = extractLinks(
      [
        'See [one](a.md) and ![img](b.png "title").',
        '[ref]: <c d.md>',
        '<a href="e.md#x">e</a>',
        '\\[not](f.md) and `[code](g.md)`',
        '[nested [brackets]](h.md)',
      ].join('\n'),
    );
    assert.deepEqual(links, [
      { target: 'a.md', line: 1 },
      { target: 'b.png', line: 1 },
      { target: 'c d.md', line: 2 },
      { target: 'e.md#x', line: 3 },
      { target: 'h.md', line: 5 },
    ]);
  });

  it('reads destinations with parentheses and rejects malformed ones', () => {
    assert.equal(readDestination('(a(b).md)', 1), 'a(b).md');
    assert.equal(readDestination('(a.md "t")', 1), 'a.md');
    assert.equal(readDestination('(a.md b c', 1), null);
  });
});

describe('parseTarget', () => {
  it('skips external links and splits path, query and anchor', () => {
    assert.equal(parseTarget('https://example.com/x.md'), null);
    assert.equal(parseTarget('mailto:someone@example.com'), null);
    assert.equal(parseTarget('//cdn.example.com/a.js'), null);
    assert.deepEqual(parseTarget('../HLD.md?plain=1#7-deployment-topology'), {
      path: '../HLD.md',
      anchor: '7-deployment-topology',
    });
    assert.deepEqual(parseTarget('#local'), { path: '', anchor: 'local' });
    assert.deepEqual(parseTarget('my%20file.md'), { path: 'my file.md', anchor: null });
  });
});

describe('checkDocument', () => {
  const root = '/repo';
  const fs = memoryFs({
    '/repo/README.md': '# Pravah\n## Run it in under 10 minutes\n',
    '/repo/docs/HLD.md': '# HLD\n## 7. Deployment topology\n',
    '/repo/docs/runbooks/restore.md': '# Restore\n',
    '/repo/docs/adr/0001-kickoff.md': '# ADR\n',
  });

  it('accepts existing files, folders and anchors, local and absolute', () => {
    const problems = checkDocument(
      '/repo/docs/runbooks/restore.md',
      [
        '# Restore',
        '[hld](../HLD.md#7-deployment-topology)',
        '[readme](/README.md#run-it-in-under-10-minutes)',
        '[adrs](../adr/)',
        '[self](#restore)',
        '[web](https://supabase.com/docs)',
      ].join('\n'),
      fs,
      root,
    );
    assert.deepEqual(problems, []);
  });

  it('reports missing files, wrong case, missing anchors and escapes', () => {
    const problems = checkDocument(
      '/repo/docs/runbooks/restore.md',
      [
        '[gone](deploys.md)',
        '[case](../hld.md)',
        '[anchor](../HLD.md#no-such-heading)',
        '[self](#nowhere)',
        '[out](../../../etc/passwd)',
      ].join('\n'),
      fs,
      root,
    );
    assert.deepEqual(
      problems.map((p) => [p.line, p.reason]),
      [
        [1, 'no such file or folder'],
        [2, 'no such file or folder'],
        [3, 'no heading or id for #no-such-heading'],
        [4, 'no heading or id for #nowhere'],
        [5, 'points outside the repository'],
      ],
    );
  });

  it('reports a link to an empty folder', () => {
    const withEmpty: DocsFileSystem = {
      ...fs,
      kind: (path) => (path === '/repo/docs/guides' ? 'dir' : fs.kind(path)),
      list: (path) => (path === '/repo/docs/guides' ? [] : fs.list(path)),
    };
    const problems = checkDocument('/repo/README.md', '[guides](docs/guides/)', withEmpty, root);
    assert.deepEqual(
      problems.map((p) => p.reason),
      ['empty folder (git does not keep it)'],
    );
  });
});

describe('collectMarkdownFiles', () => {
  it('walks folders, keeps Markdown only and sorts', () => {
    const fs = memoryFs({
      '/repo/docs/b.md': '',
      '/repo/docs/a/c.md': '',
      '/repo/docs/a/image.png': '',
      '/repo/docs/.hidden/d.md': '',
      '/repo/README.md': '',
    });
    assert.deepEqual(collectMarkdownFiles(fs, ['/repo/docs', '/repo/README.md']), [
      '/repo/README.md',
      '/repo/docs/a/c.md',
      '/repo/docs/b.md',
    ]);
  });
});
