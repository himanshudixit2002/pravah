import { CommonErrors, DomainError, err, ok } from '@pravah/kernel';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import en from '../../messages/en-IN.json';
import { type ErrorTranslator } from '@/i18n/errors';
import { createActionFactory, type ActionRuntime } from './action-core';

const messages: Record<string, string> = en.errors;
const translator = Object.assign((key: string) => messages[key] ?? key, {
  has: (key: string) => key in messages,
}) as ErrorTranslator;

class RedirectSignal extends Error {}

function setup() {
  const report = vi.fn();
  const runtime: ActionRuntime<{ readonly userId: string }> = {
    translator: () => Promise.resolve(translator),
    context: () => ({ userId: 'u-1' }),
    report,
    rethrowControlFlow: (error) => {
      if (error instanceof RedirectSignal) throw error;
    },
  };
  return { defineAction: createActionFactory(() => runtime), report };
}

const schema = z.object({
  name: z.string().min(3),
  lines: z.array(z.object({ qty: z.number().positive() })),
});

describe('defineAction', () => {
  it('returns data from a successful handler, with the request context', async () => {
    const { defineAction } = setup();
    const action = defineAction(schema, async (input, context) =>
      ok({ greeting: `${input.name}:${context.userId}` }),
    );
    await expect(action({ name: 'Asha', lines: [] })).resolves.toEqual({
      ok: true,
      data: { greeting: 'Asha:u-1' },
    });
  });

  it('rejects invalid input with translated field errors keyed by path, without calling the handler', async () => {
    const { defineAction } = setup();
    const handler = vi.fn();
    const action = defineAction(schema, handler);
    const result = await action({ name: 'A', lines: [{ qty: -1 }] } as never);
    expect(handler).not.toHaveBeenCalled();
    expect(result).toEqual({
      ok: false,
      error: {
        code: 'VALIDATION_FAILED',
        message: en.errors.VALIDATION_FAILED,
        fieldErrors: {
          name: [en.errors.FIELD_TOO_SHORT],
          'lines.0.qty': [en.errors.FIELD_TOO_SMALL],
        },
      },
    });
  });

  it('reports a missing value as required', async () => {
    const { defineAction } = setup();
    const result = await defineAction(schema, async () => ok(1))({ lines: [] } as never);
    expect(result.ok ? null : result.error.fieldErrors.name).toEqual([en.errors.FIELD_REQUIRED]);
  });

  it('maps a domain error code to its translated message and field errors', async () => {
    const { defineAction } = setup();
    const action = defineAction(schema, async () =>
      err(CommonErrors.ValidationFailed({ issues: ['name: Too short', 'slug: taken'] })),
    );
    const result = await action({ name: 'Asha', lines: [] });
    expect(result).toEqual({
      ok: false,
      error: {
        code: 'VALIDATION_FAILED',
        message: en.errors.VALIDATION_FAILED,
        fieldErrors: { name: [en.errors.FIELD_INVALID], slug: [en.errors.FIELD_INVALID] },
      },
    });
  });

  it('falls back to UNEXPECTED for codes no catalog knows, but keeps the code', async () => {
    const { defineAction } = setup();
    const action = defineAction(schema, async () =>
      err(new DomainError({ code: 'SOMETHING_NEW', message: 'a code from a newer module' })),
    );
    const result = await action({ name: 'Asha', lines: [] });
    expect(result.ok ? null : result.error).toEqual({
      code: 'SOMETHING_NEW',
      message: en.errors.UNEXPECTED,
      fieldErrors: {},
    });
  });

  it('turns exceptions into UNEXPECTED and reports them', async () => {
    const { defineAction, report } = setup();
    const boom = new Error('db down');
    const action = defineAction(
      schema,
      async () => {
        throw boom;
      },
      { name: 'saveThing' },
    );
    const result = await action({ name: 'Asha', lines: [] });
    expect(result).toEqual({
      ok: false,
      error: { code: 'UNEXPECTED', message: en.errors.UNEXPECTED, fieldErrors: {} },
    });
    expect(report).toHaveBeenCalledWith(boom, { action: 'saveThing' });
  });

  it('lets Next.js control flow (redirect, notFound) through untouched', async () => {
    const { defineAction, report } = setup();
    const action = defineAction(schema, async () => {
      throw new RedirectSignal('NEXT_REDIRECT');
    });
    await expect(action({ name: 'Asha', lines: [] })).rejects.toBeInstanceOf(RedirectSignal);
    expect(report).not.toHaveBeenCalled();
  });
});
