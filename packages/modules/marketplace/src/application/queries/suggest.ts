import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  SuggestInputSchema,
  type SuggestInput,
  type SuggestionDto,
} from '../../contracts/directory';
import { documentPath } from '../../domain/search-document';
import { type MarketplaceDeps } from '../deps';
import { parseInput } from '../validate';

export const DEFAULT_SUGGESTIONS = 8;

/** Instant suggestions while typing in the hero search box. */
export class SuggestQuery {
  constructor(private readonly deps: Pick<MarketplaceDeps, 'search'>) {}

  async execute(input: SuggestInput, _ctx: ActorContext): AsyncResult<SuggestionDto[]> {
    const parsed = parseInput(SuggestInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.search.suggest(
      parsed.value.prefix,
      parsed.value.limit ?? DEFAULT_SUGGESTIONS,
    );
    if (!found.ok) return found;
    return ok(
      found.value.map((s) => ({
        kind: s.kind,
        title: s.title,
        path: documentPath(s.kind, s.businessSlug, s.slug),
      })),
    );
  }
}
