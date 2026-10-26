import { Money, SequentialIdGenerator, asId, systemClock } from '@pravah/kernel';
import { describeContract } from '@pravah/testing';
import { unsafeLocalDate } from '../domain/local-date';
import {
  cashPositionSourceContract,
  reportDeliveryContract,
  reportExportRepositoryContract,
  reportFileStoreContract,
  reportRendererContract,
  reportScheduleRepositoryContract,
  savedFilterRepositoryContract,
  widgetLayoutRepositoryContract,
} from './__contracts__';
import {
  InMemoryCashPosition,
  InMemoryReportExportRepository,
  InMemoryReportFileStore,
  InMemoryReportingDatabase,
  InMemoryReportScheduleRepository,
  InMemorySavedFilterRepository,
  InMemoryWidgetLayoutRepository,
  MockReportDelivery,
} from './in-memory';
import { CsvReportRenderer } from './renderers/csv-renderer';
import { MockPdfReportRenderer, MockXlsxReportRenderer } from './renderers/mock-renderers';

describeContract(
  'ReportRenderer',
  () => new CsvReportRenderer(),
  reportRendererContract,
  'CsvReportRenderer',
);
describeContract(
  'ReportRenderer',
  () => new MockXlsxReportRenderer(),
  reportRendererContract,
  'MockXlsxReportRenderer',
);
describeContract(
  'ReportRenderer',
  () => new MockPdfReportRenderer(),
  reportRendererContract,
  'MockPdfReportRenderer',
);
describeContract(
  'ReportFileStore',
  () => new InMemoryReportFileStore(new SequentialIdGenerator()),
  reportFileStoreContract,
);
describeContract('ReportDeliveryPort', () => new MockReportDelivery(), reportDeliveryContract);
describeContract(
  'CashPositionSource',
  () => new InMemoryCashPosition(),
  (factory) =>
    cashPositionSourceContract(factory, (source) => {
      if (source instanceof InMemoryCashPosition) {
        source.set(
          asId('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
          unsafeLocalDate('2026-10-20'),
          Money.of(1, 'INR'),
        );
      }
    }),
);
describeContract(
  'WidgetLayoutRepository',
  () => new InMemoryWidgetLayoutRepository(new InMemoryReportingDatabase(), systemClock),
  widgetLayoutRepositoryContract,
);
describeContract(
  'SavedFilterRepository',
  () => new InMemorySavedFilterRepository(new InMemoryReportingDatabase()),
  savedFilterRepositoryContract,
);
describeContract(
  'ReportScheduleRepository',
  () => new InMemoryReportScheduleRepository(new InMemoryReportingDatabase()),
  reportScheduleRepositoryContract,
);
describeContract(
  'ReportExportRepository',
  () => new InMemoryReportExportRepository(new InMemoryReportingDatabase()),
  reportExportRepositoryContract,
);
