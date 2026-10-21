import { describe, expect, it } from 'vitest';
import { createFilesTestBed } from '../infrastructure/testing/test-bed';

describe('ListFilesForOwnerUseCase', () => {
  it('pages files attached to an owner of the current organization, newest first', async () => {
    const bed = createFilesTestBed();
    const owner = { ownerType: 'product', ownerId: 'prod-1' };
    const ids: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      bed.harness.clock.advance(1000);
      ids.push((await bed.uploadReady(bed.ownerA, { owner })).id);
    }
    await bed.uploadReady(bed.ownerA, { owner: { ownerType: 'product', ownerId: 'prod-2' } });
    await bed.uploadReady(bed.ownerB, { owner });
    const first = await bed.files.listFilesForOwner.execute({ owner, limit: 2 }, bed.ownerA);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.value.items.map((f) => f.id)).toEqual([ids[2], ids[1]]);
    expect(first.value.nextCursor).not.toBeNull();
    const rest = await bed.files.listFilesForOwner.execute(
      { owner, limit: 2, cursor: first.value.nextCursor ?? undefined },
      bed.ownerA,
    );
    expect(rest.ok && rest.value.items.map((f) => f.id)).toEqual([ids[0]]);
    expect(rest.ok && rest.value.nextCursor).toBeNull();
    const filtered = await bed.files.listFilesForOwner.execute(
      { owner, purpose: 'logo' },
      bed.ownerA,
    );
    expect(filtered.ok && filtered.value.items).toEqual([]);
    expect((await bed.files.deleteFile.execute({ fileId: ids[0] ?? '' }, bed.ownerA)).ok).toBe(
      true,
    );
    const visible = await bed.files.listFilesForOwner.execute({ owner }, bed.ownerA);
    expect(visible.ok && visible.value.items).toHaveLength(2);
    const all = await bed.files.listFilesForOwner.execute(
      { owner, includeDeleted: true },
      bed.ownerA,
    );
    expect(all.ok && all.value.items).toHaveLength(3);
  });

  it('needs an organization session and a valid owner', async () => {
    const bed = createFilesTestBed();
    const owner = { ownerType: 'product', ownerId: 'p' };
    const anonymous = await bed.files.listFilesForOwner.execute({ owner }, bed.anonymous);
    expect(!anonymous.ok && anonymous.error.code).toBe('UNAUTHENTICATED');
    const customer = await bed.files.listFilesForOwner.execute({ owner }, bed.customer);
    expect(!customer.ok && customer.error.code).toBe('FORBIDDEN');
    const bad = await bed.files.listFilesForOwner.execute(
      { owner: { ownerType: 'P', ownerId: 'p' } },
      bed.ownerA,
    );
    expect(!bad.ok && bad.error.code).toBe('FILE_INVALID_OWNER');
    const badCursor = await bed.files.listFilesForOwner.execute(
      { owner, cursor: '***' },
      bed.ownerA,
    );
    expect(!badCursor.ok && badCursor.error.code).toBe('VALIDATION_FAILED');
    const viewer = await bed.files.listFilesForOwner.execute(
      { owner },
      bed.memberA({ permissions: [] }),
    );
    expect(viewer.ok && viewer.value.items).toEqual([]);
  });
});
