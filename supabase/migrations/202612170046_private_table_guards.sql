begin;
-- Keep direct browser access denied even if a table grant later drifts.
alter table nexus_private.clearances enable row level security;
alter table nexus_private.pulses enable row level security;
alter table nexus_private.workspace_activity enable row level security;
revoke all on nexus_private.clearances,nexus_private.pulses,nexus_private.workspace_activity from public,anon,authenticated;
commit;
