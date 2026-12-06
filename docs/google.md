---
layout: page
title: Google setup
permalink: /google.html
---

Do this if at least one person signs in with a Google account. You create a small private OAuth app in Google
Cloud, which takes about 10 minutes and costs nothing. One Google Cloud project serves both people if you both use
Google.

* TOC
{:toc}

## What Tandem asks Google for

| Scope | Why |
|---|---|
| `openid`, `email`, `profile` | Sign-in: who you are and your verified email address (checked against `ALLOWED_MEMBERS`). |
| `https://www.googleapis.com/auth/calendar.app.created` | Create the **Household** calendar and manage events in it. Tandem cannot see or change any other calendar. |
| `https://www.googleapis.com/auth/calendar.freebusy` | Read busy and free times of your primary calendar for the Week view. Event titles and details are not readable with this scope. |

Tandem asks for offline access, so it can keep your Household calendar in sync while the app is closed.

## 1. Create a project

1. Open <https://console.cloud.google.com/> and sign in (any Google account you control works; it does not have to
   be one of the household accounts).
2. Click the project picker at the top, then **New project**. Name it `Tandem` and click **Create**.
3. Make sure the new project is selected in the project picker.

## 2. Enable the Google Calendar API

1. Go to **APIs & Services > Library**.
2. Search for **Google Calendar API**, open it and click **Enable**.

## 3. Configure the consent screen (Google Auth Platform)

Open **Google Auth Platform** (also reachable as **APIs & Services > OAuth consent screen**). If asked, click
**Get started**.

1. **Branding**: app name `Tandem`, a user support email, and a developer contact email. A logo is optional; adding
   one can trigger a review, so leave it out. Under **App domain**, Tandem serves the pages Google asks for:
   - Application home page: `https://tandem.example.com/`
   - Privacy policy: `https://tandem.example.com/privacy`
   - Terms of service: `https://tandem.example.com/terms`

   Replace `tandem.example.com` with your own `PUBLIC_URL` host, and add its parent domain (for example
   `example.com`) under **Authorized domains**.
2. **Audience**: user type **External**.
3. **Data access**: click **Add or remove scopes** and add:
   - `openid`
   - `.../auth/userinfo.email`
   - `.../auth/userinfo.profile`
   - `.../auth/calendar.app.created`
   - `.../auth/calendar.freebusy`

   If a scope is not in the list, paste its full URL (from the table above) into **Manually add scopes**. Click
   **Update**, then **Save**.

## 4. Publish the app ("In production")

Still under **Audience**, click **Publish app** and confirm, so that the publishing status reads
**In production**.

<div class="warn" markdown="1">
**Do not leave the app in "Testing".** In Testing mode Google expires refresh tokens after 7 days, so the calendar
connection would break every week and the person would have to sign in again. Publishing does **not** make the app
public in any useful sense: only the accounts in `ALLOWED_MEMBERS` can sign in to Tandem.
</div>

You do not need to submit the app for verification. A private app used by two people works fine unverified.

## 5. Create the OAuth client

1. Go to **Clients** (or **APIs & Services > Credentials**) and click **Create client**
   (**Create credentials > OAuth client ID**).
2. Application type: **Web application**. Name: `Tandem`.
3. **Authorized redirect URIs**: add
   ```
   https://tandem.example.com/auth/google/callback
   ```
   using your own `PUBLIC_URL`. It must match exactly: https, same host, no trailing slash. For local development you
   can add `http://localhost:8080/auth/google/callback` as a second URI.
4. **Authorized JavaScript origins** are not needed (the sign-in runs on the server). Adding
   `https://tandem.example.com` does no harm.
5. Click **Create**. Copy the **Client ID** and **Client secret** into `.env`:

   ```ini
   GOOGLE_CLIENT_ID=1234567890-abc123.apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=GOCSPX-...
   ```

6. Apply it: `docker compose up -d`. The **Continue with Google** button appears on the sign-in page.

## The "unverified app" screen

The first time each person signs in, Google shows **"Google hasn't verified this app"**. That is because your
private Tandem app was not sent to Google for review, which is not needed for a household app. Click
**Advanced**, then **Go to Tandem (unsafe)**, check the requested permissions and click **Continue**.

You can confirm the app is yours: the screen shows the app name and the support email you set in Branding.

## Changing or revoking access

- A person can remove Tandem's access at <https://myaccount.google.com/permissions>. Tandem then shows
  *"Google Calendar needs a quick reconnect"*; signing in again reconnects it.
- To rotate the client secret, add a new secret on the client's page in the console, update `.env`, run
  `docker compose up -d`, then delete the old secret.
- The Household calendar stays in the person's Google Calendar if Tandem is removed; delete it there if you no
  longer want it.

## Common errors

| Error | Fix |
|---|---|
| `Error 400: redirect_uri_mismatch` | The redirect URI in the client does not exactly match `PUBLIC_URL/auth/google/callback`. Check https vs http, the host and trailing slashes. |
| `Error 403: access_denied` (app is in testing) | Publish the app (step 4), or add the account as a test user. |
| "This home is private" after Google sign-in | The Google account's email does not match the `google:` entry in `ALLOWED_MEMBERS`. |
| Calendar disconnects after a week | The app is still in Testing mode. Publish it and sign in again. |

More in [Troubleshooting](troubleshooting.md).
