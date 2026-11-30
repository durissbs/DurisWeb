# Deployment

Before stopping/draining an older website unit for any step below, complete the
[legacy temporary-copy preservation gate](#legacy-temporary-copy-preservation-gate).
A service stop/restart, including one caused by a cache dependency, can remove
its private temporary directory. This gate precedes the writer-stop instructions
for metadata adoption, migrations, session cutover and recovery.

Before enabling lifecycle hold/control or SQL-cleanup writes, an authorized DBA
must install the [read-only metadata guard](runbooks/lifecycle-metadata.md), then
check it with normal website credentials. Dependency preflight requires it.
Use version 2 before baseline bootstrap, migrations or session cutover. Its
installation requires no website table. Stop writers and concurrent DDL/grant
changes during authorized offline adoption/cutover. Existing v1 is preserved;
new callers require v2 and never treat v1 as an equivalent fallback.
Its narrowly scoped EXECUTE grant replaces reliance on privilege-filtered
catalog counts; ordinary startup and migrations never install it or grant global
website permissions. Installation is a separately authorized shared DB operation.

Deployment is operator-controlled and has no repository-owned hostname, home
directory, port, service dependency, credential, or secret. The maintained
artifacts are templates under `deploy/templates/`; historical machine-specific
nginx and split frontend/backend service files have been removed.

Choose paths, accounts, ports, service scope and ingress for your installation
through the deployment input. Keep the installed topology, local overrides and
protected recovery locations in an operator-owned inventory outside version
control. Historical release notes are not a reliable source of current host
configuration.

Every website release includes a Website Changelog review. Prepare its entry
during release review with the local [$news-update skill](../.agents/skills/news-update/SKILL.md),
then complete the [publication step](#publish-website-changelog) after acceptance.

## Build and validate

A pull changes source only; it does not prove that the running process or static
assets use that commit. The installed startup preflights must use the same
release's migration files as its compiled artifacts. If the source checkout has
advanced, pin the preflight path to the retained, verified release workspace and
record that host override in the operator inventory. Qualify the actual installed
commands before restarting: newer, unapplied migrations in a mutable checkout
can otherwise prevent both the release and its rollback from starting. Update
the pin with each release; do not apply unrelated migrations to clear this gate.

Record `git status`, the exact commit, and the currently served generated asset before changing anything. Run the complete non-mutating
quality matrix against isolated test dependencies:

```bash
pnpm --dir backend install --frozen-lockfile
pnpm --dir frontend install --frozen-lockfile
pnpm --dir backend config:check
pnpm --dir frontend config:check
pnpm --dir backend format:check
pnpm --dir backend lint
pnpm --dir backend type-check
NODE_ENV=test pnpm --dir backend test --runInBand
pnpm --dir frontend format:check
pnpm --dir frontend lint
pnpm --dir frontend type-check
pnpm --dir frontend test:unit --run
pnpm --dir backend build
pnpm --dir frontend build
./scripts/check-config-literals.sh
```

The backend test process must not inherit production database or Redis values.
Before a database-backed test or migration rehearsal, print and inspect only the
non-secret environment name, host, port, and database name; prove they identify
disposable services. A passing `config:check` proves syntax and policy, not
dependency identity or reachability. See [Configuration and
Environments](environments.md) for dotenv precedence.

`pnpm --dir frontend build` writes to `frontend/dist`. If that directory is
currently served, build in an isolated release workspace and stage the complete
output instead of changing the live tree underneath the old backend. Verify the
staged `index.html` and every referenced generated asset before cutover; do not
assume extra package-script arguments changed Vite's output directory.

Fingerprinted frontend `/assets/` files have a one-year immutable origin lifetime
and do not issue CSRF cookies. Only filenames with Vite's eight-character content
hash receive that early static policy. Publish new content under new hashed URLs
and retain the prior release/recovery artifacts; do not overwrite a hashed file
with different bytes. HTML and service-worker entry points remain revalidatable.
During acceptance, check first anonymous asset responses, origin cache headers,
ETag/conditional responses, newly served HTML and referenced assets, and repeated
Cloudflare `HIT`/`Age` behavior. Origin headers alone do not establish edge
freshness. Dynamic APIs, authenticated pages, PvP and permission-sensitive maps
must retain their own privacy/cache policies.

From `backend/`, run the freshly compiled static and live gates with the selected
production environment installed:

```bash
node dist/scripts/productionPreflight.js --configuration
node dist/scripts/productionPreflight.js --dependencies
```

The first command aggregates invalid configuration and verifies the migration
bundle. The second verifies required tables, the canonical MUD-owned
`server_reboots` shape, absence of the prohibited incoming extension foreign
key, the completed session digest/epoch schema without legacy bearer columns,
nonempty and internally consistent wiki
object and mob generations with persisted source identity, a non-empty
world-map projection (surface rooms and zone entrances), the complete
migration ledger, general cache, the optional scoped presence read/subscription
operations, and the auction engine/timestamp contract when direct auction writes
are explicitly enabled. Other feature projections still need explicit
data-readiness checks,
and neither preflight nor `/health` proves that a feature query is semantically
correct. They do not replace
the test suite or the release-specific acceptance checks below. The rendered
unit runs configuration as an `ExecCondition`; configuration refusal status 78
leaves the unit skipped instead of entering a restart loop. The availability
watchdog retries that start once per minute, so the site returns without another
operator step once the configuration is corrected.

### Publish wiki reference data

The wiki publisher verifies the configured `MUD_DIR`, materializes a temporary
detached worktree at its recorded revision, parses the complete object and mob
projection from that private snapshot, refuses an empty generation, and swaps
the whole projection in one transaction. Run it only from the selected clean
MUD checkout and record that checkout's immutable identities:

```bash
git -C /absolute/path/to/selected/mud-checkout status --short
git -C /absolute/path/to/selected/mud-checkout rev-parse HEAD
git -C /absolute/path/to/selected/mud-checkout rev-parse 'HEAD^{tree}'
pnpm --dir backend sync-flags
pnpm --dir backend wiki:publish \
  --source-revision <recorded-commit> \
  --source-tree <recorded-tree>
pnpm --dir backend extract-map-data
node backend/dist/scripts/productionPreflight.js --dependencies
```

Keep the recorded commit reachable from the configured MUD Git repository.
Wiki object- and mob-detail cache misses use that exact revision to reconstruct
flatfile-only details, including load locations, spawns, and equipment, without
reading whichever branch is currently checked out.

The status output must be empty. The flag sync must complete before the wiki
publisher because mobile race codes are resolved from that atomic projection.
The publisher refuses an aggregate with rejected flatfile input or missing mob
filter metadata. It stores the commit, tree identity, and published object/mob
counts with the same transaction as the rows. A failed
parse, insert, or marker write leaves the prior generation intact. Complete the
clone rehearsal and backup gates before publishing on a shared environment.

The map extractor is the third publisher and must not be skipped: without it
every `/api/wiki/map/*` endpoint answers successfully with empty data and
`/wiki/map` renders a blank map with no error. It reads `areas/zon` and
`areas/wld` from the configured `MUD_DIR` working tree (not a detached
snapshot, so run it from the same clean checkout whose revision was recorded
above), stages the complete surface, newbie, Underdark, and Depths projection
in memory, refuses an empty generation, and replaces `wiki_zone_entrances` and
`wiki_map_positions` in one transaction while preserving existing continent
assignments and recomputing `wiki_continents` centers. It writes only
website-owned tables and is idempotent; rerun it whenever the MUD area files
change. After a re-extraction, remove the private cache's `wiki:mapBounds*`,
`wiki:mapImage*`, `wiki:mapSectors:*`, `wiki:tiles:*`, `wiki:entrances:*`, and `wiki:continents`
keys with `SCAN` plus `UNLINK` (the rendered Redis disables `FLUSHALL`), or
accept their TTLs of up to 24 hours. The dependency preflight rejects an empty
map projection. Sector reads can also reuse a process-local result for up to
60 seconds; let that result expire before verifying the refreshed terrain.

### Publish MUD news

The website reads `mud_info.name = 'news'`. Editing the separate MUD
checkout's `lib/information/news` does not publish it, and saving through
`/admin/news` changes the database without writing that tracked file. Select
and reconcile the intended source before a later import overwrites website
edits. Website Changelog entries are a different content stream.

For a separately authorized MUD file publication, the MUD-owned
`scripts/import_help_to_prod.sh --news-only` path imports only news. Its
`--news-only --dry-run` mode validates source presence and reports byte count
without connecting to the database; it is not a backup or a comparison with
the existing row. Use the selected MUD revision's
`docs/content/HELP_SYSTEM.md` for its exact source, target-confirmation and
transaction requirements. Avoid the bulk import for a news-only update.

After a database edit/import, the MUD's display string remains cached until an
authorized immortal runs plain `page` (no arguments), or the game boots again.
`page help`, `page info` and periodic information-map refreshes do not reload
that news display string. A website publication does not authorize a MUD
restart. The MUD's `docs/operations/information-cache.md` describes the
separate cache owners.

Saving and announcing are separate website actions. External imports do not
emit the website's announcement event. When an announcement is intended,
preview its extracted section and use the permissioned announce action after
verifying the saved text. Browser push additionally requires its own configured
and accepted rollout. See the [news API contract](api/README_api.md#mud-news-publishing)
for limits, parsing, editor preservation and browser-cache behavior.

### Publish Website Changelog

Website release notes live in `website_changelog`, edited at `/admin/changelog`
and served by `/api/changelog` on **News → Website Changelog**
(`/news?tab=changelog`). A source checkout, build, Markdown edit, or MUD news
import does not publish these entries.

Use the local [$news-update skill](../.agents/skills/news-update/SKILL.md) to
compare existing entries and drafts with the exact deployed website revision.
Prepare readable visitor-facing HTML before cutover; publish only after the
normal acceptance checks and stability soak succeed. Reuse an existing matching
draft and record its ID with the release evidence. If publication is outside
the authorized release scope, finish the payload and report that remaining step.

Publishing requires an authenticated `manage_news` editor (or overlord) and
triggers the application's changelog notifications. Use the existing UI/API,
including its session and CSRF checks. After a failed or ambiguous request,
read back the row before retrying; creation is not idempotent. The skill's
[publishing reference](../.agents/skills/news-update/references/publishing.md)
documents fields, visibility, and retry behavior.

Before closing the release, verify the public API entry and expand it on a fresh
anonymous `/news?tab=changelog` page; verify admin-only entries with the intended
reader instead. Record entry ID/version, covered release, and verification in
the protected release evidence. When there is no new reader-visible change or
the release is already covered, record that reason instead of posting filler.
Keep a failed deployment's entry unpublished; reconcile any published claims if
the application is rolled back.

## Release evidence and rollback set

Before mutating production, create a mode-0700 release directory outside the
checkout. Store each sensitive artifact as mode 0600 and maintain a checksum
manifest. At minimum preserve or record:

- the release commit, dirty-worktree state, and last-known-good commit;
- pre-change backend/frontend environments and installed deployment config;
- rendered unit link targets plus loaded unit properties;
- the prior `backend/dist` and `frontend/dist` trees;
- a fresh transaction-consistent database dump including routines, events, and
  triggers, validated by the compression tool and a disposable restore;
- the database software version, selected non-secret endpoint, migration status,
  and declared expected data changes;
- pre-cutover service PIDs, active timestamps, restart counters, and ingress/DNS
  rollback identifiers when ingress will change.

Keep raw credentials and player rows out of the journal. The journal should name
protected artifact paths and checksums rather than reproduce their contents.
Do not remove the last-known-good artifacts or database dump when cleaning the
disposable rehearsal environment.

## Rehearse database changes

DurisWeb shares tables with the MUD, so every production schema release is a
backup-first forward migration:

1. Start disposable database and cache services on confirmed-unused loopback
   endpoints. Match the production database product and major/minor version.
2. Restore the exact fresh production dump. Use an authenticated `SELECT 1` as
   the readiness gate; a bare administrative ping can succeed before the
   intended identity/database is usable.
3. Confirm table names, the Knex ledger, required records, and row counts for all
   tables the release promises not to change. Account for known append-only
   activity between the dump and comparison rather than accepting unexplained
   drift.
4. With an explicitly isolated environment, run `migrate:status`,
   `migrate:latest`, and `migrate:status` against the clone. Confirm that only the
   reviewed pending files ran and that the resulting ledger has no pending
   entries.
5. Run the backend suite and the compiled dependency preflight against the
   migrated clone and isolated cache. Exercise the MUD runtime/schema verifier
   too when a migration can touch MUD-owned tables.
6. Restore-test the final backup and repeat the forward path if the production
   backup changed after rehearsal.
7. Immediately before the live migration, print and confirm the production
   environment plus non-secret database endpoint, compare the exact pending set
   with the rehearsal, and take a final backup. Apply only that reviewed forward
   set, then rerun status and the compiled dependency preflight.

For a new website installation, use the explicit
[website baseline procedure](../backend/schema-baselines/README.md#operator-procedure)
after the MUD owner provisions and verifies the game schema. Confirm the target,
approved external-schema hash, bundle checksum, and isolated rehearsal evidence.
For an existing ledger, inspect schema compatibility before optional `adopt`;
it records provenance without replacing rows or inventing migration history.
Unknown or differently collated web shapes require reviewed forward repair.
The custom migration source and dependency preflight independently reverify
fresh-baseline coverage; incomplete installation is not accepted as applied
history. Keep the website writers stopped during baseline/adoption operations.

The historical down chain is not a production recovery mechanism. Never repair
the shared ledger, replay pre-Knex SQL, or run a down migration merely to make a
status command green.

Image-removal releases must include the
[intent migration and recovery contract](../backend/schema-baselines/README.md#forum-image-removal)
before starting website writers. Keep pending image rows and their intent
through recovery; an application rollback must not reopen those objects for
reuse. The migration's guarded down deliberately refuses outstanding removal
work. Provider acknowledgements cover origin objects only; assess caches and
backups separately when verifying a real erasure request.

The prepared [two-class SQL retention](runbooks/retention-execution.md) remains
source-disabled. A future authorized release must stop/drain every old website
writer, include `20261017005000_web_retention_runs.ts` in the protected clone
rehearsal and retire legacy analytics-cache writers everywhere before enabling
execution. Preserve `web_data_holds`, `web_retention_runs` and reserved retention
control state through recovery. Never clear history or restore deleted personal
data merely to roll back application code. General restore/removal replay is
still an open P6 requirement; do not enable execution before its acceptance and
named policy/class approval. The CLI explicitly confirms both SQL and Redis
targets, and neither deployment configuration nor a preview file approves it.

MUD-owned tables are authoritative. A web migration must preserve their sealed
column contract and must not add an incoming foreign key from a web extension
table that changes the MUD's runtime fingerprint. A successful web migration is
not releasable until both the compiled preflight and applicable MUD verifier
accept the clone.

### Application restore boundary

Before interpreting backup cleanup results, read the
[archive cleanup and recovery runbook](runbooks/backup-archive-cleanup.md).
Unconfirmed unlink retains the archive record; a partial failed-backup batch
stops and requires refreshed inspection. An older cleanup failure does not
invalidate a newly completed backup. Missing-file records and possibly active
writers are preserved rather than discarded by list-time age assumptions.
The prepared [managed ZIP admission protocol](runbooks/managed-archive-holds.md)
now enforces holds for that registered path; it requires Linux identity and a
reviewed local filesystem. Stop/drain every older writer/reader before using it,
include the compiled worker and preserve its private journal through recovery.
Unknown worker domains or state remain review-blocked, never cleared by age.
Registered uploads now use persistent private managed files; legacy temporary
uploads/dump/staging copies, approved age limits and protected offline replay
remain open. Complete the preservation gate below before stopping the old unit.

### Legacy temporary-copy preservation gate

The maintained unit uses `PrivateTmp=true`. systemd removes a service's private
temporary files after the service stops; see its
[execution reference](https://github.com/systemd/systemd/blob/main/man/systemd.exec.xml)
and [temporary-directory guidance](https://github.com/systemd/systemd/blob/main/docs/TEMPORARY_DIRECTORIES.md).
The old uploader wrote `backup-upload-<timestamp>-<random><original-extension>`
under the service's `os.tmpdir()`, without durable ownership or writer receipts.
It appended `path.extname(file.originalname)` and also accepted ZIP MIME type,
so valid uploads can have `.dump`, `.ZIP`, another original suffix, or no suffix.
Discover them by the stable `backup-upload-` prefix, not by a `.zip` filter.
Checking the host's
ordinary `/tmp`, or finding no row in `mud_backups`, does not inventory that
private namespace. New persistent uploads do not adopt those older files.

#### Protect private temporary files from an unexpected service exit

The watchdog pause does **not** disable the application's `Restart=always` or
prevent `PrivateTmp` cleanup after a crash. Before lengthy inventory/copy work,
keep the existing private temporary directories alive independently of that
unit. A bare namespace descriptor or `nsenter` process is not sufficient proof
that systemd will retain its managed backing directories.

Use a separately reviewed, temporary **keeper unit** in the same systemd manager:
`PrivateTmp=true` and `JoinsNamespaceOf=` select exactly the already-running old
application unit, and `After=` orders its start. systemd documents this sharing in
[JoinsNamespaceOf](https://github.com/systemd/systemd/blob/v255/man/systemd.unit.xml)
and [PrivateTmp](https://github.com/systemd/systemd/blob/v255/man/systemd.exec.xml).
The keeper must remain active independently: no `Requires=`, `BindsTo=`, `PartOf=`
or stop-propagation link from the old application, its dependencies or release
target. Keep it outside the group stopped by release/rollback commands.

For an authorized **user-manager** window, the reviewed command has this shape;
replace both names with the exact old unit and a new unique keeper name:

```bash
legacy_unit='reviewed-old-unit.service'
keeper_unit='reviewed-unique-keeper.service'
systemd-run --user --unit="$keeper_unit" \
  --property=Type=exec --property=PrivateTmp=yes \
  --property="JoinsNamespaceOf=$legacy_unit" --property="After=$legacy_unit" \
  --property=Restart=no /usr/bin/sleep infinity
```

For system-manager units, omit `--user` and explicitly select the reviewed
website service identity with `User=`/`Group=` properties. Use the host's reviewed
absolute sleep executable. Starting a keeper does not authorize a restart,
copy, deletion or any change to the application unit's restart policy.

Before accepting the keeper:

- Record the original unit invocation/PID and verify it did not restart during
  acquisition. A newly started application/keeper cannot prove that a retired
  namespace's files survived.
- Compare device/inode identities of the actual private `/tmp` and `/var/tmp`
  directories, and the selected legacy upload root, through the live original
  and keeper processes. Verify representative existing file identities/bytes
  privately. Equal whole mount-namespace IDs are not required; actual shared
  directories are the relevant identity.
- Verify the keeper is active, has the intended service identity, shares the
  exact old unit, and has no stop coupling. Retain its unit/invocation identity
  in the private release evidence and keep it alive through the entire gate.
- Rehearse an unexpected old-process exit, its automatic restart and an explicit
  old-unit stop using **disposable fixture units on the target systemd version**.
  The original temporary files must remain accessible with the same identities
  through the keeper. Do not crash the live website to perform this rehearsal.

A local systemd 255 rehearsal passes in both user and system managers: without
a keeper, crash/restart unlinks the original temporary file; with a keeper it
survives crash/restart and explicit source-unit stop. It is removed only after
the keeper stops. These are local fixture results, not production qualification.

This protects against cleanup caused by the old unit exiting. It does not fence
application writers/cleanup, prove consistent bytes, or survive losing the
keeper/host. Keep the existing writer-fence and protected-copy requirements
below. If the keeper exits or its identity/sharing is uncertain, stop the release
and treat protection as unconfirmed. Release the keeper only after independently
verified persistent protected copies cover the declared scope and the approved
teardown gate has passed. If this method is unavailable, require an independently
verified crash-safe copy covering the old private directories before inventory;
watchdog pause, a plain bind mount or a listing is not a substitute.

During a separately authorized release, before **any** application stop/restart
or restart of a dependency that stops it:

1. After establishing and verifying the independent keeper above, confirm the approved [maintenance notice](../deploy/maintenance/README.md#each-maintenance-window)
   is active and verified on every configured public website/API hostname,
   including canonical-host aliases, before inventory or preservation.
   Check the per-host status and API/write/upgrade refusals in that procedure;
   a redirect or a notice on only one hostname does not close other ingress.
   This does not close existing requests or background writers. Pause and verify
   the existing watchdog maintenance mechanism. Its pause
   expires after four hours; preserve the gate through the entire approved
   window. Keep Cloudflare ingress and the tunnel configured. Establish a
   reviewed way to prevent new legacy upload/backup operations and to fence
   their writers without first tearing down the old unit's temporary namespace.
   No existing runtime flag or a successful `/health` check proves that fence.
2. Identify the actual old service/process and its mount namespace privately.
   Establish and verify the independent private-directory lifetime protection
   above **before inventory**. Inventory its actual temporary-upload root and configured backup root,
   including raw `temp_<id>.sql` and `temp_staging_<id>` copies. Preserve unknown,
   active, shared or unregistered files. Names, ages and completed/failed SQL
   statuses alone cannot prove that an old writer stopped.
3. Before namespace teardown, preserve and independently verify required bytes,
   physical identities and ownership/recovery evidence in a reviewed persistent
   protected location. Establish consistency and writer closure with the
   reviewed fencing procedure. A directory listing, file count, inspection
   summary or unverified copy is insufficient. Do not extract or execute an
   untrusted upload to establish preservation. Keep current hold/request/run
   evidence independent of archived snapshots.
4. Reconcile every discovered copy, active hold and unknown outcome with the
   approved adoption/disposition procedure. A second copy does not itself
   authorize deleting an original held copy. If preservation, writer fencing,
   namespace coverage or hold-compatible teardown is unverified, **stop the
   release before stopping/restarting the service**. Record the unresolved
   category privately; do not mark these copies erased or protected by the
   managed ZIP receipts.

Only after this gate passes may the later stop/drain, migration and cutover
steps proceed. Do not disable `PrivateTmp`, manually remove its backing directory,
or treat systemd cleanup as the hold-aware remover. Discovery/adoption/fencing
tooling and a rehearsed preservation procedure remain required P6 engineering;
these instructions are a release gate, not evidence that it has been satisfied.

The rehearsal above uses an operator-created, transaction-consistent dump and
restores it into an empty disposable target. It is distinct from the admin
backup service's legacy restore path. Both application restore endpoints and
direct service calls are unavailable even with
`ALLOW_UNSAFE_DATABASE_RESTORE=true`; no runtime switch enables them. The old
asynchronous filtered `REPLACE` executor has been removed. It was not a complete
point-in-time restore, was not byte-safe for arbitrary BLOB data, had no
source/schema/target manifest and could not reapply current holds/removal
history. Backup creation, archive inspection/download and historical restore
status remain available under their existing permissions.

This closure prevents that application bypass; it does not make physical backup
expiry or restore-removal replay complete. Preserve current hold/run/control
and future subject-request evidence independently from a recovered archive.
Before any separately authorized restored target accepts traffic, reapply the
approved current dispositions/holds offline and verify them independently. Never
infer that an old archive's ledger is the latest authoritative evidence. No
shared restore or MUD operation is authorized by this source change.

A backup is recoverable only after a matching empty-target drill verifies the
complete declared table scope, bytes, schema and migration identities, row
counts or digests, application behavior, and MUD ledgers. Record the archive
checksum, source and target, consistency method, software/schema versions,
RPO/RTO, and the last successful drill. Selective account or character recovery
requires a MUD-owned import/compensation operation that reconciles ownership,
custody, balances, revisions, ledgers, caches, and audit evidence. See the
[restore contract](ARCHITECTURE.md#restore-boundary).

## Render host configuration

Create the dedicated operator input outside the checkout:

```bash
install -m 0600 deploy/deployment.env.example /absolute/operator/path/deployment.env
```

Edit every value. `DEPLOYMENT_ENV_FILE` must name that same installed file;
`BACKEND_ENV_FILE` names the separately protected backend runtime environment.
The cache service consumes `CACHE_REDIS_PASSWORD` from the backend environment,
so that file is the credential owner for both the application and managed
Redis. Set `DEPLOY_CLOUDFLARED_ENABLED` and `DEPLOY_NGINX_ENABLED` explicitly;
values in a disabled group are ignored, while every value in an enabled group
must be replaced. `NGINX_SERVICE` names the system service recovered for an
Nginx-only ingress; Cloudflared remains the selected user service when both
groups are enabled. Health URLs must not contain URI user-info or credentials.
Then render:

```bash
deploy/scripts/render-config /absolute/operator/path/deployment.env
```

The required `RENDER_OUTPUT_DIR` receives:

- systemd units for the application and private Redis cache;
- the availability watchdog service and its one-minute timer;
- a Redis base configuration without an embedded password;
- the Cloudflare unit when its group is enabled;
- bootstrap and TLS nginx configurations when their group is enabled;
- a non-secret deployment selection consumed by the complete-group recovery
  and acceptance command.

The renderer rejects missing values, unsafe input permissions, symlinks,
unresolved/example placeholders, and missing or non-empty unmarked output
targets. Create the dedicated output directory before rendering; the renderer
marks it so later renders can update only that owned location. Inspect the
output, install the Redis/nginx files at the configured paths, and link the
rendered systemd units from their actual output directory. At service start,
`run-durisweb-redis` copies the installed base
configuration into systemd's mode-0700 runtime directory and appends the
backend-owned password to a mode-0600 runtime config; the secret never appears
in `ExecStart`. For user services, enable linger for the selected service
account and verify `Linger=yes` before enabling units.

`DEPLOY_SERVICE_SCOPE=user` is the default.
To use the system manager instead,
set `DEPLOY_SERVICE_SCOPE=system` and `SERVICE_USER` to an existing non-root
account. All website units then use that identity and `multi-user.target`;
the recovery selection records their scope. System mode preserves IPC owned
by the account on service stop because it may also own the separately managed
MUD. Both launchers use systemd's private `RUNTIME_DIRECTORY`, which works in
either scope without relying on a login session's runtime directory.

Some AppArmor hosts implicitly confine user-service namespace setup before
bubblewrap executes. A profile for bubblewrap alone may not overcome that
inherited restriction. Validate the exact sandbox flags under the chosen
manager. System mode can preserve the same unit restrictions while running as
the unprivileged account; do not disable host-wide user-namespace protection.

The renderer selects the application's process-monitor policy from service scope.
User scope disables `ProtectSystem`, `PrivateTmp`, `ProtectKernelTunables`, and
`ProtectControlGroups`: their user-service filesystem namespaces prevent reading
the paired MUD process's `exe` and `cwd` links under `/proc`. This trades those
four sandbox protections for authoritative process identity checks. System scope
keeps `ProtectSystem=full` and the other three enabled. Other restrictions and
the cache/tunnel units are unchanged; missing, unrelated, or ambiguous MUD
processes still report stopped.

When replacing a host-local process-monitor override, first render and review
the exact unit, verify it with the selected systemd manager, and qualify its
process-monitor result on the host. Preserve the old unit and override in private
recovery storage. Install the rendered application unit, remove only the now
redundant four-property override, reload, and restart only the website application.
Preserve unrelated drop-ins (including any deployed-release preflight pin).
Verify the loaded properties, actual MUD identity/status, and public health;
restore the previous unit/override if acceptance fails. Do not restart the MUD,
database, cache, or required tunnel for this change.

The application unit permits the mount, user, IPC, UTS, and cgroup namespaces used
by its bubblewrap terminal; PID and network namespace creation remain denied.
On hosts restricting unprivileged user namespaces through AppArmor, install a
profile for the configured bubblewrap executable that permits `userns`, and
verify the terminal sandbox under the application unit's restrictions.

The cloudflared launcher uses only the selected tunnel's connector token from
`CLOUDFLARE_TUNNEL_TOKEN` in the owner-controlled mode-0600 file specified by
`DEPLOYMENT_ENV_FILE`. The renderer can use a separate input without any token.
It makes no Cloudflare API request at startup and needs no account-management or
DNS-edit credential. It validates the deployment file and runtime directory,
writes a mode-0600 token file for cloudflared 2025.4.0 or newer, and strips the
child environment. Older versions receive only `TUNNEL_TOKEN` plus the configured
home and PATH. A missing connector token refuses startup with exit 78.

Before migrating an existing shared API credential, inventory its permissions,
resource scope, and consumers with the account owner. Obtain the connector token
through the owner's Cloudflare dashboard or an authorized provisioning API call;
see [Cloudflare tunnel tokens](https://developers.cloudflare.com/tunnel/reference/tunnel-tokens/).
This token permits running that tunnel; it is not a general Cloudflare API key.
Store it in the protected input, remove the old `CLOUDFLARE_API_TOKEN`,
`CLOUDFLARE_ACCOUNT_ID`, and `CLOUDFLARE_WEB_TUNNEL_ID` runtime entries, and render.
Never display a token, put it in a command argument, or commit it. Preserve the
ACME credential and renewal configuration while certificate renewal needs them.

Qualify the actual launcher with the replacement input and verify tunnel readiness
and every required public health hostname before retiring the old runtime setup.
For a tunnel carrying other services, preserve its routes and use a temporary
replica during the connector handover. Keep protected recovery instructions and
the prior working configuration outside Git. Record credential scopes, consumers,
and checks without token values; do not assume credentials from a retired host
were rotated on this installation.

To rotate the connector token, rotate it in Cloudflare, provision the new value in
the protected input, and restart/verify connectors in batches. Existing connected
replicas stay connected after rotation, but the old token cannot reconnect; an
old configuration is therefore not a valid credential rollback. Recovery must
use the current token. API/DNS key rotation is separate and must account for all
its consumers, including ACME renewal.

### Install rendered artifacts

Treat the render directory as installed state: linked units depend on it, so do
not remove or rotate it out from underneath systemd. Use this order:

1. Inspect the rendered files for unresolved placeholders and unexpected secret
   material. The Redis base file must not contain `requirepass`.
2. Install the rendered Redis/nginx files at their configured destinations.
3. Verify every rendered unit before linking it:

   ```bash
   systemd-analyze --user verify /absolute/render/output/systemd/*.service \
     /absolute/render/output/systemd/*.timer
   ```

4. Link the exact enabled-group units from the render directory. `--force` is
   appropriate only after resolving the current links and proving they are the
   intended DurisWeb units:

   ```bash
   systemctl --user link --force /absolute/render/output/systemd/durisweb-redis.service
   systemctl --user link --force /absolute/render/output/systemd/durisweb-production.service
   systemctl --user link --force /absolute/render/output/systemd/playduris-cloudflared.service
   systemctl --user link --force /absolute/render/output/systemd/durisweb-watchdog.service
   systemctl --user link --force /absolute/render/output/systemd/durisweb-watchdog.timer
   systemctl --user daemon-reload
   ```

   Omit the optional tunnel unit when Cloudflared is disabled. Reload only after
   all link targets and installed configs exist. Resolve the links again after
   reload and compare PIDs/active timestamps; a daemon reload should not be
   assumed to restart or preserve a service without evidence.

5. Enable units only after their dependencies, preflights, and local health have
   passed, and enable `durisweb-watchdog.timer` last. Keep old unit definitions
   in the protected release snapshot rather than in the checkout.

Manual invocations of an account-local Redis binary or `redis-cli` may require
the same `REDIS_LIBRARY_PATH` rendered into the cache unit. A dynamic-loader
error occurs before network authentication and must not be diagnosed as a bad
Redis credential.

For system scope, use `systemd-analyze verify` and install root-owned copies of
the reviewed units under `/etc/systemd/system` instead of linking them into a
user manager. Run `systemctl daemon-reload`, then start/enable only the selected
system group. Keep the operator input owned by `SERVICE_USER` for the tunnel
launcher's ownership check. `recover-deployment` selects `--system` from its
rendered control file; starting system services requires the corresponding
operator authority. Read-only `--accept-only` checks can run as the render owner.
Never leave both managers enabled on the same listener ports. Snapshot the old
group, stop it completely, start the new group, and re-run acceptance and the
bridge soak. Switching managers is a coordinated application/cache/tunnel
restart, not a database or MUD restart.

The system-scope watchdog runs as root because only the system manager can start
system units. It therefore executes a root-owned copy of the script rather than
the checkout, which the service account can modify. Install that copy with the
units, and reinstall it whenever the script changes:

```bash
install -o root -g root -m 0755 deploy/scripts/durisweb-watchdog /usr/local/sbin/durisweb-watchdog
```

## Keep the site available

Every long-running unit restarts after any exit except configuration refusal
(status 78), with no start rate limit, so repeated dependency failures cannot
park it permanently. Public HTTPS probe failures are reported for investigation.
Automatic connector restarts require a sustained failure of the local readiness
probe. This matters most for the tunnel: cloudflared can exit 0
after losing every edge connection, which `Restart=on-failure` treats as a
deliberate stop. The tunnel is ordered after the application but not bound to
it, because systemd stops a bound unit when the application restarts after a
failure and never starts it again.

`durisweb-watchdog.timer` runs `durisweb-watchdog.service` every minute. Each
run:

- starts the cache, application, fronting Nginx, or tunnel unit when it is
  inactive or failed, whatever stopped it;
- restarts the application after three consecutive checks in which the local
  `/health` route returns no DurisWeb health document; a degraded document is
  logged but is not a reason to restart;
- restarts the tunnel after three consecutive failed readiness checks, or after
  three failed public `/health` checks while the application answers locally;
- restarts a given unit at most once every ten minutes.

A run that finds a problem exits nonzero, so `systemctl status` shows the most
recent finding and `journalctl -u durisweb-watchdog.service` (or
`journalctl --user-unit` for user services) records every action. Start the
service manually to check immediately.

Before deliberately stopping any unit, pause the watchdog by creating a `pause`
file in its state directory: `/var/lib/durisweb-watchdog` for system services or
`~/.local/state/durisweb-watchdog` for user services. A pause is honored for four
hours, so a forgotten pause cannot keep the site offline indefinitely. Remove it
once acceptance passes, and do not stop or disable the timer instead.

The watchdog cannot report a host that is itself offline. Pair it with an
off-host monitor of the public health URL and the Cloudflare tunnel health
notification.

## Cutover sequence

For a visitor-facing maintenance reason that survives an offline origin/tunnel,
prepare the optional [edge availability notices](../deploy/maintenance/README.md)
before the window. Its operator switch and frontend popup are separate from
service recovery; committing the implementation does not activate either.

Inspect reverse dependencies before restarting any database or Redis service.
The maintained application unit `Requires=` its private cache, so a cache
restart also restarts the application. The tunnel is not bound to either: it
stays connected and returns gateway errors until the application answers
again. A shared MUD Redis or database can have separate hard dependencies that
make its restart player-visible.

1. Declare any required maintenance window and record connected-player impact.
   Pause the availability watchdog before stopping anything. Capture the app,
   cache, tunnel, database, and MUD PIDs, active timestamps, and restart
   counters.
2. Pass the clone rehearsal, final live migration gate, compiled preflights, and
   rendered-unit verification before stopping healthy processes.
3. If the private cache configuration changed, restart the cache first and
   expect the application to restart with it. Verify authenticated `PONG`.
4. Switch the complete staged backend/frontend artifacts. Do not expose a
   partial frontend build.
5. Recover the complete rendered group and require acceptance before ending
   maintenance:

   ```bash
   deploy/scripts/recover-deployment /absolute/render/output
   ```

   This explicitly starts the cache, application, and selected optional ingress,
   then requires `ActiveState=active`, `Result=success`, `NRestarts=0`, and
   bounded local and configured public `/health` responses with the
   `durisweb-backend` service identity and healthy database/cache checks. Use
   `--accept-only` to prove the same gate without starting anything. An
   Nginx-only selection uses `systemctl --system`; run recovery from an operator
   identity already authorized to start that configured service. The command
   does not elevate privileges or invoke `sudo`.
6. Do not restart the MUD or shared database as part of a web-only release.
   Compare their PIDs and active timestamps with the pre-cutover record.
7. Enable the validated units and run the acceptance matrix. Unexpected
   `NRestarts`, dependency restarts, or a mismatched served asset stop the
   release and trigger rollback analysis. Remove the watchdog pause once
   acceptance passes.
8. After acceptance and the stability soak, complete
   [Website Changelog publication](#publish-website-changelog) or record the
   verified no-news reason before closing the release.

## Acceptance and rollback

Listener startup can race the first probe. Use a bounded retry that includes
connection-refused, then require structured content from the real route. The
backend readiness path is `/health`, not `/api/health`; an unknown path can be
served by the SPA fallback, so HTTP 200 alone is not health evidence.

```bash
curl --fail-with-body --connect-timeout 5 --max-time 15 \
  --retry 15 --retry-max-time 60 --retry-connrefused --retry-delay 1 \
  http://127.0.0.1:3001/health \
  | jq -e '.status == "ok" and .service == "durisweb-backend" and .checks.database == "ok" and .checks.cache == "ok"'
```

Use the configured origin rather than the example port. After start or restart,
verify:

- the configured local and public health endpoints;
- `/api/ping`, `/api/site-config`, the SPA shell, and a generated asset;
- `/api/wiki/map/bounds?layer=0` with non-zero extents,
  `/api/wiki/map/image?layer=0` returning a full-size `image/png` and
  `/api/wiki/map/sectors?layer=0` returning the layer's sector grid, then the
  `/wiki/map` page showing terrain and entrance markers in a browser, with the
  painted view filling in;
- allowed-origin CORS and rejection of an untrusted origin;
- browser application WebSocket ping/pong, plus fresh authenticated MUD bridge
  state. If a direct MUD WebSocket handshake must be tested, do it before the
  backend owns the deployment's single service connection or from an isolated
  identity; a competing same-host connection can evict the live bridge (tracked
  in [DurisMUD #116](https://github.com/LuminariMUD/DurisMUD/issues/116));
- raw/TLS MUD connections when those endpoints are enabled;
- HTTP-to-HTTPS redirects and intended HSTS/content-type hardening at public
  ingress;
- Redis connectivity, authenticated bridge state, and unexpected restart count;
- service `ActiveState`, `Result`, `NRestarts`, PID/timestamp preservation for
  out-of-scope dependencies, and the optional tunnel readiness endpoint;
- `migrate:status` with no unexpected pending files and the freshly compiled
  dependency preflight;
- recent error-priority logs. Use `journalctl --quiet` in assertions so its
  literal `-- No entries --` banner is not mistaken for an error.

The production backend redirects website aliases from `ALLOWED_ORIGINS` to the
origin in `SITE_URL` before serving the SPA or setting cookies. It uses the
original Host header, so ingress must preserve the public hostname. Paths and
queries are preserved with HTTP 308; API requests, mutations, and exact `/health`
keep their existing contracts. Align the frontend API, WebSocket and static URLs
with the canonical site. Host-only CSRF cookies cannot be read by JavaScript on
another hostname, even when CORS permits both origins. Verify login through each
public alias, not just the canonical login page.

The frontend registers `/service-worker.js`. Keep the backend's legacy `/sw.js`
retirement endpoint reachable on both canonical and alias hosts: old cached apps
still check that URL for updates. It activates immediately, unregisters itself,
and reloads its windows through the network so both the canonical redirect and
the current frontend take effect. It does not delete browser storage. Deploy the
backend and frontend together, and verify an update from the prior cached app on
each hostname. Already-open tabs check for updates hourly; reopening/reloading
also triggers the browser's update checks. Do not redirect `/sw.js` at an upstream
proxy or edge rule, since browsers reject redirected service-worker updates.

For an installation using a separate Nginx redirect instead, set the optional
operator value `NGINX_CANONICAL_ORIGIN` to the canonical HTTPS DNS origin (no
port, path, or trailing slash). The renderer then produces `nginx/canonical-redirect.conf`,
which preserves ACME and exact `/health` routes and redirects other requests
with HTTP 308. Install or include this artifact **instead of** the existing
HTTP vhost for those names; do not install both it and the HTTP server from
`production.conf` or `bootstrap.conf`. Keep the canonical tunnel hostname routed
directly to the application to avoid a redirect loop. Blank disables generation;
if retiring a previously installed redirect, explicitly remove its live include
and review any previously generated artifact before deploying replacements.
For installations with legacy PWA clients, also proxy exact `/sw.js` to the
backend before enabling that redirect; the template does not supply this exception.

For a Cloudflare-terminated deployment, verify security headers at the edge, not
only at the origin. Its `security_header` zone setting can supply HSTS and
`nosniff`. Start with a deliberate HSTS lifetime and leave subdomain inheritance
and preload disabled unless all affected endpoints have been qualified. Save the
prior setting and keep certificate-valid HTTPS available throughout the cached
HSTS lifetime during recovery. See the
[Cloudflare HSTS requirements](https://developers.cloudflare.com/ssl/edge-certificates/additional-options/http-strict-transport-security/#requirements).

Exercise every enabled, data-backed public surface with its feature-specific
readiness assertion and a real browser at representative desktop and mobile
viewports. HTTP 200, table existence, or an empty-state component is not proof
that profiles, forum categories, wiki objects/mobs, or map bounds are usable.
Require meaningful content, the intended route/origin, no framework overlay or
unexpected console/request errors, and no horizontal overflow.

The dependency preflight rejects a forum that has no non-archived public or
authenticated root category. For a fresh installation, run `pnpm forum:bootstrap`
from `backend/` after migrations. The command is transactionally idempotent: it
adds only missing categories from the approved minimal taxonomy and preserves
all existing identifiers, custom categories, threads, and posts. An administrator
with the configured forum-moderation permission can instead use **Set up the
first category** on the empty forum screen. Do not treat private-only or archived
categories as ordinary-user readiness.

The dependency preflight likewise rejects an empty world-map projection. For a
fresh installation, run `pnpm --dir backend extract-map-data` after the wiki
publisher (see [Publish wiki reference data](#publish-wiki-reference-data)).
The map background is requested from `/api/wiki/map/image` whenever
`VITE_STATIC_URL` equals `VITE_API_URL`; a deployment that configures a
separate static origin must host pre-rendered `duris/maps/layer-<N>.png`
objects there, or the background overlay fails while the data endpoints
succeed.

Run an uninterrupted 10-minute stability soak after the last acceptance action,
sampling at intervals no longer than 30 seconds. Require no unexplained bridge
drop/reconnect. Do not open another MUD WebSocket during that soak; use DurisWeb's
structured bridge state and correlated logs. Record longer idle or reconnect
boundaries, including the 15-minute service-descriptor timeout in DurisMUD #116,
as untested by this window. Longer observation is a separate targeted check when
explicitly requested, rather than an automatic extension of the release soak.

### Numeric zone-map release checks

The `/api/wiki/zones/<number>/map-data` endpoint reads the active manifest and
flatfiles directly; world-map projection extraction and Redis flushing do not
repair its source selection. Restart the website backend when promoting a
resolver change, and verify the configured deployed MUD source and `areas/AREA`.
External `.zon` header edits without a manifest change also require cache
invalidation or a website backend restart. No MUD file rewrite or restart is
needed for this resolver repair.

For the duplicate zone-344 regression, verify the public endpoint selects active
Longhollow instead of inactive Temple2. Check room names, sector types, full visible
topology, counts and saved positions, then repeat with a warm cache and check a
second active zone. The reviewed source fixture has 100 nodes and 251 non-secret
edges; deployed source changes must be reconciled rather than ignored. Room 34400
is the Chieftain's Chamber, sector 1, with a north exit to 34499 in that fixture.
Repeated room IDs alone do not prove the correct world was selected.

Mudlet retains accepted zone maps: issue `/mapreload`, then move or `look` in
Longhollow and verify the fresh request, rendered connections and current room.
Reload the browser MUD client to clear its component-held map, reconnect with an
authorized test session and verify its response and rendered mapper too. Record
either live-client check as pending if no suitable session is available. Publish
the prepared Website Changelog entry only after verified live release acceptance.

Prove release identity by extracting a generated asset name from the staged
build and requiring that exact asset (and expected size or digest) locally and
through every public hostname. A healthy old process or cached old SPA is not a
successful deployment. Confirm the browser-safe site configuration contains the
complete intended endpoint fields, not merely valid JSON. Prefer immutable asset
identity over public HTML byte identity when the edge injects per-response
content.

Schema releases remain backup-first. Restore a transaction-consistent backup to
disposable matching database software, apply the forward chain, compare tables
and row counts, and run the production preflight before touching production.
Historical down migrations are not the recovery plan.

Application rollback uses an explicitly selected last-known-good commit whose
migrations are compatible with the live schema, followed by rebuild, preflight,
and the same complete-group recovery command and acceptance checks. DNS and
database rollback targets must come from a fresh operator journal, never
tracked documentation.

For the fastest code-only rollback, restore the checksum-verified prior compiled
artifacts and rendered/unit configuration, restart through the same dependency
graph, and repeat the full acceptance matrix. A database rollback is a separate
operator-authorized restore from the verified pre-change dump; do not infer it
from application rollback. Restore ingress/DNS only from the pre-cutover
readback recorded for that release.

After acceptance and a stability soak, gracefully stop disposable services,
verify their listeners are closed, and remove only their resolved exact paths.
Retain the release snapshot according to the operator's recovery policy. Fold
new durable lessons into this guide; do not retain a tracked machine-specific
deployment diary as permanent documentation.

## Automation boundary

`.github/workflows/quality.yml` installs each package independently and runs the
configuration-ownership guard plus formatting, lint, and type checks. It does
not run the full test suites, build or publish release artifacts, migrate a
database, mutate ingress, or deploy production. Those gates and release
authority remain explicit operator responsibilities.
