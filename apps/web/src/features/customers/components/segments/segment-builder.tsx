'use client';

import { type SegmentFactName, type SegmentOp } from '@pravah/customers';
import { Button } from '@pravah/ui-web/components/button';
import { IconButton } from '@pravah/ui-web/components/icon-button';
import { Input } from '@pravah/ui-web/components/input';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { ListPlus, Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/cn';
import {
  appendChild,
  changeFact,
  factKind,
  FACT_NAMES,
  isListOp,
  isMoneyFact,
  newGroup,
  newRule,
  opsFor,
  removeNode,
  updateNode,
  type BuilderGroup,
  type BuilderIssue,
  type BuilderNode,
  type BuilderRule,
  type MatchMode,
  type NodeIds,
} from '../../model/segment-builder';

/** Op symbols as message keys (`>=` cannot be a readable key). */
const OP_KEYS = {
  '=': 'eq',
  '!=': 'ne',
  '>': 'gt',
  '>=': 'gte',
  '<': 'lt',
  '<=': 'lte',
  in: 'in',
  not_in: 'notIn',
  contains: 'contains',
  not_contains: 'notContains',
  contains_any: 'containsAny',
} as const satisfies Record<SegmentOp, string>;

/** The UI keeps nesting shallow: groups inside the root, and one more level inside those. */
const MAX_UI_DEPTH = 3;

export interface SegmentBuilderProps {
  readonly value: BuilderGroup;
  readonly onChange: (next: BuilderGroup) => void;
  readonly ids: NodeIds;
  readonly issues: readonly BuilderIssue[];
  readonly disabled?: boolean;
}

/**
 * Conditions as rows ("Lifetime spend ≥ ₹10,000", "City is one of Pune, Mumbai") inside groups
 * that match all or any of their rows. Edits are immutable tree updates; the editor turns the tree
 * into the module's DSL and previews it.
 */
export function SegmentBuilder({ value, onChange, ids, issues, disabled = false }: SegmentBuilderProps) {
  return (
    <GroupEditor
      group={value}
      root={value}
      depth={1}
      onRootChange={onChange}
      ids={ids}
      issues={issues}
      disabled={disabled}
    />
  );
}

interface GroupEditorProps {
  readonly group: BuilderGroup;
  readonly root: BuilderGroup;
  readonly depth: number;
  readonly onRootChange: (next: BuilderGroup) => void;
  readonly ids: NodeIds;
  readonly issues: readonly BuilderIssue[];
  readonly disabled: boolean;
  readonly onRemove?: () => void;
}

function GroupEditor({
  group,
  root,
  depth,
  onRootChange,
  ids,
  issues,
  disabled,
  onRemove,
}: GroupEditorProps) {
  const t = useTranslations('dashboard.customers.segments.builder');
  const groupIssue = issues.find((issue) => issue.nodeId === group.id);
  const setMatch = (match: MatchMode) =>
    onRootChange(updateNode(root, group.id, (node) => (node.kind === 'group' ? { ...node, match } : node)));
  const replace = (id: string, next: BuilderNode) =>
    onRootChange(updateNode(root, id, () => next));

  return (
    <fieldset
      className={cn(
        'grid gap-3 rounded-xl border border-border p-3',
        depth > 1 && 'bg-muted/30',
        groupIssue && 'border-destructive/50',
      )}
    >
      <legend className="sr-only">{t('group')}</legend>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>{t('match')}</span>
        <SimpleSelect
          aria-label={t('match')}
          value={group.match}
          onValueChange={(match) => setMatch(match === 'any' ? 'any' : 'all')}
          disabled={disabled}
          size="sm"
          className="w-28"
          options={[
            { value: 'all', label: t('all') },
            { value: 'any', label: t('any') },
          ]}
        />
        <span>{t('ofTheseConditions')}</span>
        {onRemove ? (
          <IconButton
            variant="ghost"
            size="sm"
            className="ml-auto"
            label={t('removeGroup')}
            onClick={onRemove}
            disabled={disabled}
          >
            <X />
          </IconButton>
        ) : null}
      </div>
      <ul className="grid gap-2">
        {group.children.map((child) => (
          <li key={child.id}>
            {child.kind === 'group' ? (
              <GroupEditor
                group={child}
                root={root}
                depth={depth + 1}
                onRootChange={onRootChange}
                ids={ids}
                issues={issues}
                disabled={disabled}
                onRemove={() => onRootChange(removeNode(root, child.id))}
              />
            ) : (
              <RuleEditor
                rule={child}
                issue={issues.find((issue) => issue.nodeId === child.id)}
                disabled={disabled}
                onChange={(next) => replace(child.id, next)}
                onRemove={() => onRootChange(removeNode(root, child.id))}
              />
            )}
          </li>
        ))}
      </ul>
      {groupIssue ? (
        <p role="alert" className="text-sm text-destructive">
          {t(`issues.${groupIssue.code}`)}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          leadingIcon={<Plus />}
          disabled={disabled}
          onClick={() => onRootChange(appendChild(root, group.id, newRule(ids)))}
        >
          {t('addCondition')}
        </Button>
        {depth < MAX_UI_DEPTH ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            leadingIcon={<ListPlus />}
            disabled={disabled}
            onClick={() =>
              onRootChange(
                appendChild(root, group.id, newGroup(ids, group.match === 'all' ? 'any' : 'all')),
              )
            }
          >
            {t('addGroup')}
          </Button>
        ) : null}
      </div>
    </fieldset>
  );
}

function RuleEditor({
  rule,
  issue,
  disabled,
  onChange,
  onRemove,
}: {
  readonly rule: BuilderRule;
  readonly issue: BuilderIssue | undefined;
  readonly disabled: boolean;
  readonly onChange: (next: BuilderRule) => void;
  readonly onRemove: () => void;
}) {
  const t = useTranslations('dashboard.customers.segments.builder');
  const kind = factKind(rule.fact);
  const valueLabel = t('value');
  const errorId = issue ? `${rule.id}-error` : undefined;

  return (
    <div className="grid gap-1">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <SimpleSelect
          aria-label={t('fact')}
          value={rule.fact}
          disabled={disabled}
          onValueChange={(fact) => onChange(changeFact(rule, fact as SegmentFactName))}
          className="sm:w-56"
          options={FACT_NAMES.map((fact) => ({ value: fact, label: t(`facts.${fact}`) }))}
        />
        {kind === 'boolean' ? (
          <SimpleSelect
            aria-label={valueLabel}
            value={rule.value === 'false' ? 'false' : 'true'}
            disabled={disabled}
            onValueChange={(value) => onChange({ ...rule, value })}
            className="sm:w-40"
            options={[
              { value: 'true', label: t('yes') },
              { value: 'false', label: t('no') },
            ]}
          />
        ) : (
          <>
            <SimpleSelect
              aria-label={t('operator')}
              value={rule.op}
              disabled={disabled}
              onValueChange={(op) => onChange({ ...rule, op: op as SegmentOp })}
              className="sm:w-44"
              options={opsFor(rule.fact).map((op) => ({ value: op, label: t(`ops.${OP_KEYS[op]}`) }))}
            />
            <div className="relative flex-1">
              {isMoneyFact(rule.fact) ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground"
                >
                  ₹
                </span>
              ) : null}
              <Input
                aria-label={valueLabel}
                aria-invalid={issue ? true : undefined}
                aria-describedby={errorId}
                value={rule.value}
                disabled={disabled}
                inputMode={kind === 'number' ? 'decimal' : 'text'}
                className={isMoneyFact(rule.fact) ? 'pl-7' : undefined}
                placeholder={
                  isListOp(rule.op)
                    ? t('listPlaceholder')
                    : kind === 'number'
                      ? t(`placeholders.${rule.fact}`)
                      : t('textPlaceholder')
                }
                onChange={(event) => onChange({ ...rule, value: event.target.value })}
              />
            </div>
          </>
        )}
        <IconButton
          variant="ghost"
          size="sm"
          label={t('removeCondition')}
          onClick={onRemove}
          disabled={disabled}
        >
          <X />
        </IconButton>
      </div>
      {issue ? (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {t(`issues.${issue.code}`)}
        </p>
      ) : null}
    </div>
  );
}
