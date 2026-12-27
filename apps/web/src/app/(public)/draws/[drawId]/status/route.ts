import { loadDraw } from '@/features/public/data/queries';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `GET /draws/[drawId]/status`: the public draw (never the seed before completion) as JSON, for the
 * live page's fallback polling. Short-lived on purpose: the reveal must not wait for a stale copy.
 */
export async function GET(_request: Request, { params }: RouteContext<'/draws/[drawId]/status'>): Promise<Response> {
  const { drawId } = await params;
  if (!UUID.test(drawId)) return Response.json({ status: 'ready', value: null }, { status: 404 });
  return Response.json(await loadDraw(drawId), { headers: { 'Cache-Control': 'no-store' } });
}
