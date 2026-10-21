import { cleanDeviceLabel, type UserSession } from './user-session';

/** A device label not seen for this long counts as a new device again. Mirrored in `identity_record_login`. */
export const NEW_DEVICE_WINDOW_DAYS = 30;

export function normalizeDeviceLabel(label: string | null | undefined): string {
  return (cleanDeviceLabel(label) ?? '').toLowerCase();
}

export interface NewDeviceCheck {
  readonly supabaseSessionId: string;
  readonly deviceLabel: string | null;
  readonly now: Date;
}

/**
 * New-login alert rule. Re-recording a session that is already known is a touch, never new. Any
 * other row (active or revoked) with the same normalised label seen inside the window means the
 * device is familiar. The very first login of an account is "new" by this rule, as the brief asks.
 */
export function detectNewDevice(existing: readonly UserSession[], check: NewDeviceCheck): boolean {
  if (existing.some((s) => s.props.supabaseSessionId === check.supabaseSessionId)) return false;
  const label = normalizeDeviceLabel(check.deviceLabel);
  const windowStart = check.now.getTime() - NEW_DEVICE_WINDOW_DAYS * 86_400_000;
  return !existing.some(
    (s) =>
      normalizeDeviceLabel(s.props.deviceLabel) === label &&
      s.props.lastSeenAt.getTime() >= windowStart,
  );
}
