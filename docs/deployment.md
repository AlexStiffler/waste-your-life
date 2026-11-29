# Deployment and provider setup

The release targets a public repository under `AlexStiffler` and GitHub Pages at `https://alexstiffler.github.io/waste-your-life/`. Keep every provider on its free plan and leave paid add-ons and billing disabled. Configure the three services in the order below for a complete first deploy.

## 1. Create the public GitHub repository

1. Sign into GitHub as **AlexStiffler** and open [New repository](https://github.com/new). Set the name to `waste-your-life`, choose **Public**, and create it without an initial README, licence or ignore file. If the repository now exists, inspect its contents before attempting a push.
2. If you want Codex to push and verify the release, grant its GitHub connection access to this repository. Otherwise authenticate Git through your usual GitHub CLI or SSH setup.
3. In the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**. If that's unavailable until a branch exists, push `main` first, enable Pages, then rerun the workflow. Confirm **Enforce HTTPS** is selected.

In **Billing and licensing → Budgets and alerts**, keep metered GitHub Actions and Packages overages blocked. The workflow uses standard public runners and a one-day Pages artifact. [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)

## 2. Configure Supabase Free

1. Create a dedicated project for this app in a **Free** organisation at [Supabase](https://supabase.com/dashboard). Use the default Supabase domain. Save the database password in your password manager.
2. In **SQL Editor**, run [the core migration](../supabase/migrations/202611290001_core.sql) followed by [the retention migration](../supabase/migrations/202611290002_retention.sql) and [the leaderboard migration](../supabase/migrations/202611290003_leaderboard.sql). For an existing project with the first two migrations, apply only the leaderboard migration. Each file is intended to run once on a fresh project. Alternatively, run `supabase init`, authenticate with `supabase login`, link with `supabase link --project-ref PROJECT_REF`, and run `supabase db push`.
3. Verify the singleton in `wyl_private.global_stats` starts with both totals zero and **Cron** shows `wyl-hourly-retention`. The job also purges inactive Google Auth accounts according to the [privacy notice](privacy.md). Leave `wyl_private` out of the exposed Data API schemas and keep `public` exposed.
4. Under **Authentication → URL Configuration**, enter the site URL above as **Site URL**. Under **Redirect URLs**, add `https://alexstiffler.github.io/waste-your-life/?certificate=1`. You can add the exact `http://localhost:5173/waste-your-life/?certificate=1` URL on a development project. Disable password and anonymous sign-in providers if unused. Allow new Google users.
5. In GitHub **Settings → Secrets and variables → Actions → Variables**, add `VITE_SUPABASE_URL` (the project origin such as `https://PROJECT_REF.supabase.co`) and `VITE_SUPABASE_PUBLISHABLE_KEY` (the publishable key from Supabase **Project Settings → API Keys**). These variables are public by design. Never enter the private service role key, database password, access token or OAuth client secret in a frontend variable.

## 3. Configure Google OAuth

1. Create or select a Google Cloud project without enabling billing. Open **Google Auth Platform**, configure **Branding** and **Audience**, select **External**, and enter the app name and support contacts. When testing, add the Google accounts that will test sign-in. Use the default identity scopes `openid`, email and profile. Google and Supabase use email as an identity attribute. App logic uses the display name.
2. In **Clients**, create a client of type **Web application**. Under authorised JavaScript origins use `https://alexstiffler.github.io`. Under authorised redirect URIs use the exact provider callback shown under **Supabase → Authentication → Sign In / Providers → Google**, typically `https://PROJECT_REF.supabase.co/auth/v1/callback`.
3. Enable **Google** in Supabase and enter the client ID and client secret there. Keep the secret in Supabase. If Google asks to verify a domain or app branding before it will publish, complete its owner-side approval process. Publish the consent app when ready for general access. Confirm both the Supabase callback and Pages return URL in a private-window sign-in. [Supabase Google setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)

## 4. Publish and verify

Use the existing local Git checkout. If you start from the source ZIP, initialise Git with `git init -b main`, stage the files with `git add .`, and create the first commit with `git commit -m 'Build Waste Your Life'`. Then run:

```sh
git remote add origin https://github.com/AlexStiffler/waste-your-life.git
git push -u origin main
```

If the remote is already configured, inspect `git remote -v` and use the matching remote. Watch **Actions → Verify and publish GitHub Pages** through deployment. If repository variables were set after the first build, dispatch the workflow again.

Open the Pages URL in two distinct browser profiles. Verify the page, CSS, favicon, sitemap and social image load over HTTPS. Wait through a heartbeat and check that validated totals rise, then background one profile and verify its local timer pauses. Claim a certificate with a Google test user, confirm duration and recipient, download both formats and sign out. Testing on production creates genuine visible-session contributions. Use the Supabase dashboard to confirm aggregate health and hourly cleanup.

## Reduce load or restore

Set `VITE_TRACKING_DISABLED=true` as an Actions variable and rerun the workflow to stop clients that load the new build. Set the database switch for already-loaded clients:

```sql
update wyl_private.global_stats set tracking_enabled = false where id;
```

Restore by reversing both switches. Never upgrade a plan to clear a quota. For a Free project paused by inactivity, an operator can check its restore status in the Supabase dashboard. GitHub Pages only supports `robots.txt` at the account site's root for crawler discovery. This project ships a subpath copy and a directly accessible sitemap. Add a Sitemap directive at the account site's root only if you control that site and choose to manage its crawler policy.
