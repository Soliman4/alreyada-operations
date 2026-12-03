# Nile App P1 · release 011 to STAGING only.
#   Worker   alreyada-delivery-api-staging      (wrangler --env staging)
#   Database alreyada-delivery-db-staging      (29ae6c22-afb2-47f1-960f-208c3c8d6121)
# Production (alreyada-delivery-api, alreyada-delivery-db 566ccefc-…) is never addressed.
#
# Run from the repository root:
#   Checks only (default, changes nothing anywhere):
#     powershell -ExecutionPolicy Bypass -File .\delivery-api\ops\staging-011.ps1 -KeyFile <staging key file>
#   Apply to staging (asks "yes" before each remote change):
#     powershell -ExecutionPolicy Bypass -File .\delivery-api\ops\staging-011.ps1 -KeyFile <staging key file> -Execute
#
# Stops at the first failure.

param(
  [Parameter(Mandatory = $true)][string]$KeyFile,
  [switch]$Execute,
  [switch]$Preview
)
$ErrorActionPreference = "Stop"
$StagingDbName = "alreyada-delivery-db-staging"
$StagingDbId   = "29ae6c22-afb2-47f1-960f-208c3c8d6121"
$ProdDbId      = "566ccefc-116f-41b7-8ea8-4a8db03dffbd"
$ProdClientId  = "460e572f3a8fa90fd5a5885e4077c2f5"
$StagingBase   = "https://alreyada-delivery-api-staging.alreadydeliveryeg.workers.dev"
$Mig011        = "011_nile_p1_holidays_approvals.sql"

function Step($t) { Write-Host "`n== $t" -ForegroundColor Cyan }
function Fail($t) { Write-Host "STOPPED: $t" -ForegroundColor Red; exit 1 }
function Run($exe, [string[]]$argv) {
  & $exe @argv
  if ($LASTEXITCODE -ne 0) { Fail "$exe $($argv -join ' ') exited with $LASTEXITCODE" }
}
function Capture($exe, [string[]]$argv) {
  # Windows PowerShell 5.1 turns native stderr into terminating errors under "Stop"
  # when it is redirected; wrangler prints warnings there, so relax it here only.
  $prev = $ErrorActionPreference; $ErrorActionPreference = "Continue"
  try { $out = (& $exe @argv 2>&1 | ForEach-Object { "$_" } | Out-String) } finally { $ErrorActionPreference = $prev }
  if ($LASTEXITCODE -ne 0) { Write-Host $out; Fail "$exe $($argv -join ' ') exited with $LASTEXITCODE" }
  return ($out -replace "\x1B\[[0-9;]*m", "")
}
function Ask($q) {
  $a = Read-Host "$q  Type yes to continue"
  if ($a -ne "yes") { Fail "Not confirmed. Nothing further was changed." }
}

# Identity check, repeated immediately before every remote write or deployment:
# wrangler.jsonc must keep staging and production apart, and Cloudflare must report
# the staging database under the staging ID (never the production ID).
function Assert-StagingTarget($what) {
  $cfg = Capture node @("test/staging-sql.mjs", "--check-config") | ConvertFrom-Json
  if (-not $cfg.ok) { Fail "Identity check failed before ${what}: $($cfg.error)" }
  if ($cfg.stagingDbId -ne $StagingDbId -or $cfg.prodDbId -ne $ProdDbId -or $cfg.stagingDbId -eq $cfg.prodDbId) { Fail "Database IDs in wrangler.jsonc are not the expected staging/production pair." }
  if ($cfg.stagingClientId -eq $ProdClientId -or $cfg.stagingClientId -eq $cfg.prodClientId) { Fail "Staging SHOPIFY_CLIENT_ID equals production." }
  if (@($cfg.stagingCrons).Count -ne 0) { Fail "Staging has cron triggers in wrangler.jsonc." }
  $info = Capture npx @("wrangler", "d1", "info", $StagingDbName, "--env", "staging", "--json")
  if ($info -notmatch $StagingDbId) { Fail "Cloudflare does not report $StagingDbName with ID $StagingDbId." }
  if ($info -match $ProdDbId) { Fail "The production database ID appeared in the staging lookup." }
  Write-Host "Identity OK for ${what}: staging DB $StagingDbId (production $ProdDbId untouched), staging client ID $($cfg.stagingClientId), no staging cron." -ForegroundColor Green
}
function Pending-Migrations {
  $out = Capture npx @("wrangler", "d1", "migrations", "list", $StagingDbName, "--remote", "--env", "staging")
  Write-Host $out
  if ($out -match "No migrations to apply") { return @() }
  return @([regex]::Matches($out, "│\s*([^│\s][^│]*?)\s*│") | ForEach-Object { $_.Groups[1].Value } | Where-Object { $_ -ne "Name" -and $_ -ne "name" })
}
function Snapshot {
  $q = "SELECT (SELECT COUNT(*) FROM roles) roles, (SELECT COUNT(*) FROM permissions) perms, (SELECT COUNT(*) FROM role_permissions) grants, (SELECT COUNT(*) FROM employees) emps, (SELECT COUNT(*) FROM sales_order_workflows) wfs, (SELECT COUNT(*) FROM delivery_bookings) bookings, (SELECT COUNT(*) FROM order_stage_events) events, (SELECT COUNT(*) FROM outbox) outbox, (SELECT COUNT(*) FROM idempotency_keys) idem"
  return (Capture node @("test/staging-sql.mjs", $q) | ConvertFrom-Json)[0]
}
function Assert-Health {
  $h = Invoke-RestMethod "$StagingBase/health"
  if (-not ($h.success -eq $true -and $h.database -eq "connected")) { Fail "Staging health is not success + database connected: $($h | ConvertTo-Json -Compress)" }
  Write-Host "Staging health: success, database connected" -ForegroundColor Green
}

# ---- 0. Repository and files ----------------------------------------------------
Step "0. Repository, branch, files"
$origin = Capture git @("remote", "get-url", "origin")
if ($origin -notmatch "Soliman4/alreyada-operations") { Fail "Not the Soliman4/alreyada-operations repository (origin: $origin)." }
if (-not (Test-Path $KeyFile)) { Fail "Staging key file not found: $KeyFile" }
if (git status --porcelain --untracked-files=no) { Fail "Uncommitted changes. Commit or stash them first." }
Run git @("fetch", "origin")
Run git @("checkout", "nile-p1-impl")
Run git @("pull", "--ff-only", "origin", "nile-p1-impl")
Write-Host "HEAD: $((git log -1 --format='%h %s').Trim())"
$h011 = (Get-FileHash "delivery-api\migrations\$Mig011" -Algorithm SHA256).Hash.ToLower()
$hRb  = (Get-FileHash "delivery-api\ops\rollback-011.sql" -Algorithm SHA256).Hash.ToLower()
if ($h011 -ne "019b687b32bcf7528125e37d05b1c9001735be92f6177ccb0945b1ddf818dec8") { Fail "Migration 011 hash does not match the release pack." }
if ($hRb  -ne "c39b7bbce5068755c33923820f37f66cca15d913b4acea1653eab5101c280ede") { Fail "rollback-011.sql hash does not match the release pack." }
$env:STAGING_SIGNING_KEY_FILE = (Resolve-Path $KeyFile).Path
Push-Location delivery-api

# ---- A. Local tests and the local staging dry run --------------------------------
Step "A1. Local regression (expect 6 PASS lines)"
Run npm @("ci")
Run npm @("test")
Step "A2. Local staging dry run (staging-configured Worker, migrations apply, verify, rollback)"
Run node @("test/staging-dryrun.mjs")

# ---- B. Read-only staging checks ---------------------------------------------------
Step "B1. Identity check"
Assert-StagingTarget "the read-only checks"
Step "B2. Pending migrations on staging: 011 must be the ONLY one"
$pending = Pending-Migrations
if ($pending.Count -ne 1 -or $pending[0] -ne $Mig011) { Fail "Expected exactly [$Mig011] pending; found [$($pending -join ', ')]. Nothing was applied." }
$rec010 = (Capture node @("test/staging-sql.mjs", "SELECT COUNT(*) n FROM d1_migrations WHERE name='010_nile_roles_permissions.sql'") | ConvertFrom-Json)[0].n
if ($rec010 -ne 1) { Fail "Migration 010 is not recorded on staging. 011 must come after 010." }
Step "B3. Staging health and baseline counts"
Assert-Health
$before = Snapshot
Write-Host ($before | ConvertTo-Json -Compress)
if ($before.outbox -ne 0 -or $before.idem -ne 0) { Fail "outbox or idempotency_keys is not empty on staging." }
Run npx @("wrangler", "deployments", "status", "--env", "staging")
Write-Host "Write down the staging version ID above: it is the Worker rollback target." -ForegroundColor Yellow

if (-not $Execute) {
  Pop-Location
  Write-Host "`nCHECKS ONLY: everything above passed and nothing was changed. Re-run with -Execute to release 011 to staging." -ForegroundColor Green
  exit 0
}

# ---- C. Remote writes (staging only) ------------------------------------------------------
Step "C1. Backup of the staging database"
Assert-StagingTarget "the backup"
$stamp = Get-Date -Format "yyyy-MM-dd-HHmm"
$backup = "backup-staging-before-011-$stamp.sql"
Run npx @("wrangler", "d1", "export", $StagingDbName, "--remote", "--env", "staging", "--output", $backup)
Run npx @("wrangler", "d1", "time-travel", "info", $StagingDbName, "--env", "staging")
Write-Host "Backup: delivery-api\$backup (git-ignored). Write down the Time Travel bookmark above." -ForegroundColor Yellow

Step "C2. Apply 011 with the official migration workflow"
Assert-StagingTarget "the migration"
$pending = Pending-Migrations
if ($pending.Count -ne 1 -or $pending[0] -ne $Mig011) { Fail "Pending migrations changed: [$($pending -join ', ')]. Nothing was applied." }
Ask "Apply ONLY $Mig011 to the STAGING database $StagingDbName ($StagingDbId)?"
Run npx @("wrangler", "d1", "migrations", "apply", $StagingDbName, "--remote", "--env", "staging")
$after = Pending-Migrations
if ($after.Count -ne 0) { Fail "Migrations still pending after apply: [$($after -join ', ')]." }
$m = (Capture node @("test/staging-sql.mjs", "SELECT (SELECT COUNT(*) FROM d1_migrations WHERE name='$Mig011') rec, (SELECT COUNT(*) FROM sqlite_master WHERE name IN ('ops_holidays','approval_requests','uq_idempotency_keys_actor','idx_activity_logs_actor_action_created','uq_approval_requests_open','idx_ops_holidays_shop_dates')) objs") | ConvertFrom-Json)[0]
if ($m.rec -ne 1 -or $m.objs -ne 6) { Fail "011 not fully in place: $($m | ConvertTo-Json -Compress)" }
$mid = Snapshot
foreach ($k in "roles","perms","grants","emps","wfs","bookings","events","outbox","idem") { if ($mid.$k -ne $before.$k) { Fail "Count '$k' changed with the migration: $($before.$k) -> $($mid.$k)" } }
Write-Host "011 applied and recorded; all counts unchanged." -ForegroundColor Green

Step "C3. Deploy the 011 Worker to staging (no cron, own client ID)"
Assert-StagingTarget "the deployment"
Ask "Deploy branch nile-p1-impl to the STAGING Worker alreyada-delivery-api-staging?"
Run npx @("wrangler", "deploy", "--env", "staging")
Assert-Health

Step "C4. Verify the deployed staging Worker (P0 + P1 checks)"
Run node @("test/staging-verify.mjs", "post011")
$end = Snapshot
foreach ($k in "roles","perms","grants","emps","wfs","bookings","events","outbox","idem") { if ($end.$k -ne $before.$k) { Fail "Count '$k' differs after verification: $($before.$k) -> $($end.$k)" } }
Pop-Location

Write-Host "`nSTAGING NOW RUNS RELEASE 011. Production was not addressed." -ForegroundColor Green
Write-Host "Rollback: npx wrangler rollback <version from B3> --env staging"
Write-Host "  then:   node delivery-api/test/staging-sql.mjs --file delivery-api/ops/rollback-011.sql"

# ---- D. Local Preview (optional) --------------------------------------------------------
if (-not $Preview) { exit 0 }
Step "D. Build the existing app's App Home and start Local Preview (staging Worker)"
Run npx @("shopify", "app", "build")
Write-Host @"
Open (Ctrl+C here stops the preview):
  http://127.0.0.1:8800/board?as=admin&lang=ar
  http://127.0.0.1:8800/board?as=sales&lang=en
  http://127.0.0.1:8800/?as=supervisor&lang=en
  http://127.0.0.1:8800/settings?as=admin&lang=ar
  http://127.0.0.1:8800/employees?as=admin&lang=ar
"@ -ForegroundColor Green
node delivery-api/test/preview/server.mjs
