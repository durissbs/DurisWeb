# PvP encounter reader (draft)

Paired producer: https://github.com/durissbs/Duris/pull/84

The server requires the current active season, complete opposing participant rosters, and both closure and commit at least 30 minutes in the past (or the longer configured delay). Normalized PIDs are resolved against active player rows, never exposed. Keyset pagination avoids offset scans and records disappearing or repeating as new events arrive. Missing schema returns an explicit unavailable state. Fatal and nonfatal encounter metadata share a list; existing standalone kill records retain their independent publication policy pending exact linkage.

Remaining blockers: exact kill linkage and unified historical timeline, encounter-specific POV/equipment privacy, and actual database/browser boundary regression tests. No deployment until the MUD migration and runtime contract are validated.
