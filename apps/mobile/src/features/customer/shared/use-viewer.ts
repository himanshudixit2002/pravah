import { type ActorContext } from '@pravah/kernel';
import { useAuth } from '@/providers/AuthProvider';
import { ANONYMOUS } from '../data/query-keys';

export interface Viewer {
  readonly signedIn: boolean;
  /** Null for visitors (and while a second factor is still owed). */
  readonly userId: string | null;
  /** The cache key part for reads: the user id, or `anonymous` for public data. */
  readonly key: string;
  /** A fresh personal context per call (customer screens never act for an organization). */
  readonly actor: () => ActorContext;
}

/** Who is looking at a customer or public screen. */
export function useViewer(): Viewer {
  const { status, session, personalContext } = useAuth();
  const userId = status === 'signedIn' ? (session?.user.id ?? null) : null;
  return {
    signedIn: userId !== null,
    userId,
    key: userId ?? ANONYMOUS,
    actor: personalContext,
  };
}
