'use client';

import { cn } from '@/lib/cn';
import { verifyDrawDetailed, type DrawProofChecks, type DrawVerification } from '@pravah/engagement';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Card } from '@pravah/ui-web/components/card';
import { Spinner } from '@pravah/ui-web/components/spinner';
import { CheckCircle2, Download, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { parseDrawProof, proofFile, shortHash, ticketCount, type DrawProofData } from '../model/draw-proof';

const CHECK_ORDER: readonly (keyof DrawProofChecks)[] = [
  'wellFormed',
  'seedCommitment',
  'committedEntryList',
  'entryList',
  'digest',
  'results',
  'publishedCommitments',
];

export interface PublishedRecord {
  /** The fingerprints the public draw record held before the draw ran. */
  readonly seedCommitmentHash: string | null;
  readonly committedEntryListHash: string | null;
}

type VerifierState =
  | { readonly status: 'verifying' }
  | { readonly status: 'invalid' }
  | { readonly status: 'done'; readonly proof: DrawProofData; readonly verification: DrawVerification };

/**
 * The provably-fair check, entirely in the browser: the published proof is re-validated, then the
 * engagement module's pure verifier recomputes the seed commitment, both entry-list hashes, the
 * digest and the full winner list. Runs after the first paint so large draws never block it.
 */
export function DrawVerifier({ drawId, proof, published }: { readonly drawId: string; readonly proof: unknown; readonly published: PublishedRecord }) {
  const t = useTranslations('public.verify');
  const [state, setState] = useState<VerifierState>({ status: 'verifying' });

  useEffect(() => {
    const timer = setTimeout(() => {
      const parsed = parseDrawProof(proof, drawId);
      if (!parsed.ok) {
        setState({ status: 'invalid' });
        return;
      }
      setState({ status: 'done', proof: parsed.proof, verification: verifyDrawDetailed(parsed.proof, published) });
    }, 0);
    return () => clearTimeout(timer);
  }, [drawId, proof, published]);

  if (state.status === 'verifying') {
    return (
      <p role="status" className="inline-flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner className="size-4" />
        {t('verifying')}
      </p>
    );
  }
  if (state.status === 'invalid') {
    return (
      <Card role="alert" className="flex items-center gap-3 border-destructive/40 p-5 text-sm text-destructive">
        <ShieldAlert aria-hidden="true" className="size-5 shrink-0" />
        {t('invalidProof')}
      </Card>
    );
  }
  const { proof: data, verification } = state;
  const download = () => {
    const file = proofFile(data);
    const url = URL.createObjectURL(new Blob([file.body], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.click();
    URL.revokeObjectURL(url);
  };
  const fields: readonly { readonly label: string; readonly value: string; readonly mono?: boolean }[] = [
    { label: t('fields.algorithm'), value: data.algorithmVersion },
    { label: t('fields.entropy'), value: data.entropy },
    { label: t('fields.seed'), value: data.serverSeed, mono: true },
    { label: t('fields.commitment'), value: data.seedCommitmentHash, mono: true },
    { label: t('fields.committedEntryListHash'), value: data.committedEntryListHash, mono: true },
    { label: t('fields.entryListHash'), value: data.entryListHash, mono: true },
    { label: t('fields.digest'), value: data.digest, mono: true },
    { label: t('fields.entries'), value: String(data.entries.length) },
    { label: t('fields.excluded'), value: String(data.excluded.length) },
    { label: t('fields.tickets'), value: String(ticketCount(data)) },
  ];
  return (
    <div className="space-y-8">
      <Card
        role="status"
        className={cn(
          'flex items-start gap-4 p-6',
          verification.valid ? 'border-success/40 bg-success/5' : 'border-destructive/40 bg-destructive/5',
        )}
      >
        {verification.valid ? (
          <ShieldCheck aria-hidden="true" className="size-8 shrink-0 text-success" />
        ) : (
          <ShieldAlert aria-hidden="true" className="size-8 shrink-0 text-destructive" />
        )}
        <div className="space-y-1">
          <p className="font-display text-xl font-bold text-foreground">{verification.valid ? t('verified') : t('failed')}</p>
          <p className="text-sm text-muted-foreground">{verification.valid ? t('verifiedDescription') : t('failedDescription')}</p>
        </div>
      </Card>
      <ul className="space-y-2" aria-label={t('howItWorks')}>
        {CHECK_ORDER.map((check) => {
          const passed = verification.checks[check];
          return (
            <li key={check} className="flex items-start gap-3 text-sm">
              {passed ? (
                <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
              ) : (
                <XCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
              )}
              <span className="flex-1 text-foreground">{t(`checks.${check}`)}</span>
              <Badge variant={passed ? 'success' : 'destructive'} size="sm">
                {passed ? t('pass') : t('fail')}
              </Badge>
            </li>
          );
        })}
      </ul>
      <dl className="grid gap-x-6 gap-y-3 rounded-xl border border-border bg-card p-5 text-sm sm:grid-cols-[auto_1fr]">
        {fields.map((field) => (
          <div key={field.label} className="contents">
            <dt className="text-muted-foreground">{field.label}</dt>
            <dd className={cn('min-w-0 break-all text-foreground', field.mono && 'font-mono text-xs')} title={field.mono ? field.value : undefined}>
              {field.value}
            </dd>
          </div>
        ))}
      </dl>
      <section aria-labelledby="verify-results" className="space-y-3">
        <h2 id="verify-results" className="font-display text-lg font-semibold">
          {t('results')}
        </h2>
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[28rem] text-sm">
            <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">{t('rank')}</th>
                <th scope="col" className="px-4 py-2 font-medium">{t('entry')}</th>
                <th scope="col" className="px-4 py-2 font-medium">{t('tier')}</th>
                <th scope="col" className="px-4 py-2 font-medium">{t('role')}</th>
              </tr>
            </thead>
            <tbody>
              {data.results.map((pick) => (
                <tr key={pick.rank} className="border-t border-border">
                  <td className="px-4 py-2 tabular-nums">{pick.rank}</td>
                  <td className="px-4 py-2 font-mono text-xs" title={pick.entryId}>
                    {shortHash(pick.entryId.replace(/-/g, ''), 6)}
                  </td>
                  <td className="px-4 py-2 tabular-nums">{pick.tierNo}</td>
                  <td className="px-4 py-2">{pick.isAlternate ? t('alternate') : t('winner')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <Button type="button" variant="outline" leadingIcon={<Download />} onClick={download}>
        {t('download')}
      </Button>
    </div>
  );
}
