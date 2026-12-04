# Politigig App

A mobile app for Politigig, built as an installable web app (PWA). It works the way a native app does: four tabs, screens that switch in place, and a bottom sheet for details. On a computer it appears inside a phone-sized frame.

- **Home**: the "Welcome to the app" card, quick actions, the latest presidential result, the closest states, and shortcuts to the governor and Oklahoma results.
- **Services**: what Politigig offers campaigns. Tap a row to expand it.
- **Results**, with three modes:
  - **President**: interactive U.S. map (states or 3,100+ counties) for 2008–2024. You can tap, pinch-zoom and pan it. Tapping a state opens a bottom sheet with its results and margin history. Also includes popular-vote and electoral-vote charts, the closest states and a table of all states.
  - **Governor**: each state's most recent governor's race on a map, with a party tally, the closest 2026 races and a table of all states.
  - **Oklahoma**:
    - *Nov 3, 2026*: every race, including statewide offices, U.S. Senate and House, all 125 legislative seats, state questions and judicial retention.
    - *Local*: Oklahoma City and Tulsa mayor races (2009–2026) and Tulsa City Council (2022, 2024), with every round, including primaries and runoffs.
    - *Map*: interactive county map with a timeline (and ▶ Play), Margin / Shift / Turnout views, county search and zoom, each county's full voting history, and Oklahoma City and Tulsa pins that open their local results.
    - *Past elections*: county maps colored by margin. Tap a county for its vote counts. Covers President 2008–2024, Governor 2010–2022 and U.S. Senate 2022. Below the map, every race result for that year from 2008 to 2024.
- **Tools**: campaign calculators, switched with **Gas · Canvass · Budget · Mail · Texting**:
  - **Gas money calculator**: start, destination and up to 8 stops; round trip, trips and vehicles; MPG, gas price and optional mileage reimbursement. Shows miles, drive time, gallons, gas cost and a route map. A **trip log** saves trips on the device, totals campaign gas costs and exports a CSV.
  - **Canvassing planner**: volunteer hours and shifts needed for a number of doors, days needed with your volunteers, volunteers per day to meet a deadline, and expected conversations.
  - **Budget & cost per vote**: win number (50% + 1, or a target share), budget per needed vote, and actual cost per vote and vote share after the election.
  - **Mailer & printing estimator**: printing, postage, handling, setup and list costs across drops; cost per drop, per piece and per household; how many drops a budget covers.
  - **P2P texting cost**: Politigig's published texting rates from https://politigig.com/p2p-texting/ ($0.090 per message standard; $0.080 for 22,500+ messages or full-management clients; contact lists $0.010 per contact; $105 registration; $0.25 local number). It uses the same rules as the estimator on that page, and **Request your campaign quote** emails hello@politigig.com with the details. If the rates change, update `TEXT_RATES` in `js/tools.js`.
  - Every calculator updates as you type, remembers its inputs on the device, and has **Copy summary**.
- **Account**: log in to the Politigig portal at https://app.politigig.com (customers only), install the app, and choose Light, Dark or Auto appearance.

**Offline mode.** Account → App has an **Offline mode** switch. When it's on, the app uses only data saved on the phone and doesn't use the internet. The one exception is the browser's own occasional check for a new app version, which the app can't turn off. A banner shows "Offline mode is on" with a **Turn off** button. **Saved for offline** shows how many files and MB are stored and when they were last updated, and **Update now** re-downloads everything (when online and Offline mode is off). The switch is remembered across launches.

**Works without Wi-Fi even when Offline mode is off.** After the first visit with a connection, everything is saved on the device, and the app switches to saved data on its own when the connection drops:
- All screens, maps, charts and election data open with no connection. When online, the app shows the saved copy instantly and refreshes it in the background.
- It remembers where you were (tab, Results mode, year, Oklahoma race, map view, county and city) and reopens there.
- Calculator inputs, the gas trip log, and every address and route the gas calculator has looked up are saved on the device, so repeat trips work offline. A brand-new route needs a connection; offline, the app asks for one-way miles instead.
- An "offline" banner shows when there's no connection, and the app asks the browser to keep its saved data rather than clearing it when storage runs low.
- `scripts/build_dist.sh` checks that every app file is in the offline list in `sw.js`, and fails if one is missing.

There's no build step. It's static HTML, CSS and JS, and all libraries are vendored in `vendor/`, so it works offline once loaded.

## Install on a server

The upload-ready site is in **`dist/politigig-site/`**. It's also zipped as **`dist/politigig-site.zip`**, which you can download from GitHub with one click (open the file, then **Download raw file**).

1. Unzip it and upload the **contents** of `politigig-site/` to your web server, for example into `public_html/`. It also works from a subfolder.
2. Serve it over HTTPS; installing to a phone's home screen and offline use require it.

Nothing needs to be installed or built on the server. `INSTALL.txt` inside the folder has the same steps plus notes for Apache and nginx.

After changing the app or its data, rebuild the folder and zip with `scripts/build_dist.sh`, then commit `dist/`.

## Run locally

```bash
python3 -m http.server 8080
```

Open http://localhost:8080. The page has to be served over HTTP, not opened as a file, because it `fetch`es its data.

## Deploy

Upload `dist/politigig-site/` to any static host (your own server, Netlify, Vercel, GitHub Pages, S3/CloudFront). To ship it as a store app, wrap the hosted URL with Capacitor or a TWA (Android). The manifest and service worker already make it installable from the browser.

When you change files that the service worker caches, bump `CACHE` in `sw.js` (for example `politigig-v6` → `politigig-v7`) so installed copies pick up the update.

## Updating the election data

```bash
FRESH=1 scripts/update_data.sh
```

This re-downloads the governor and Oklahoma pages from Wikipedia and rebuilds the files in `data/`. Run it after new results are posted, for example once Oklahoma certifies its 2026 results. Wikipedia rate-limits requests, and the script waits and retries, so a fresh run can take about an hour. Without `FRESH=1`, it reuses pages already downloaded to `.cache/`.

The scripts check what they import:
- A county table is only used if its sums match the statewide result.
- A mistyped cell is only corrected when the row's own total and percentage confirm the fix.
- Races Wikipedia hasn't updated yet are marked "pending", never filled in.

Afterwards, review the changes with `git diff --stat data/` and bump the service worker cache version.

**Missing results** (not on Wikipedia yet), to add from official exports later:
- New York's Nov 3, 2026 governor race
- Vote counts for Oklahoma's SQ 845 and SQ 847 (the outcomes are shown)
- Oklahoma history: 2012 and 2016 Corporation Commission and state questions; 2014 Auditor, Insurance and Corporation Commission; 2024 state questions and House District 3; county tables for most U.S. Senate races and the 2026 races
- Local: cities other than Oklahoma City and Tulsa, county offices and school boards

## Map and route services (Tools)

The gas calculator uses free OpenStreetMap services, called directly from each person's browser:
- [Nominatim](https://nominatim.org) for address lookup (limited to 1 request per second; search-as-you-type isn't allowed)
- [OSRM](https://project-osrm.org) demo server for driving routes
- OpenStreetMap tiles for the route map

These are fine for light use but aren't meant for heavy commercial traffic. Before the app gets a lot of users, switch to a paid provider such as Google Maps Platform, Mapbox or OpenRouteService. All three service addresses are in the `Provider` block at the top of `js/tools.js`, so that's the only place to change. If a lookup fails, people can type one-way miles by hand under **More options**.

## Automatic updates and deploys (GitHub Actions)

Two workflows in `.github/workflows/` keep the app current without anyone running scripts:

- **Update election data** (`update-data.yml`) runs every Monday, and can also be started by hand from the **Actions** tab. It:
  - re-downloads this year's and last year's election pages
  - rebuilds the data and runs `scripts/check_data.py`, which stops the update if any count went down (a sign a source page changed format)
  - opens a pull request called **"Weekly election data update"** for you to review and merge
  - also runs `scripts/check_rates.py`; if the texting rates in the app no longer match politigig.com/p2p-texting, that check fails and GitHub emails you
- **Deploy to Spaceship** (`deploy.yml`) uploads `dist/politigig-site/` to your Spaceship hosting over encrypted FTP (FTP over TLS, port 21) whenever it changes on `main`. That includes merging the weekly pull request. You can also run it by hand from the Actions tab.

**One-time setup**
1. **In Spaceship:** open cPanel → Files → **FTP Accounts** and create an FTP account limited to the folder the app lives in, for example the subdomain's folder. Note the FTP server name shown there.
2. **In GitHub:** open the repo → Settings → Secrets and variables → Actions → **New repository secret**, and add:
   - `FTP_SERVER`: the FTP server hostname from cPanel
   - `FTP_USERNAME`: the FTP account username
   - `FTP_PASSWORD`: the FTP account password
   - Optional, under the **Variables** tab: `FTP_SERVER_DIR`, the folder to upload into, relative to the FTP account's home. Defaults to `./`.
3. **In GitHub:** Settings → Actions → General → turn on **Allow GitHub Actions to create and approve pull requests**, so the weekly update can open its pull request.

Until the secrets exist, the deploy workflow skips the upload and shows a warning instead of failing.

## Structure

| Path | Purpose |
|---|---|
| `index.html` | App shell, tabs and screens |
| `styles.css` | Theme tokens (brand colors, light/dark) and layout |
| `js/app.js` | Tab routing, services list (edit service text here), maps, charts, bottom sheet, settings |
| `js/tools.js` | Tools tab: gas money calculator, route lookup provider, trip log |
| `js/elections-meta.js` | Candidates, certified electoral-vote totals, electors per state |
| `data/results.json` | Presidential vote totals: `{year: {states: {fips: [dem, rep, total]}, counties: {...}}}` |
| `data/governors.json` | Most recent governor race per state: `{ST: {year, status, candidates:[{name, party, votes, winner}], total, source}}` |
| `data/oklahoma-2026.json` | Oklahoma Nov 3, 2026 races, legislature, state questions, judicial retention |
| `data/oklahoma-history.json` | Oklahoma county results per race: `{races: [{id, year, office, dem, rep, state, counties: {fips: [dem, rep, total]}}]}` |
| `data/oklahoma-local.json` | Oklahoma City and Tulsa municipal results: `{cities: [{city, elections: [{year, office, winner, rounds: [{label, candidates, total}]}]}]}` |
| `data/oklahoma-years.json` | Every Oklahoma statewide/federal race result per year, 2008–2024 |
| `data/counties-albers-10m.json` | U.S. map geometry (us-atlas) |
| `dist/` | Upload-ready copy of the site, plus a zip of it (built by `scripts/build_dist.sh`) |
| `scripts/` | Data download and build scripts (`update_data.sh` runs them all) |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA / offline support |

## Data sources

- Presidential state totals 2008–2020: MIT Election Data and Science Lab (certified results).
- Presidential county results 2008–2024 and 2024 state totals: [tonmcg/US_County_Level_Election_Results_08-24](https://github.com/tonmcg/US_County_Level_Election_Results_08-24) (MIT License). The project says this data is not authoritative. Alaska is shown at the state level.
- Governor results and all Oklahoma race results: compiled from Wikipedia, which cites state election offices and the Oklahoma State Election Board. 2026 results are **unofficial** until certified.
- Route map: [Leaflet](https://leafletjs.com) (BSD-2-Clause, vendored in `vendor/leaflet/`) with © OpenStreetMap contributors map data.
- Map geometry: [us-atlas](https://github.com/topojson/us-atlas) (ISC).
