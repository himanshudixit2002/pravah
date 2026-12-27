import { Button, ConfettiBurst, ScratchCard, SpinWheel, Spinner, Text } from '@pravah/ui-native';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View, useWindowDimensions } from 'react-native';
import { type InstantWinPlay, type PlayOutcome } from '../data/engagement';

export interface InstantWinGameProps {
  readonly play: InstantWinPlay;
  /** Asks the server to record the reveal; resolves with the play and its pre-decided outcome. */
  readonly onPlay: () => Promise<InstantWinPlay | null>;
  readonly onRevealed: (outcome: PlayOutcome) => void;
  readonly onOpenVoucher: (voucherId: string) => void;
}

/**
 * Scratch card or spin wheel for a granted play. The outcome comes from the server (decided when
 * the play was granted, within odds and budget); the client only animates towards it.
 */
export function InstantWinGame({ play, onPlay, onRevealed, onOpenVoucher }: InstantWinGameProps) {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const [outcome, setOutcome] = useState<PlayOutcome | null>(play.outcome);
  const [revealed, setRevealed] = useState(play.status === 'played');
  const [spinKey, setSpinKey] = useState(0);
  const [requesting, setRequesting] = useState(false);
  const size = Math.min(width - 48, 320);

  // A scratch card needs its outcome under the foil before the first stroke.
  useEffect(() => {
    if (play.game !== 'scratch_card' || outcome !== null) return undefined;
    let active = true;
    void onPlay().then((played) => {
      if (active && played?.outcome) setOutcome(played.outcome);
    });
    return () => {
      active = false;
    };
  }, [onPlay, outcome, play.game]);

  const reveal = (result: PlayOutcome) => {
    setRevealed(true);
    onRevealed(result);
  };

  const result =
    revealed && outcome !== null ? (
      <View className="items-center gap-2" accessibilityLiveRegion="polite" testID="play-result">
        <Text variant="h3" align="center">
          {outcome.won ? t('customer.play.won', { prize: outcome.label }) : t('customer.play.lost')}
        </Text>
        {outcome.won && outcome.voucherId !== null ? (
          <Button
            label={t('customer.play.viewVoucher')}
            onPress={() => {
              if (outcome.voucherId !== null) onOpenVoucher(outcome.voucherId);
            }}
          />
        ) : null}
      </View>
    ) : null;

  if (play.game === 'scratch_card') {
    return (
      <View className="items-center gap-5" testID="scratch-game">
        {outcome === null ? (
          <Spinner accessibilityLabel={t('common.loading')} />
        ) : (
          <ScratchCard
            width={size}
            height={size * 0.6}
            revealed={revealed}
            onReveal={() => {
              reveal(outcome);
            }}
            hintLabel={t('customer.play.scratchHint')}
            revealLabel={t('customer.play.reveal')}
            accessibilityLabel={t('customer.play.scratchLabel')}
          >
            <View className="flex-1 items-center justify-center p-4">
              <Text variant="h3" align="center">
                {outcome.won ? outcome.label : t('customer.play.noPrize')}
              </Text>
            </View>
          </ScratchCard>
        )}
        {outcome?.won && revealed ? <ConfettiBurst burstKey={1} /> : null}
        {result}
      </View>
    );
  }

  return (
    <View className="items-center gap-5" testID="spin-game">
      <SpinWheel
        segments={play.segments}
        targetIndex={outcome?.segmentIndex ?? null}
        spinKey={spinKey}
        size={size}
        pending={requesting}
        disabled={revealed || requesting}
        spinLabel={t('customer.play.spin')}
        accessibilityLabel={t('customer.play.wheelLabel')}
        resultAnnouncement={(label) => t('customer.play.landedOn', { label })}
        onSpinPress={() => {
          if (revealed || requesting) return;
          setRequesting(true);
          void onPlay().then((played) => {
            setRequesting(false);
            if (played?.outcome) {
              setOutcome(played.outcome);
              setSpinKey((key) => key + 1);
            }
          });
        }}
        onSpinEnd={() => {
          if (outcome !== null) reveal(outcome);
        }}
      />
      {outcome?.won && revealed ? <ConfettiBurst burstKey={1} /> : null}
      {result}
    </View>
  );
}
