/**
 * An error toast for components on every page (public header, user menu): the toaster module
 * (sonner) loads on first use instead of shipping in every page's first-load JavaScript. Dashboard
 * components may import `toast` from `@pravah/ui-web/components/toaster` directly.
 */
export async function showErrorToast(message: string): Promise<void> {
  const { toast } = await import('@pravah/ui-web/components/toaster');
  toast.error(message);
}
