# Cost and capacity

Before implementation, reviewed [Supabase pricing](https://supabase.com/pricing), [Supabase billing](https://supabase.com/docs/guides/platform/billing-on-supabase), [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) and [Supabase Google sign-in](https://supabase.com/docs/guides/auth/social-sign-in/auth-google) on 2026-11-29. Use a Supabase **Free** organisation and a public GitHub Free repository. Free lists 500 MB database, 5 GB uncached egress, 5 GB cached egress and 50,000 Auth MAU. RPC traffic is budgeted as uncached. Free projects may pause after a week of inactivity. Pages publishes up to 1 GB with a soft 100 GB/month bandwidth limit. Public standard GitHub-hosted Actions runners are free. The Pages artifact is retained for one day and counts toward the account's shared artifact allowance. [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions) Identity uses Google OAuth only. No Google Cloud paid APIs, billing account or paid Supabase add-ons are needed. Provider quotas and terms can change.

## Planning model

Three eligible minutes per visit, six RPCs per visit including start, three heartbeats, one pause/exit and a conservative extra request. Each processed visit changes roughly nine SQL rows counting the session, counter and registration controls. Assume 1 KB uncached response traffic per RPC, 30 KB cold static transfer per visit as a conservative budget, 30 days, one visit per visitor per day, 2% unique Google sign-in users, 2 KB per retained browser and 1 KB per certificate, 30 days of certificate metadata. Peak concurrency scenario is 10× the uniformly distributed average.

| Daily visits | RPC/day | Row changes/day | Auth MAU | Backend GB/month | Pages GB/month | Avg / peak sessions | Approx. rows + certificate and Auth metadata MB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 600 | 900 | 60 | 0.018 | 0.09 | 0.2 / 2 | 0.62 |
| 1,000 | 6,000 | 9,000 | 600 | 0.18 | 0.9 | 2.1 / 21 | 6.2 |
| 10,000 | 60,000 | 90,000 | 6,000 | 1.8 | 9 | 20.8 / 208 | 62 |
| 100,000 | 600,000 | 900,000 | 60,000 | 18 | 90 | 208 / 2,080 | 620 |

The storage rough order assumes one day of session rows, 30 days of certificate rows at 2% issuance, and 1 KB per Auth user across six months in the MB column. In addition, browsers that switch tabs can retain up to six prior session totals for 24 hours. Auth storage, PostgreSQL overhead, index bloat, and responses vary. Lazy authentication and PDF assets increase Pages bandwidth for claimants. Protocol overhead, reloads, failed requests and repeat visitors need real measurement. The highest scenario exceeds uncached egress, Auth and the modelled database limits on these assumptions.

The egress-only ceiling is about 27,700 daily visits. Start reviewing actual dashboard usage at 1,000 daily visits and treat 10,000 as a planning envelope subject to shared CPU, storage and egress. Heartbeats slow from 60 to 90 or 120 seconds at reported active-session thresholds. Throttled calls back off to up to 15 minutes. Disable intake before reaching quota by setting `tracking_enabled` false and disabling the public tracking configuration on the next frontend deployment. Monitor actual Supabase usage and choose downtime if limits are reached. The client keeps timing locally. A single counter row serializes updates and the active-session count uses an index; measure contention and query latency before adding sharding or approximate rollups.
