---
layout: page
title: Getting started
permalink: /getting-started.html
---

This guide installs Tandem with Docker Compose on a Linux server or NAS, puts it behind HTTPS and walks through the
first sign-in. Plan on about 30 minutes, most of it in the Google and Microsoft consoles.

* TOC
{:toc}

## 1. Prerequisites

- An always-on Linux machine or NAS with **Docker** and **Docker Compose v2** (`docker compose version`).
- A hostname for the app, for example `tandem.example.com`, and a way to serve it over **HTTPS** (see step 6).
- Each person's sign-in account: a Google account or a personal Microsoft account. The two people can use
  different providers.

The image is built on your machine from the `Dockerfile` (Node 24). Nothing is pulled from a private
registry.

## 2. Get the code

```sh
git clone https://github.com/rushabh31/tandem.ai.git /srv/tandem
cd /srv/tandem
```

Any folder works; this guide uses `/srv/tandem`. Create the two folders the container writes to and give them to
uid 1000, the user the container runs as:

```sh
mkdir -p data secrets
sudo chown 1000:1000 data secrets
```

- `data/` holds the SQLite database (`tandem.db`) and nightly backups.
- `secrets/` holds keys that `tandem-init` generates on the first start (session key, token encryption key, Web
  Push keys). Never delete it: see [Backup, restore and update](operations.md).

<div class="note" markdown="1">
**No shell on your NAS?** Some NAS systems run Compose projects from a web interface. Use `docker-compose.yml` as
the project file. The only special requirement is that `data/` and `secrets/` must be writable by uid 1000; if
the NAS cannot change ownership, make the folders writable for everyone or run `tandem-init` once as root.
</div>

## 3. Create the OAuth clients

Tandem has no passwords of its own: each person signs in with Google or Microsoft, and that same sign-in connects
their calendar. Create a client for each provider you need before the first start:

- [Google setup](google.md)
- [Microsoft setup](microsoft.md)

Both need your final public address, because the redirect URIs are `PUBLIC_URL/auth/google/callback` and
`PUBLIC_URL/auth/microsoft/callback`.

## 4. Fill in `.env`

```sh
cp .env.example .env
chmod 600 .env
nano .env
```

The settings that matter on day one:

```ini
PUBLIC_URL=https://tandem.example.com
TZ_HOME=America/New_York
TZ=America/New_York

# The only two accounts that can sign in, in member order.
ALLOWED_MEMBERS=google:you@example.com,microsoft:partner@example.com
MEMBER1_NAME=Alex
MEMBER2_NAME=Sam

GOOGLE_CLIENT_ID=1234567890-abc.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=...
MS_CLIENT_ID=00000000-0000-0000-0000-000000000000
MS_CLIENT_SECRET=...

VAPID_SUBJECT=mailto:you@example.com
```

- `PUBLIC_URL` must be exactly the address people type, with `https://` and no trailing slash.
- `ALLOWED_MEMBERS` entries are `provider:email`. The email must be the account's verified address. Use
  `google:` for both people if you both use Google.
- `TZ_HOME` is the household time zone (an IANA name such as `Europe/London`). Set `TZ` to the same value so log
  timestamps match.

Every setting is described in the [configuration reference](configuration.md). The assistant is optional and off
without an API key: see [AI assistant](ai.md).

## 5. Start it

```sh
docker compose up -d --build
docker compose ps
```

You should see `tandem-init` with state "exited (0)" and `tandem` turning "healthy" after about 20 seconds. Check
it from the server itself:

```sh
curl -fsS http://127.0.0.1:8080/healthz      # {"ok":true}
docker compose logs -f tandem                # migrations and start-up are logged here
```

The app listens on host port **8080**. To use another port, set `TANDEM_PORT=8090` (for example) in `.env` and run
`docker compose up -d` again.

### Using Portainer instead

If you manage containers with Portainer, use [`deploy/portainer-stack.yml`](https://github.com/rushabh31/tandem.ai/blob/main/deploy/portainer-stack.yml).
Portainer stacks can't build images, so build it once on the server, then add the stack:

```sh
cd /srv/tandem && docker build -t tandem:0.1.0 .
mkdir -p data secrets && sudo chown 1000:1000 data secrets
cp .env.example .env    # fill it in as in step 4, then: chmod 600 .env
```

In Portainer, open **Stacks > Add stack > Web editor**, paste the file, change the three `/srv/tandem` paths if your
folder is elsewhere, and click **Deploy the stack**. The init container copies `.env` into the secrets folder, so the
keys never appear in Portainer's stack environment. After you edit `.env`, stop and start the stack.

## 6. Put it behind HTTPS

Tandem itself speaks plain HTTP on port 8080 and expects a proxy or tunnel in front of it that terminates TLS.
Pick one.

### Caddy (automatic certificates)

```caddy
tandem.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

Caddy gets and renews a Let's Encrypt certificate by itself. It passes the live update stream (`/api/events`,
server-sent events) through without extra settings.

### nginx

```nginx
server {
    listen 443 ssl http2;
    server_name tandem.example.com;
    # ssl_certificate / ssl_certificate_key from certbot or your own CA

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }

    # Live updates use server-sent events: do not buffer them.
    location /api/events {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_buffering off;
        proxy_read_timeout 1h;
    }
}
```

### Cloudflare Tunnel (no open ports)

If the server is at home behind a router, a Cloudflare Tunnel avoids port forwarding. In the Cloudflare Zero Trust
dashboard, create a tunnel, run its connector (`cloudflared`) on the server or in Docker, and add a public hostname
`tandem.example.com` with service `http://<server-address>:8080`. Do not put Cloudflare Access in front of it:
Tandem has its own sign-in, and an extra login screen breaks the OAuth redirects and the installed app.

<div class="warn" markdown="1">
**Do not expose port 8080 directly to the internet.** Tandem trusts the `X-Forwarded-For` header from whatever
connects to it (for per-IP rate limits), so it should only be reachable through your proxy or tunnel and your
local network. If the proxy runs on the same machine, you can publish the port on localhost only by changing the
`ports:` line in `docker-compose.yml` to `"127.0.0.1:8080:8080"`.
</div>

## 7. First sign-in

1. Open `PUBLIC_URL` on a phone or laptop. Always use the public address, not the server's LAN IP: the session
   cookie is marked Secure and every change is checked against `PUBLIC_URL`'s origin.
2. Tap **Continue with Google** or **Continue with Microsoft** and sign in with the account listed in
   `ALLOWED_MEMBERS`. Google shows a "Google hasn't verified this app" screen the first time: this is expected for a
   private app (see [Google setup](google.md#the-unverified-app-screen)).
3. Tandem creates a calendar named **Household** in that account and starts syncing. Settings shows each person's
   calendar as connected.
4. The second person does the same on their own device.
5. In **Settings**, each person can turn on notifications for this device, choose the morning digest time and
   pick a theme.

Anyone not in `ALLOWED_MEMBERS` lands back on the sign-in page with *"This home is private. Sign in with the
account that was added for you."*

### Install it on the phone

Tandem is a Progressive Web App. On iPhone, open it in Safari, tap **Share**, then **Add to Home Screen** (iOS
only allows web push notifications for apps added to the home screen). On Android, use **Install app** in the
browser menu.

## 8. Using it

- **Add** with the green **+** button (or press **N** on a desktop). Type naturally:
  `pay rent first of the month alex`, `water plants every 3 days`, `costco run sat morning either`. Tap a chip to
  change what was understood.
- **Complete** with the circle. Repeating tasks create their next occurrence; "take turns" tasks pass to the other
  person. **Undo** appears for a few seconds.
- **Tap a task** for details: notes, checklist, who, when, repeat, calendar on or off, activity.
- **Tap the avatar** on a task to reassign or snooze it.
- **Household** shows who has what this week; open tasks for "either" can be claimed with **I'll take it**.
- **Week** shows both people's busy times (never event titles) and the tasks on each day.

Next: keep it healthy with [Backup, restore and update](operations.md).
