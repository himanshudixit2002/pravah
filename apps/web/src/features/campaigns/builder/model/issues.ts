import { isGroup, type ConditionNode, type RulesModel } from './tree';
import { type BuilderIssue } from './validate';

/** One problem as the rewards validator reports it: a JSON path into the rule set and a message. */
export interface ServerRuleIssue {
  readonly path: string;
  readonly message: string;
}

interface PathToken {
  readonly key: string;
  readonly index: number | null;
}

const TOKEN = /^([A-Za-z_][\w-]*)(?:\[(\d+)\])?$/;

/** `rules[0].when.all[1].gte` → tokens; null for a path this build cannot read. */
export function parseIssuePath(path: string): readonly PathToken[] | null {
  if (path === '') return [];
  const tokens: PathToken[] = [];
  for (const part of path.split('.')) {
    const match = TOKEN.exec(part);
    if (!match) return null;
    const [, key = '', index] = match;
    tokens.push({ key, index: index === undefined ? null : Number(index) });
  }
  return tokens;
}

export interface IssueLocation {
  readonly nodeId: string | null;
  readonly param?: string | undefined;
}

function locateInCondition(
  node: ConditionNode | null,
  tokens: readonly PathToken[],
  fallbackId: string,
): IssueLocation {
  let current = node;
  for (const token of tokens) {
    if (current === null) return { nodeId: fallbackId };
    if ((token.key === 'all' || token.key === 'any') && isGroup(current)) {
      if (token.index === null) return { nodeId: current.id };
      const child: ConditionNode | undefined = current.children[token.index];
      if (!child) return { nodeId: current.id };
      current = child;
      continue;
    }
    if (token.key === 'not' && current.kind === 'not') {
      if (current.child === null) return { nodeId: current.id };
      current = current.child;
      continue;
    }
    return { nodeId: current.id, param: token.key };
  }
  return { nodeId: current?.id ?? fallbackId };
}

/**
 * Finds the builder node a server issue path points at, in the model that was validated (paths are
 * positional, so they must be resolved against the same snapshot). Campaign errors prefix paths with
 * `rules.` (`rules.rules[0].then[1].value`); both spellings resolve.
 */
export function locateIssue(model: RulesModel, path: string): IssueLocation {
  const normalized = path.startsWith('rules.rules[') ? path.slice('rules.'.length) : path;
  const tokens = parseIssuePath(normalized);
  const [first, second, third] = tokens ?? [];
  if (!first || first.key !== 'rules' || first.index === null) return { nodeId: null };
  const rule = model.rules[first.index];
  if (!rule) return { nodeId: null };
  if (!second) return { nodeId: rule.id };
  if (second.key === 'when' && second.index === null) {
    return locateInCondition(rule.when, (tokens ?? []).slice(2), rule.id);
  }
  if (second.key === 'then') {
    if (second.index === null) return { nodeId: rule.id };
    const action = rule.then[second.index];
    if (!action) return { nodeId: rule.id };
    return third ? { nodeId: action.id, param: third.key } : { nodeId: action.id };
  }
  return { nodeId: rule.id, param: second.key };
}

/** Server issues as builder issues, located in the validated snapshot. */
export function fromServerIssues(
  model: RulesModel,
  issues: readonly ServerRuleIssue[],
): readonly BuilderIssue[] {
  return issues.map((issue) => {
    const location = locateIssue(model, issue.path);
    return {
      nodeId: location.nodeId,
      ...(location.param === undefined ? {} : { param: location.param }),
      code: 'server' as const,
      source: 'server' as const,
      detail: issue.message,
    };
  });
}

/**
 * The builder's issues plus the server's where the builder found nothing on the same node (and
 * parameter): the builder's messages are translated and more specific, the server's fill the gaps
 * (strategies this build does not know, rules only the server can check).
 */
export function mergeIssues(
  client: readonly BuilderIssue[],
  server: readonly BuilderIssue[],
): readonly BuilderIssue[] {
  const covered = new Set(client.map((issue) => `${issue.nodeId ?? ''}|${issue.param ?? ''}`));
  const coveredNodes = new Set(client.map((issue) => issue.nodeId ?? ''));
  const extra = server.filter((issue) => {
    const key = `${issue.nodeId ?? ''}|${issue.param ?? ''}`;
    return issue.param === undefined
      ? !coveredNodes.has(issue.nodeId ?? '')
      : !covered.has(key) && !covered.has(`${issue.nodeId ?? ''}|`);
  });
  return [...client, ...extra];
}
