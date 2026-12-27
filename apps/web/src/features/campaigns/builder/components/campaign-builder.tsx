'use client';

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { type FeatureKey } from '@pravah/kernel';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Form, useZodForm } from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@pravah/ui-web/components/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@pravah/ui-web/components/tabs';
import { toast } from '@pravah/ui-web/components/toaster';
import { CircleAlert, LayoutTemplate, Plus, Redo2, Rocket, Save, Undo2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { type CampaignStatus, type TemplateKey } from '@/features/rewards/model/contracts';
import { type GrowthFeatureMap } from '@/features/rewards/model/features';
import { growthRoutes } from '@/features/rewards/shared/routes';
import { useGrowthAction } from '@/features/rewards/shared/use-growth-action';
import {
  loadFeatureUpgradeAction,
  saveCampaignAction,
  transitionCampaignAction,
  validateRulesAction,
} from '../../server/actions';
import { zoneForAdd } from '../model/add-target';
import { builderReducer, initialBuilderState } from '../model/builder-state';
import { type BuilderCatalog } from '../model/catalog';
import { applyDrop, decodeSource, decodeZone, type DragSource } from '../model/drop';
import { fromRuleSet, toRuleSet } from '../model/dsl';
import { fromServerIssues, mergeIssues, type ServerRuleIssue } from '../model/issues';
import {
  CampaignSettingsFormSchema,
  toSettingsInput,
  type CampaignSettingsForm,
} from '../model/settings-form';
import { rulesToTiers, tiersToRules, type SpendTier } from '../model/tiers';
import {
  addRule,
  createIdFactory,
  duplicateRule,
  moveRule,
  newRule,
  removeRule,
  type RulesModel,
} from '../model/tree';
import { validateModel, type BuilderIssue } from '../model/validate';
import { type BuilderOptions } from './builder-options';
import { Canvas } from './canvas';
import { Palette } from './palette';
import { PreviewPanel } from './preview-panel';
import { PropertiesPanel } from './properties-panel';
import { SettingsPanel } from './settings-panel';
import { TierHelperDialog } from './tier-helper-dialog';
import { useBuilderText } from './use-builder-text';
import { useGrowthFormErrors } from '@/features/rewards/shared/use-growth-form-errors';

export interface CampaignBuilderProps {
  readonly orgSlug: string;
  /** The campaign being edited, or null for a new one. */
  readonly campaign: {
    readonly id: string;
    readonly version: number;
    readonly status: CampaignStatus;
  } | null;
  readonly templateKey: TemplateKey | null;
  readonly initialRules: unknown;
  readonly initialSettings: CampaignSettingsForm;
  readonly catalog: BuilderCatalog;
  readonly options: BuilderOptions;
  readonly features: GrowthFeatureMap;
  readonly currency: string;
  readonly businessName: string;
  /** May activate (`campaign.publish`). */
  readonly canPublish: boolean;
  /** Settings can change (draft or paused, and `campaign.manage`). */
  readonly editable: boolean;
}

const LIVE_VALIDATION_DELAY_MS = 700;

interface ServerCheck {
  readonly snapshot: RulesModel;
  readonly issues: readonly ServerRuleIssue[];
  readonly features: readonly string[];
}

/** Pointer first (precise), then the nearest slot (keyboard dragging has no pointer). */
const collision: CollisionDetection = (args) => {
  const within = pointerWithin(args);
  return within.length > 0 ? within : closestCenter(args);
};

/**
 * The visual campaign builder: a palette of conditions, rewards and logic blocks, a canvas of rule
 * cards (drag and drop with dnd-kit, keyboard included), a properties panel generated from each
 * strategy's parameter spec, a live preview of what customers see, and the settings tabs. Problems
 * show next to their block as you type (the builder's own checks plus the server's `ValidateRules`),
 * and plan limits surface as upgrade prompts the moment they are hit.
 */
export default function CampaignBuilder({
  orgSlug,
  campaign,
  templateKey,
  initialRules,
  initialSettings,
  catalog,
  options,
  features,
  currency,
  businessName,
  canPublish,
  editable,
}: CampaignBuilderProps) {
  const t = useTranslations('dashboard.growth.builder');
  const router = useRouter();
  const newId = useRef(createIdFactory('b')).current;
  const parsed = useMemo(() => fromRuleSet(initialRules, newId), [initialRules, newId]);
  const [state, dispatch] = useReducer(builderReducer, parsed.model, initialBuilderState);
  const [savedModel, setSavedModel] = useState<RulesModel>(parsed.model);
  // the campaign as last saved: a new campaign gets its id on the first save
  const [current, setCurrent] = useState(campaign);
  const [serverCheck, setServerCheck] = useState<ServerCheck | null>(null);
  const [activeSource, setActiveSource] = useState<DragSource | null>(null);
  const [tiersOpen, setTiersOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [tab, setTab] = useState('rules');
  const text = useBuilderText(options, currency);
  const translateError = useGrowthFormErrors();
  const { pending, runPlanAware, dialog } = useGrowthAction(orgSlug);
  const form = useZodForm({ schema: CampaignSettingsFormSchema, defaultValues: initialSettings });
  const readOnly = !editable;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor),
  );

  const { model, selectedId } = state;
  const clientIssues = useMemo(() => validateModel(model, catalog), [model, catalog]);
  const issues: readonly BuilderIssue[] = useMemo(
    () => mergeIssues(clientIssues, serverCheck ? fromServerIssues(serverCheck.snapshot, serverCheck.issues) : []),
    [clientIssues, serverCheck],
  );
  const missingFeatures = useMemo(
    () =>
      (serverCheck?.features ?? []).filter(
        (feature): feature is FeatureKey => feature in features && features[feature as keyof GrowthFeatureMap] !== true,
      ),
    [serverCheck, features],
  );
  const dirty = model !== savedModel || form.formState.isDirty;

  // the server's ValidateRules: live, debounced, against the exact snapshot it checked
  useEffect(() => {
    if (clientIssues.length > 0) return undefined;
    const snapshot = model;
    const timer = window.setTimeout(() => {
      void validateRulesAction({ orgSlug, rules: toRuleSet(snapshot) }).then((result) => {
        if (result.ok) setServerCheck({ snapshot, issues: result.data.issues, features: result.data.features });
      });
    }, LIVE_VALIDATION_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [model, clientIssues.length, orgSlug]);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'z') return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      event.preventDefault();
      dispatch({ type: event.shiftKey ? 'redo' : 'undo' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const edit = (next: RulesModel, select?: string | null) =>
    dispatch(select === undefined ? { type: 'edit', model: next } : { type: 'edit', model: next, select });

  const lockedFeature = (feature: FeatureKey) =>
    void runPlanAware(() => loadFeatureUpgradeAction({ orgSlug, feature }));

  const add = (source: DragSource) => {
    let current = model;
    if (current.rules.length === 0) current = addRule(current, newRule(current, t('defaultRuleName'), newId));
    const zone = zoneForAdd(current, selectedId, source);
    if (!zone) return;
    const result = applyDrop(current, source, zone, catalog, newId);
    if (result) edit(result.model, result.createdId);
    setPaletteOpen(false);
  };

  const onDragStart = (event: DragStartEvent) => setActiveSource(decodeSource(event.active.id));
  const onDragEnd = (event: DragEndEvent) => {
    setActiveSource(null);
    const source = decodeSource(event.active.id);
    const zone = event.over ? decodeZone(event.over.id) : null;
    if (!source || !zone || readOnly) return;
    const result = applyDrop(model, source, zone, catalog, newId);
    if (result) edit(result.model, result.createdId ?? undefined);
  };

  const applyTiers = (tiers: readonly SpendTier[]) => {
    const rules = tiersToRules(tiers, newId);
    edit({ rules: [...rules] }, rules[0]?.id ?? null);
  };

  const firstProblem = () => {
    const issue = issues.find((candidate) => candidate.nodeId !== null);
    if (issue?.nodeId) dispatch({ type: 'select', id: issue.nodeId });
    setTab('rules');
    toast.error(t('fixProblems', { count: issues.length }));
  };

  const save = async (values: CampaignSettingsForm, then?: 'activate'): Promise<void> => {
    if (clientIssues.length > 0) {
      firstProblem();
      return;
    }
    const snapshot = model;
    const settings = toSettingsInput(values, toRuleSet(snapshot), currency);
    const result = await runPlanAware(() =>
      saveCampaignAction(
        current
          ? { orgSlug, campaignId: current.id, expectedVersion: current.version, settings }
          : { orgSlug, templateKey: templateKey ?? undefined, settings },
      ),
    );
    if (!result.ok) return;
    const outcome = result.data;
    if (outcome.status === 'invalid') {
      setServerCheck({ snapshot, issues: outcome.issues, features: [] });
      firstProblem();
      return;
    }
    const created = current === null;
    setCurrent({ id: outcome.campaignId, version: outcome.version, status: current?.status ?? 'draft' });
    setSavedModel(snapshot);
    form.reset(values);
    if (created) {
      // stay on this screen (an upgrade prompt may be open) but make a reload open the saved draft
      window.history.replaceState(null, '', growthRoutes.editCampaign(orgSlug, outcome.campaignId));
    }
    if (then === 'activate') {
      const activated = await runPlanAware(
        () =>
          transitionCampaignAction({
            orgSlug,
            campaignId: outcome.campaignId,
            expectedVersion: outcome.version,
            event: 'activate',
          }),
        { success: t('activated') },
      );
      if (activated.ok) router.push(growthRoutes.campaign(orgSlug, outcome.campaignId));
      return;
    }
    toast.success(t('saved'));
    if (!created) router.refresh();
  };

  const name = form.watch('name');
  const perCustomerLimit = form.watch('perCustomerLimit');
  const terms = form.watch('terms');
  const currentTiers = useMemo(() => rulesToTiers(model), [model]);

  const palette = (
    <Palette catalog={catalog} text={text} features={features} disabled={readOnly} onAdd={add} onLocked={lockedFeature} />
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="sticky top-0 z-10 -mx-4 flex flex-col gap-3 border-b bg-background/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:flex-row lg:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Input
            {...form.register('name')}
            aria-label={t('nameLabel')}
            placeholder={t('namePlaceholder')}
            disabled={readOnly}
            className="h-11 min-w-0 flex-1 font-display text-lg font-semibold"
          />
          {current ? <Badge variant="secondary">{t(`status.${current.status}`)}</Badge> : <Badge variant="outline">{t('newBadge')}</Badge>}
          {dirty ? <span className="hidden text-xs text-muted-foreground sm:inline">{t('unsaved')}</span> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="icon" aria-label={t('undo')} disabled={state.past.length === 0 || readOnly} onClick={() => dispatch({ type: 'undo' })}>
            <Undo2 />
          </Button>
          <Button variant="ghost" size="icon" aria-label={t('redo')} disabled={state.future.length === 0 || readOnly} onClick={() => dispatch({ type: 'redo' })}>
            <Redo2 />
          </Button>
          <Button variant="outline" leadingIcon={<LayoutTemplate />} disabled={readOnly} onClick={() => setTiersOpen(true)}>
            {t('tierHelper')}
          </Button>
          <Button
            variant="outline"
            leadingIcon={<Save />}
            loading={pending}
            disabled={readOnly}
            onClick={() => void form.handleSubmit((values) => save(values), () => setTab('settings'))()}
          >
            {t('saveDraft')}
          </Button>
          {canPublish && (current === null || current.status === 'draft' || current.status === 'scheduled') ? (
            <Button
              leadingIcon={<Rocket />}
              loading={pending}
              disabled={readOnly}
              onClick={() => void form.handleSubmit((values) => save(values, 'activate'), () => setTab('settings'))()}
            >
              {t('saveAndActivate')}
            </Button>
          ) : null}
        </div>
      </div>

      {readOnly ? <p className="rounded-lg bg-muted p-3 text-sm">{t('readOnly')}</p> : null}
      {parsed.problems.length > 0 ? (
        <p role="alert" className="rounded-lg bg-warning/15 p-3 text-sm">{t('unreadable', { count: parsed.problems.length })}</p>
      ) : null}
      {missingFeatures.length > 0 ? (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-accent/40 bg-accent/10 p-3 text-sm">
          <CircleAlert aria-hidden="true" className="size-4 text-accent" />
          <span className="flex-1">{t('needsUpgrade')}</span>
          {missingFeatures.map((feature) => (
            <Button key={feature} size="sm" variant="accent" onClick={() => lockedFeature(feature)}>
              {t('seeUpgrade')}
            </Button>
          ))}
        </div>
      ) : null}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="rules">
            {t('tabs.rules')}
            {issues.length > 0 ? <Badge variant="destructive" size="sm" className="ml-1.5">{issues.length}</Badge> : null}
          </TabsTrigger>
          <TabsTrigger value="settings">{t('tabs.settings')}</TabsTrigger>
          <TabsTrigger value="preview" className="xl:hidden">{t('tabs.preview')}</TabsTrigger>
        </TabsList>

        <TabsContent value="rules" className="mt-4">
          <DndContext
            sensors={sensors}
            collisionDetection={collision}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onDragCancel={() => setActiveSource(null)}
            accessibility={{
              screenReaderInstructions: { draggable: t('dnd.instructions') },
              announcements: {
                onDragStart: () => t('dnd.started'),
                onDragOver: ({ over }) => (over ? t('dnd.over') : t('dnd.outside')),
                onDragEnd: ({ over }) => (over ? t('dnd.dropped') : t('dnd.cancelled')),
                onDragCancel: () => t('dnd.cancelled'),
              },
            }}
          >
            <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[15rem_minmax(0,1fr)_22rem]">
              <aside className="hidden lg:block">
                <div className="sticky top-24 max-h-[calc(100dvh-8rem)] overflow-y-auto pr-1">{palette}</div>
              </aside>
              <div className="min-w-0 space-y-3">
                <Sheet open={paletteOpen} onOpenChange={setPaletteOpen}>
                  <SheetTrigger asChild>
                    <Button variant="outline" className="lg:hidden" leadingIcon={<Plus />} disabled={readOnly}>
                      {t('addBlock')}
                    </Button>
                  </SheetTrigger>
                  <SheetContent side="left" className="w-80 overflow-y-auto">
                    <SheetHeader>
                      <SheetTitle>{t('palette.title')}</SheetTitle>
                    </SheetHeader>
                    <div className="p-4">{palette}</div>
                  </SheetContent>
                </Sheet>
                <Canvas
                  model={model}
                  selectedId={selectedId}
                  issues={issues}
                  catalog={catalog}
                  text={text}
                  readOnly={readOnly}
                  onSelect={(id) => dispatch({ type: 'select', id })}
                  onAddRule={() => {
                    const rule = newRule(model, t('defaultRuleName'), newId);
                    edit(addRule(model, rule), rule.id);
                  }}
                  onDuplicateRule={(id) => {
                    const source = model.rules.find((rule) => rule.id === id);
                    const copy = duplicateRule(model, id, t('copyName', { name: source?.name ?? '' }), newId);
                    edit(copy.model, copy.copyId);
                  }}
                  onRemoveRule={(id) => edit(removeRule(model, id), null)}
                  onMoveRule={(id, toIndex) => edit(moveRule(model, id, toIndex))}
                />
                <div className="rounded-2xl border p-4 xl:hidden">
                  <PropertiesPanel
                    model={model}
                    selectedId={selectedId}
                    catalog={catalog}
                    issues={issues}
                    options={options}
                    text={text}
                    currency={currency}
                    newId={newId}
                    readOnly={readOnly}
                    onEdit={edit}
                  />
                </div>
              </div>
              <aside className="hidden xl:block">
                <div className="sticky top-24 max-h-[calc(100dvh-8rem)] space-y-4 overflow-y-auto">
                  <Tabs defaultValue="properties">
                    <TabsList variant="segment" fullWidth>
                      <TabsTrigger value="properties" className="flex-1">{t('tabs.properties')}</TabsTrigger>
                      <TabsTrigger value="preview" className="flex-1">{t('tabs.preview')}</TabsTrigger>
                    </TabsList>
                    <TabsContent value="properties" className="mt-4 rounded-2xl border p-4">
                      <PropertiesPanel
                        model={model}
                        selectedId={selectedId}
                        catalog={catalog}
                        issues={issues}
                        options={options}
                        text={text}
                        currency={currency}
                        newId={newId}
                        readOnly={readOnly}
                        onEdit={edit}
                      />
                    </TabsContent>
                    <TabsContent value="preview" className="mt-4">
                      <PreviewPanel
                        model={model}
                        catalog={catalog}
                        text={text}
                        businessName={businessName}
                        campaignName={name}
                        currency={currency}
                        perCustomerLimit={perCustomerLimit}
                        hasTerms={terms.trim() !== ''}
                      />
                    </TabsContent>
                  </Tabs>
                </div>
              </aside>
            </div>
            <DragOverlay dropAnimation={null}>
              {activeSource ? (
                <div className="rounded-lg border bg-card px-3 py-2 text-sm font-medium shadow-lg">
                  {activeSource.kind === 'palette-condition'
                    ? text.conditionLabel(activeSource.type)
                    : activeSource.kind === 'palette-action'
                      ? text.actionLabel(activeSource.type)
                      : t('dnd.moving')}
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>
        </TabsContent>

        <TabsContent value="settings" className="mt-4">
          <Form form={form} onSubmit={(values) => save(values)}>
            <SettingsPanel form={form} options={options} currency={currency} translateError={translateError} readOnly={readOnly} />
          </Form>
        </TabsContent>

        <TabsContent value="preview" className="mt-4 xl:hidden">
          <PreviewPanel
            model={model}
            catalog={catalog}
            text={text}
            businessName={businessName}
            campaignName={name}
            currency={currency}
            perCustomerLimit={perCustomerLimit}
            hasTerms={terms.trim() !== ''}
          />
        </TabsContent>
      </Tabs>

      {tiersOpen ? (
        <TierHelperDialog
          open={tiersOpen}
          onOpenChange={setTiersOpen}
          initialTiers={currentTiers}
          replacesRules={model.rules.length > 0 && currentTiers === null}
          prizes={options.prizes}
          currency={currency}
          onApply={applyTiers}
        />
      ) : null}
      {dialog}
    </div>
  );
}
