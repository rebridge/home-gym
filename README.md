# Loadout

A self-hosted home workout tracker, built phone-first. It is a re-implementation of the Loadout artifact (without its Fuel tab) as one small container you run on your tailnet.

*Claude was used in the writing of this document.*

- **Today**: one Start button for the next plan in your rotation, a quick log, this week's numbers.
- **Session**: timed warm-up, then one exercise per screen with big steppers, a rest timer, and the plates to load per side.
- **Plans**: built-in rotations, your own plans as plain text, and **AI workouts generated from a prompt**.
- **Chat**: a coach that logs sets, proposes workouts and builds rotations.
- **Log**: personal bests and history.
- **Gear**: the equipment you have. The exercise picker, the warm-up and the AI only use what is switched on, plus bodyweight.

The full requirement list is in [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md).

## Run it

You need Docker with the Compose plugin on a machine that is on your tailnet.

```sh
git clone https://github.com/rebridge/home-gym.git
cd home-gym
cp .env.example .env        # then put your API key in .env (see below)
docker compose up -d --build
```

Open `http://<machine-name>:8080` from any device on the tailnet. On your phone, use Share → **Add to Home Screen** to get an app icon that opens full screen.

To update later: `git pull && docker compose up -d --build`. Your data is kept.

### The Anthropic API key

The key lives only in `.env` on the machine that runs the container. `.env` is git-ignored, the key is passed to the container as an environment variable, and it is never sent to the browser.

```sh
# .env
ANTHROPIC_API_KEY=sk-ant-...
```

After changing `.env`, run `docker compose up -d` again. Gear → AI coach shows whether the key was picked up.

Without a key the app still works; only workout generation and the chat coach are off.

| Variable | Default | What it does |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | empty | Turns the AI features on. |
| `ANTHROPIC_MODEL` | `claude-haiku-5-5` | Model for generation and chat. |
| `ANTHROPIC_EFFORT` | `medium` | Reasoning effort: `low`, `medium`, `high`, `xhigh` or `max`. |
| `HOME_GYM_BIND` | `0.0.0.0` | Host address to listen on. |
| `HOME_GYM_PORT` | `8080` | Host port. |

### Keeping it on the tailnet

**The app has no login.** Anyone who can reach the port can read and change your logs and spend your API key, so do not expose it to the internet.

By default the container listens on every interface of the host, which includes your home network. To limit it to the tailnet, pick one:

- Set `HOME_GYM_BIND` in `.env` to the host's Tailscale IP (`tailscale ip -4`).
- Or set `HOME_GYM_BIND=127.0.0.1` and let Tailscale front it with HTTPS: `tailscale serve --bg 8080`. The app is then at `https://<machine-name>.<tailnet>.ts.net`. HTTPS also lets the phone keep its screen on during a session, which browsers only allow on secure pages.

### Serving it under a path

The front end uses only relative URLs, so the app can share one tailnet address with other apps, at a path such as `https://<machine-name>.<tailnet>.ts.net/gym/`. With `HOME_GYM_BIND=127.0.0.1` (and a free `HOME_GYM_PORT`, e.g. `8081`) in `.env`:

```sh
tailscale serve --bg --set-path /gym http://127.0.0.1:8081
```

Open it with the trailing slash (`/gym/`). Each address keeps its own offline copy on a device, so let the pill show *Synced* before switching a phone to a new address.

## How the AI is scoped to your equipment

Workouts come from a prompt on the Plans tab ("25 minutes, pulling focus, go easy on the shoulders"), optionally with a focus, a time limit and a saved plan to base it on. Three things keep the result to what you own:

1. The model is told exactly what is switched on in Gear, the weights your plates can build, your goal, your saved plans and your recent sessions.
2. The reply format only lets it tag an exercise with equipment that is switched on.
3. The server drops anything that still needs other equipment and snaps dumbbell weights to ones you can load, before the plan reaches your screen. If something was dropped, the plan card says so.

Each generation or chat message is one or two short API calls. Plain log lines typed into Chat ("pull-ups 5,4,3") are handled in the app and do not call the API.

## Your data

Everything is in one file, `homegym.json`, on the `home-gym-data` Docker volume. The app also keeps a copy on each device, so it opens instantly and keeps logging if the connection drops; changes sync when the server is reachable again (the pill at the top right shows the state).

- **Export**: Gear → Your data → Export JSON.
- **Import from the Loadout artifact**: in the artifact, open Gear → Export data and copy the JSON; here, Gear → Your data → Import, paste, Import data. Sessions, plans and workout settings come across; food data is ignored. Importing the same export twice does not duplicate anything.
- **Back up** the file directly: `docker compose cp home-gym:/data/homegym.json ./homegym-backup.json`.

## Development

```sh
npm install
npm run dev     # http://localhost:8080, data in ./data, restarts on change
npm test        # unit, API and AI tests (the AI tests use a stand-in for the Anthropic API, no key needed)
```

There is no build step. The server is Node with Express; the front end is plain HTML, CSS and ES modules.

| Path | What is in it |
| --- | --- |
| `shared/` | Exercise library and pure logic (log parser, plate math, rotation, stats). Used by both the browser and the server. |
| `server/` | `store.js` (the JSON file), `app.js` (sync API, static files), `ai.js` and `context.js` (Anthropic calls and what the model is told). |
| `public/` | The app: `index.html`, `styles.css`, `js/` (one module per area: store, session, plans, views, chat). |
| `test/` | `node --test` suites. |
