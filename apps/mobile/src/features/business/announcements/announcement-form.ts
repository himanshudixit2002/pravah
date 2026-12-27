import {
  type AnnouncementAudience,
  type ComposeAnnouncementInput,
} from '../data/gateways/announcements';

export const TITLE_MAX = 120;
export const BODY_MAX = 2000;

/** When to publish: now, or after a delay (a relative time needs no timezone arithmetic). */
export const SCHEDULE_OPTIONS = ['now', 'inOneHour', 'inThreeHours', 'tomorrow'] as const;
export type ScheduleOption = (typeof SCHEDULE_OPTIONS)[number];

const DELAYS_MS: Readonly<Record<ScheduleOption, number>> = {
  now: 0,
  inOneHour: 60 * 60 * 1000,
  inThreeHours: 3 * 60 * 60 * 1000,
  tomorrow: 24 * 60 * 60 * 1000,
};

export interface AnnouncementForm {
  readonly title: string;
  readonly body: string;
  readonly audience: AnnouncementAudience;
  readonly segmentId: string | null;
  readonly schedule: ScheduleOption;
}

export type AnnouncementProblem =
  'titleRequired' | 'titleTooLong' | 'bodyRequired' | 'bodyTooLong' | 'segmentRequired';

export type AnnouncementCheck =
  | { readonly ok: true; readonly input: ComposeAnnouncementInput }
  | { readonly ok: false; readonly problems: readonly AnnouncementProblem[] };

/** Checks the composer and builds marketplace's input; segment audiences need a segment. */
export function checkAnnouncement(
  form: AnnouncementForm,
  now: Date,
  idempotencyKey: string,
): AnnouncementCheck {
  const title = form.title.trim();
  const body = form.body.trim();
  const problems: AnnouncementProblem[] = [];
  if (title === '') problems.push('titleRequired');
  if (title.length > TITLE_MAX) problems.push('titleTooLong');
  if (body === '') problems.push('bodyRequired');
  if (body.length > BODY_MAX) problems.push('bodyTooLong');
  if (form.audience === 'segment' && form.segmentId === null) problems.push('segmentRequired');
  if (problems.length > 0) return { ok: false, problems };
  const delay = DELAYS_MS[form.schedule];
  return {
    ok: true,
    input: {
      idempotencyKey,
      title,
      body,
      audience: form.audience,
      segmentId: form.audience === 'segment' ? form.segmentId : null,
      scheduledFor: delay === 0 ? null : new Date(now.getTime() + delay).toISOString(),
    },
  };
}
