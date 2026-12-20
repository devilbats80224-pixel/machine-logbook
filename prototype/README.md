# Protected summary UI prototype (not deployed)

This directory is not imported by either production build. It never performs
network requests by itself. Run `node --test test/summary-ui-prototype.test.mjs`
to exercise it with disposable fake responses.

`mountSummaryView` requires a caller-provided fixture transport, externally
reviewed capabilities, complete authorized Chamber facets, and the existing
control/form adapters. It reads the same model, Tool ID, Chamber, keyword, day
or date range, and other filters as the shared page. It shows **loaded** counts,
folds model and Taipei-month groups, requests additional summary pages even
when a keyword scan yielded no hits yet, and opens full edit/handoff data only
on user action. It does not send a record mutation, recover a session, or set
the record-write scope. Callers hand the fetched complete record into the
already tested edit/handoff workflows rather than writing from a summary.

This original view can still use synthetic responses independently of the
versioned server. Production continues using the existing full-list path.

## Exact staged server contract

`mountContractSummaryView` reuses this nonbundled list view and requires all
seven explicitly attested capabilities (same-origin protected summaries,
collection epoch, detail, history, facets, record writes, and draft
reconciliation). `createLogbookContract` is the testable controller. Neither
is imported by `web/` or the build/deploy entry point. A caller must provide a
same-origin authenticated transport that rejects unsuccessful HTTP responses
and preserves their status/code. There is no automatic detection, credential
storage or production-origin fallback.

The adapter uses the versioned list and paged facet POST reads, authorized
record header and separate handoff/revision GETs, and existing editor/handoff
POSTs. Only the requested record is opened and its archive flag is sent.
List and history restart instead of merging old cursor pages. Completed edits
use the expected revision from the header, never from a summary or input. A
lost response or 409 keeps tab-local drafts. An explicit GET can assist
reconciliation but never clears the draft, unlocks writes, or resends. The
host must obtain an explicit user decision before calling `approveRetry` or
`discardAfterReview`. Later edits require deliberately reconciled form values
if the server revision changed. Revocation clears visible protected data.

Pure tests: `node --test test/summary-ui*.test.mjs`. With the same disposable
`LOGBOOK_TEST_DATABASE_URL` used by existing tests, run
`node --test test/summary-ui-contract.integration.mjs` and
`npx playwright test browser/summary-pilot.spec.mjs --workers=1`.
These tests use the guarded same-origin fixture, never the production cloud
or real account. Browser emulation is not a physical iPhone test.

## Existing shared build integration
The shared build now ships the reusable read-only presenter from `web/`;
the standalone demo and the ordinary editor/owner controls remain unchanged.
An authenticated viewer uses the server's versioned presentation response.
A paged response must not fall back to the legacy full-list route. The actual
Vercel API entry remains disabled until an independent additive epoch migration
and exact activation gate have been reviewed and accepted. The editor bound
form remains a synthetic preview pending integration with native editing,
handoff, archive/restore, and form reconciliation. Do not treat this build as
an activated or deployed release.
