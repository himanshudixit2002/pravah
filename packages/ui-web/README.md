# @pravah/ui-web

The web design system for Pravah: shadcn-style components on Radix primitives, themed with
`@pravah/design-tokens`, animated with Motion. Consumed just-in-time from `src/index.ts`.

## Setup

```css
/* apps/web/src/app/globals.css */
@import '@pravah/ui-web/styles.css';
```

```tsx
// app/layout.tsx
import { MotionProvider, ThemeProvider, Toaster, TooltipProvider } from '@pravah/ui-web';

<ThemeProvider>
  <MotionProvider>
    <TooltipProvider>{children}</TooltipProvider>
    <Toaster />
  </MotionProvider>
</ThemeProvider>;
```

`ThemeProvider` toggles `.dark` on `<html>` and persists through a `StorageAdapter`
(localStorage by default; pass `memoryStorage()` in tests). Add a blocking inline script in the
root layout that reads `pravah.theme` to avoid a flash before hydration.

## Usage

```tsx
import { Button, DataTable, Form, MoneyInput, createDataTableColumns, toast } from '@pravah/ui-web';

const col = createDataTableColumns<Invoice>();
const columns = col.columns([
  col.accessor('number', { header: 'Invoice' }),
  col.accessor('total', { header: 'Total', cell: (info) => <Money value={info.getValue()} /> }),
]);

<DataTable columns={columns} data={invoices} getRowId={(row) => row.id} enableRowSelection virtualize />;
```

- Money fields report minor units as strings (`"12345650"` = ₹1,23,456.50) and render with
  `<Money value={...} />`, which calls the kernel `Money.format()`.
- Forms: `useZodForm({ schema })` + `Form`, `FormField`, `FormItem`, `FormLabel`, `FormControl`,
  `FormMessage`. Pass `t` to `FormMessage` and `applyDomainError(form, error, t)` to translate
  stable `DomainError` codes and schema messages written as keys (`"NAME_TOO_SHORT"`).
- Every component accepts a `labels` prop (partial) with English defaults declared once per file.
  Nothing user-facing is hard-coded inline, so apps feed `next-intl` strings straight in.
- Keyboard shortcuts: `useCommandPaletteHotkey(open)` (mod+k) and the sidebar's mod+b. Shortcut
  strings such as `"mod+s"` render as platform key caps through `<Kbd shortcut />`.

## Playground

`playgroundCatalog` lists every component in every state:

```tsx
import { playgroundCatalog, playgroundGroups } from '@pravah/ui-web';

{playgroundCatalog.map((entry) =>
  entry.states.map((state) => (
    <>
      <div className="bg-background p-6">{state.render()}</div>
      <div className="dark bg-background p-6">{state.render()}</div>
    </>
  )),
)}
```

Render each state twice, once inside a `.dark` container, to review both themes side by side.

## Motion rules

1. Only `transform` and `opacity` animate. No width/height/color keyframes in components; CSS
   transitions on colors are limited to hover and focus feedback.
2. Every animation respects `prefers-reduced-motion`. Motion components read `useReducedMotion()`
   and CSS animations use `motion-safe:`; reduced motion means instant state changes, never a
   missing state.
3. `MotionProvider` mounts `LazyMotion` with `domAnimation` in strict mode: components use `m.*`,
   never `motion.*`. Pass `features="max"` on routes that use `SharedLayoutCard` (`layoutId`), it
   lazy-loads `domMax`.
4. Durations, easings, springs and stagger values come from the tokens via `src/motion/presets.ts`
   (`transitions`, `springs`, `fadeIn`, `rise`, `scaleIn`, `staggerContainer`, `staggerItem`,
   `hoverLift`, `pressScale`, `slide`).
5. Heavy code loads on demand: `fireConfetti()` imports `canvas-confetti` on first use.
6. Signature moments (`VoucherCard`, `ScratchCard`, `SpinWheel`, `LiveDrawReveal`) never decide
   outcomes on the client: the server passes the winning index or the prize; the component only
   animates to it and announces the result through `aria-live`.

## Accessibility

- Radix primitives for focus management, roving tabindex and ARIA; focus-visible rings use the
  `ring` token.
- 44px targets on touch: on coarse pointers (`pointer-coarse:` variants) buttons, inputs, select
  and combobox triggers, menu/select/command items, calendar days and the number-input steppers
  grow to at least 44px (`src/lib/touch-target.ts`); `lg` sizes and the labelled checkbox/radio/
  switch rows are 44px everywhere. Small overlay controls (chip remove, toast close, slider thumb)
  keep their visual size and extend their hit area to 44px with a pseudo-element (`touchHalo`).
  On fine pointers the defaults stay compact (`md` 40px, `sm` 32px).
- `Calendar` moves real DOM focus with the arrow keys (roving tabindex, `role="row"` weeks), and
  `NumberInput` keeps partial input such as `1.` or `-` while typing, normalising on blur.
- Charts render a visually hidden data table; counters and toasts are polite live regions; the
  spin wheel and live draw announce results assertively.
- `ScratchCard` and `VoucherCard` have keyboard equivalents (a Reveal button, a flip button with
  `aria-pressed`), and hidden faces are `inert`.

## Verify

```sh
pnpm --filter @pravah/ui-web typecheck && pnpm --filter @pravah/ui-web lint && pnpm --filter @pravah/ui-web test
pnpm prettier --write packages/ui-web
```

Tests run in jsdom with `MotionGlobalConfig.skipAnimations = true` (see `vitest.setup.ts`) so
animated components settle instantly; `CountdownTimer` and `useTicker` take a kernel `Clock` so
`FixedClock` drives time.
