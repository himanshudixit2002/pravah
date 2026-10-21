import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type Clock,
  type CustomerId,
  type OrganizationId,
} from '@pravah/kernel';
import { Customer, type CustomerProps } from '../../domain/customer';
import { CustomerErrors } from '../../domain/errors';
import { type SegmentPreview, type SegmentRepository } from '../../domain/ports';
import { Segment, type SegmentProps } from '../../domain/segment';
import { evaluateSegment, type SegmentConditions } from '../../domain/segment-dsl';
import { type SegmentId } from '../../domain/types';
import { type InMemoryCustomersStore } from './store';

function newestFirst(a: CustomerProps, b: CustomerProps): number {
  return b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1);
}

export class InMemorySegmentRepository implements SegmentRepository {
  constructor(
    private readonly store: InMemoryCustomersStore,
    private readonly clock: Clock,
  ) {}

  insert(segment: Segment): AsyncResult<void> {
    const s = segment.snapshot();
    const duplicate = this.duplicateOf(s, null);
    if (duplicate !== null) {
      return Promise.resolve(
        err(CustomerErrors.SegmentDuplicate({ existingSegmentId: duplicate.id })),
      );
    }
    this.store.segments.set(s.id, s);
    return Promise.resolve(ok());
  }

  findById(organizationId: OrganizationId, id: SegmentId): AsyncResult<Segment | null> {
    const found = this.store.segments.get(id);
    return Promise.resolve(
      ok(found?.organizationId === organizationId ? Segment.rehydrate(found) : null),
    );
  }

  save(segment: Segment): AsyncResult<Segment> {
    const s = segment.snapshot();
    const current = this.store.segments.get(s.id);
    if (current?.organizationId !== s.organizationId) {
      return Promise.resolve(err(CustomerErrors.SegmentNotFound({ segmentId: s.id })));
    }
    if (current.version !== s.version) {
      return Promise.resolve(
        err(
          CommonErrors.Conflict({
            segmentId: s.id,
            expectedVersion: s.version,
            actualVersion: current.version,
          }),
        ),
      );
    }
    if (s.deletedAt === null) {
      const duplicate = this.duplicateOf(s, s.id);
      if (duplicate !== null) {
        return Promise.resolve(
          err(CustomerErrors.SegmentDuplicate({ existingSegmentId: duplicate.id })),
        );
      }
    }
    const next: SegmentProps = { ...s, version: current.version + 1 };
    this.store.segments.set(s.id, next);
    return Promise.resolve(ok(Segment.rehydrate(next)));
  }

  listForOrganization(organizationId: OrganizationId): AsyncResult<Segment[]> {
    return Promise.resolve(
      ok(this.store.liveSegments(organizationId).map((s) => Segment.rehydrate(s))),
    );
  }

  preview(
    organizationId: OrganizationId,
    conditions: SegmentConditions,
    sampleSize: number,
  ): AsyncResult<SegmentPreview> {
    const matching = this.matching(organizationId, conditions);
    return Promise.resolve(
      ok({
        count: matching.length,
        sample: matching.slice(0, Math.max(0, sampleSize)).map((c) => Customer.rehydrate(c)),
      }),
    );
  }

  membersOf(organizationId: OrganizationId, segmentId: SegmentId): AsyncResult<CustomerId[]> {
    const segment = this.store.segments.get(segmentId);
    if (segment?.organizationId !== organizationId || segment.deletedAt !== null) {
      return Promise.resolve(err(CustomerErrors.SegmentNotFound({ segmentId })));
    }
    return Promise.resolve(ok(this.matching(organizationId, segment.conditions).map((c) => c.id)));
  }

  private matching(organizationId: OrganizationId, conditions: SegmentConditions): CustomerProps[] {
    const now = this.clock.now();
    return this.store
      .customersOf(organizationId)
      .filter((c) => evaluateSegment(conditions, this.store.factsFor(c, now)))
      .sort(newestFirst);
  }

  /** Live segments are unique per organization by key and by name (case-insensitive). */
  private duplicateOf(s: SegmentProps, excludeId: SegmentId | null): SegmentProps | null {
    const name = s.name.toLowerCase();
    for (const other of this.store.liveSegments(s.organizationId)) {
      if (other.id === excludeId) continue;
      if (other.key === s.key || other.name.toLowerCase() === name) return other;
    }
    return null;
  }
}
