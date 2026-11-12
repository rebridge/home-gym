# Loadout requirements

Captured from the original Loadout artifact (claude.ai, version of 2026-10-09) and re-implemented in this repo. Everything on the artifact's **Fuel** tab is out of scope: food logging, calorie burn, weight trend, evening check-in, daily report, and the Body & calories and Check-in reminder cards in Gear.

*Claude was used in the writing of this document.*

## What the app is for

One person tracking home workouts on a phone, with a small fixed set of equipment: adjustable dumbbells, a doorway pull-up bar, a yoga ball, and bodyweight (plus a chair). The phone is the primary screen; it is used mid-workout, one-handed.

## Requirements carried over from the artifact

### Today
- R1. Show today's date and one large Start button for the next plan in the rotation.
- R2. Rotation: the next plan is the one after the last plan started, within that plan's group, wrapping around. With no history, start with Full Body A.
- R3. Shortcuts: Just warm up (a session with no plan), Pick a plan, Ask AI for today.
- R4. Quick log: type sets without starting a session. Formats: `name 3x10`, `name 5,4,3`, `name 12 10 8`, `name 45s`, `name 3x40s`, weight as `@22.5` or `22.5lb`, several entries joined by `;`, a new line, or "and". Common names and plurals map to library exercises (`pullups`, `rdl`, `dips`). Entries are added to today's most recent session, or to a new one called "Logged".
- R5. This week: sessions, sets and lb moved over the last 7 days, with a bar per day.
- R6. Last session card.
- R7. A session in progress shows a Resume / Discard banner.

### Session
- R8. Warm-up first: a timed sequence of moves (default 30 s each) with a countdown ring, a cue for each move, Next move and Skip to workout. Moves that need equipment appear only if that equipment is on.
- R9. One exercise per screen: target sets × reps (or seconds) and weight, what was done last time, a dot per set.
- R10. Large steppers for reps (±1, or ±5 for seconds) and weight. Weight steps through the weights the plates can actually build, and the plates to load per side are shown.
- R11. Log set starts a rest countdown (per exercise, else the default rest) with +30s and Go. Sound and vibration cues mark set logged, rest over and warm-up changes.
- R12. Reps and weight start from the last set logged this session, else the plan's target, else the last session with that exercise.
- R13. Prev / Next exercise, add an exercise from a searchable picker (library filtered to the equipment that is on; anything typed can be added as a custom exercise), remove the current exercise, extra sets beyond the target.
- R14. Finishing saves the session (date, duration, plan, sets). The session in progress is saved after every action so it survives a reload and can be resumed, including from another device.

### Plans
- R15. Built-in plans in groups: Full Body A / B, Push / Pull / Legs, Short on time, No equipment, Core & stability. Each group is a rotation.
- R16. Plans are edited as plain text, one exercise per line (`Goblet Squat 3x10 @22.5 rest 60`, `Plank 3x45s`), with an optional group. Editing a built-in saves a copy that replaces it.
- R17. Generate a workout with AI, shown as a card with Start now and Save as plan.

### Chat
- R18. A coach that can log sets, propose a workout as a card, save plans or a whole rotation, update the goal, and answer questions about progress using the logs.
- R19. Messages that are nothing but log lines are logged directly, without calling the AI.

### Log
- R20. Personal bests per exercise (heaviest weight, then most reps or seconds).
- R21. Session history, newest first, expandable, with delete.

### Gear
- R22. Equipment switches for dumbbells, pull-up bar and yoga ball; bodyweight is always on. The picker, the warm-up and the AI only use what is switched on.
- R23. Plate inventory (count of 4.5, 3.5 and 2.5 lb plates), handle weight, default rest, warm-up seconds. Show every weight that can be built for a pair (both dumbbells loaded the same) and for a single dumbbell.
- R24. A training goal the AI reads whenever it plans.
- R25. Export all data as JSON.

### Across the app
- R26. Data syncs across devices, and the app still works when the connection drops.
- R27. Installable to a phone's home screen. Light and dark themes follow the system.

## What is new in this version

- N1. Self-hosted: one container, data in one JSON file on a Docker volume, no account. Meant to be reached over a tailnet; there is no login.
- N2. AI uses the owner's Anthropic API key, read from the container's environment and never sent to the browser. Default model `claude-haiku-5-5` at `medium` effort; both can be changed with environment variables. Without a key, everything except generation and the coach still works.
- N3. Workouts are generated **from a free-text prompt** (optionally with a focus, a time limit and a base plan).
- N4. Generated workouts are scoped to the equipment switched on in Gear plus bodyweight, enforced three ways: the model is told exactly what is on hand and which weights can be loaded; its output format only lets it tag an exercise with equipment that is on; and the server removes anything that still needs other equipment and snaps weights to buildable ones before the plan reaches the screen.
- N5. Phone-first layout; wider screens flow the same cards into two columns.
- N6. Import: paste the artifact's exported JSON to bring sessions, plans and settings across. Food data in the export is ignored.

## Deliberate differences from the artifact

- Built-in plans listed 11.5 lb for paired-dumbbell moves, which the default plates cannot build for two dumbbells at once. They now use 10.5 lb, and any plan weight is snapped to the nearest buildable weight when a session starts.
- Saved plans without a group were invisible in the artifact's Plans list; they now appear under "My plans".
- User plans can be deleted, and an edited built-in can be reset.
- Ending a session with planned sets still open asks for confirmation.
- History shows 60 sessions with a "Show older" button, rather than stopping at 60.
- Theme follows the system setting only; the artifact's manual theme override is gone.
