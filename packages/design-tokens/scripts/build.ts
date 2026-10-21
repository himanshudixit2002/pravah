import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateTailwindPreset, generateThemeCss } from '../src/generate';
import { nativeTheme } from '../src/native-theme';
import { motion } from '../src/tokens';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
mkdirSync(dist, { recursive: true });
writeFileSync(join(dist, 'theme.css'), generateThemeCss());
writeFileSync(join(dist, 'tailwind-preset.cjs'), generateTailwindPreset());
writeFileSync(
  join(dist, 'native-theme.json'),
  JSON.stringify({ light: nativeTheme('light'), dark: nativeTheme('dark'), motion }, null, 2),
);
process.stdout.write('design-tokens: built theme.css, tailwind-preset.cjs, native-theme.json\n');
