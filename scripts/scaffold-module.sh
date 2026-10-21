#!/usr/bin/env bash
# Creates the skeleton of a bounded-context module package.
set -euo pipefail
name="$1"
desc="$2"
dir="packages/modules/$name"
mkdir -p "$dir/src/domain" "$dir/src/application" "$dir/src/infrastructure" "$dir/src/contracts"
cat > "$dir/package.json" <<JSON
{
  "name": "@pravah/$name",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "description": "$desc",
  "exports": {
    ".": {
      "types": "./src/index.ts",
      "default": "./src/index.ts"
    }
  },
  "scripts": {
    "typecheck": "tsc --noEmit",
    "lint": "eslint . --max-warnings 0",
    "test": "vitest run"
  },
  "dependencies": {
    "@pravah/events": "workspace:*",
    "@pravah/kernel": "workspace:*",
    "@supabase/supabase-js": "catalog:",
    "zod": "catalog:"
  },
  "devDependencies": {
    "@pravah/config": "workspace:*",
    "@pravah/testing": "workspace:*",
    "@vitest/coverage-v8": "catalog:",
    "fast-check": "catalog:",
    "typescript": "catalog:",
    "vitest": "catalog:"
  }
}
JSON
cat > "$dir/tsconfig.json" <<JSON
{
  "extends": "@pravah/config/tsconfig/library.json",
  "include": ["src", "vitest.config.ts", "eslint.config.js"]
}
JSON
cat > "$dir/eslint.config.js" <<JS
import { moduleConfig } from '@pravah/config/eslint';

export default moduleConfig({ tsconfigRootDir: import.meta.dirname });
JS
cat > "$dir/vitest.config.ts" <<TS
import { libraryConfig } from '@pravah/config/vitest';

export default libraryConfig();
TS
cat > "$dir/src/index.ts" <<TS
/**
 * @pravah/$name public API. Other modules import only from this file.
 * $desc
 */
export const MODULE_NAME = '$name' as const;
TS
cat > "$dir/src/index.test.ts" <<TS
import { describe, expect, it } from 'vitest';
import { MODULE_NAME } from './index';

describe('$name module', () => {
  it('exposes its name', () => {
    expect(MODULE_NAME).toBe('$name');
  });
});
TS
touch "$dir/src/domain/.gitkeep" "$dir/src/application/.gitkeep" "$dir/src/infrastructure/.gitkeep" "$dir/src/contracts/.gitkeep"
echo "scaffolded $dir"
