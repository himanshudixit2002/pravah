import { screen, userEvent, within } from '@testing-library/react-native';
import { renderWithProviders } from '@/test-utils/render';
import { claim, reward } from '../testing/fixtures';
import { ClaimResultContent } from './ClaimResultContent';

jest.mock('@expo/vector-icons/Ionicons', () => jest.requireActual<object>('../testing/icon-stub'));

const VOUCHER_ID = '55555555-5555-4555-8555-555555555555';
const PLAY_ID = '66666666-6666-4666-8666-666666666666';
const DRAW_ID = '77777777-7777-4777-8777-777777777777';

const rewarded = claim({
  status: 'auto_matched',
  rewards: [
    reward({ id: 'r1', kind: 'points', title: '120 points', points: 120 }),
    reward({ id: 'r2', kind: 'voucher', title: '₹200 voucher', voucherId: VOUCHER_ID }),
    reward({ id: 'r3', kind: 'instant_win_play', title: 'Scratch card', playId: PLAY_ID, game: 'scratch_card' }),
    reward({ id: 'r4', kind: 'draw_entries', title: '2 draw entries', drawId: DRAW_ID }),
  ],
});

function renderResult(overrides: Parameters<typeof claim>[0] = {}, locale: 'en-IN' | 'hi-IN' = 'en-IN') {
  const handlers = { onRewardAction: jest.fn(), onViewClaim: jest.fn(), onDone: jest.fn() };
  return renderWithProviders(<ClaimResultContent claim={claim(overrides)} {...handlers} />, locale).then(
    () => handlers,
  );
}

describe('ClaimResultContent', () => {
  it('celebrates the rewards a claim earned, games first, each with its next step', async () => {
    const handlers = { onRewardAction: jest.fn(), onViewClaim: jest.fn(), onDone: jest.fn() };
    await renderWithProviders(<ClaimResultContent claim={rewarded} {...handlers} />);
    const user = userEvent.setup();

    expect(screen.getByRole('header', { name: 'You earned rewards!' })).toBeOnTheScreen();
    expect(screen.getByText('Your purchase at Chai Point earned these.')).toBeOnTheScreen();
    const titles = ['Scratch card', '₹200 voucher', '2 draw entries', '120 points'];
    const rows = screen.getAllByTestId(/^reward-/);
    expect(rows).toHaveLength(titles.length);
    titles.forEach((title, index) => {
      expect(within(rows[index]!).getByText(title)).toBeOnTheScreen();
    });

    await user.press(screen.getByRole('button', { name: 'Play now' }));
    await user.press(screen.getByRole('button', { name: 'View' }));
    await user.press(screen.getByRole('button', { name: 'See draw' }));

    expect(handlers.onRewardAction.mock.calls.map(([granted, action]) => [granted.id, action])).toEqual([
      ['r3', 'play'],
      ['r2', 'voucher'],
      ['r4', 'draw'],
    ]);
    expect(within(rows[3]!).queryByRole('button')).not.toBeOnTheScreen();
  });

  it('tells the customer a pending claim is with the business', async () => {
    await renderResult({ status: 'under_review', decidedAt: null });

    expect(screen.getByRole('header', { name: 'Claim submitted' })).toBeOnTheScreen();
    expect(
      screen.getByText('Chai Point will review it. We will notify you as soon as they decide.'),
    ).toBeOnTheScreen();
    expect(screen.queryAllByTestId(/^reward-/)).toHaveLength(0);
  });

  it('always shows the reason of a rejection as an alert', async () => {
    await renderResult({ status: 'rejected', rejectionReason: 'Bill is older than the offer' });

    expect(screen.getByRole('header', { name: 'Claim rejected' })).toBeOnTheScreen();
    expect(screen.getByRole('alert')).toHaveTextContent(/Reason.*Bill is older than the offer/);
  });

  it('falls back to a generic line when a rejection came without a reason', async () => {
    await renderResult({ status: 'rejected', rejectionReason: null });

    expect(screen.getByRole('alert')).toHaveTextContent(/did not give a reason/);
  });

  it('explains an approval that earned nothing, and closes or opens the claim', async () => {
    const handlers = await renderResult({ status: 'approved', rewards: [] });
    const user = userEvent.setup();

    expect(screen.getByRole('header', { name: 'Claim approved' })).toBeOnTheScreen();
    expect(screen.getByText('Bill INV-42')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'View claim' }));
    await user.press(screen.getByRole('button', { name: 'Done' }));

    expect(handlers.onViewClaim).toHaveBeenCalledTimes(1);
    expect(handlers.onDone).toHaveBeenCalledTimes(1);
  });

  it('speaks Hindi', async () => {
    await renderResult({ status: 'rejected', rejectionReason: 'पुराना बिल' }, 'hi-IN');

    expect(screen.getByRole('header', { name: 'क्लेम अस्वीकृत' })).toBeOnTheScreen();
  });
});
