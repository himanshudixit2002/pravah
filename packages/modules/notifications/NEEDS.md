# NEEDS

Things this module needs from outside its allowed file list. Nothing here blocks the module; each item has a local workaround that is removed once the owner lands the change.

## Audience lookups owned by later modules

`FollowerLookup`, `SegmentAudienceLookup` (marketplace) and `DrawParticipantLookup` (engagement) are defined here with in-memory implementations. `createSupabaseNotifications` accepts the real ones through options and defaults to the in-memory lookups (which answer with nobody) until those modules export theirs.
