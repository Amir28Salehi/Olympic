# Northern Fantasy Olympics

A static English-language dashboard for Classic league **96643** and Draft league **16941**. Includes a verified nine-manager entry mapping and initial official weekly scores through GW15 of 2026/27. The site uses HTML, CSS and vanilla JavaScript; no npm install or build is needed.

## GitHub Pages

1. Extract the ZIP and copy its contents into the root of `main`, including the hidden `.github` folder. If your file picker omits hidden folders, add `.github/workflows/refresh.yml` in the GitHub UI or push with Git. Older dashboard folders are not required by this edition.
2. Recommended: in **Settings → Pages → Source**, select **GitHub Actions**. In **Actions → Publish and refresh Olympics**, run **Run workflow** for the first deployment. The workflow fetches new data and republishes the site every ten minutes when GitHub runs it. GitHub can delay or skip scheduled jobs; this is not guaranteed real-time polling. The workflow retains the last good snapshot even if one feed fails. If your Pages configuration prevents Actions, `main / (root)` still serves the site with direct API attempts and its bundled snapshot, but the included workflow will not publish there.
3. The browser checks for newer published data and tries the official FPL feeds once per minute while the page is visible. If an upstream host blocks browser CORS, only the published snapshot or a working CORS-enabled relay can refresh it. A saved feed is never labeled live. Current-week points are the latest published by FPL, can lag play and are provisional until FPL confirms the week. Browser-to-API live access and deployment are not assumed to work.

### Optional relay for minute-by-minute browser checks

Deploy `scripts/relay.mjs` as a Cloudflare Worker with `ALLOWED_ORIGIN` set to the Pages origin, e.g. `https://USERNAME.github.io` (no path or trailing slash). Set `relay` in `engine.mjs` to `https://YOUR-WORKER.workers.dev/?url={url}` and commit. Optionally set the repository Actions variable `FPL_RELAY` to the same template. The worker allows only the two configured leagues and their entry histories. Deploying it is optional and upstream accessibility still needs to be verified.

## Rules and data

- Weekly colors are assigned to descending score groups while fewer than three people have medals. All ties at the cutoff get the same medal. Medal standings are ordered by `4 × gold + 2 × silver + bronze`, then by gold, silver and bronze counts. Exact ties share rank.
- Classic weekly scores subtract FPL-reported transfer hits. Draft uses the Draft entry histories. A missing score is not zero. A league must have all nine scores before the week counts towards medal standings.
- Hunger Games GW10/GW20/GW30 deducts one bronze/silver/gold from managers with no **base** weekly medal in either league. Penalties are previewed while the week is open and counted only after both feeds have all nine scores. Negative medal balances are allowed.
- Manual chip and gambit deltas are not automatically inferred. On **Chips & gambits**, enter changes as signed medal deltas, optionally edit consumption status in the advanced JSON editor, download `adjustments.json`, and replace `data/adjustments.json` in GitHub. The browser preview is local and is not an admin backend. For a Draft gambit that doubles an already-earned gold, enter `+1 gold`, not `+2`. Do not enter automated Hunger Games penalties again manually.
- Ledger rows without a specified league are `shared`; rows without a specified week are `null`. Shared rows and Hunger Games deductions are included in combined totals, and their contribution is shown separately: **Combined = Classic + Draft + Shared adjustments**. Unassigned rows appear in current totals but not in a guessed Gameweek. Assign a league/week to any ledger row once confirmed.
- This edition is pinned to 2026/27; for another season update the season key, both league IDs, the nine-player mapping, results, manual adjustments and optional relay allowlist before publishing.

## Local preview and checks

```sh
python -m http.server 8000
# Open http://localhost:8000
node scripts/test.mjs
node scripts/refresh.mjs  # Requires upstream network access
```
