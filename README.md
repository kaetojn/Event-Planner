# Plan A

A planner for people who like to know how the day will go. A plan holds a timeline for each day, a checklist and a budget, for a weekend away, a trip, a birthday, a wedding day or any other event.

`PRODUCT.md` says what the app is for and who uses it. `DESIGN.md` is the design system. Read both before changing the interface.

## How it fits together

| Part | Where | What it does |
|---|---|---|
| Web app | `src/`, deployed to GitHub Pages by `.github/workflows/deploy.yml` | React, TypeScript, Tailwind CSS. Works on its own, saving to the device |
| iOS and Android apps | `mobile/ios`, `mobile/android`, set up by `capacitor.config.ts` | Capacitor wraps the same `dist/` build as the website. `src/lib/platform.ts` says whether the code is running in the app |
| Backend | `worker/worker.js`, deployed to Cloudflare by `.github/workflows/worker.yml` | Accounts, plan storage in Workers KV, sharing, suggestions from Claude, Google Maps place search and travel times, and the Claude connector |

Nothing personal lives in this repository. Plans are stored in the Worker's KV namespace and cached in each browser.

## What it does

- A four-question start for every plan.
- Timeline by day that starts from home (or the stay once you have arrived), with a trail of travel and free time between items. Overlapping times cannot be saved.
- Drag an item to reorder the day and the times adjust; flights, stays and items marked Fixed time stay put. Tap a time to change just the time.
- Tap or swipe right to complete an item; swipe left to skip it.
- A To do list for preparation, built from the plan or from a starter list, and a budget from fixed costs plus costs on the timeline.
- With `ANTHROPIC_API_KEY` set, the To do list can also suggest prep tasks to review and add.
- With an account: plans sync between devices, a view-only link needs no account to open, and people invited by email can edit.
- With `ANTHROPIC_API_KEY` set: suggestions for open time, a whole day, or anything the person describes.
- With `GOOGLE_MAPS_KEY` set: place search, travel time between stops with a leave-by time, and suggestions chosen only from real places.
- Send a plan as text, a PDF or an image.
- The Claude connector at `/mcp` lets Claude read the profile and build plans from a chat. Its sign-in page can also create a Plan A account, so someone can start from Claude without visiting the app first.

Still to come: a map drawn inside the app, dragging items between days, an options list per place, the dream list, password reset and a bot check on sign-up.

## Worker setup

Secrets, set in the Cloudflare dashboard: `AUTH_SECRET` (required, any long random string), `ANTHROPIC_API_KEY`, `GOOGLE_MAPS_KEY` (Places API (New) and Routes API enabled), and optionally `AI_DAILY_LIMIT`. For "Forgot password", add `RESEND_API_KEY` and `MAIL_FROM` (a sender on a domain verified in [Resend](https://resend.com), such as `Plan A <hello@yourdomain.com>`); without them the link stays hidden. The KV binding `DB` is set in `wrangler.toml`.

GitHub repository secrets for the deploy: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

## Code layout

```
src/
  lib/          Logic with no interface: types, time maths, the store and syncing, the Worker client
  components/   Shared pieces: buttons, sheets, fields, icons
  features/     One file per screen or mode
```

## Develop

```
npm install
npm run dev        # local server
npm run typecheck  # TypeScript
npm run build      # production build in dist/
```

### iOS and Android

Needs Xcode for iOS and Android Studio for Android. Icons and splash screens are generated from `assets/` with `npx capacitor-assets generate --ios --android --iosProject mobile/ios/App --androidProject mobile/android`.

```
npm run mobile:ios      # build, copy into the iOS project and open Xcode
npm run mobile:android  # the same for Android Studio
npm run mobile:sync     # build and copy into both, without opening anything
```

The apps call the Worker from `capacitor://localhost` (iOS) and `https://localhost` (Android), which the Worker allows once it is deployed.

Pushing to `main` builds the app and deploys it to GitHub Pages (`.github/workflows/deploy.yml`).
