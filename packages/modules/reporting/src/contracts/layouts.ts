import { z } from 'zod';
import { GRID_COLUMNS, MAX_WIDGETS, WIDGET_IDS } from '../domain/widget-layout';
import { IsoInstantSchema } from './common';

/** Shape only; overlap, bounds and minimum sizes are checked by the domain (`validateLayout`). */
export const WidgetPlacementSchema = z.object({
  widgetId: z.enum(WIDGET_IDS),
  x: z
    .number()
    .int()
    .min(0)
    .max(GRID_COLUMNS - 1),
  y: z.number().int().min(0),
  w: z.number().int().min(1).max(GRID_COLUMNS),
  h: z.number().int().min(1),
});

export const SaveWidgetLayoutInputSchema = z.object({
  items: z.array(WidgetPlacementSchema).min(1).max(MAX_WIDGETS),
  /** 0 when saving over the default layout for the first time. */
  expectedVersion: z.number().int().min(0),
});
export type SaveWidgetLayoutInput = z.input<typeof SaveWidgetLayoutInputSchema>;

export const WidgetLayoutDtoSchema = z.object({
  items: z.array(WidgetPlacementSchema),
  version: z.number().int().min(0),
  isDefault: z.boolean(),
  updatedAt: IsoInstantSchema.nullable(),
});
export type WidgetLayoutDto = z.infer<typeof WidgetLayoutDtoSchema>;
