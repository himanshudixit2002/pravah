/**
 * 44px minimum targets on coarse pointers (touch), per WCAG 2.5.8 and the brief. `touchTarget`
 * grows the control's own box; `touchHalo` keeps a small control's visual size and extends its hit
 * area with a centred, invisible pseudo-element (the element must be positioned).
 */
export const touchTarget = 'pointer-coarse:min-h-11 pointer-coarse:min-w-11';

export const touchHalo =
  'pointer-coarse:after:absolute pointer-coarse:after:top-1/2 pointer-coarse:after:left-1/2 ' +
  'pointer-coarse:after:size-11 pointer-coarse:after:-translate-x-1/2 pointer-coarse:after:-translate-y-1/2 ' +
  "pointer-coarse:after:content-['']";
