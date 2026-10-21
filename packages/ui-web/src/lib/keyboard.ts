/** Platform-aware shortcut rendering: "mod+k" -> ["⌘", "K"] on macOS, ["Ctrl", "K"] elsewhere. */
export function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

const KEY_GLYPHS: Readonly<Record<string, string>> = {
  mod: isApplePlatform() ? '⌘' : 'Ctrl',
  meta: '⌘',
  cmd: '⌘',
  ctrl: 'Ctrl',
  alt: isApplePlatform() ? '⌥' : 'Alt',
  shift: '⇧',
  enter: '↵',
  escape: 'Esc',
  esc: 'Esc',
  backspace: '⌫',
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
};

export function shortcutKeys(shortcut: string): string[] {
  return shortcut
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => KEY_GLYPHS[part.toLowerCase()] ?? part.toUpperCase());
}

/** `true` when a keydown matches a "mod+k"-style shortcut. */
export function matchesShortcut(event: KeyboardEvent, shortcut: string): boolean {
  const parts = shortcut.toLowerCase().split('+');
  const key = parts[parts.length - 1] ?? '';
  const wantsMod = parts.includes('mod');
  const wantsShift = parts.includes('shift');
  const wantsAlt = parts.includes('alt');
  const modPressed = event.metaKey || event.ctrlKey;
  return (
    event.key.toLowerCase() === key &&
    modPressed === wantsMod &&
    event.shiftKey === wantsShift &&
    event.altKey === wantsAlt
  );
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}
