import { type NextRequest } from 'next/server';
import { loadSuggestions } from '@/features/public/data/queries';
import { ready } from '@/features/public/model/loaded';
import { SEARCH_QUERY_MAX, SUGGEST_MIN_LENGTH } from '@/features/public/search/suggest-config';

/**
 * `GET /search/suggest?q=chai`: instant suggestions for the search box (marketplace `Suggest`,
 * cached per prefix). Browsers may reuse an answer for a minute; it is `private` because the proxy
 * can refresh session cookies on any page response.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const query = (request.nextUrl.searchParams.get('q') ?? '').trim().slice(0, SEARCH_QUERY_MAX);
  const loaded =
    query.length < SUGGEST_MIN_LENGTH ? ready([]) : await loadSuggestions(query.toLowerCase());
  return Response.json(loaded, { headers: { 'Cache-Control': 'private, max-age=60' } });
}
