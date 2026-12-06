---
layout: page
title: AI assistant
permalink: /ai.html
---

The assistant is **optional**. Without it Tandem is complete: quick add uses a built-in natural-language parser
(`web/parse.js`) and the line at the top of Today is written from a template. With an Anthropic API key,
Tandem can also make suggestions with Claude models.

* TOC
{:toc}

## What it does

| Feature | Where | Model |
|---|---|---|
| **Smarter quick add.** Understands looser phrasing when you tap Add, and may ask a short clarifying question. Falls back to the built-in parser if the call fails. | Quick add | `AI_MODEL_FAST` |
| **Break into steps.** Suggests a checklist for a bigger job, skipping steps that already exist. | Task details | `AI_MODEL_FAST` |
| **Balance the week.** If the split of open tasks is clearly uneven, suggests up to 3 tasks to move to the other person. | Household | `AI_MODEL_SMART` |
| **Plan.** Places unscheduled tasks into times when the right person is free. | Week | `AI_MODEL_SMART` |
| **Ask.** Answers a question about your tasks in a few sentences ("what's left for the weekend?"). Read only. | Ask | `AI_MODEL_SMART` |
| **Daily digest.** A short headline and one or two sentences for each person's day. | Today and the morning push | `AI_MODEL_SMART` |

**It only proposes.** Every suggestion is stored as a proposal and shown as a card. Nothing changes until someone
taps the card's button (for example **Move it** or **Add these**), and applying goes through exactly the same code
as a manual edit. The model only sees task text as quoted data, and the server accepts only task and member ids it
supplied itself.

## Turn it on

1. Create an API key in the Anthropic Console (<https://platform.claude.com/>). A separate workspace with its own
   monthly spend limit is a good idea, as a second safety net.
2. Add it to `.env`:

   ```ini
   ANTHROPIC_API_KEY=sk-ant-...
   ```

   Or put the key alone in a file `secrets/anthropic_api_key` (readable by uid 1000) and leave the variable empty.
3. `docker compose up -d`.

In the app, **Settings > Assistant > AI suggestions** shows whether it is on. Either person can switch it off for
the whole household there; the switch is household-wide.

## Models

| Variable | Default | Used for |
|---|---|---|
| `AI_MODEL_FAST` | `claude-haiku-5-5` | Quick add and break into steps (short, frequent calls). |
| `AI_MODEL_SMART` | `claude-sonnet-5-5` | Balance, plan, ask and the digest. |

Any model id your key can use works. The system prompt is cached between calls to keep cost down.

## Monthly budget

Tandem records the token usage of every call and estimates its cost from a price table. When the estimate for the
current calendar month (household time zone) reaches `AI_MONTHLY_BUDGET_USD` (default `10`), the assistant turns
itself off until the 1st of the next month. Quick add and the digest keep working with the built-in parser and
template meanwhile.

The built-in prices (USD per million tokens) are estimates:

| Model | Input | Output |
|---|---|---|
| `claude-haiku-5-5` | 0.10 | 0.50 |
| `claude-sonnet-5-5` | 2 | 10 |
| `claude-opus-5-5` | 4 | 20 |

A model not in the table is priced like the most expensive one, so the cap errs on the safe side. Prices change:
check Anthropic's pricing page and override with `AI_PRICES_JSON`, which is merged over the table:

```ini
AI_PRICES_JSON={"claude-haiku-5-5":{"in":0.1,"out":0.5},"my-model":{"in":1,"out":5}}
```

For a household, typical use is a small fraction of the default budget, but the cap is an estimate, not a bill.
Set a spend limit on the Anthropic side as well.

## What is sent to Anthropic

Only what each feature needs:

- The household time zone and the two members' ids and display names.
- For quick add, the line you typed.
- For the other features, the relevant open tasks: title, notes (first 300 characters), who it belongs to, due
  date and time, and whether it repeats. Balance also sends how many tasks each person completed in the last 28 days; planning also sends the free time slots (times only, never event titles).
- For Ask, your question.

Calendar event titles, email addresses and tokens are never sent.

## When it is off

`/api/ai/*` endpoints answer `503 ai_off` (except quick add parsing and the digest, which fall back), and the app
hides the assistant's buttons. The Ask tab shows "The assistant is off. Everything else works as usual."
