# Deployment

Run `node scripts/build-hosted-site.js` to prepare the Sites Worker at `dist/server/index.js`. Publish that entry with the project’s `.openai/hosting.json`. Its `CERTIFICATES` R2 binding holds one private `certificates.json` object. The Worker uses conditional writes to avoid overwriting concurrent claims. A new deployment reuses the binding and its data.

The local Vite preview uses `data/certificates.json` in the checkout. `WYL_CERTIFICATE_FILE` can set an alternate path for isolated testing. Run a single local server per data file.

After deployment, verify the page, the leaderboard endpoint and a certificate download. Certificate claims create persistent entries, so run automated write tests against an isolated store.
