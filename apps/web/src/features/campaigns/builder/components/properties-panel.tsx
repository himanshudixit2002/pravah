'use client';

import { Button } from '@pravah/ui-web/components/button';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { NumberInput } from '@pravah/ui-web/components/number-input';
import { Switch } from '@pravah/ui-web/components/switch';
import { Ban, Layers, MousePointerClick, Trash } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type ReactNode } from 'react';
import {
  findAction as findActionEntry,
  findCondition as findConditionEntry,
  plainParams,
  rangeKindOf,
  type BuilderCatalog,
  type ParamSpec,
} from '../model/catalog';
import {
  findAction,
  findCondition,
  findRule,
  isGroup,
  removeAction,
  removeCondition,
  removeRule,
  setGroupKind,
  sortByPriority,
  unwrapNot,
  updateActionParams,
  updateLeafParams,
  updateRule,
  wrapInNot,
  type IdFactory,
  type RulesModel,
} from '../model/tree';
import { type BuilderIssue } from '../model/validate';
import { type BuilderOptions } from './builder-options';
import { IssueList } from './issue-list';
import { ParamField } from './param-field';
import { RangeField } from './range-field';
import { type BuilderText } from './use-builder-text';
import { actionMeta, conditionMeta } from './vocabulary';

export interface PropertiesPanelProps {
  readonly model: RulesModel;
  readonly selectedId: string | null;
  readonly catalog: BuilderCatalog;
  readonly issues: readonly BuilderIssue[];
  readonly options: BuilderOptions;
  readonly text: BuilderText;
  readonly currency: string;
  readonly newId: IdFactory;
  readonly readOnly: boolean;
  readonly onEdit: (model: RulesModel, select?: string | null) => void;
}

function Section({ title, children }: { readonly title: ReactNode; readonly children: ReactNode }) {
  return (
    <section className="space-y-4">
      <h3 className="font-display text-base font-semibold">{title}</h3>
      {children}
    </section>
  );
}

interface ParamsEditorProps {
  readonly nodeId: string;
  readonly nodeType: string;
  readonly spec: ParamSpec;
  readonly params: Readonly<Record<string, unknown>>;
  readonly issues: readonly BuilderIssue[];
  readonly options: BuilderOptions;
  readonly text: BuilderText;
  readonly currency: string;
  readonly readOnly: boolean;
  readonly onChange: (params: Readonly<Record<string, unknown>>) => void;
}

function ParamsEditor({
  nodeId,
  nodeType,
  spec,
  params,
  issues,
  options,
  text,
  currency,
  readOnly,
  onChange,
}: ParamsEditorProps) {
  const t = useTranslations('dashboard.growth.builder.properties');
  const rangeKind = rangeKindOf(spec);
  const rangeIssues = issues.filter(
    (issue) => issue.nodeId === nodeId && issue.param !== undefined && ['gte', 'gt', 'lte', 'lt'].includes(issue.param),
  );
  const fields = plainParams(spec);
  if (rangeKind === null && fields.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('noSettings')}</p>;
  }
  return (
    <fieldset disabled={readOnly} className="space-y-4">
      {rangeKind !== null ? (
        <div className="space-y-2">
          <Label htmlFor={`${nodeId}-range`}>{t('range')}</Label>
          <RangeField
            key={nodeId}
            id={`${nodeId}-range`}
            kind={rangeKind}
            spec={spec}
            params={params}
            currency={currency}
            invalid={rangeIssues.length > 0}
            describedBy={rangeIssues.length > 0 ? `${nodeId}-range-issues` : undefined}
            onChange={(bounds) => onChange({ ...params, ...bounds })}
          />
          <IssueList id={`${nodeId}-range-issues`} issues={rangeIssues} text={text} />
        </div>
      ) : null}
      {fields.map(([name, definition]) => {
        const fieldIssues = issues.filter((issue) => issue.nodeId === nodeId && issue.param === name);
        const fieldId = `${nodeId}-${name}`;
        return (
          <div key={name} className="space-y-2">
            <Label htmlFor={fieldId} hint={definition.optional ? t('optional') : undefined}>
              {text.paramLabel(name)}
            </Label>
            <ParamField
              id={fieldId}
              nodeType={nodeType}
              name={name}
              definition={definition}
              value={params[name]}
              onChange={(value) => onChange({ ...params, [name]: value })}
              options={options}
              text={text}
              currency={currency}
              invalid={fieldIssues.length > 0}
              describedBy={fieldIssues.length > 0 ? `${fieldId}-issues` : undefined}
            />
            <IssueList id={`${fieldId}-issues`} issues={fieldIssues} text={text} />
          </div>
        );
      })}
    </fieldset>
  );
}

/**
 * The right-hand panel: the settings of whatever is selected on the canvas. Rules get their name,
 * rank and "stop here" switch; groups switch between all and any or become an exclusion; conditions
 * and rewards get the form their strategy's parameter spec describes.
 */
export function PropertiesPanel({
  model,
  selectedId,
  catalog,
  issues,
  options,
  text,
  currency,
  newId,
  readOnly,
  onEdit,
}: PropertiesPanelProps) {
  const t = useTranslations('dashboard.growth.builder.properties');
  if (selectedId === null) {
    return (
      <div className="flex flex-col items-center gap-3 px-4 py-10 text-center text-sm text-muted-foreground">
        <MousePointerClick aria-hidden="true" className="size-6" />
        <p>{t('nothingSelected')}</p>
      </div>
    );
  }
  const ownIssues = issues.filter((issue) => issue.nodeId === selectedId && issue.param === undefined);

  const rule = findRule(model, selectedId);
  if (rule) {
    const fieldIssue = (param: string) =>
      issues.filter((issue) => issue.nodeId === rule.id && issue.param === param);
    return (
      <Section title={t('ruleTitle')}>
        <fieldset disabled={readOnly} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor={`${rule.id}-name`}>{t('ruleName')}</Label>
            <Input
              id={`${rule.id}-name`}
              value={rule.name}
              maxLength={catalog.limits.maxNameLength}
              aria-invalid={fieldIssue('name').length > 0 || undefined}
              onChange={(event) => onEdit(updateRule(model, rule.id, { name: event.target.value }))}
            />
            <IssueList id={`${rule.id}-name-issues`} issues={fieldIssue('name')} text={text} />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${rule.id}-priority`}>{t('priority')}</Label>
            <NumberInput
              id={`${rule.id}-priority`}
              value={rule.priority}
              min={catalog.limits.minPriority}
              max={catalog.limits.maxPriority}
              precision={0}
              stepper
              onValueChange={(value) =>
                onEdit(sortByPriority(updateRule(model, rule.id, { priority: value ?? 0 })))
              }
            />
            <p className="text-xs text-muted-foreground">{t('priorityHint')}</p>
            <IssueList id={`${rule.id}-priority-issues`} issues={fieldIssue('priority')} text={text} />
          </div>
          <Switch
            checked={rule.stopProcessing}
            onCheckedChange={(checked) => onEdit(updateRule(model, rule.id, { stopProcessing: checked }))}
            label={t('stopProcessing')}
            description={t('stopProcessingHint')}
          />
          <p className="text-xs text-muted-foreground">{t('ruleId', { id: rule.ruleId })}</p>
          <IssueList id={`${rule.id}-issues`} issues={[...ownIssues, ...fieldIssue('id')]} text={text} />
          <Button
            variant="outline"
            leadingIcon={<Trash />}
            onClick={() => onEdit(removeRule(model, rule.id), null)}
          >
            {t('deleteRule')}
          </Button>
        </fieldset>
      </Section>
    );
  }

  const condition = findCondition(model, selectedId);
  if (condition && (isGroup(condition) || condition.kind === 'not')) {
    return (
      <Section title={isGroup(condition) ? t('groupTitle') : t('notTitle')}>
        <fieldset disabled={readOnly} className="space-y-4">
          {isGroup(condition) ? (
            <div role="radiogroup" aria-label={t('groupKind')} className="grid grid-cols-2 gap-2">
              {(['all', 'any'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  role="radio"
                  aria-checked={condition.kind === kind}
                  onClick={() => onEdit(setGroupKind(model, condition.id, kind))}
                  className="rounded-lg border p-3 text-left text-sm transition-colors aria-checked:border-primary aria-checked:bg-primary/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <span className="block font-medium">{t(`kinds.${kind}.label`)}</span>
                  <span className="block text-xs text-muted-foreground">{t(`kinds.${kind}.description`)}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t('notDescription')}</p>
          )}
          <IssueList id={`${condition.id}-issues`} issues={ownIssues} text={text} />
          <div className="flex flex-wrap gap-2">
            {isGroup(condition) ? (
              <Button variant="outline" leadingIcon={<Ban />} onClick={() => onEdit(wrapInNot(model, condition.id, newId))}>
                {t('exclude')}
              </Button>
            ) : (
              <Button variant="outline" leadingIcon={<Layers />} onClick={() => onEdit(unwrapNot(model, condition.id))}>
                {t('include')}
              </Button>
            )}
            <Button variant="outline" leadingIcon={<Trash />} onClick={() => onEdit(removeCondition(model, condition.id), null)}>
              {t('delete')}
            </Button>
          </div>
        </fieldset>
      </Section>
    );
  }

  if (condition && condition.kind === 'leaf') {
    const entry = findConditionEntry(catalog, condition.type);
    const Icon = conditionMeta(condition.type).icon;
    return (
      <Section
        title={
          <span className="flex items-center gap-2">
            <Icon aria-hidden="true" className="size-4 text-primary" />
            {text.conditionLabel(condition.type)}
          </span>
        }
      >
        <p className="text-sm text-muted-foreground">{text.conditionDescription(condition.type)}</p>
        <IssueList id={`${condition.id}-issues`} issues={ownIssues} text={text} />
        {entry ? (
          <ParamsEditor
            nodeId={condition.id}
            nodeType={condition.type}
            spec={entry.params}
            params={condition.params}
            issues={issues}
            options={options}
            text={text}
            currency={currency}
            readOnly={readOnly}
            onChange={(params) => onEdit(updateLeafParams(model, condition.id, params))}
          />
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={readOnly} leadingIcon={<Ban />} onClick={() => onEdit(wrapInNot(model, condition.id, newId))}>
            {t('exclude')}
          </Button>
          <Button variant="outline" disabled={readOnly} leadingIcon={<Trash />} onClick={() => onEdit(removeCondition(model, condition.id), null)}>
            {t('delete')}
          </Button>
        </div>
      </Section>
    );
  }

  const found = findAction(model, selectedId);
  if (found) {
    const { action } = found;
    const entry = findActionEntry(catalog, action.type);
    const Icon = actionMeta(action.type).icon;
    return (
      <Section
        title={
          <span className="flex items-center gap-2">
            <Icon aria-hidden="true" className="size-4 text-accent" />
            {text.actionLabel(action.type)}
          </span>
        }
      >
        <p className="text-sm text-muted-foreground">{text.actionDescription(action.type)}</p>
        <IssueList id={`${action.id}-issues`} issues={ownIssues} text={text} />
        {entry ? (
          <ParamsEditor
            nodeId={action.id}
            nodeType={action.type}
            spec={entry.params}
            params={action.params}
            issues={issues}
            options={options}
            text={text}
            currency={currency}
            readOnly={readOnly}
            onChange={(params) => onEdit(updateActionParams(model, action.id, params))}
          />
        ) : null}
        <Button variant="outline" disabled={readOnly} leadingIcon={<Trash />} onClick={() => onEdit(removeAction(model, action.id), null)}>
          {t('delete')}
        </Button>
      </Section>
    );
  }
  return null;
}
