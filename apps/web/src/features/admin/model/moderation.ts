import {
  REASON_MAX_LENGTH,
  REASON_MIN_LENGTH,
  type DecideModerationInput,
} from '@pravah/platform-admin';
import { z } from 'zod';

/**
 * The moderation decision as the admin picks it (hide, remove or dismiss) and as the module takes
 * it (`actioned` with an action, or `dismissed` without one). Hiding or removing tells the business
 * why, so it needs a note; a dismissal may carry one.
 */
export const MODERATION_CHOICES = ['hide', 'remove', 'dismiss'] as const;
export type ModerationChoice = (typeof MODERATION_CHOICES)[number];

export const ModerationDecisionFormSchema = z
  .object({
    choice: z.enum(MODERATION_CHOICES),
    note: z.string().trim().max(REASON_MAX_LENGTH),
  })
  .superRefine((value, issues) => {
    if (value.choice !== 'dismiss' && value.note.length < REASON_MIN_LENGTH) {
      issues.addIssue({ code: 'custom', path: ['note'], message: 'NOTE_REQUIRED' });
    }
  });

export type ModerationDecisionFormValues = z.input<typeof ModerationDecisionFormSchema>;

export function noteRequired(choice: ModerationChoice): boolean {
  return choice !== 'dismiss';
}

export function moderationDecisionInput(
  caseId: string,
  choice: ModerationChoice,
  note: string,
): DecideModerationInput {
  const trimmed = note.trim();
  const text = trimmed.length > 0 ? trimmed : null;
  if (choice === 'dismiss') return { caseId, outcome: 'dismissed', action: null, note: text };
  return { caseId, outcome: 'actioned', action: choice, note: text };
}
