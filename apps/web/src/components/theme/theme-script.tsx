/**
 * The key ui-web's `ThemeProvider` persists the choice under (`THEME_STORAGE_KEY`). Repeated here
 * because this file renders on the server, where values exported by a `'use client'` module are
 * client references, not strings; `theme-script.test.ts` keeps the two in sync.
 */
export const THEME_KEY = 'pravah.theme';

/**
 * Runs while the browser parses `<head>`, before the first paint: applies the stored theme (or the
 * OS preference) so dark-mode users never see a light flash. `ThemeProvider` takes over after
 * hydration with the same key. Carries the request's CSP nonce.
 */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(
  THEME_KEY,
)});var d=t==="dark"||((t===null||t==="system")&&window.matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light";r.dataset.theme=d?"dark":"light"}catch(e){}})();`;

export function ThemeScript({ nonce }: { readonly nonce: string | undefined }) {
  return <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />;
}
