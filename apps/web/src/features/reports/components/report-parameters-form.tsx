'use client';

import { Button } from '@pravah/ui-web/components/button';
import { Checkbox } from '@pravah/ui-web/components/checkbox';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { CircleAlert, Play } from 'lucide-react';
import type { Route } from 'next';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, useTransition } from 'react';
import { type Messages } from '@/i18n/messages';
import { humanizeKey } from '@/features/accounting/model/chart-tree';
import {
  paramProblems,
  toParamQuery,
  type ParamField,
  type ParamProblem,
} from '../model/report-params';

type ParamKey = keyof Messages['dashboard']['reports']['params'];
type OptionKey = keyof Messages['dashboard']['reports']['options'];
type ProblemKey = keyof Messages['dashboard']['reports']['problems'];

const NONE = '__none__';

export interface ReportParametersFormProps {
  readonly fields: readonly ParamField[];
  readonly initialValues: Readonly<Record<string, string>>;
  readonly branches: readonly { readonly id: string; readonly name: string }[];
}

/**
 * The parameters of any registered report, one control per field of its schema. Running writes
 * the values to the URL, so the server runs the report for them and the result can be shared.
 */
export function ReportParametersForm({
  fields,
  initialValues,
  branches,
}: ReportParametersFormProps) {
  const t = useTranslations('dashboard.reports');
  const tParams = useTranslations('dashboard.reports.params');
  const tOptions = useTranslations('dashboard.reports.options');
  const tProblems = useTranslations('dashboard.reports.problems');
  const router = useRouter();
  const pathname = usePathname();
  const id = useId();
  const [values, setValues] = useState<Record<string, string>>({ ...initialValues });
  const [showProblems, setShowProblems] = useState(false);
  const [pending, startTransition] = useTransition();
  const problems = paramProblems(fields, values);
  const label = (name: string) =>
    tParams.has(name as ParamKey) ? tParams(name as ParamKey) : humanizeKey(name);
  const option = (value: string) =>
    tOptions.has(value as OptionKey) ? tOptions(value as OptionKey) : humanizeKey(value);
  const problemText = (problem: ParamProblem) =>
    tProblems.has(problem as ProblemKey) ? tProblems(problem as ProblemKey) : problem;
  const set = (name: string, value: string) =>
    setValues((current) => ({ ...current, [name]: value }));

  const run = () => {
    if (Object.keys(problems).length > 0) {
      setShowProblems(true);
      return;
    }
    const query = new URLSearchParams({ ...toParamQuery(fields, values), run: '1' });
    startTransition(() =>
      router.replace(`${pathname}?${query.toString()}` as Route, { scroll: false }),
    );
  };

  if (fields.length === 0) {
    return (
      <Button leadingIcon={<Play />} onClick={run} loading={pending}>
        {t('run')}
      </Button>
    );
  }

  return (
    <form
      noValidate
      aria-label={t('parameters')}
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        run();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {fields.map((field) => {
          const fieldId = `${id}-${field.name}`;
          const problem = showProblems ? problems[field.name] : undefined;
          const describedBy = problem ? `${fieldId}-problem` : undefined;
          const value = values[field.name] ?? '';
          return (
            <div key={field.name} className="grid content-start gap-1.5">
              {field.kind === 'boolean' ? (
                <div className="flex items-center gap-2 pt-6">
                  <Checkbox
                    id={fieldId}
                    checked={value === 'true'}
                    onCheckedChange={(checked) =>
                      set(field.name, checked === true ? 'true' : 'false')
                    }
                  />
                  <Label htmlFor={fieldId} className="font-normal">
                    {label(field.name)}
                  </Label>
                </div>
              ) : (
                <>
                  <Label htmlFor={fieldId}>
                    {label(field.name)}
                    {field.required ? <span aria-hidden="true"> *</span> : null}
                  </Label>
                  {field.kind === 'enum' || field.kind === 'branch' ? (
                    <SimpleSelect
                      id={fieldId}
                      value={value === '' ? NONE : value}
                      onValueChange={(next) => set(field.name, next === NONE ? '' : next)}
                      invalid={problem !== undefined}
                      aria-describedby={describedBy}
                      options={[
                        ...(field.required
                          ? []
                          : [
                              {
                                value: NONE,
                                label: field.kind === 'branch' ? t('allBranches') : t('any'),
                              },
                            ]),
                        ...(field.kind === 'enum'
                          ? field.options.map((candidate) => ({
                              value: candidate,
                              label: option(candidate),
                            }))
                          : branches.map((branch) => ({ value: branch.id, label: branch.name }))),
                      ]}
                    />
                  ) : (
                    <Input
                      id={fieldId}
                      type={
                        field.kind === 'date'
                          ? 'date'
                          : field.kind === 'month'
                            ? 'month'
                            : field.kind === 'integer' || field.kind === 'number'
                              ? 'number'
                              : 'text'
                      }
                      inputMode={field.kind === 'integer' ? 'numeric' : undefined}
                      min={'min' in field && field.min !== null ? field.min : undefined}
                      max={'max' in field && field.max !== null ? field.max : undefined}
                      value={value}
                      required={field.required}
                      aria-invalid={problem !== undefined}
                      aria-describedby={describedBy}
                      onChange={(event) => set(field.name, event.target.value)}
                    />
                  )}
                </>
              )}
              {problem ? (
                <p
                  id={`${fieldId}-problem`}
                  role="alert"
                  className="flex items-center gap-1.5 text-xs font-medium text-destructive"
                >
                  <CircleAlert aria-hidden="true" className="size-3.5" />
                  {problemText(problem)}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
      <Button type="submit" className="justify-self-start" leadingIcon={<Play />} loading={pending}>
        {t('run')}
      </Button>
    </form>
  );
}
