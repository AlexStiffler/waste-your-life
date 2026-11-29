# Waste Your Life

Every second counts. Unfortunately.

A Matrix-inspired timer for wasting time. Enter a name to generate a PNG or PDF certificate and submit that browser's lifetime total to the all-time top 10.

## Run locally

Use Node.js 22.19 or newer.

```sh
npm ci
npm run build
npm run preview -- --host localhost --port 5173
```

Open `http://localhost:5173/waste-your-life/`. The site creates `data/certificates.json` when someone first claims a certificate. The file stores the name, browser ID, lifetime time, certificate ID, and issue date. It is excluded from Git. The board keeps the highest total per browser and has no time cutoff. The browser reports its own time.

```sh
npm test
npx playwright install chromium
npm run test:e2e -- --project chrome
```

The browser tests write to a separate temporary file.

## Hosting

Run `node scripts/build-hosted-site.js` to build the Sites Worker. It uses a private R2 binding for a single `certificates.json` file. Local and hosted records are independent. Static hosting alone can serve the UI, while the certificate and leaderboard endpoints require a running Worker or Node server.

Licensed under [MIT](LICENSE).
