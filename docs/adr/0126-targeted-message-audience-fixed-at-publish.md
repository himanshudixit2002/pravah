# ADR-0126: A targeted message's audience is fixed at publish time; one message per segment per hour

Status: Accepted · Date: 2026-10-26 · Area: marketplace (affects notifications, customers)

## Context

SPEC: businesses send targeted messages to CRM segments "with consent checks and frequency caps"
(the brief: at most two per customer per week). marketplace decides who may receive a message;
notifications delivers it when it consumes `AnnouncementPublished`, and asks the
`SegmentAudienceLookup` port `findSegmentUserIds(organizationId, segmentId)` for the recipients. The
event carries the segment id but not the recipients, and the lookup has no announcement id, so a
lookup that re-evaluated the segment at delivery time would ignore consent and caps, and one that
answered "the recipients of messages to this segment" could mix two messages.

## Decision

1. **Recipients are decided once, inside the publish transaction.** `marketplace_publish_announcement`
   (and the in-memory unit of work, through the pure `selectRecipients`) evaluates the segment
   (`customers_in_segment`), keeps members with marketing consent, a linked platform account and fewer
   than two targeted messages from this business in the last seven days, writes one
   `targeted_message_log` row per recipient, stores the delivery summary (candidates, recipients,
   skipped for consent, account or cap) and appends `AnnouncementPublished`, all or nothing. Writers are
   serialised per organization by a transaction advisory lock, so concurrent publishes cannot exceed
   the cap.
2. **The lookup answers from the log.** marketplace's `SegmentAudienceLookup`
   (`MarketplaceSegmentAudienceLookup` → `marketplace_segment_recipients`) returns the accounts recorded
   for the latest published message to the segment. notifications never widens the audience.
3. **One message per segment per hour.** A second targeted message to the same segment within 60
   minutes is refused (`MARKETPLACE_SEGMENT_COOLDOWN`). Besides limiting bursts, this keeps the lookup
   exact: while the worker delivers one message, no later message to that segment exists. A refused
   message stays a draft (or scheduled) and can be sent later; the publishing job retries scheduled
   ones on its next run.
4. **Merged customers fold their history.** The log is keyed by (announcement, customer), so on
   `CustomerMerged` marketplace moves the losers' rows to the survivor (duplicates of one message
   collapse), and the survivor's cap counts the merged history (ADR-0075).
5. **Targeting a segment needs `customer.view`** in addition to `announcement.publish`, in the use
   cases and in SQL (where `customers_in_segment` checks it).

## Alternatives

- Put the recipients in the event: notifications already consumes the catalogued
  `AnnouncementPublished` v1, and lists of user ids do not belong in a domain event.
- Change the notifications port to take the announcement id: a cross-module change outside this
  module; the cooldown makes the current port exact without it.
- Count caps at delivery time in notifications: consent and caps are marketplace's rule (the
  notifications LLD says so), and the business needs the delivery summary when it publishes.

## Consequences

- A worker outage longer than the cooldown could deliver an older message to the newer message's
  audience; the per-announcement dedupe key in notifications still prevents duplicates.
- The weekly cap is per business and customer record, not per platform account across businesses.
- Follower announcements need no consent or cap: following is the opt-in.
