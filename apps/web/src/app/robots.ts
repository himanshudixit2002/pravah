import type { MetadataRoute } from 'next';
import { env } from '@/env';
import { ROBOTS_DISALLOW } from '@/navigation/sitemap';

/** `/robots.txt`: production is crawlable outside the private areas; every other environment is not. */
export default function robots(): MetadataRoute.Robots {
  if (env.APP_ENV !== 'production') {
    return { rules: { userAgent: '*', disallow: '/' } };
  }
  return {
    rules: { userAgent: '*', allow: '/', disallow: [...ROBOTS_DISALLOW] },
    sitemap: new URL('/sitemap.xml', env.NEXT_PUBLIC_APP_URL).toString(),
  };
}
