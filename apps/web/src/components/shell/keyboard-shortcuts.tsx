'use client';

import { isEditableTarget } from '@/lib/keyboard';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
import { Kbd } from '@pravah/ui-web/components/kbd';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { type Messages } from '@/i18n/messages';

type ShortcutLabel = Exclude<keyof Messages['nav']['shortcuts'], 'title' | 'description'>;

/** Every global shortcut, as the help dialog lists them (palette items show their own). */
export const KEYBOARD_SHORTCUTS: readonly {
  readonly keys: string;
  readonly label: ShortcutLabel;
}[] = [
  { keys: 'mod+k', label: 'openPalette' },
  { keys: 'mod+b', label: 'toggleSidebar' },
  { keys: 'shift+?', label: 'showHelp' },
  { keys: 'escape', label: 'closeDialog' },
];

/** `?` (Shift+/ on most layouts) opens the help, unless the user is typing. */
export function isHelpShortcut(
  event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'target'>,
): boolean {
  return (
    event.key === '?' &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !isEditableTarget(event.target)
  );
}

export function useHelpShortcut(open: () => void): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isHelpShortcut(event)) {
        event.preventDefault();
        open();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);
}

export function KeyboardShortcutsDialog({
  open,
  onOpenChange,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('nav.shortcuts');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <dl className="divide-y divide-border">
          {KEYBOARD_SHORTCUTS.map((shortcut) => (
            <div key={shortcut.keys} className="flex items-center justify-between gap-4 py-3">
              <dt className="text-sm">{t(shortcut.label)}</dt>
              <dd>
                <Kbd shortcut={shortcut.keys} />
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
