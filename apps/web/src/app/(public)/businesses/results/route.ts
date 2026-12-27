import { type NextRequest } from 'next/server';
import { loadDirectory } from '@/features/public/data/queries';
import { parseDirectoryFilters } from '@/features/public/model/directory-filters';

const CURSOR_MAX = 1000;

/**
 * `GET /businesses/results?<filters>&cursor=`: one more page of the directory as JSON, for the
 * infinite scroll and the home page's "near you" section. Filters are parsed with the same lenient
 * rules as the page, so the URL is the single source of truth.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const params = request.nextUrl.searchParams;
  const filters = parseDirectoryFilters(params);
  const cursor = params.get('cursor')?.slice(0, CURSOR_MAX) || null;
  const loaded = await loadDirectory(filters, cursor);
  return Response.json(loaded, { headers: { 'Cache-Control': 'private, max-age=60' } });
}
