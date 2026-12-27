/**
 * Toasts for public pages, loading the toaster module (sonner) on first use so it stays out of
 * the pages' first-load JavaScript (see `src/lib/toast-on-demand.ts`, the shell's error variant).
 */
export const notify = {
  async success(message: string): Promise<void> {
    const { toast } = await import('@pravah/ui-web/components/toaster');
    toast.success(message);
  },
  async error(message: string): Promise<void> {
    const { toast } = await import('@pravah/ui-web/components/toaster');
    toast.error(message);
  },
};
