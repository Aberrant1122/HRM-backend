# Local recruitment intake foundation — 27 November 2026

This candidate is local and additive. No production schema, service variables, grants, jobs, email, vacancy publication or real candidate intake has changed. No public route is mounted. The existing production guard still requires its reviewed107 migrations and deliberately refuses this expanded migration set; this candidate must receive a separate integration/release review before deployment.

## Implemented boundary

- Separate vacancy, candidate, application, private document, provider connection, explicit external-job mapping, durable receipt, conflicting-delivery and append-only audit records. Candidate email is not globally unique and is never an automatic identity-merge key. Existing employee/onboarding identities remain separate.
- Raw UTF8 Indeed delivery authentication uses constant-time HMAC-SHA1 verification over the original bytes. The shared secret comes from a server-owned resolver, not a request field. Unknown JSON fields remain in the encrypted original receipt. Missing required envelope fields fail before storage.
- Acknowledgement follows the private-object write and SQL commit. Concurrent identical application IDs return the original receipt. Reused IDs with different bodies retain a separate conflict and acknowledge200 without overwriting the first application. Transport identity is scoped to the configured connection; it is not a candidate identity.
- An intake worker materializes only through an explicit connection/job mapping. Unmapped deliveries stay retained and retryable. Closed-vacancy deliveries remain reviewable rather than being silently rejected. Retrying processing cannot create a second application; a failed SQL transaction leaves no partial candidate/application.
- CV bytes support PDF/TXT/DOC/DOCX/RTF envelopes and basic format checks, but always enter quarantine. File name and MIME are not malware clearance. No runtime scan-bypass command exists. Private reads require current account/session, current capability, correct vacancy scope, clean scan state and matching byte digest.
- Local encrypted storage uses AES256GCM, content-addressed opaque keys, owned temporary writes, file synchronization and atomic non-replacing publication. Keys are injected, never embedded in source. Failed transactions may leave encrypted unreferenced objects: retain them for reconciliation; do not run automatic deletion. Hosted storage/key custody, malware scanning and reconciliation are not implemented here.
- Admin retains organizational control. HR access requires explicit organization or vacancy capabilities. Hiring managers require explicit assigned-vacancy capabilities; organization grants do not give managers broad candidate access. A separate create-only grant permits draft creation and grants no candidate access automatically. The latest human answer limits offer approval to HR/admin, so manager offer approval is denied even if a malformed grant asks for it. No real grants have been made.

## Reviewed internal commands added after human clarification

The human selected HR/admin-configured stages per vacancy and allowed an HR/admin offer author to approve their own offer. A second additive migration adds a per-vacancy pipeline, replay-safe command records, offers and immutable offer revisions. Total new recruitment tables:13. No real grants or production migrations were executed.

Admin-only grant commands retain reason, actor, expected grant version and audit. HR organization/vacancy grants and manager vacancy/create-only grants are explicit. Managers cannot receive organization scope, pipeline configuration or offer approval through this command. Creating a vacancy does not automatically grant access to candidates.

Vacancy creation, internal state changes, pipeline configuration, application stage changes, grants and offer commands require an immutable command UUID. Replays recheck current authority and return the original outcome; conflicting key reuse or stale row versions fail. Pipeline changes cannot remove a stage referenced by retained applications. Moves use explicitly configured stage keys and record a reason; a stage label never creates an employee, rejects someone automatically or changes pay.

Offers require explicit decimal amount, currency, pay period and terms. Each revision is immutable. HR/admin approval targets the exact current revision; the author may approve when otherwise authorized. A new revision returns the current offer to draft and preserves earlier approval history. Approval is an internal record only: no offer is sent, no candidate acceptance is inferred, and no employment or payroll record is created. Offer terms have a separate viewOffers capability.

## Deliberately not implemented in this slice

Interview scheduling/feedback, actual offer delivery/acceptance, letter templates and hiring conversion remain later layers. The existing direct employee onboarding and owned DOC043 letter implementation are untouched. Pipeline configuration and approval authority now follow the human choices above; no default rejection or employment decision is inferred. No public careers/feed, HTTP receiver, real provider polling, email scraping, manual-import UI or automatic recruitment scoring has been introduced.

## Indeed eligibility and integration preparation

The official [Indeed Apply direct-employer guide](https://docs.indeed.com/indeed-apply/direct-employer) describes a Developer Agreement, Indeed approval/credentials, reviewed job feed and configured HTTPS application delivery. An employer login alone does not establish API access. Do not request secrets in chat, accept agreements or publish jobs automatically.

The [application payload reference](https://docs.indeed.com/indeed-apply/application-data) supplies the external application ID, job mapping and optional resume envelope. Raw delivery parsing must be mounted before Express JSON normalization. A hosted receiver needs measured streaming/private-spooling capacity, request-rate controls, credential rotation and a retention policy; the current app's generic JSON body limit is not a production-ready Indeed receiver. Indeed's documented duplicate-business policy is separate from transport retries: same Indeed source/job/email within120 days can be flagged for review, never silently merged. That policy reconciliation and disposition feedback are not implemented yet.

The [Send Candidates API](https://docs.indeed.com/candidate-sync-apis/send-candidates-api) publishes ATS applications to Indeed. The separate [Retrieve Candidates API](https://docs.indeed.com/candidate-sync-apis/retrieve-candidates-api) retrieves permitted assets from Indeed and has its own employer registration/authorization requirements. Neither establishes unrestricted historical applicant download. Select a supported, approved inbound pathway before promising account-wide or historical synchronization.

Before real intake: confirm Indeed partnership/market eligibility and employer authorization; choose connection/job mappings and publication approvals; configure private hosted storage/key custody/scanning, retention and access auditing; complete raw-body delivery, error/retry and disposition requirements with Indeed's test tools. No live Indeed calls were made.

## Evidence

`tests/recruitment-foundations.test.js` covers exact-byte authentication, five file formats, scoped roles and authenticated encrypted storage/integrity. `tests/recruitment-intake.mysql9.cjs` runs only on loopback13510 in a new named synthetic schema, refuses existing schemas, creates minimal synthetic users and executes both additive migrations. Its acceptance covers concurrent retries, conflicting deliveries, mapping recovery, identity separation, CV quarantine/access, revoked grants/stale sessions, transaction rollback/retry immutable SQL audit triggers, per-vacancy pipeline configuration, concurrent stale moves, reviewed grants, replay-safe commands and immutable offer revisions with permitted author approval. It starts no application, cron, email or real provider integration.

## Local authenticated API composition (November 27 successor)

The source now supplies a query/command HTTP router behind existing authentication, mounted only when RECRUITMENT_LOCAL_ENABLED=true, NODE_ENV=development, APP_ENV=local and no Railway environment ID is present. It remains disabled by default; attempts to enable it in staging/production fail closed. Explicit local private storage root and 32-byte key are required. No public Indeed receiver or real provider resolver is mounted.

Queries use current account/session/grants, scoped vacancy pagination and allowlisted application summaries. Private CV downloads enforce current authority/quarantine and private no-store responses. Admin grant lookup includes retained grants on demoted/inactive accounts so old access can be revoked. New active grants still require eligible current roles/status.

The isolated frontend worktree supplies the approved white/emerald recruitment workspace, per-vacancy stages, scoped retained applications, private CV controls, offer revisions/approval and administrator access assignment. It uses a local-only public build flag and an additive route; existing routes are preserved. It has no manual-candidate-entry-first workflow. Browser command recovery stores encrypted account/backend-scoped payloads and retains the same UUID for uncertain outcomes; this is not a hosted storage/key-custody release acceptance.

Permission provenance: the user later answered "HR and admin" to a compound offer-approval question, then chose per-vacancy pipelines and author approval under the HR/admin premise. Current manager exclusion is the conservative interpretation of those later replies; the exact user did not say "only". Earlier broader hiring-manager authorization is reported by coordination. Record/resolve this discrepancy before live recruitment rollout; no production grants were changed.

Synthetic v6 acceptance passed authenticated HTTP denial/scoping, no-store, malformed IDs/cursors, private CV quarantine/download, summary allowlists, retained-role-change grant revocation, and all prior transaction/concurrency/revision checks. MySQL returned to read_only=1, super_read_only=1 after the bounded run. Preview mode uses a separately named disposable synthetic schema and fixture authentication; it never starts production jobs/email/provider calls.
