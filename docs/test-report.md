# Release verification

Verification date, 2026-11-29. The production bundle was tested locally under the GitHub Pages subpath. The hosted Supabase project and Google OAuth client still require owner setup.

## Automated results

| Check | Result |
| --- | --- |
| Node unit and database suite | 17 passed with embedded PostgreSQL. The same 17 passed with a separate PostgreSQL 17.12 server. |
| Playwright | 66 passed. Eleven cases each on Chrome for Testing, Firefox, desktop WebKit, Microsoft Edge, Chromium with Pixel 7 emulation, and WebKit with iPhone 13 emulation. |
| Browser accessibility | Axe WCAG 2, 2.1 A/AA scans found zero violations on the main page in both themes across the six configurations. Keyboard navigation and responsive layout were also exercised. |
| Dependency audit | npm reported zero known vulnerabilities. |
| Scheduled retention | Both migrations applied on local PostgreSQL 17.12 with pg_cron 1.6.4. The hourly job was registered. An accelerated invocation of the same command removed the expired session and retained the fresh session. |
| Production build | Passed. Local smoke requests loaded the GitHub Pages subpath, favicon, sitemap and social image. A secret-key configuration failed the build, and the compiled assets were scanned for private-key markers and mock configuration. |

The database tests verify initial zero, restricted grants and RLS boundaries, both API roles, timestamps, rate and sequence validation, overlap rejection, replay acknowledgement, write concurrency, expiry, retention and the maintenance switch. They also verify server-derived, idempotent certificate issuance and preservation of validated time after a tab handoff. OAuth browser tests use a controlled PKCE provider response and simulate successful, cancelled, failed and expired sessions. Browser tests also check timer visibility, quota and storage failure states, Canvas text, both download signatures, long international names and the two share paths.

## Local performance

Lighthouse 13.6 with Chromium 156 audited the final production bundle. The mobile run used simulated mobile throttling. Both runs used the locally served bundle in local-only mode.

| Measurement | Mobile | Desktop |
| --- | ---: | ---: |
| Performance | 100 | 100 |
| Accessibility | 100 | 100 |
| First Contentful Paint | 0.8 s | 0.3 s |
| Largest Contentful Paint | 0.8 s | 0.3 s |
| Total Blocking Time | 20 ms | 0 ms |
| Cumulative Layout Shift | 0 | 0 |
| Network weight | 17 KiB | 17 KiB |

The initial HTML, CSS, JavaScript and favicon totalled 41,795 bytes raw and 15,976 bytes gzipped independently. Auth and certificate export packages load on demand.

A bounded test against local PostgreSQL 17.12 registered 320 sessions in 592 ms and processed all 320 heartbeat updates in 373 ms over a 16-connection pool. Each heartbeat contributed five seconds. The final state returned exactly 1,600 seconds, 320 active sessions and a 120-second suggested polling interval. This measures one local batch. Production egress, quotas and throughput need observation on the selected Supabase project.

## Release items awaiting owner access

- GitHub confirmed the account as `AlexStiffler`. Both repository creation methods returned “Resource not accessible by integration.” The proposed repository and Pages URL returned 404. The release workflow and base path are ready in source.
- A live Supabase project, Google consent and callbacks, a production HTTPS smoke test, and physical-device share sheets still need verification. Playwright WebKit and device emulation cover the browser behaviors described above.

Follow the [deployment guide](deployment.md) for the connection and smoke tests. After launch, measure egress and row-lock wait time before tuning polling or adding counter sharding.
