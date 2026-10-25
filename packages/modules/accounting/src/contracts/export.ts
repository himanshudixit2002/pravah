import { z } from 'zod';
import { IsoDateSchema } from './common';

export const ExportToTallyInputSchema = z.object({
  from: IsoDateSchema,
  to: IsoDateSchema,
  format: z.literal('tally-xml').default('tally-xml'),
});
export type ExportToTallyInput = z.input<typeof ExportToTallyInputSchema>;

export const ExportedFileDtoSchema = z.object({
  format: z.string(),
  fileName: z.string(),
  mediaType: z.string(),
  content: z.string(),
  journalCount: z.number().int(),
});
export type ExportedFileDto = z.infer<typeof ExportedFileDtoSchema>;
