# Non-fatal PvP encounter reader (draft)

Paired producer: https://github.com/durissbs/Duris/pull/84

The list endpoint reads closed encounter metadata only. The UTC SQL cutoff applies a hard 30-minute minimum even if the existing kill delay setting is shorter; longer settings are respected. Existing kill statistics, notifications and interactions remain unchanged. The route inherits the PvP router's no-store policy.

Deploy the MUD schema migration first. Draft scope: separate paged tab for non-fatal encounters, not a unified timeline or detailed POV viewer. Before merge, verify actual database boundary cases (29m59s, 30m), privacy and lifecycle behavior, migration ordering, lint/typecheck and browser tests. Do not expose open encounters or bypass the cutoff via detail routes, caches, sockets or Discord.
