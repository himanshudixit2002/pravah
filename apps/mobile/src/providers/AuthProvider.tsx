import {
  IdentityErrors,
  isLocale,
  type AuthSessionDto,
  type SignInMethod,
  type VerifyOtpInput,
} from '@pravah/identity-access';
import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { deviceTimezone, readDeviceInfo } from '../lib/device';
import { createActorContext, statusForSession, type AuthStatus } from '../lib/session';
import { USER_SCOPED_KEYS } from '../lib/storage-keys';
import { useContainer } from './ContainerProvider';

export type OtpChannel = 'phone' | 'email';

/** A code was sent and the verify screen is waiting for it. Kept in memory, never in the URL. */
export interface PendingOtp {
  readonly channel: OtpChannel;
  /** E.164 phone number or normalised email address. */
  readonly destination: string;
  readonly sentAt: number;
}

export interface AuthContextValue {
  readonly status: AuthStatus;
  readonly session: AuthSessionDto | null;
  readonly pendingOtp: PendingOtp | null;
  readonly requestOtp: (channel: OtpChannel, destination: string) => AsyncResult<void>;
  readonly resendOtp: () => AsyncResult<void>;
  readonly verifyOtp: (code: string) => AsyncResult<void>;
  readonly verifyTotp: (code: string) => AsyncResult<void>;
  readonly cancelOtp: () => void;
  readonly signOut: () => Promise<void>;
  /** Work that must run while the session is still valid (unregistering the push token). */
  readonly addSignOutTask: (task: () => Promise<void>) => () => void;
  /** A context for the signed-in person outside any organization (customer mode, profile). */
  readonly personalContext: () => ActorContext;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const SIGN_IN_METHOD: Record<OtpChannel, SignInMethod> = {
  phone: 'phone_otp',
  email: 'magic_link',
};

interface AuthState {
  readonly status: AuthStatus;
  readonly session: AuthSessionDto | null;
}

export interface AuthProviderProps {
  readonly children: ReactNode;
  /** Clears user data held outside storage (the query cache) after sign-out. */
  readonly onSignedOut?: (() => void) | undefined;
}

/**
 * Owns the session: loads it from SecureStore at launch, follows provider events (refresh,
 * revocation), runs the OTP and TOTP flows through identity-access and records the device after
 * sign-in. The root navigator guards its routes on `status`.
 */
export function AuthProvider({ children, onSignedOut }: AuthProviderProps) {
  const container = useContainer();
  const { i18n } = useTranslation();
  const [state, setState] = useState<AuthState>({ status: 'loading', session: null });
  const [pendingOtp, setPendingOtp] = useState<PendingOtp | null>(null);
  const signOutTasks = useRef(new Set<() => Promise<void>>());

  const contextFor = useCallback(
    (session: AuthSessionDto | null) =>
      createActorContext(container, { session, membership: null }),
    [container],
  );

  const applySession = useCallback(
    (session: AuthSessionDto | null) => {
      setState({ session, status: statusForSession(session) });
      container.errorReporter.setUser(session?.user.id ?? null);
    },
    [container],
  );

  const readSession = useCallback(async (): Promise<AuthSessionDto | null> => {
    const result = await container.identity.auth.getCurrentSession.execute({}, contextFor(null));
    if (result.ok) return result.value;
    // An expired token that cannot refresh offline lands here; the provider's refresh timer
    // emits an auth event once it succeeds, which reads the session again.
    container.logger.warn('session could not be loaded', { code: result.error.code });
    return null;
  }, [container, contextFor]);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      void readSession().then((session) => {
        if (active) applySession(session);
      });
    };
    refresh();
    const unsubscribe = container.authEvents.subscribe(refresh);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [applySession, container, readSession]);

  const recordSignIn = useCallback(
    async (session: AuthSessionDto, channel: OtpChannel) => {
      const ctx = contextFor(session);
      const device = readDeviceInfo();
      const timezone = deviceTimezone();
      const registered = await container.identity.registerUser.execute(
        {
          method: SIGN_IN_METHOD[channel],
          ...(isLocale(i18n.language) ? { locale: i18n.language } : {}),
          ...(timezone === null ? {} : { timezone }),
        },
        ctx,
      );
      if (!registered.ok) {
        container.logger.warn('profile registration failed', { code: registered.error.code });
      }
      const recorded = await container.identity.recordLogin.execute(
        {
          supabaseSessionId: session.sessionId,
          deviceLabel: device.label,
          platform: device.platform,
          userAgent: device.userAgent,
          ipAddress: null,
        },
        ctx,
      );
      if (!recorded.ok) {
        container.logger.warn('login could not be recorded', { code: recorded.error.code });
      }
    },
    [container, contextFor, i18n],
  );

  const requestOtp = useCallback(
    async (channel: OtpChannel, destination: string): AsyncResult<void> => {
      const ctx = contextFor(null);
      const sent =
        channel === 'phone'
          ? await container.identity.auth.sendPhoneOtp.execute({ phone: destination }, ctx)
          : await container.identity.auth.sendEmailOtp.execute({ email: destination }, ctx);
      if (!sent.ok) return sent;
      setPendingOtp({ channel, destination, sentAt: container.clock.now().getTime() });
      container.analytics.track('sign_in_requested', {
        method: channel === 'phone' ? 'phone_otp' : 'email_otp',
      });
      return ok();
    },
    [container, contextFor],
  );

  const resendOtp = useCallback(async (): AsyncResult<void> => {
    if (pendingOtp === null) return err(IdentityErrors.OtpExpired());
    return requestOtp(pendingOtp.channel, pendingOtp.destination);
  }, [pendingOtp, requestOtp]);

  const verifyOtp = useCallback(
    async (code: string): AsyncResult<void> => {
      if (pendingOtp === null) return err(IdentityErrors.OtpExpired());
      const input: VerifyOtpInput =
        pendingOtp.channel === 'phone'
          ? { type: 'sms', phone: pendingOtp.destination, token: code }
          : { type: 'email', email: pendingOtp.destination, token: code };
      const verified = await container.identity.auth.verifyOtp.execute(input, contextFor(null));
      if (!verified.ok) return verified;
      const session = verified.value;
      setPendingOtp(null);
      applySession(session);
      container.analytics.identify(session.user.id);
      container.analytics.track('sign_in_completed', {
        method: pendingOtp.channel === 'phone' ? 'phone_otp' : 'email_otp',
      });
      // Registration and the device row must not delay the first screen; failures are logged.
      void recordSignIn(session, pendingOtp.channel);
      return ok();
    },
    [applySession, container, contextFor, pendingOtp, recordSignIn],
  );

  const verifyTotp = useCallback(
    async (code: string): AsyncResult<void> => {
      const ctx = contextFor(state.session);
      const factors = await container.identity.auth.listMfaFactors.execute({}, ctx);
      if (!factors.ok) return factors;
      const totp = factors.value.find(
        (factor) => factor.type === 'totp' && factor.status === 'verified',
      );
      if (totp === undefined) return err(IdentityErrors.MfaFactorNotFound());
      const verified = await container.identity.auth.verifyTotp.execute(
        { factorId: totp.id, code },
        ctx,
      );
      if (!verified.ok) return verified;
      applySession(verified.value);
      container.analytics.track('two_factor_completed', {});
      return ok();
    },
    [applySession, container, contextFor, state.session],
  );

  const signOut = useCallback(async () => {
    const session = state.session;
    for (const task of signOutTasks.current) {
      try {
        await task();
      } catch (error) {
        container.errorReporter.capture(error, { during: 'sign-out task' });
      }
    }
    const signedOut = await container.identity.auth.signOut.execute(
      { scope: 'local', supabaseSessionId: session?.sessionId ?? null },
      contextFor(session),
    );
    if (!signedOut.ok) {
      container.logger.warn('provider sign-out failed', { code: signedOut.error.code });
    }
    await Promise.all(USER_SCOPED_KEYS.map((key) => container.storage.removeItem(key)));
    onSignedOut?.();
    setPendingOtp(null);
    applySession(null);
    container.analytics.track('sign_out', {});
    container.analytics.reset();
  }, [applySession, container, contextFor, onSignedOut, state.session]);

  const addSignOutTask = useCallback((task: () => Promise<void>) => {
    const tasks = signOutTasks.current;
    tasks.add(task);
    return () => {
      tasks.delete(task);
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status: state.status,
      session: state.session,
      pendingOtp,
      requestOtp,
      resendOtp,
      verifyOtp,
      verifyTotp,
      cancelOtp: () => {
        setPendingOtp(null);
      },
      signOut,
      addSignOutTask,
      personalContext: () => contextFor(state.session),
    }),
    [
      addSignOutTask,
      contextFor,
      pendingOtp,
      requestOtp,
      resendOtp,
      signOut,
      state,
      verifyOtp,
      verifyTotp,
    ],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthContextValue {
  const value = use(AuthContext);
  if (value === null) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}
