# Ferraz Idle

An iPhone app (Swift, SwiftUI, signed with [xtool](https://github.com/xtool-org/xtool)) that controls a self-hosted Steam idling server.

## Read this first: risk

The Steam Subscriber Agreement (section 4.C) expressly forbids automating playtime, with or without breaks, and allows Valve to restrict or terminate an account without notice. This is not VAC, but it is playtime manipulation and Valve may act on the account. Idled hours also count towards refund eligibility and add weight to reviews. Only use an account for which you accept that risk. This project is not affiliated with or endorsed by Valve.

## Why there is a server

iOS suspends an app a few seconds after you leave it, so an app that idles "inside the iPhone" only adds hours while the screen is on and the app is open. Idling therefore runs on an always-on machine of yours (Node, using the `steam-user` library). The app picks the games, starts and stops idling, and shows the status.

```
iPhone (FerrazIdle) --HTTP, token--> server (Node + steam-user) --> Steam
```

## Server

Needs Node 20.12 or newer.

```
cd server
npm install
cp .env.example .env        # fill in FERRAZ_TOKEN (openssl rand -hex 24)
npm run login               # username, password and Steam Guard in the terminal
npm start
```

`npm run login:qr` logs in with a QR code approved in the Steam mobile app. The password never goes through the iPhone app and is not stored. Only a refresh token is kept, in `server/data/token.json` (mode 600). Treat that file like a password.

To keep it running, `ferrazidle.service` is an example systemd unit (adjust paths and user).

**Networking:** do not open the port on your router. Use [Tailscale](https://tailscale.com) and set `HOST=` in `.env` to the server's 100.x.y.z IP. Traffic is already encrypted by WireGuard, so plain HTTP to that IP is acceptable.

### Docker

Set `BIND` (your Tailscale IP) and `HOST_PORT` (default 8788) in `server/.env`, then:

```
cd server
mkdir -p data && sudo chown 1000:1000 data    # the container runs as uid 1000
docker compose run --rm ferrazidle node login.js qr
docker compose up -d --build
docker compose logs --tail 50
```

Do not run the server in two places at once.

### Phone alerts

Optional. Install the ntfy app on your iPhone, subscribe to a topic with a random name (`openssl rand -hex 16`) and set `NTFY_URL=https://ntfy.sh/<name>` in `.env`. Anyone who knows the name can read the alerts. The server notifies you when:

- the Steam session is lost and you need to run `npm run login`;
- it has been trying to connect to Steam for more than 2 minutes;
- idling has been blocked for more than 30 minutes because you are playing elsewhere.

Each alert is sent once per episode, at least 30 minutes apart for the same kind. No alert can be sent while the server is off or offline.

## App

With xtool already set up (Darwin SDK and `xtool auth login`):

```
xtool dev
```

Change `bundleID` in `xtool.yml` to one of your own. With a free Apple ID the app expires after 7 days and you need to run `xtool dev` again with the iPhone connected.

On first launch: open settings (gear icon), enter the server address (`http://100.x.y.z:8787`, or port 8788 with Docker) and the API token, then tap "Save and test". Pick up to 32 games and tap "Idle".

## Behaviour to know about

- The server takes breaks on its own: it idles for 120 to 180 minutes, stops for 10 to 20, then resumes. Durations are random on every cycle and configurable in `.env`. This does not guarantee Valve will not notice.
- Steam lets only one device "play" at a time. If you start a game on your PC, idling pauses and resumes when you quit.
- At most 32 games at once. They all gain hours simultaneously.
- Steam updates playtime with a delay. Check with one game for a few hours before relying on the rest.
- By default you appear invisible (`PERSONA=invisible`), so friends do not see the games.
- The "hours added" counter in the app is a server-side estimate, not Steam's figure. It resets when the server restarts.
- If Steam rejects the token (password changed, token revoked), the status changes to "needs login" and you have to run `npm run login` again.

## API

Every route except `/health` requires `Authorization: Bearer <FERRAZ_TOKEN>`.

| Route | What it does |
| --- | --- |
| `GET /api/status` | Steam session and idling status |
| `GET /api/games?refresh=1` | owned games with playtime |
| `POST /api/idle` `{"appids":[570,730]}` | start idling (replaces the previous list) |
| `POST /api/stop` | stop everything |
