import { buildDrawProof, participantKey, runDraw, type DrawProof } from '@pravah/engagement';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderPublic } from '../test-utils';
import { DrawVerifier } from './draw-verifier';

const DRAW_ID = '7c1e2d34-5f60-4a71-8b92-a3b4c5d6e7f8';
const SEED = '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0';
const TIERS = [
  { tierNo: 1, winnerCount: 1, alternateCount: 1 },
  { tierNo: 2, winnerCount: 2, alternateCount: 0 },
];

function entry(index: number, customer: string, weight = 1) {
  return {
    entryId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    participantKey: participantKey(DRAW_ID, customer),
    weight,
  };
}

/** A real completed draw: the engagement module runs it and assembles the published proof. */
function completedDrawProof(): DrawProof {
  const entries = [
    entry(1, 'customer-a', 3),
    entry(2, 'customer-b'),
    entry(3, 'customer-c', 2),
    entry(4, 'customer-d'),
    entry(5, 'customer-e'),
    entry(6, 'customer-f'),
  ];
  const excluded = [{ ...entry(7, 'customer-g'), reason: 'invoice voided' }];
  const outcome = runDraw({ entries, serverSeed: SEED, entropy: '2026-10-26', tiers: TIERS, onePrizePerParticipant: true });
  if (!outcome.ok) throw new Error(outcome.error.message);
  return buildDrawProof({
    drawId: DRAW_ID,
    serverSeed: SEED,
    entropy: '2026-10-26',
    tiers: TIERS,
    onePrizePerParticipant: true,
    entries,
    excluded,
    entryListHash: outcome.value.entryListHash,
    digest: outcome.value.digest,
    results: outcome.value.results,
    algorithmVersion: outcome.value.algorithmVersion,
  });
}

describe('DrawVerifier (client-side recomputation)', () => {
  it('recomputes a genuine draw and shows every check passing', async () => {
    const proof = completedDrawProof();
    const published = { seedCommitmentHash: proof.seedCommitmentHash, committedEntryListHash: proof.committedEntryListHash };
    renderPublic(<DrawVerifier drawId={DRAW_ID} proof={JSON.parse(JSON.stringify(proof))} published={published} />);
    expect(await screen.findByText('Verified ✓')).toBeInTheDocument();
    const checks = screen.getByRole('list', { name: 'How the check works' });
    expect(within(checks).getAllByText('Passed')).toHaveLength(7);
    expect(within(checks).queryByText('Failed')).not.toBeInTheDocument();
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    // Header plus four positions: tier 1 winner, two tier 2 winners, one tier 1 alternate.
    expect(rows).toHaveLength(5);
    expect(screen.getByRole('button', { name: 'Download proof (JSON)' })).toBeInTheDocument();
  });

  it('catches a tampered winner list', async () => {
    const proof = completedDrawProof();
    const [first, second, ...rest] = proof.results;
    if (!first || !second) throw new Error('expected at least two positions');
    const tampered = {
      ...proof,
      results: [
        { ...first, entryId: second.entryId, participantKey: second.participantKey },
        { ...second, entryId: first.entryId, participantKey: first.participantKey },
        ...rest,
      ],
    };
    renderPublic(
      <DrawVerifier
        drawId={DRAW_ID}
        proof={tampered}
        published={{ seedCommitmentHash: proof.seedCommitmentHash, committedEntryListHash: proof.committedEntryListHash }}
      />,
    );
    expect(await screen.findByText('Verification failed')).toBeInTheDocument();
    const results = screen.getByText('Running the draw again gives exactly the published winners').closest('li');
    expect(results).not.toBeNull();
    expect(within(results as HTMLElement).getByText('Failed')).toBeInTheDocument();
  });

  it('catches a seed that does not match the commitment published before the draw', async () => {
    const proof = completedDrawProof();
    renderPublic(
      <DrawVerifier
        drawId={DRAW_ID}
        proof={proof}
        published={{ seedCommitmentHash: 'f'.repeat(64), committedEntryListHash: proof.committedEntryListHash }}
      />,
    );
    expect(await screen.findByText('Verification failed')).toBeInTheDocument();
    const record = screen.getByText('The proof matches the fingerprints on the public record').closest('li');
    expect(within(record as HTMLElement).getByText('Failed')).toBeInTheDocument();
  });

  it('refuses a proof that is not for this draw or not a proof at all', async () => {
    const proof = completedDrawProof();
    renderPublic(<DrawVerifier drawId="another-draw" proof={proof} published={{ seedCommitmentHash: null, committedEntryListHash: null }} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('The published proof could not be read.');
  });
});
