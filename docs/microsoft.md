---
layout: page
title: Microsoft setup
permalink: /microsoft.html
---

Do this if at least one person signs in with a **personal Microsoft account** (an Outlook.com or Live address,
the kind used for Outlook on the web). You register a small app in Microsoft Entra ID (formerly Azure AD).
It takes about 10 minutes and needs no paid services.

* TOC
{:toc}

<div class="note" markdown="1">
Tandem signs in through Microsoft's **consumers** endpoint
(`login.microsoftonline.com/consumers`), so it works with personal Microsoft accounts only. Work or school
(Microsoft 365 business) accounts are not supported.
</div>

## What Tandem asks Microsoft for

Microsoft Graph, **delegated** permissions:

| Permission | Why |
|---|---|
| `openid`, `email`, `profile` | Sign-in: who you are and your sign-in address (checked against `ALLOWED_MEMBERS`). |
| `offline_access` | Keep syncing while the app is closed (a refresh token). |
| `User.Read` | Read your basic profile. |
| `Calendars.ReadWrite` | Create the **Household** calendar and manage its events, and read when you are busy for the Week view. Tandem only writes to its own Household calendar, and the Week view shows busy blocks without titles. |

## 1. Register the app

1. Open <https://entra.microsoft.com/> (or the Azure portal, <https://portal.azure.com/>, then
   **Microsoft Entra ID**). You need a directory to register apps in; if the portal asks you to create a free
   Azure account first, that is fine, no paid services are used.
2. Go to **Applications > App registrations** and click **New registration**.
3. **Name**: `Tandem`.
4. **Supported account types**: **Personal Microsoft accounts only**.
5. **Redirect URI**: platform **Web**, value
   ```
   https://tandem.example.com/auth/microsoft/callback
   ```
   using your own `PUBLIC_URL`. It must match exactly: https, same host, no trailing slash.
6. Click **Register**.

On the app's **Overview** page, copy the **Application (client) ID**. That is `MS_CLIENT_ID`.

For local development you can add `http://localhost:8080/auth/microsoft/callback` under
**Authentication > Web > Redirect URIs**.

## 2. Create a client secret

1. Go to **Certificates & secrets > Client secrets** and click **New client secret**.
2. Description `tandem`, expiry **24 months** (the longest offered).
3. Click **Add**, then immediately copy the secret's **Value** column. It is shown only once.

<div class="warn" markdown="1">
Copy the **Value**, not the **Secret ID**. A Secret ID in `MS_CLIENT_SECRET` makes every sign-in fail.
</div>

```ini
MS_CLIENT_ID=00000000-0000-0000-0000-000000000000
MS_CLIENT_SECRET=the-secret-value
```

Write the expiry date down. When the secret expires, Outlook sync stops and Tandem asks that person to
reconnect. Create a new secret, update `.env`, run `docker compose up -d`, then sign in again.

## 3. Add the API permissions

1. Go to **API permissions** and click **Add a permission > Microsoft Graph > Delegated permissions**.
2. Select `openid`, `email`, `profile`, `offline_access`, `User.Read` and `Calendars.ReadWrite`, then
   **Add permissions**.

`User.Read` is usually there already. Admin consent is not needed for personal accounts: each person approves the
permissions on their first sign-in. (Tandem requests exactly these scopes at sign-in, so the list here mainly
documents them.)

## 4. Apply

Run `docker compose up -d`. The **Continue with Microsoft** button appears on the sign-in page. On the first
sign-in Microsoft asks the person to accept the permissions above for "Tandem"; Tandem then creates a calendar
named **Household** in their Outlook calendar.

## Changing or revoking access

- A person can remove Tandem's access at <https://account.live.com/consent/Manage>. Tandem then shows
  *"Outlook needs a quick reconnect"*; signing in again reconnects it.
- The Household calendar stays in Outlook if Tandem is removed; delete it there if you no longer want it.

## Common errors

| Error | Fix |
|---|---|
| `AADSTS50011` (redirect URI mismatch) | The Web redirect URI does not exactly match `PUBLIC_URL/auth/microsoft/callback`. |
| `AADSTS7000215` (invalid client secret) | You copied the Secret ID instead of the Value, or the secret expired. |
| `unauthorized_client`: "The client does not exist or is not enabled for consumers" | The app's supported account types exclude personal accounts, or `MS_CLIENT_ID` is wrong. Register it with **Personal Microsoft accounts only** and copy the Application (client) ID. |
| "This home is private" after Microsoft sign-in | The account's sign-in address does not match the `microsoft:` entry in `ALLOWED_MEMBERS`. Tandem compares both the `email` and the sign-in name Microsoft reports, in lower case. |

More in [Troubleshooting](troubleshooting.md).
