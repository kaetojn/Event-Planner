# Product

## Platform

Web, phone-first. It is meant to be added to the home screen. Desktop is secondary.

## Name

Plan A. It is planning for the type A: the person who writes the itinerary.

## Users

The person in a couple or group who plans things, and plans them properly: by the hour or the half hour, with costs. They share the plan with a partner or a few collaborators. People who are only shown a plan should never need an account.

Anyone can create an account. The first user is the owner.

## Product purpose

Today this person plans in a notes app: a heading per day, a line per time, a cost breakdown at the bottom, ticked off or struck through as the day goes. The notes work, but everything around them is manual: working out gaps and travel time, finding things to do nearby, adding up costs, and keeping a shared copy current.

Plan A keeps the note's simplicity and does that work for them. It also turns recurring goals and commitments into a usable week without becoming a full calendar. Success is a plan that takes minutes to draft, that the planner trusts on the day, and that a partner can open from a link.

The jobs, in priority order:

1. **Lay out the days.** A timeline per day, from leaving home to the last thing, with the travel between.
2. **Fill the gaps well.** Suggestions that fit the person, the place and the open time.
3. **Keep the day on track.** Check things off, skip things, and see what is next.
4. **Know the cost.** A running total against a budget.
5. **Share it.** A link to view, an invitation to edit, a PDF or image to keep.
6. **Build a repeatable week.** Turn goals and fixed commitments into a realistic routine, then move and complete each occurrence without damaging the template.

## What a plan is

- **Kinds:** weekend away, trip, birthday, wedding, routine, or any other event.
- **Every item has a start and an end time,** and optionally a place, a cost and a note. A new item starts when the one before it ends, plus travel once its place is known, and runs an hour. An item is to do, done or skipped.
- **Each day starts somewhere:** home, or the stay on the days after arriving. The first leg of the day and the map route start there.
- **Overlaps cannot be saved.** Stays are the exception, since they run underneath the day. Travel that does not fit a gap is shown, not blocked.
- **Reordering re-times the day.** Dragging an item closes up the moved stretch and keeps each item's length. Flights, stays and anything marked Fixed time keep their times.
- **The To do list** holds preparation, not the day's activities. It can be built from the plan (bookings to make, flights to check in for), with AI suggestions on top that the planner reviews first.
- **Four modes,** one on screen at a time: Timeline, To do, Budget, Map. Timeline is the default. Map is secondary and is never the first thing shown.
- **Budget** is one total for the plan. There is no fixed headcount; a reservation keeps its own party size.
- **Still to come inside a plan:** a list of options per place to pull from, and dragging items between days.

## What a routine is

- A **routine template** describes reusable weekly work. The dated items it generates are independent occurrences, so completing, skipping, or moving one does not rewrite the template.
- Items can be **Fixed** at a time, **Flexible** on a chosen day, or held in **Any day this week** until they fit.
- Goals may carry weekly targets. Progress is expressed as work completed this week, without streaks or punitive gamification.
- Manual setup is the default: goals use explicit weekly targets, and fixed commitments use separate title, day, time, and duration fields. The planner can open the routine and continue adding items without AI.
- AI is an optional drafting tool. It combines the same structured goals and commitments with working hours, energy preferences, and protected time, then requires review before activation.
- Day view is the phone default; week overview is a separate planning surface. Long-press drag is enhanced by an explicit Day control in the editor, and every move can be undone.
- Routines are private by default. Notifications, two-way calendar sync, and household collaboration are deferred.

## The profile

Name, home city, interests, pace, spending style and things to avoid. It exists to steer suggestions. A dream list of places and the person's own ratings of past stays are planned as further signals.

## AI

Suggestions are a first-class part of the product, not an add-on. They must come from real place data, because models get opening hours, prices and distances wrong. There are two routes to the same plan data: buttons inside the app (which use the Claude API through the Worker), and a Claude connector (which lets the owner plan in a Claude chat on their subscription).

## Constraints

- **Stack:** React 19, TypeScript, Tailwind CSS 4, Vite and Jotai, deployed to GitHub Pages. The backend will be one Cloudflare Worker with Workers KV.
- **Data:** nothing personal lives in this repository. Sample content is invented.
- **Locale:** en-CA, dollars, 12-hour times.
- `src/lib` stays free of interface code.

## Voice

Plain, warm and brief, in the second person. Sentence case. Say what will happen ("This sets how new items are added"). No exclamation marks, no travel-brochure language.

## Principles

1. **One job per screen.** Modes exist so that nothing competes with the timeline.
2. **As quick as a note.** Adding an item takes a title; the time is already filled in. Everything else is there without saying it is optional.
3. **Do the arithmetic.** Gaps, travel, totals and what is left are worked out and shown, and overlaps are refused, never left to the planner.
4. **Satisfying to finish.** Completing something should feel good under the thumb.
5. **Never invent facts.** No made-up places, times, prices or reviews.
