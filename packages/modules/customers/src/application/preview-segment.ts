import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireCustomerAccess } from './access';
import { PERMISSION_CUSTOMER_VIEW, type CustomersDeps } from './deps';
import { toCustomerDto } from './dto';
import { parseInput } from './parse-input';
import {
  PreviewSegmentInputSchema,
  type PreviewSegmentInput,
  type SegmentPreviewDto,
} from '../contracts';

/** How many customers match right now, plus a sample, before the segment is saved. */
export class PreviewSegmentUseCase {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(rawInput: PreviewSegmentInput, ctx: ActorContext): AsyncResult<SegmentPreviewDto> {
    const access = requireCustomerAccess(ctx, PERMISSION_CUSTOMER_VIEW);
    if (!access.ok) return access;
    const parsed = parseInput(PreviewSegmentInputSchema, rawInput);
    if (!parsed.ok) return parsed;
    const input = parsed.value;
    const preview = await this.deps.segments.preview(
      access.value,
      input.conditions,
      input.sampleSize ?? this.deps.config.previewSampleSize,
    );
    if (!preview.ok) return preview;
    return ok({ count: preview.value.count, sample: preview.value.sample.map(toCustomerDto) });
  }
}
