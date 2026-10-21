/**
 * Whether a `sharedTransitionTag` will do anything. Reanimated 4 keeps shared element transitions
 * behind the static `ENABLE_SHARED_ELEMENT_TRANSITIONS` flag (off by default) and ignores the tag
 * natively while it is off, so callers fall back to their entrance animation instead of rendering
 * with no transition at all. An empty tag is treated as absent, as Reanimated does.
 */
export function shouldUseSharedTransition(
  tag: string | undefined,
  nativeTransitionsEnabled: boolean,
): boolean {
  return nativeTransitionsEnabled && tag !== undefined && tag !== '';
}
