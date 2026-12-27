'use client';

import { type JournalStatus } from '@pravah/accounting';
import { Button } from '@pravah/ui-web/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { Textarea } from '@pravah/ui-web/components/textarea';
import { Check, Undo2, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { approveJournal, rejectJournal, reverseJournal } from '../server/actions/journals';
import { isIsoDate } from '../shared/dates';
import { financePaths } from '../shared/paths';
import { useActionRunner } from '../shared/use-action';

export interface JournalReviewActionsProps {
  readonly orgSlug: string;
  readonly journal: {
    readonly id: string;
    readonly status: JournalStatus;
    readonly version: number;
    readonly sourceType: string | null;
    readonly reversedByJournalId: string | null;
    readonly createdBy: string | null;
  };
  readonly viewerId: string;
  /** Owners hold every permission and may approve their own journals (single-person businesses). */
  readonly viewerIsOwner: boolean;
  readonly today: string;
}

/**
 * Maker-checker and correction actions on one journal: post a draft, approve or send back a
 * journal waiting for approval (never by its author unless an owner), reverse a posted journal.
 */
export function JournalReviewActions({
  orgSlug,
  journal,
  viewerId,
  viewerIsOwner,
  today,
}: JournalReviewActionsProps) {
  const t = useTranslations('dashboard.accounting.journals.review');
  const router = useRouter();
  const { pending, run } = useActionRunner();
  const [dialog, setDialog] = useState<'reject' | 'reverse' | null>(null);
  const ownJournal = journal.createdBy === viewerId && !viewerIsOwner;
  const reviewable = journal.status === 'draft' || journal.status === 'pending_approval';
  const reversible = journal.status === 'posted' && journal.reversedByJournalId === null;
  if (!reviewable && !reversible) return null;

  return (
    <div className="flex flex-wrap gap-2">
      {reviewable ? (
        <Button
          leadingIcon={<Check />}
          loading={pending && dialog === null}
          disabled={pending || (journal.status === 'pending_approval' && ownJournal)}
          title={journal.status === 'pending_approval' && ownJournal ? t('ownJournal') : undefined}
          onClick={() =>
            run(
              () =>
                approveJournal({
                  orgSlug,
                  input: { journalId: journal.id, expectedVersion: journal.version },
                }),
              { success: journal.status === 'draft' ? t('postedToast') : t('approvedToast') },
            )
          }
        >
          {journal.status === 'draft' ? t('post') : t('approve')}
        </Button>
      ) : null}
      {journal.status === 'pending_approval' ? (
        <Button
          variant="outline"
          leadingIcon={<X />}
          disabled={pending}
          onClick={() => setDialog('reject')}
        >
          {t('reject')}
        </Button>
      ) : null}
      {reversible ? (
        <Button
          variant="outline"
          leadingIcon={<Undo2 />}
          disabled={pending}
          onClick={() => setDialog('reverse')}
        >
          {t('reverse')}
        </Button>
      ) : null}
      <ReasonDialog
        open={dialog !== null}
        mode={dialog ?? 'reject'}
        today={today}
        busy={pending}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        onSubmit={(reason, date) => {
          if (dialog === 'reject') {
            run(
              () =>
                rejectJournal({
                  orgSlug,
                  input: { journalId: journal.id, expectedVersion: journal.version, reason },
                }),
              { success: t('rejectedToast'), onSuccess: () => setDialog(null) },
            );
          } else {
            run(
              () =>
                reverseJournal({
                  orgSlug,
                  input: { journalId: journal.id, reason, journalDate: date },
                }),
              {
                success: t('reversedToast'),
                onSuccess: (reversal) => {
                  setDialog(null);
                  router.push(financePaths(orgSlug).accounting.journal(reversal.id));
                },
              },
            );
          }
        }}
      />
    </div>
  );
}

function ReasonDialog({
  open,
  mode,
  today,
  busy,
  onOpenChange,
  onSubmit,
}: {
  readonly open: boolean;
  readonly mode: 'reject' | 'reverse';
  readonly today: string;
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmit: (reason: string, date: string) => void;
}) {
  const t = useTranslations('dashboard.accounting.journals.review');
  const id = useId();
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(today);
  const valid = reason.trim().length > 0 && (mode === 'reject' || isIsoDate(date));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{mode === 'reject' ? t('rejectTitle') : t('reverseTitle')}</DialogTitle>
          <DialogDescription>
            {mode === 'reject' ? t('rejectDescription') : t('reverseDescription')}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) onSubmit(reason.trim(), date);
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-reason`}>{t('reason')}</Label>
            <Textarea
              id={`${id}-reason`}
              value={reason}
              maxLength={300}
              required
              onChange={(event) => setReason(event.target.value)}
            />
          </div>
          {mode === 'reverse' ? (
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-date`}>{t('reversalDate')}</Label>
              <Input
                id={`${id}-date`}
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              variant={mode === 'reverse' ? 'destructive' : 'default'}
              disabled={!valid}
              loading={busy}
            >
              {mode === 'reject' ? t('reject') : t('reverse')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
