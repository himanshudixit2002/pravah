import { SequentialIdGenerator } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { AccountMapping, REQUIRED_MAPPING_KEYS } from './account-mapping';
import {
  CHART_TEMPLATE_KEYS,
  accountFromRecord,
  chartTemplate,
  chartTemplates,
  instantiateTemplate,
  isChartTemplateKey,
  templateKeyForBusinessType,
} from './chart-templates';

describe('chart templates', () => {
  it('every template has unique codes and every system key the posting rules need', () => {
    for (const template of chartTemplates()) {
      const codes = template.accounts.map((a) => a.code);
      expect(new Set(codes).size).toBe(codes.length);
      const ids = new SequentialIdGenerator();
      const records = instantiateTemplate(template, WELL_KNOWN.organizationA, () => ids.next());
      const accounts = records.map((r) => accountFromRecord(r, new Date('2026-04-01T00:00:00Z')));
      const mapping = AccountMapping.fromAccounts(accounts);
      expect(mapping.missingKeys()).toEqual([]);
      for (const key of REQUIRED_MAPPING_KEYS) expect(mapping.get(key)).not.toBeNull();
      expect(records.every((r) => r.isSystem)).toBe(true);
      expect(records.every((r) => r.parentId === null)).toBe(true);
    }
  });

  it('resolves template keys and business types', () => {
    expect(CHART_TEMPLATE_KEYS).toEqual(['retail', 'food', 'services']);
    expect(isChartTemplateKey('food')).toBe(true);
    expect(isChartTemplateKey('bank')).toBe(false);
    expect(chartTemplate('services').ok).toBe(true);
    const unknown = chartTemplate('mining');
    expect(!unknown.ok && unknown.error.code).toBe('ACCT_CHART_TEMPLATE_UNKNOWN');
    expect(templateKeyForBusinessType('Cafe')).toBe('food');
    expect(templateKeyForBusinessType('salon')).toBe('services');
    expect(templateKeyForBusinessType('grocery')).toBe('retail');
    expect(templateKeyForBusinessType(null)).toBe('retail');
  });

  it('services template nests nothing but carries service revenue', () => {
    const services = chartTemplate('services');
    expect(services.ok && services.value.accounts.some((a) => a.name === 'Service Revenue')).toBe(
      true,
    );
  });
});
