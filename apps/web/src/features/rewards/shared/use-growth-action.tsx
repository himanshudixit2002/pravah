'use client';

import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useCallback, useState, useTransition, type ReactNode } from 'react';
import { type Messages } from '@/i18n/messages';
import { type ActionError, type ActionResult } from '@/lib/actions/action-result';
import { type PlanAware } from '../model/plan-aware';
import { resolveGrowthErrorMessage } from './action-errors';
import { UpgradeDialog, type UpgradeOffer } from './upgrade-dialog';

type GrowthErrorKey = keyof Messages['dashboard']['growth']['errors'];

/** The translated message for a failed growth Server Action (see `resolveGrowthErrorMessage`). */
export function useGrowthErrorMessage(): (error: ActionError) => string {
  const tErrors = useTranslations('errors');
  const tGrowth = useTranslations('dashboard.growth.errors');
  return useCallback(
    (error: ActionError) =>
      resolveGrowthErrorMessage(
        error,
        { has: (code) => tErrors.has(code as keyof Messages['errors']) },
        {
          has: (code) => tGrowth.has(code as GrowthErrorKey),
          translate: (code) => tGrowth(code as GrowthErrorKey),
        },
      ),
    [tErrors, tGrowth],
  );
}

/** How a run ended: the action's data, or nothing (failed, or the plan blocked it). */
export type RunOutcome<T> = { readonly ok: true; readonly data: T } | { readonly ok: false };

export interface GrowthActionHandlers<T> {
  /** Shown as a success toast. */
  readonly success?: string | ((data: T) => string);
  readonly onSuccess?: (data: T) => void;
  /** Replaces the default error toast. */
  readonly onError?: (error: ActionError, message: string) => void;
}

/**
 * Runs growth Server Actions from buttons, menus and dialogs: `pending` drives busy states, failures
 * end in a toast with the translated message, and a plan refusal (`PlanAware` "upgrade") opens the
 * upgrade prompt right there. Render `dialog` once in the component that uses the hook.
 */
export function useGrowthAction(orgSlug: string): {
  readonly pending: boolean;
  readonly run: <T>(
    task: () => Promise<ActionResult<T>>,
    handlers?: GrowthActionHandlers<T>,
  ) => Promise<RunOutcome<T>>;
  readonly runPlanAware: <T>(
    task: () => Promise<ActionResult<PlanAware<T>>>,
    handlers?: GrowthActionHandlers<T>,
  ) => Promise<RunOutcome<T>>;
  readonly dialog: ReactNode;
} {
  const [pending, startTransition] = useTransition();
  const [offer, setOffer] = useState<UpgradeOffer | null>(null);
  const messageFor = useGrowthErrorMessage();

  const settle = useCallback(
    <T,>(result: ActionResult<T>, handlers: GrowthActionHandlers<T>): RunOutcome<T> => {
      if (result.ok) {
        const success = handlers.success;
        if (success) toast.success(typeof success === 'function' ? success(result.data) : success);
        handlers.onSuccess?.(result.data);
        return { ok: true, data: result.data };
      }
      const message = messageFor(result.error);
      if (handlers.onError) handlers.onError(result.error, message);
      else toast.error(message);
      return { ok: false };
    },
    [messageFor],
  );

  const run = useCallback(
    <T,>(task: () => Promise<ActionResult<T>>, handlers: GrowthActionHandlers<T> = {}) =>
      new Promise<RunOutcome<T>>((resolve) => {
        startTransition(async () => {
          resolve(settle(await task(), handlers));
        });
      }),
    [settle],
  );

  const runPlanAware = useCallback(
    <T,>(task: () => Promise<ActionResult<PlanAware<T>>>, handlers: GrowthActionHandlers<T> = {}) =>
      new Promise<RunOutcome<T>>((resolve) => {
        startTransition(async () => {
          const result = await task();
          if (!result.ok) {
            resolve(settle<T>({ ok: false, error: result.error }, handlers));
            return;
          }
          const outcome = result.data;
          if (outcome.kind === 'upgrade') {
            setOffer({ prompt: outcome.prompt });
            resolve({ ok: false });
            return;
          }
          resolve(settle<T>({ ok: true, data: outcome.value }, handlers));
        });
      }),
    [settle],
  );

  return {
    pending,
    run,
    runPlanAware,
    dialog: <UpgradeDialog orgSlug={orgSlug} offer={offer} onClose={() => setOffer(null)} />,
  };
}
