import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import { OrganizationErrors } from './errors';

export const SLUG_MIN_LENGTH = 3;
export const SLUG_MAX_LENGTH = 60;
/** Lowercase letters, digits and hyphens; starts and ends with a letter or digit. */
export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/;

/** Addresses the platform uses for its own routes or that would mislead customers. */
export const RESERVED_SLUGS: readonly string[] = [
  'admin',
  'api',
  'app',
  'www',
  'dashboard',
  'login',
  'logout',
  'signup',
  'register',
  'auth',
  'settings',
  'support',
  'help',
  'static',
  'assets',
  'pravah',
];

/** The public address of an organization (`pravah.app/<slug>`). */
export class Slug {
  private constructor(readonly value: string) {}

  static create(raw: string): Result<Slug, DomainError> {
    const value = raw.trim().toLowerCase();
    if (!SLUG_PATTERN.test(value)) return err(OrganizationErrors.SlugInvalid({ slug: raw }));
    if (RESERVED_SLUGS.includes(value))
      return err(OrganizationErrors.SlugReserved({ slug: value }));
    return ok(new Slug(value));
  }

  static isValid(raw: string): boolean {
    return Slug.create(raw).ok;
  }

  /** Throws on invalid input; for constants and tests. */
  static unsafe(raw: string): Slug {
    const r = Slug.create(raw);
    if (!r.ok) throw new RangeError(r.error.message);
    return r.value;
  }

  /**
   * Turns free text into a slug candidate: "Chai Point & Co." -> "chai-point-co". The result may
   * still be too short or reserved, so callers validate with `create`.
   */
  static normalize(text: string): string {
    return text
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, SLUG_MAX_LENGTH)
      .replace(/-+$/g, '');
  }

  equals(other: Slug): boolean {
    return this.value === other.value;
  }

  toString(): string {
    return this.value;
  }
}
