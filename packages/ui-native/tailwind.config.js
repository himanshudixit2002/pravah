import preset from '@pravah/design-tokens/tailwind-preset';

/**
 * Tailwind 3 config for NativeWind. The app extends `content` with its own screens; this file keeps
 * the package's own class names discoverable when the app points at `packages/ui-native/src`.
 * @type {import('tailwindcss').Config}
 */
export default {
  presets: [preset],
  content: ['./src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: { extend: {} },
  plugins: [],
};
