# Waste Your Life

Every second counts. Unfortunately.

A single-page internet experiment that measures eligible visible-session time. It starts automatically, keeps a browser-local lifetime timer, and contributes periodic validated updates to a shared counter when Supabase is connected. Signing in with Google is optional and opens access to personalised certificates from the Department of Unproductive Affairs.

## Run locally

Use Node.js 22.19 or newer, preferably Node.js 24.

```sh
npm ci
npm run dev
```

Open the Vite URL with the `/waste-your-life/` path. Local timing, quips, milestones, corporate mode and themes work with no credentials. Copy `.env.example` to `.env.local` and enter the project URL and public publishable key to connect a configured Supabase project. Any environment attached to a production database contributes real time, so use a separate free test project for manual testing if one is available.

```sh
npm test
npx playwright install chromium firefox webkit
npm run test:e2e
npm audit --audit-level=moderate
npm run build
```

The browser suite intercepts all requests to its mock Supabase origin. For real PostgreSQL integration, set `TEST_DATABASE_URL` to a fresh, disposable, empty PostgreSQL database and run `npm test`. The test creates fixture roles and schemas. Never point it at Supabase production. Set `TEST_EDGE=1` to include an installed Microsoft Edge.

## Release

The intended repository is [AlexStiffler/waste-your-life](https://github.com/AlexStiffler/waste-your-life), with [GitHub Pages](https://alexstiffler.github.io/waste-your-life/) as the intended public URL.

- [Deployment and provider setup](docs/deployment.md)
- [Architecture and metric definitions](docs/architecture.md)
- [Privacy and deletion](docs/privacy.md)
- [Security and operational controls](docs/security.md)
- [Cost and capacity](docs/cost-and-capacity.md)
- [Test evidence](docs/test-report.md)

Licensed under [MIT](LICENSE).
