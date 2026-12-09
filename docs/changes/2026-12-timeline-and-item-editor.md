# Change: timeline and item editor

Status: implemented 2026-12-09. Written 2026-12-09 from the planner's notes on creating an event, settled in a grilling session.

Read `PRODUCT.md` and `DESIGN.md` first. This doc changes some of what `PRODUCT.md` says (see "Product doc and connector").

## Why

When adding an event, the planner hit four problems:

- Times can overlap.
- Home plays no part in the day.
- The editor talks too much ("Required · Title and start are all you need", "(optional)" on every field).
- Several controls have no visible effect. The detail level and the When toggle do nothing you can see, and "Open in Google" is unclear.

The Checklist also reads as a copy of the timeline.

## Where things are today

- Timeline list, rows, gaps, travel line: `src/features/Timeline.tsx` (`Timeline`, `Row`, `TimeRail`).
- Item editor: `ItemSheet` in `src/features/Timeline.tsx`.
- Overlap and gap maths: `clashes`, `gapBetween` in `src/lib/time.ts`.
- Travel times between located items: `useLegs` in `src/lib/legs.ts`.
- Checklist: `src/features/Checklist.tsx` (separate `plan.tasks`; starter list from `starterTasks` in `src/lib/templates.ts`).
- Budget per-person line: `src/features/Budget.tsx`.
- Headcount and detail chosen at creation: `src/features/NewPlan.tsx`. Plan settings: `src/features/PlanSettingsSheet.tsx`.
- Map route: `src/features/MapMode.tsx`.
- Calendar export: `downloadItemCalendar`, `googleCalendarUrl` in `src/lib/calendar.ts`.
- Home address: `Profile.homeAddress / homeLat / homeLng` in `src/lib/types.ts`.
- The routine week already has long-press drag with undo (`src/features/RoutineView.tsx`). Reuse its gesture and undo pattern.

## Decisions

### 1. Every item has a time

- Remove the plan-level detail question ("By the half hour / Only the fixed points / Morning, afternoon, evening") from new plans and plan settings.
- Remove the editor's When toggle ("At a set time / Part of the day").
- Every item has a start date and time and an end date and time.
- Migrate existing items that have `part` and no `start` on read: morning → 09:00, afternoon → 13:00, evening → 18:00, each 1 hour long. Keep reading old data; stop writing `part`.
- `Plan.detail` is no longer used by the UI. Keep the field readable for old plans and the connector until the connector is updated.

### 2. The day starts at home or the stay

- Each day's origin is home: the profile's home address. Once the plan's stay applies, the origin is the stay instead. A stay applies from the day after the item that arrives (the outbound flight, or the first stay check-in) through the last day, since that is where the group wakes up.
- At the top of each day's timeline, show an origin row: "Leave home" or "Leave {stay name}", with the travel time to the first located item ("25 min drive · leave by 9:35").
- The Map route uses the origin as its Google Maps `origin`. On the last day of a trip, the route ends at home.
- If there is no home address, the origin row says so and links to Profile. Don't block anything.

### 3. Defaults when adding an item

- **Start:** the previous item's end on that day. Once a place is picked and a travel time is known, add the travel time. For the first item of the day, start = leave time from the origin + travel. With no information, use 09:00.
- **End:** start + 1 hour, prefilled and editable.
- **Layout:** Start is one row, `[date] [time]`. End is the row directly below it, `[date] [time]`. End date and end time are never split apart.

### 4. Overlaps cannot be saved

- If an item's start–end range overlaps another item on the same day, the editor won't save. Save is disabled and an inline message names the clash: "Overlaps Dinner, 7:00–8:30".
- Offer a one-tap fix, "Move to 8:30": the next free start that keeps the item's length.
- Stays (check-in to check-out) are exempt. They span other items by nature.
- The same check runs in the time-only sheet (decision 7) and during drag (decision 11).
- Replace the row-level red "clash" warning. Overlaps can no longer exist, except in old data, which should still show the warning.

### 5. Travel that doesn't fit warns, it doesn't block

- If the travel time between two items is longer than the gap, the trail (decision 6) turns red: "25 min drive, only 10 min between".
- Offer a one-tap fix, "Start {next item} at 2:25".
- Never block a save on travel. Travel times are estimates and may be missing offline.

### 6. Vertical travel trail

- Between consecutive rows, a vertical line runs down the time rail. It has two parts:
  - a **travel segment**, with the travel mode icon (drive, walk, transit) and "25 min drive · leave by 1:35";
  - a **dotted free segment** for the rest of the gap: "1 h 20 free".
- Heights have a fixed maximum, so long gaps don't stretch the day. Don't scale heights to real minutes.
- The origin row (decision 2) connects to the first item with the same trail.
- This replaces the dashed one-line text and the large "Open time" block. Keep "Suggest something nearby" and "Add something" for gaps of 2 hours or more as small actions on the free segment.

### 7. Tapping the time opens a time-only sheet

- The time on the rail is its own tap target. It opens a short sheet with only the Start and End rows, plus the overlap check (decision 4).
- Tapping the title or body of the row still opens the full editor.

### 8. Item editor layout

Top to bottom:

1. Title. Placeholder "Dinner, check-in, museum". No hint text. Flights keep auto-naming from the airports.
2. Start row and End row (decision 3).
3. Three rows, each with a small icon and placeholder text instead of a label:
   - pin: "Where"
   - dollar: "Cost"
   - note: "Note"

   These three are always visible.
4. "More", collapsed for new items. It holds: category, card colour, Fixed time (decision 11), alert, category-specific booking fields (flight, stay, food, transport, activity reference), time zones (flights), and "Add to calendar".

Copy rules:

- Remove "Required · Title and start are all you need".
- Remove every "(optional)" suffix. Only validation errors appear as hints.
- Category-specific fields also use placeholders where the meaning is clear (e.g. "Seat 7A", "Confirmation").

### 9. Dates stay inside the plan

- An item's start date must be within the plan's first and last day. Enforce this on save as well as with the date input's min and max, because typed dates get around the input limits.
- Only flights and stays may end after the plan's last day (e.g. an overnight flight home).

### 10. One "Add to calendar" control

- Replace the two buttons ("Add to calendar" and "Open in Google") with one "Add to calendar" button. It opens two choices:
  - "Apple or Outlook": downloads the .ics, as `downloadItemCalendar` does today.
  - "Google Calendar": opens `googleCalendarUrl`.

### 11. Drag to reorder, with times adjusting

- Long-press a row to drag it to a new position within the same day. Moving an item to another day stays a Start date edit in the editor.
- On drop, re-time the affected stretch:
  - Each item keeps its length.
  - Start from the earliest slot whose order changed. Lay items end to end from that slot's original start time, adding travel time between located items where it's known.
  - Gaps before the affected stretch are kept. Gaps inside it close.
- **Fixed time:** a new item flag, set by a "Fixed time" toggle under More. Flights and stays are always fixed. Fixed items keep their time when the stretch is re-timed; flexible items flow around them. If a drop would push items past a fixed item, refuse it and show a short message ("Doesn't fit before Flight to Montréal at 3:10").
- After every drop, show an undo toast, as in the routine week.
- Keyboard and accessibility: give each row Move up / Move down actions that re-time the same way.

### 12. Checklist stays a prep list, built from the timeline

- Rename the mode and its heading so it clearly means preparation, not activities: "Before you go" for trips and weekends, "To do" otherwise. Pick the final copy to match the voice in `PRODUCT.md`.
- Add "Build from the plan". It adds tasks by rule, with no AI and no sign-in needed:
  - "Book {title}": items with a cost that have no booking reference or confirmation. (Category alone was too eager in testing: it suggested booking the gym and breakfast in the room.)
  - "Check in for {flight}": each flight.
  - "Confirm {stay name}": the plan's stay, while it is still undecided.
- Running it again doesn't add duplicates. Tasks stay plain and editable, with no link back to the items.
- With AI on and signed in, add "Suggest more", which proposes packing and prep tasks from the plan. Review before adding, as with other suggestions.
- Keep "Start with the usual list".

### 13. Budget is one total

- Remove the headcount stepper from new plans and plan settings.
- Remove "$X each for N people" from Budget.
- Food items keep their own party size.
- Keep reading `Plan.people` for old data and the connector; stop showing it.

## Product doc and connector

Update `PRODUCT.md` in the same change:

- "Three levels of detail…": replace with "Every item has a start and an end time."
- "Items have a time or a part of the day": remove the "part of the day" option.
- Under Plan: the Checklist is a prep list that can be built from the timeline.
- Add: drag to reorder re-times the day; fixed-time items don't move.
- Principle 3, "Do the arithmetic": now includes refusing overlaps and showing travel on the trail.

The connector (`worker/worker.js`) still accepts `detail`, `part` and `people`. Out of scope here. Leave it working, and note it as a follow-up: the connector should always send a start and end, and drop `detail` and `people`.

## Not in this change

- Dragging items between days.
- A map drawn inside the app.
- Changes to the routine week, except that `PRODUCT.md` is updated.

## Done when

- A new item can't be saved if it overlaps another item; the inline "Move to" fix works.
- A new item defaults to the previous end (plus travel when known) and is 1 hour long; Start and End are each one `[date] [time]` row.
- Each day shows the origin row (home or the stay) and the vertical trail with travel and free time; the Map route starts at the origin.
- Tapping a row's time opens the time-only sheet.
- Dragging a row re-times the stretch, respects fixed items, and can be undone.
- The editor has no "Required…" hint and no "(optional)" labels; Where, Cost and Note are icon rows with placeholders.
- One "Add to calendar" control with the Apple/Outlook and Google choices.
- New plans don't ask for detail or headcount; old plans with `part` items show them at 9:00, 13:00 or 18:00.
- "Build from the plan" fills the checklist without AI.
- `npm test` and `npm run typecheck` pass. Add tests for overlap detection, the drag re-timing, and the part-to-time migration (in `src/lib`, which stays free of UI code).
