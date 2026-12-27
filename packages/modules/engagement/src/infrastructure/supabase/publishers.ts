import { type EventPublisher } from '@pravah/events';
import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type DrawProof } from '../../domain/draw/proof';
import { type FileId } from '../../domain/ids';
import { type DrawProofPublisher } from '../../domain/ports';

/**
 * Every event-producing write of this context is a SQL function that calls `app.append_event` in its own
 * transaction (ADR-0005), so by the time a use case publishes the events it pulled from an aggregate
 * they are already in the outbox. This publisher makes that explicit instead of double-writing.
 */
export const outboxAppendedBySql: EventPublisher = {
  publish: () => Promise.resolve(),
};

/** Uploads a JSON document and returns its file id (the files module, wired by the composition root). */
export type ProofFileUploader = (
  organizationId: OrganizationId,
  fileName: string,
  json: string,
) => AsyncResult<FileId>;

/**
 * `engagement_run_draw` already stored the proof in `draw_proofs`, readable by anyone. When an uploader is
 * configured, a downloadable JSON copy is also written through the files module; otherwise there is
 * nothing more to publish and no file id.
 */
export class DrawProofsTablePublisher implements DrawProofPublisher {
  constructor(private readonly uploader: ProofFileUploader | null = null) {}

  publish(organizationId: OrganizationId, proof: DrawProof): AsyncResult<FileId | null> {
    if (this.uploader === null) return Promise.resolve(ok(null));
    return this.uploader(organizationId, `draw-proof-${proof.drawId}.json`, JSON.stringify(proof));
  }
}
