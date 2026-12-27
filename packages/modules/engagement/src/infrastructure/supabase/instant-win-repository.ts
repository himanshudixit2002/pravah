import { CommonErrors, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type CampaignId, type InstantWinPlayId } from '../../domain/ids';
import { type InstantWinConfigProps } from '../../domain/instant-win/config';
import { InstantWinPlay } from '../../domain/instant-win/play';
import { type InstantWinRepository, type PlayDecision, type PlayState } from '../../domain/ports';
import { Prize } from '../../domain/prize';
import {
  ENGAGEMENT_FUNCTIONS as FN,
  ENGAGEMENT_TABLES as T,
  fetchMany,
  fetchOne,
  type SupabaseLike,
} from './client';
import {
  ConfigRowSchema,
  PlayRowSchema,
  PrizeRowSchema,
  configToJson,
  toConfigProps,
  toPlayProps,
  toPrizeProps,
} from './rows';

/**
 * Instant win. Configuration is member-side; the play state and the play itself are server-side
 * (service client): the outcome comes from the server's RandomnessSource, never from the customer.
 */
export class SupabaseInstantWinRepository implements InstantWinRepository {
  constructor(
    private readonly session: SupabaseLike,
    private readonly service: SupabaseLike,
  ) {}

  async findConfig(
    organizationId: OrganizationId,
    campaignId: CampaignId,
  ): AsyncResult<InstantWinConfigProps | null> {
    const row = await fetchOne(
      this.session
        .from(T.configs)
        .select('*')
        .eq('campaign_id', campaignId)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      ConfigRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toConfigProps(row.value));
  }

  async playState(
    organizationId: OrganizationId,
    campaignId: CampaignId,
  ): AsyncResult<PlayState | null> {
    const row = await fetchOne(
      this.service
        .from(T.configs)
        .select('*')
        .eq('campaign_id', campaignId)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      ConfigRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null) return ok(null);
    const config = toConfigProps(row.value);
    const prizeIds = config.segments.flatMap((s) => (s.prizeId ? [s.prizeId] : []));
    if (prizeIds.length === 0) return ok({ config, prizes: [] });
    const prizes = await fetchMany(
      this.service
        .from(T.prizes)
        .select('*')
        .eq('organization_id', organizationId)
        .in('id', prizeIds),
      PrizeRowSchema,
    );
    if (!prizes.ok) return prizes;
    return ok({ config, prizes: prizes.value.map((p) => Prize.rehydrate(toPrizeProps(p))) });
  }

  async saveConfig(
    config: InstantWinConfigProps,
    expectedVersion: number,
  ): AsyncResult<InstantWinConfigProps> {
    const row = await fetchOne(
      this.session.rpc(FN.configureInstantWin, {
        p_org: config.organizationId,
        p_config: configToJson(config),
        p_expected_version: expectedVersion,
      }),
      ConfigRowSchema,
    );
    if (!row.ok) return row;
    return row.value === null
      ? err(CommonErrors.Unexpected({ reason: 'no configuration returned' }))
      : ok(toConfigProps(row.value));
  }

  async grantPlay(play: InstantWinPlay): AsyncResult<InstantWinPlay> {
    const p = play.snapshot();
    const row = await fetchOne(
      this.service.rpc(FN.grantPlay, {
        p_play_id: p.id,
        p_org: p.organizationId,
        p_campaign_id: p.campaignId,
        p_customer_id: p.customerId,
        p_grant_ref: p.grantRef,
      }),
      PlayRowSchema,
    );
    if (!row.ok) return row;
    return row.value === null
      ? err(CommonErrors.Unexpected({ reason: 'no play returned' }))
      : ok(InstantWinPlay.rehydrate(toPlayProps(row.value)));
  }

  async findPlay(id: InstantWinPlayId): AsyncResult<InstantWinPlay | null> {
    const row = await fetchOne(
      this.session.from(T.plays).select('*').eq('id', id).maybeSingle(),
      PlayRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : InstantWinPlay.rehydrate(toPlayProps(row.value)));
  }

  async recordPlay(play: InstantWinPlay, decision: PlayDecision): AsyncResult<InstantWinPlay> {
    const row = await fetchOne(
      this.service.rpc(FN.playInstantWin, {
        p_play_id: play.id,
        p_roll: decision.rolls.roll,
        p_fallback_roll: decision.rolls.fallbackRoll,
        p_config_version: decision.configVersion,
        p_segment_index: decision.outcome.segmentIndex,
        p_outcome: decision.outcome.outcome,
        p_winner_id: decision.winner?.id ?? null,
      }),
      PlayRowSchema,
    );
    if (!row.ok) return row;
    return row.value === null
      ? err(CommonErrors.Unexpected({ reason: 'no play returned' }))
      : ok(InstantWinPlay.rehydrate(toPlayProps(row.value)));
  }
}
