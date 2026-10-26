import { type Platform as IdentityPlatform } from '@pravah/identity-access';
import * as Application from 'expo-application';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

/** What the session registry and push token rows record about this phone. */
export interface DeviceInfo {
  readonly platform: Extract<IdentityPlatform, 'android' | 'ios'>;
  /** "Samsung Galaxy A54": shown in the active sessions list and new-login alerts. */
  readonly label: string | null;
  readonly userAgent: string;
  readonly appVersion: string | null;
}

export function readDeviceInfo(): DeviceInfo {
  const label = [Device.manufacturer, Device.modelName].filter(Boolean).join(' ').trim();
  const appVersion = Application.nativeApplicationVersion;
  return {
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    label: label === '' ? null : label.slice(0, 120),
    userAgent:
      `Pravah/${appVersion ?? 'dev'} (${Device.osName ?? Platform.OS} ${Device.osVersion ?? ''})`
        .trim()
        .slice(0, 512),
    appVersion,
  };
}

/** The device's IANA zone (Asia/Kolkata in India), used as the profile default. */
export function deviceTimezone(): string | null {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return zone.length > 0 && zone.length <= 64 ? zone : null;
}
