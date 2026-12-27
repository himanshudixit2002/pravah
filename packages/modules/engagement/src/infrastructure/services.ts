import { ok, type AsyncResult, type Money } from '@pravah/kernel';
import { type Draw } from '../domain/draw/draw';
import { pointsValue, type LoyaltyProgramProps } from '../domain/loyalty/program';
import {
  type CaptchaVerifier,
  type LoyaltyAccountingValueSource,
  type PublicEntropySource,
} from '../domain/ports';

/**
 * The default public entropy: the value announced when the draw was created (a string the organiser
 * set, or the ISO date of the draw). It is fixed in advance, so `valueFor` just reads it back.
 * TODO(later-public-entropy-beacon): a beacon source that fetches a value published at the draw time.
 */
export class AnnouncedEntropySource implements PublicEntropySource {
  valueFor(draw: Draw): AsyncResult<string> {
    return Promise.resolve(ok(draw.entropy.value));
  }
}

/** Points are worth the program's redemption rate (paise per point) for the loyalty liability. */
export class ProgramRateValueSource implements LoyaltyAccountingValueSource {
  valueOf(program: LoyaltyProgramProps, points: number): Money {
    return pointsValue(program, points);
  }
}

/**
 * Local and test CAPTCHA: accepts every token except the ones listed as failing (`'fail'` by default),
 * so flows run with zero keys. Production wires rewards' Turnstile verifier through the same port.
 */
export class MockCaptchaVerifier implements CaptchaVerifier {
  readonly checked: string[] = [];

  constructor(private readonly failing: ReadonlySet<string> = new Set(['fail'])) {}

  verify(token: string): AsyncResult<boolean> {
    this.checked.push(token);
    return Promise.resolve(ok(!this.failing.has(token)));
  }
}
