import { z } from 'zod';

/**
 * Server-side environment of the sales module, validated at startup (fail fast). The QR secret
 * signs invoice codes; it never reaches a client bundle. `SALES_PUBLIC_BASE_URL` is where a scanned
 * code lands (the web app's claim page).
 */
export const salesEnvSchema = z.object({
  SALES_QR_SECRET: z.string().min(32, 'use at least 32 characters of random secret'),
  SALES_PUBLIC_BASE_URL: z.url().default('http://localhost:3000'),
});
export type SalesEnv = z.infer<typeof salesEnvSchema>;
