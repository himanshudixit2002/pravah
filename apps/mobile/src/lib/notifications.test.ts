import { CommonErrors, MemoryLogger, err, ok, type AsyncResult } from '@pravah/kernel';
import { createDeepLinkConfig } from './deeplinks';
import { InMemoryKeyValueStorage } from './key-value-storage';
import {
  PUSH_PROMPT_COOLDOWN_MS,
  PushRegistrar,
  notificationIntentFromData,
  readPromptDismissedAt,
  recordPromptDismissed,
  shouldOfferPushPrompt,
  toPushPermission,
  type PermissionSnapshot,
  type PushPlatformApi,
} from './notifications';
import { STORAGE_KEYS } from './storage-keys';

const ORDER = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';
const NOTIFICATION = 'aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee';
const TOKEN = 'ExponentPushToken[abc123]';

const granted: PermissionSnapshot = { status: 'granted', granted: true, canAskAgain: true };

function fakeApi(permission: PermissionSnapshot = granted) {
  let rotate: (() => void) | null = null;
  const api: PushPlatformApi & { rotate: () => void } = {
    getPermissionsAsync: () => Promise.resolve(permission),
    requestPermissionsAsync: () => Promise.resolve(permission),
    getExpoPushTokenAsync: () => Promise.resolve({ data: TOKEN }),
    addPushTokenListener: (listener) => {
      rotate = listener;
      return {
        remove: () => {
          rotate = null;
        },
      };
    },
    rotate: () => rotate?.(),
  };
  return api;
}

function registrar(api: PushPlatformApi, projectId: string | null = 'project') {
  const register = jest.fn((): AsyncResult<unknown> => Promise.resolve(ok({})));
  const unregister = jest.fn((): AsyncResult<unknown> => Promise.resolve(ok({ removed: true })));
  const storage = new InMemoryKeyValueStorage();
  const instance = new PushRegistrar({
    api,
    projectId,
    platform: 'android',
    deviceId: null,
    appVersion: '0.1.0',
    storage,
    register,
    unregister,
    logger: new MemoryLogger(),
  });
  return { instance, register, unregister, storage };
}

describe('push permission', () => {
  it('reads the OS answer, treating a dialog that can still be shown as undetermined', () => {
    expect(toPushPermission(granted)).toBe('granted');
    expect(toPushPermission({ status: 'denied', granted: false, canAskAgain: false })).toBe(
      'denied',
    );
    expect(toPushPermission({ status: 'denied', granted: false, canAskAgain: true })).toBe(
      'undetermined',
    );
  });

  it('offers the explanation only when never asked and not dismissed within a week', () => {
    const now = 10 * PUSH_PROMPT_COOLDOWN_MS;
    expect(shouldOfferPushPrompt({ permission: 'undetermined', dismissedAt: null, now })).toBe(
      true,
    );
    expect(
      shouldOfferPushPrompt({ permission: 'undetermined', dismissedAt: now - 1000, now }),
    ).toBe(false);
    expect(
      shouldOfferPushPrompt({
        permission: 'undetermined',
        dismissedAt: now - PUSH_PROMPT_COOLDOWN_MS,
        now,
      }),
    ).toBe(true);
    expect(shouldOfferPushPrompt({ permission: 'granted', dismissedAt: null, now })).toBe(false);
  });

  it('remembers when the prompt was dismissed', async () => {
    const storage = new InMemoryKeyValueStorage();
    expect(await readPromptDismissedAt(storage)).toBeNull();
    await recordPromptDismissed(storage, 1234);
    expect(await readPromptDismissedAt(storage)).toBe(1234);
  });
});

describe('notificationIntentFromData', () => {
  const config = createDeepLinkConfig('https://pravah.example');

  it('reads the deep link and the inbox id the notifications module sends', () => {
    expect(
      notificationIntentFromData(
        { deepLink: `/orders/${ORDER}`, notificationId: NOTIFICATION },
        config,
      ),
    ).toEqual({ target: { kind: 'order', orderId: ORDER }, notificationId: NOTIFICATION });
  });

  it('ignores missing or malformed fields', () => {
    expect(notificationIntentFromData(undefined, config)).toEqual({
      target: null,
      notificationId: null,
    });
    expect(notificationIntentFromData({ deepLink: 42, notificationId: 'x' }, config)).toEqual({
      target: null,
      notificationId: null,
    });
  });
});

describe('PushRegistrar', () => {
  it('registers the Expo token for the signed-in user and remembers it', async () => {
    const { instance, register, storage } = registrar(fakeApi());

    expect(await instance.sync()).toBe('registered');
    expect(register).toHaveBeenCalledWith({
      token: TOKEN,
      platform: 'android',
      deviceId: null,
      appVersion: '0.1.0',
    });
    expect(await storage.getItem(STORAGE_KEYS.pushToken)).toBe(TOKEN);
  });

  it('does nothing without permission or without an EAS project id', async () => {
    const denied = registrar(fakeApi({ status: 'denied', granted: false, canAskAgain: false }));
    expect(await denied.instance.sync()).toBe('permission-missing');
    expect(denied.register).not.toHaveBeenCalled();

    const noProject = registrar(fakeApi(), null);
    expect(await noProject.instance.sync()).toBe('unavailable');
  });

  it('reports a failed registration without remembering the token', async () => {
    const setup = registrar(fakeApi());
    setup.register.mockResolvedValueOnce(err(CommonErrors.Unexpected()));

    expect(await setup.instance.sync()).toBe('failed');
    expect(await setup.storage.getItem(STORAGE_KEYS.pushToken)).toBeNull();
  });

  it('re-registers when the OS rotates the token and stops when unsubscribed', async () => {
    const api = fakeApi();
    const { instance, register } = registrar(api);
    const stop = instance.watchTokenRotation();

    api.rotate();
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
    stop();
    api.rotate();

    expect(register).toHaveBeenCalledTimes(1);
  });

  it('unregisters the remembered token before sign-out', async () => {
    const { instance, unregister, storage } = registrar(fakeApi());
    await instance.sync();

    await instance.unregister();

    expect(unregister).toHaveBeenCalledWith({ token: TOKEN });
    expect(await storage.getItem(STORAGE_KEYS.pushToken)).toBeNull();
    await instance.unregister();
    expect(unregister).toHaveBeenCalledTimes(1);
  });
});
