import { type LogLevel } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { JsonLogger, type LogSink } from './logger';

class RecordingSink implements LogSink {
  readonly lines: { readonly level: LogLevel; readonly record: unknown }[] = [];

  write(level: LogLevel, line: string): void {
    this.lines.push({ level, record: JSON.parse(line) });
  }
}

const now = () => new Date('2026-10-26T06:30:00.000Z');

describe('JsonLogger', () => {
  it('writes one JSON object per line with the base fields', () => {
    const sink = new RecordingSink();
    new JsonLogger({ sink, now, base: { fn: 'event-worker' } }).info('run', { read: 3 });
    expect(sink.lines).toEqual([
      {
        level: 'info',
        record: {
          level: 'info',
          time: '2026-10-26T06:30:00.000Z',
          message: 'run',
          fn: 'event-worker',
          read: 3,
        },
      },
    ]);
  });

  it('drops lines below the minimum level', () => {
    const sink = new RecordingSink();
    const logger = new JsonLogger({ sink, now, minLevel: 'warn' });
    logger.debug('a');
    logger.info('b');
    logger.warn('c');
    logger.error('d');
    expect(sink.lines.map((l) => l.level)).toEqual(['warn', 'error']);
  });

  it('binds child fields to every later line without touching the parent', () => {
    const sink = new RecordingSink();
    const parent = new JsonLogger({ sink, now, base: { fn: 'scheduled' } });
    parent.child({ correlationId: 'c-1', job: 'push_receipts' }).warn('slow');
    parent.info('plain');
    expect(sink.lines.map((l) => l.record)).toEqual([
      expect.objectContaining({ fn: 'scheduled', correlationId: 'c-1', job: 'push_receipts' }),
      expect.not.objectContaining({ correlationId: 'c-1' }),
    ]);
  });

  it('keeps its own keys when a field has the same name, and keeps the field too', () => {
    const sink = new RecordingSink();
    new JsonLogger({ sink, now }).warn('renewal failed', {
      message: 'Something went wrong',
      level: 'x',
      code: 'UNEXPECTED',
    });
    expect(sink.lines[0]?.record).toEqual({
      level: 'warn',
      time: '2026-10-26T06:30:00.000Z',
      message: 'renewal failed',
      field_message: 'Something went wrong',
      field_level: 'x',
      code: 'UNEXPECTED',
    });
  });

  it('serialises errors and bigints, which JSON cannot represent', () => {
    const sink = new RecordingSink();
    new JsonLogger({ sink, now }).error('failed', { cause: new TypeError('bad'), id: 42n });
    expect(sink.lines[0]?.record).toMatchObject({
      cause: { name: 'TypeError', message: 'bad' },
      id: '42',
    });
  });
});
