import type { MetadataRoute } from 'next';
import { env } from '@/env';
import { SITEMAP_ROUTES } from '@/navigation/sitemap';

/** `/sitemap.xml`: the indexable public pages (see `src/navigation/sitemap.ts`). */
export default function sitemap(): MetadataRoute.Sitemap {
  return SITEMAP_ROUTES.map((route) => ({
    url: new URL(route.path, env.NEXT_PUBLIC_APP_URL).toString(),
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));
}
