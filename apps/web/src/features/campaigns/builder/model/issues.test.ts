import { describe, expect, it } from 'vitest';
import { fromRuleSet } from './dsl';
import { fromServerIssues, locateIssue, mergeIssues, parseIssuePath } from './issues';
import { createIdFactory, type GroupNode, type NotNode } from './tree';
import { type BuilderIssue } from './validate';

const parsed = fromRuleSet(
  {
    v: 1,
    rules: [
      {
        id: 'a',
        name: 'A',
        priority: 2,
        when: {
          all: [
            { type: 'invoice_total', gte: '100' },
            { not: { any: [{ type: 'branch', branchIds: [] }] } },
          ],
        },
        then: [{ type: 'issue_voucher' }, { type: 'draw_entries', entries: 0 }],
      },
      { id: 'b', name: 'B', priority: 1, when: { type: 'first_purchase' }, then: [] },
    ],
  },
  createIdFactory(),
).model;

const ruleA = parsed.rules[0];
const ruleB = parsed.rules[1];
const rootA = ruleA?.when as GroupNode;
const notNode = rootA.children[1] as NotNode;
const anyGroup = notNode.child as GroupNode;

describe('server issue paths', () => {
  it('parses dotted paths with indexes', () => {
    expect(parseIssuePath('rules[0].when.all[1].not.any[0].branchIds')).toEqual([
      { key: 'rules', index: 0 },
      { key: 'when', index: null },
      { key: 'all', index: 1 },
      { key: 'not', index: null },
      { key: 'any', index: 0 },
      { key: 'branchIds', index: null },
    ]);
    expect(parseIssuePath('')).toEqual([]);
    expect(parseIssuePath('rules[x]')).toBeNull();
  });

  it('locates conditions, nested groups, actions and rule fields', () => {
    expect(locateIssue(parsed, 'rules[0].when.all[0].gte')).toEqual({
      nodeId: rootA.children[0]?.id,
      param: 'gte',
    });
    expect(locateIssue(parsed, 'rules[0].when.all[1].not.any[0].branchIds')).toEqual({
      nodeId: anyGroup.children[0]?.id,
      param: 'branchIds',
    });
    expect(locateIssue(parsed, 'rules[0].when.all[1].not.any')).toEqual({ nodeId: anyGroup.id });
    expect(locateIssue(parsed, 'rules[0].then[1].entries')).toEqual({
      nodeId: ruleA?.then[1]?.id,
      param: 'entries',
    });
    expect(locateIssue(parsed, 'rules[0].then[0]')).toEqual({ nodeId: ruleA?.then[0]?.id });
    expect(locateIssue(parsed, 'rules[1].then')).toEqual({ nodeId: ruleB?.id });
    expect(locateIssue(parsed, 'rules[1].name')).toEqual({ nodeId: ruleB?.id, param: 'name' });
    expect(locateIssue(parsed, 'rules[1].when')).toEqual({ nodeId: ruleB?.when?.id });
  });

  it('accepts the campaign error prefix and falls back to the rule set for unknown paths', () => {
    expect(locateIssue(parsed, 'rules.rules[0].then[1].entries')).toEqual({
      nodeId: ruleA?.then[1]?.id,
      param: 'entries',
    });
    expect(locateIssue(parsed, 'v')).toEqual({ nodeId: null });
    expect(locateIssue(parsed, 'rules[9].name')).toEqual({ nodeId: null });
    expect(locateIssue(parsed, 'rules[0].when.all[7].gte')).toEqual({ nodeId: rootA.id });
  });

  it('turns server issues into builder issues with the server detail', () => {
    expect(fromServerIssues(parsed, [{ path: 'rules[0].then[0]', message: 'set a value, a giftId or both' }])).toEqual([
      {
        nodeId: ruleA?.then[0]?.id,
        code: 'server',
        source: 'server',
        detail: 'set a value, a giftId or both',
      },
    ]);
  });

  it('keeps the builder issue when both report the same node and adds the rest', () => {
    const client: BuilderIssue[] = [
      { nodeId: 'x', code: 'needs_value_or_gift', source: 'client' },
      { nodeId: 'y', param: 'entries', code: 'param_int', source: 'client' },
    ];
    const server: BuilderIssue[] = [
      { nodeId: 'x', code: 'server', source: 'server', detail: 'dup' },
      { nodeId: 'y', param: 'entries', code: 'server', source: 'server', detail: 'dup' },
      { nodeId: 'y', param: 'drawId', code: 'server', source: 'server', detail: 'new' },
      { nodeId: 'z', code: 'server', source: 'server', detail: 'new' },
    ];
    expect(mergeIssues(client, server).map((issue) => issue.detail ?? issue.code)).toEqual([
      'needs_value_or_gift',
      'param_int',
      'new',
      'new',
    ]);
  });
});
