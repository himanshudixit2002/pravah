'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type PlanDto } from '@pravah/billing-plans';
import { FEATURE_KEYS, LIMIT_KEYS, type FeatureKey } from '@pravah/kernel';
import { Button } from '@pravah/ui-web/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import { Checkbox } from '@pravah/ui-web/components/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
import {
  Form,
  FormField,
  FormItem,
  FormMessage,
  FormRootMessage,
  useWatch,
} from '@pravah/ui-web/components/form';
import { NumberInput } from '@pravah/ui-web/components/number-input';
import { Switch } from '@pravah/ui-web/components/switch';
import { toast } from '@pravah/ui-web/components/toaster';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useMemo, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { diffPlan, snapshotOfForm, snapshotOfPlan } from '../model/plan-diff';
import {
  EMPTY_PLAN_FORM,
  PlanFormSchema,
  formToPlanInput,
  planToFormValues,
  type PlanFormOutput,
  type PlanFormValues,
} from '../model/plan-form';
import { savePlan } from '../server/actions/plans';
import { applyAdminActionError } from '../shared/apply-action-error';
import { MoneyField, NumberField, SwitchField, TextField, TextareaField } from '../shared/fields';
import { KEYED_ERRORS, useAdminFormErrors } from '../shared/form-errors';
import { adminPaths } from '../shared/paths';
import { useResolveActionError } from '../shared/use-admin-action';
import { PlanDiffList } from './plan-diff-list';

const FORM_FIELDS = [
  'code',
  'name',
  'description',
  'priceMonth.amount',
  'priceYear.amount',
  'trialDays',
  'features',
  'isPublic',
  'sortOrder',
] as const;

function isFormField(path: string): path is (typeof FORM_FIELDS)[number] {
  return (FORM_FIELDS as readonly string[]).includes(path);
}

/** Server paths (`priceMonth`, `limits.products`) mapped to the form's fields. */
function formPath(path: string): string | null {
  if (path === 'priceMonth' || path === 'priceYear') return `${path}.amount`;
  return path || null;
}

function EditorSection({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-5">{children}</CardContent>
    </Card>
  );
}

/**
 * Creates or edits a plan: prices, trial, limits (a number or unlimited), features and whether it
 * shows on the pricing page. Edits show what changes as you type, and saving asks to confirm the
 * changes, flagging the ones that are worse for current subscribers.
 */
export function PlanEditor({ plan }: { readonly plan: PlanDto | null }) {
  const t = useTranslations('admin.plans.editor');
  const tDiff = useTranslations('admin.plans.diff');
  const tFeatures = useTranslations('dashboard.features');
  const tLimits = useTranslations('dashboard.limits');
  const tActions = useTranslations('common.actions');
  const formErrors = useAdminFormErrors();
  const resolve = useResolveActionError();
  const router = useRouter();
  const [reviewing, setReviewing] = useState(false);
  const initial = useMemo(() => (plan ? planToFormValues(plan) : EMPTY_PLAN_FORM), [plan]);
  const form = useForm<PlanFormValues, unknown, PlanFormOutput>({
    resolver: zodResolver(PlanFormSchema, KEYED_ERRORS),
    defaultValues: initial,
    mode: 'onTouched',
  });
  // Every field has a default, so the watched values are complete (RHF types them as partial).
  const watched = useWatch({ control: form.control }) as PlanFormValues;
  const changes = useMemo(
    () => (plan ? diffPlan(snapshotOfPlan(plan), snapshotOfForm({ ...initial, ...watched })) : []),
    [plan, initial, watched],
  );

  const save = async (values: PlanFormOutput) => {
    const result = await savePlan(formToPlanInput(values));
    setReviewing(false);
    if (!result.ok) {
      applyAdminActionError(form.setError, resolve(result.error), {
        fields: isFormField,
        mapPath: formPath,
      });
      return;
    }
    toast.success(
      plan ? t('saved', { plan: result.data.name }) : t('created', { plan: result.data.name }),
    );
    router.push(adminPaths.plans());
  };

  const onSubmit = async (values: PlanFormOutput) => {
    if (!plan) {
      await save(values);
      return;
    }
    if (changes.length === 0) {
      toast.info(t('noChanges'));
      return;
    }
    setReviewing(true);
  };

  return (
    <Form form={form} onSubmit={onSubmit} className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="grid content-start gap-6">
        <EditorSection title={t('sections.basics')}>
          <div className="grid gap-5 md:grid-cols-2">
            <TextField<PlanFormValues>
              control={form.control}
              name="code"
              label={t('code')}
              description={t('codeHint')}
              disabled={plan !== null}
              autoComplete="off"
              spellCheck={false}
              maxLength={32}
            />
            <TextField<PlanFormValues>
              control={form.control}
              name="name"
              label={t('name')}
              maxLength={80}
            />
          </div>
          <TextareaField<PlanFormValues>
            control={form.control}
            name="description"
            label={t('description')}
            maxLength={500}
          />
        </EditorSection>

        <EditorSection title={t('sections.prices')}>
          <div className="grid gap-5 md:grid-cols-3">
            <MoneyField<PlanFormValues>
              control={form.control}
              name="priceMonth.amount"
              label={t('priceMonth')}
            />
            <MoneyField<PlanFormValues>
              control={form.control}
              name="priceYear.amount"
              label={t('priceYear')}
            />
            <NumberField<PlanFormValues>
              control={form.control}
              name="trialDays"
              label={t('trialDays')}
              description={t('trialDaysHint')}
              min={0}
              max={365}
            />
          </div>
        </EditorSection>

        <EditorSection title={t('sections.limits')}>
          <ul className="grid gap-4 md:grid-cols-2">
            {LIMIT_KEYS.map((key) => (
              <li key={key}>
                <FormField
                  control={form.control}
                  name={`limits.${key}`}
                  render={({ field }) => {
                    const value = typeof field.value === 'number' ? field.value : null;
                    return (
                      <FormItem>
                        <fieldset className="grid gap-2">
                          <legend className="text-sm font-medium">{tLimits(key)}</legend>
                          <div className="flex items-center gap-3">
                            <NumberInput
                              aria-label={t('limitLabel', { limit: tLimits(key) })}
                              className="max-w-36"
                              value={value}
                              disabled={value === null}
                              min={0}
                              precision={0}
                              onValueChange={(next) => field.onChange(next ?? 0)}
                              onBlur={field.onBlur}
                            />
                            <Switch
                              label={t('unlimited')}
                              checked={value === null}
                              onCheckedChange={(unlimited) => field.onChange(unlimited ? null : 0)}
                            />
                          </div>
                        </fieldset>
                        <FormMessage t={formErrors} />
                      </FormItem>
                    );
                  }}
                />
              </li>
            ))}
          </ul>
        </EditorSection>

        <EditorSection title={t('sections.features')}>
          <FormField
            control={form.control}
            name="features"
            render={({ field }) => {
              const chosen = new Set<FeatureKey>(Array.isArray(field.value) ? field.value : []);
              const toggle = (feature: FeatureKey, on: boolean) => {
                const next = new Set(chosen);
                if (on) next.add(feature);
                else next.delete(feature);
                field.onChange(FEATURE_KEYS.filter((key) => next.has(key)));
              };
              return (
                <FormItem>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {FEATURE_KEYS.map((feature) => (
                      <li key={feature}>
                        <Checkbox
                          label={tFeatures(feature)}
                          checked={chosen.has(feature)}
                          onCheckedChange={(checked) => toggle(feature, checked === true)}
                        />
                      </li>
                    ))}
                  </ul>
                  <FormMessage t={formErrors} />
                </FormItem>
              );
            }}
          />
        </EditorSection>

        <EditorSection title={t('sections.visibility')}>
          <SwitchField<PlanFormValues>
            control={form.control}
            name="isPublic"
            label={t('isPublic')}
            description={t('isPublicHint')}
          />
          <NumberField<PlanFormValues>
            control={form.control}
            name="sortOrder"
            label={t('sortOrder')}
            description={t('sortOrderHint')}
            min={0}
            max={1000}
            className="max-w-xs"
          />
        </EditorSection>
      </div>

      <aside className="grid content-start gap-4 xl:sticky xl:top-20 xl:self-start">
        {plan ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {tDiff('title')}
                {changes.length > 0 ? (
                  <span className="ml-2 text-sm font-normal text-muted-foreground">
                    {tDiff('summary', { count: changes.length })}
                  </span>
                ) : null}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <PlanDiffList changes={changes} />
            </CardContent>
          </Card>
        ) : null}
        <FormRootMessage />
        <Button type="submit" fullWidth loading={form.formState.isSubmitting && !reviewing}>
          {plan ? t('review') : t('create')}
        </Button>
      </aside>

      {plan ? (
        <Dialog open={reviewing} onOpenChange={setReviewing}>
          <DialogContent size="lg" closeLabel={tActions('close')}>
            <DialogHeader>
              <DialogTitle>{tDiff('reviewTitle', { plan: plan.name })}</DialogTitle>
              <DialogDescription>{tDiff('reviewDescription')}</DialogDescription>
            </DialogHeader>
            <div className="max-h-[50dvh] overflow-y-auto">
              <PlanDiffList changes={changes} />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setReviewing(false)}>
                {tActions('cancel')}
              </Button>
              <Button
                type="button"
                loading={form.formState.isSubmitting}
                onClick={() => void form.handleSubmit(save)()}
              >
                {tDiff('confirm')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </Form>
  );
}
