/** Platform-aware shortcut rendering: "mod+k" -> ["⌘", "K"] on macOS, ["Ctrl", "K"] elsewhere. */
export function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

function glyphsFor(apple: boolean): Readonly<Record<string, string>> {
  return {
    mod: apple ? '⌘' : 'Ctrl',
    meta: '⌘',
    cmd: '⌘',
    ctrl: 'Ctrl',
    alt: apple ? '⌥' : 'Alt',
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
}

const APPLE_GLYPHS = glyphsFor(true);
const OTHER_GLYPHS = glyphsFor(false);

/**
 * Splits a "mod+k" shortcut into key caps. The platform is read when called, not when the module
 * loads; pass `apple` explicitly to render for a known platform (the server renders non-Apple).
 */
export function shortcutKeys(shortcut: string, apple: boolean = isApplePlatform()): string[] {
  const glyphs = apple ? APPLE_GLYPHS : OTHER_GLYPHS;
  return shortcut
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => glyphs[part.toLowerCase()] ?? part.toUpperCase());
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
