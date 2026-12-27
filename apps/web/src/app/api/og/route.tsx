import { ImageResponse } from 'next/og';
import { type NextRequest } from 'next/server';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';

const QuerySchema = z.object({
  title: z.string().trim().min(1).max(90).optional(),
  subtitle: z.string().trim().min(1).max(140).optional(),
});

export const OG_SIZE = { width: 1200, height: 630 } as const;

/**
 * Share images (Open Graph / Twitter): `/api/og?title=...&subtitle=...` renders the brand gradient
 * with the given text; without parameters it shows the site title and tagline. Pages pass their
 * own title in `generateMetadata`. Cached publicly for a day.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const parsed = QuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  const query = parsed.success ? parsed.data : {};
  const [tMeta, tCommon] = await Promise.all([
    getTranslations('public.meta'),
    getTranslations('common'),
  ]);
  const title = query.title ?? tMeta('title');
  const subtitle = query.subtitle ?? tCommon('tagline');
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '72px',
        color: '#ffffff',
        backgroundImage: 'linear-gradient(135deg, #1f786b 0%, #2a9684 45%, #fd7f10 100%)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '20px',
          fontSize: 40,
          fontWeight: 700,
        }}
      >
        <svg width="64" height="64" viewBox="0 0 32 32">
          <rect width="32" height="32" rx="9" fill="rgba(255,255,255,0.18)" />
          <path
            d="M7 19.5c3-4.5 6-4.5 9 0s6 4.5 9 0M7 13.5c3-4.5 6-4.5 9 0s6 4.5 9 0"
            fill="none"
            stroke="#ffffff"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
        {tCommon('appName')}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <div style={{ fontSize: 68, fontWeight: 800, lineHeight: 1.05, letterSpacing: '-0.02em' }}>
          {title}
        </div>
        <div style={{ fontSize: 34, opacity: 0.9 }}>{subtitle}</div>
      </div>
    </div>,
    {
      ...OG_SIZE,
      headers: { 'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800' },
    },
  );
}
