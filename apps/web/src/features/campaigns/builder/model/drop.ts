import { findAction, findCondition, initialParams, type BuilderCatalog } from './catalog';
import {
  findAction as findActionBlock,
  findCondition as findConditionNode,
  insertAction,
  insertCondition,
  moveAction,
  moveCondition,
  moveRule,
  type ConditionNode,
  type ConditionTarget,
  type IdFactory,
  type RulesModel,
} from './tree';

/**
 * Drag and drop as data. Draggables and drop zones carry encoded descriptors; `applyDrop` turns a
 * finished drag into a model change, so every rule of the builder's drag and drop (what may go
 * where, what a palette drop creates) is a pure, tested function and the canvas only wires events.
 */
export type DragSource =
  | { readonly kind: 'palette-condition'; readonly type: string }
  | { readonly kind: 'palette-action'; readonly type: string }
  | { readonly kind: 'palette-group'; readonly group: 'all' | 'any' | 'not' }
  | { readonly kind: 'condition'; readonly id: string }
  | { readonly kind: 'action'; readonly id: string }
  | { readonly kind: 'rule'; readonly id: string };

export type DropZone =
  | { readonly kind: 'condition'; readonly target: ConditionTarget }
  | { readonly kind: 'actions'; readonly ruleBlockId: string; readonly index: number }
  | { readonly kind: 'rule-slot'; readonly index: number };

const SOURCE_PREFIX = 'drag:';
const ZONE_PREFIX = 'drop:';

export function encodeSource(source: DragSource): string {
  return `${SOURCE_PREFIX}${JSON.stringify(source)}`;
}

export function encodeZone(zone: DropZone): string {
  return `${ZONE_PREFIX}${JSON.stringify(zone)}`;
}

function parse(value: unknown, prefix: string): Record<string, unknown> | null {
  if (typeof value !== 'string' || !value.startsWith(prefix)) return null;
  try {
    const parsed: unknown = JSON.parse(value.slice(prefix.length));
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

const isString = (value: unknown): value is string => typeof value === 'string';
const isIndex = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

export function decodeSource(id: unknown): DragSource | null {
  const raw = parse(id, SOURCE_PREFIX);
  if (!raw) return null;
  switch (raw.kind) {
    case 'palette-condition':
    case 'palette-action':
      return isString(raw.type) ? { kind: raw.kind, type: raw.type } : null;
    case 'palette-group':
      return raw.group === 'all' || raw.group === 'any' || raw.group === 'not'
        ? { kind: 'palette-group', group: raw.group }
        : null;
    case 'condition':
    case 'action':
    case 'rule':
      return isString(raw.id) ? { kind: raw.kind, id: raw.id } : null;
    default:
      return null;
  }
}

function decodeTarget(raw: unknown): ConditionTarget | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const target = raw as Record<string, unknown>;
  if (target.kind === 'group' && isString(target.groupId) && isIndex(target.index)) {
    return { kind: 'group', groupId: target.groupId, index: target.index };
  }
  if (target.kind === 'not' && isString(target.notId)) return { kind: 'not', notId: target.notId };
  if (target.kind === 'root' && isString(target.ruleBlockId)) {
    return { kind: 'root', ruleBlockId: target.ruleBlockId };
  }
  return null;
}

export function decodeZone(id: unknown): DropZone | null {
  const raw = parse(id, ZONE_PREFIX);
  if (!raw) return null;
  if (raw.kind === 'condition') {
    const target = decodeTarget(raw.target);
    return target ? { kind: 'condition', target } : null;
  }
  if (raw.kind === 'actions' && isString(raw.ruleBlockId) && isIndex(raw.index)) {
    return { kind: 'actions', ruleBlockId: raw.ruleBlockId, index: raw.index };
  }
  if (raw.kind === 'rule-slot' && isIndex(raw.index)) return { kind: 'rule-slot', index: raw.index };
  return null;
}

/** Conditions go into condition zones, rewards into reward lists, rules between rules. */
export function accepts(zone: DropZone, source: DragSource): boolean {
  switch (zone.kind) {
    case 'condition':
      return (
        source.kind === 'palette-condition' ||
        source.kind === 'palette-group' ||
        source.kind === 'condition'
      );
    case 'actions':
      return source.kind === 'palette-action' || source.kind === 'action';
    case 'rule-slot':
      return source.kind === 'rule';
  }
}

export interface DropResult {
  readonly model: RulesModel;
  /** The node a palette drop created (the builder selects it for editing). */
  readonly createdId: string | null;
}

function newCondition(
  source: Extract<DragSource, { kind: 'palette-condition' | 'palette-group' }>,
  catalog: BuilderCatalog,
  newId: IdFactory,
): ConditionNode | null {
  if (source.kind === 'palette-group') {
    return source.group === 'not'
      ? { id: newId(), kind: 'not', child: null }
      : { id: newId(), kind: source.group, children: [] };
  }
  const entry = findCondition(catalog, source.type);
  return entry ? { id: newId(), kind: 'leaf', type: entry.type, params: initialParams(entry.params) } : null;
}

/**
 * The model after dropping `source` on `zone`, or null when the drop is not allowed (wrong zone,
 * unknown type, a group dropped into itself) so the canvas leaves everything as it was.
 */
export function applyDrop(
  model: RulesModel,
  source: DragSource,
  zone: DropZone,
  catalog: BuilderCatalog,
  newId: IdFactory,
): DropResult | null {
  if (!accepts(zone, source)) return null;
  if (zone.kind === 'condition') {
    if (source.kind === 'condition') {
      if (!findConditionNode(model, source.id)) return null;
      if (zone.target.kind === 'group') {
        const group = findConditionNode(model, zone.target.groupId);
        const from =
          group && (group.kind === 'all' || group.kind === 'any')
            ? group.children.findIndex((child) => child.id === source.id)
            : -1;
        if (from !== -1 && (zone.target.index === from || zone.target.index === from + 1)) {
          return null;
        }
      }
      const moved = moveCondition(model, source.id, zone.target, newId);
      return moved === model ? null : { model: moved, createdId: null };
    }
    if (source.kind !== 'palette-condition' && source.kind !== 'palette-group') return null;
    const node = newCondition(source, catalog, newId);
    if (!node) return null;
    return { model: insertCondition(model, zone.target, node, newId), createdId: node.id };
  }
  if (zone.kind === 'actions') {
    if (source.kind === 'action') {
      const found = findActionBlock(model, source.id);
      if (!found) return null;
      const sameRule = found.rule.id === zone.ruleBlockId;
      // the zone index counts gaps in the list before the move
      const index = sameRule && found.index < zone.index ? zone.index - 1 : zone.index;
      if (sameRule && index === found.index) return null;
      return { model: moveAction(model, source.id, zone.ruleBlockId, index), createdId: null };
    }
    if (source.kind !== 'palette-action') return null;
    const entry = findAction(catalog, source.type);
    if (!entry) return null;
    const action = { id: newId(), type: entry.type, params: initialParams(entry.params) };
    return { model: insertAction(model, zone.ruleBlockId, zone.index, action), createdId: action.id };
  }
  if (source.kind !== 'rule') return null;
  const from = model.rules.findIndex((rule) => rule.id === source.id);
  if (from === -1) return null;
  // a slot index counts the gaps around every rule, the moved one included
  const to = zone.index > from ? zone.index - 1 : zone.index;
  return to === from ? null : { model: moveRule(model, source.id, to), createdId: null };
}
