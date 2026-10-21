import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  GoogleSignInInputSchema,
  type GoogleSignInInput,
  type OAuthStartDto,
} from '../../contracts/auth';
import { validateInput } from '../../contracts/validate';
import { type AuthGateway } from '../../domain/ports';

/** Returns the Google authorisation URL; the app redirects (web) or opens a browser session (mobile). */
export class StartGoogleSignInUseCase {
  constructor(private readonly auth: AuthGateway) {}

  async execute(input: GoogleSignInInput, _ctx: ActorContext): AsyncResult<OAuthStartDto> {
    const parsed = validateInput(GoogleSignInInputSchema, input);
    if (!parsed.ok) return parsed;
    return this.auth.signInWithGoogle(parsed.value);
  }
}
