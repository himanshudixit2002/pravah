const nativewindPreset = require('nativewind/preset');
const { platformSelect } = require('nativewind/theme');
const tokensPreset = require('@pravah/design-tokens/tailwind-preset');

/**
 * NativeWind (Tailwind 3.4) config. Tokens come from @pravah/design-tokens; the design system's
 * sources are scanned so every class it uses compiles. `darkMode: 'class'` lets the ui-native
 * ThemeProvider override the system scheme.
 *
 * Fonts: the tokens name Inter, Manrope and JetBrains Mono, but the font files cannot be bundled
 * offline, so the token families map to the platform system fonts.
 * TODO(later-bundle-fonts): add the TTFs under assets/fonts, load them with expo-font in
 * src/app/_layout.tsx under the token names, and delete this override.
 *
 * @type {import('tailwindcss').Config}
 */
module.exports = {
  content: ['./src/**/*.{ts,tsx}', '../../packages/ui-native/src/**/*.{ts,tsx}'],
  presets: [nativewindPreset, tokensPreset],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: platformSelect({ ios: 'System', android: 'sans-serif', default: 'System' }),
        display: platformSelect({ ios: 'System', android: 'sans-serif', default: 'System' }),
        mono: platformSelect({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
      },
    },
  },
  plugins: [],
};
