import { z } from 'zod';
import { type JsonValue } from '../domain/json';

/** Any JSON value; used for before/after snapshots that cross process boundaries. */
export const JsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(JsonValueSchema),
    z.record(z.string(), JsonValueSchema),
  ]),
);
