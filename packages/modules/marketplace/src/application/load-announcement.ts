import { err, ok, type DomainError, type OrganizationId, type Result } from '@pravah/kernel';
import { type Announcement } from '../domain/announcement';
import { MarketplaceErrors } from '../domain/errors';
import { type AnnouncementRepository } from '../domain/ports';
import { type AnnouncementId } from '../domain/types';
import { checkVersion } from './access';

/** Loads an announcement of the caller's organization and checks the version the caller saw. */
export async function loadAnnouncement(
  repository: AnnouncementRepository,
  organizationId: OrganizationId,
  id: string,
  expectedVersion: number,
): Promise<Result<Announcement, DomainError>> {
  const found = await repository.findById(organizationId, id as AnnouncementId);
  if (!found.ok) return found;
  if (found.value === null)
    return err(MarketplaceErrors.AnnouncementNotFound({ announcementId: id }));
  const version = checkVersion(found.value.props.version, expectedVersion, 'announcement');
  if (!version.ok) return version;
  return ok(found.value);
}
