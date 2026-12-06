import type { Metadata } from 'next';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import { memberColors } from '@/components/brand';
import { TandemIcon } from '@/components/logo';
import { repoUrl as repo } from '@/lib/shared';

export const metadata: Metadata = {
  title: { absolute: 'Tandem · Run the house together' },
  description:
    'A self-hosted task app for a household of any size. Share and assign chores, let them repeat, and see every task in your own Google or Outlook calendar.',
};

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

const steps = ['Add a task', 'Assign', 'On the calendar', 'Done'];

const pillars = [
  ['Made for your household', 'Every task belongs to one person, to anyone (whoever claims it), to a few of you, or takes turns in the order you choose. Up to 12 people. The Household view shows who has what this week and how balanced it is.'],
  ['Lives in your calendar', 'Tandem keeps a Household calendar in each person’s own Google Calendar or Outlook.com calendar, both ways. Drag the event to another day and the task moves too.'],
  ['Fast to add', 'Type “trash out every tue 8pm sam” and the title, person, time and repeat are filled in. The built-in parser needs no AI and no network.'],
  ['Private by design', 'One container and one SQLite file on your own server. Only the people you add can sign in, tokens are encrypted, and Tandem only reads when you’re busy, never what your events are.'],
];

const shares: [keyof typeof memberColors | 'turns', string, string][] = [
  ['one', 'Alex', 'A task that is one person’s job.'],
  ['two', 'Sam', 'Or anyone else’s.'],
  ['either', 'Anyone', 'Whoever gets to it first taps “I’ll take it”.'],
  ['turns', 'Take turns', 'Goes round in the order you choose.'],
];

const features = [
  ['Repeats', 'Every Tuesday, the 1st of the month, or a set time after it was last done.'],
  ['Three views', 'Today, Household (who has what) and Week (everyone’s busy times).'],
  ['Notifications', 'Web Push when something is assigned to you or finished, a morning digest and quiet hours.'],
  ['Live', 'Changes show up on everyone’s screens right away.'],
  ['Installable', 'A PWA for phones, with a desktop layout and light and dark themes.'],
  ['Optional assistant', 'With an Anthropic key: break a job into steps, balance the week, plan into free time. It only proposes.'],
];

const GitHubIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
    <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.42-2.69 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
  </svg>
);

function ShareMark({ k }: { k: keyof typeof memberColors | 'turns' }) {
  if (k === 'turns')
    return (
      <span className="flex items-center gap-0.5">
        <span className="size-2.5 rounded-full" style={{ background: memberColors.one }} />
        <span className="size-2.5 rounded-[3px]" style={{ background: memberColors.two }} />
      </span>
    );
  if (k === 'either') return <span className="size-2.5 rounded-full border-2 border-dashed" style={{ borderColor: memberColors.either }} />;
  return (
    <span
      className={k === 'two' ? 'size-2.5 rounded-[3px]' : 'size-2.5 rounded-full'}
      style={{ background: memberColors[k], boxShadow: `0 0 10px ${memberColors[k]}` } as CSSProperties}
    />
  );
}

export default function HomePage() {
  return (
    <main className="relative flex-1 overflow-hidden">
      {/* Banner backdrop: green and amber glows over a dot grid */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute -left-40 -top-24 size-[560px] rounded-full bg-[radial-gradient(closest-side,rgba(47,107,82,0.22),transparent)] dark:bg-[radial-gradient(closest-side,rgba(124,196,160,0.16),transparent)]" />
        <div className="absolute -right-40 top-10 size-[560px] rounded-full bg-[radial-gradient(closest-side,rgba(180,83,10,0.14),transparent)] dark:bg-[radial-gradient(closest-side,rgba(242,166,90,0.1),transparent)]" />
        <div className="absolute inset-0 bg-[radial-gradient(rgba(42,37,32,0.11)_1px,transparent_1px)] bg-[size:22px_22px] [mask-image:linear-gradient(to_bottom,black,transparent_70%)] dark:bg-[radial-gradient(rgba(255,255,255,0.07)_1px,transparent_1px)]" />
      </div>

      <section className="mx-auto flex max-w-5xl flex-col items-center px-6 pb-10 pt-20 text-center">
        <div className="flex items-center gap-5">
          <TandemIcon size={84} animated className="drop-shadow-[0_10px_30px_rgba(47,107,82,0.45)]" />
          <h1 className="text-6xl font-extrabold tracking-[-0.045em] sm:text-7xl">Tandem</h1>
          <span className="hidden overflow-hidden rounded-lg border border-fd-primary/60 text-sm font-semibold tracking-[0.14em] sm:flex">
            <span className="bg-fd-primary px-2 py-1 text-fd-primary-foreground">SELF</span>
            <span className="bg-fd-primary/10 px-2 py-1 text-fd-primary">HOSTED</span>
          </span>
        </div>
        <p className="mt-6 text-2xl text-fd-muted-foreground sm:text-3xl">
          Run the house <span className="font-semibold text-fd-primary">together</span>
        </p>
        <ol className="mt-6 flex flex-wrap items-center justify-center gap-2 text-sm">
          {steps.map((s, i) => (
            <li key={s} className="flex items-center gap-2">
              {i > 0 && <span className="text-fd-muted-foreground">→</span>}
              <span
                className={
                  'rounded-full border px-3 py-1 ' +
                  (i === 0 ? 'border-fd-primary/60 bg-fd-primary/10 text-fd-primary' : 'border-fd-border bg-fd-card text-fd-muted-foreground')
                }
              >
                {s}
              </span>
            </li>
          ))}
        </ol>
        <p className="mt-8 max-w-2xl text-lg text-fd-muted-foreground">
          A small task app for your household. Share and assign chores, let them repeat, and see every task in
          your own Google or Outlook calendar. One Docker container on your own server.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <a
            href={repo}
            className="inline-flex items-center gap-2 rounded-xl bg-fd-primary px-5 py-3 font-semibold text-fd-primary-foreground shadow-lg shadow-fd-primary/25 transition hover:opacity-90"
          >
            <GitHubIcon /> Star on GitHub
          </a>
          <Link
            href="/docs/getting-started"
            className="inline-flex items-center rounded-xl border border-fd-border bg-fd-card px-5 py-3 font-semibold transition hover:bg-fd-accent"
          >
            Set it up
          </Link>
          <Link href="/docs" className="inline-flex items-center rounded-xl px-5 py-3 font-semibold text-fd-primary hover:underline">
            Read the docs →
          </Link>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-20">
        <div className="grid items-center gap-6 md:grid-cols-[1fr_300px]">
          <div className="overflow-hidden rounded-2xl border border-fd-border bg-fd-card shadow-2xl shadow-black/10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`${base}/screenshot-desktop.png`} alt="Tandem on a desktop: Today, with the week ahead" className="block w-full" />
          </div>
          <div className="mx-auto w-[260px] overflow-hidden rounded-[34px] border-[6px] border-fd-foreground/85 bg-fd-card shadow-2xl shadow-black/20">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`${base}/demo.gif`} alt="Tandem on a phone: completing a task, the Household and Week views, and quick add" className="block w-full" />
          </div>
        </div>
        <p className="mt-3 text-center text-sm text-fd-muted-foreground">The same app on a laptop and a phone, with demo data.</p>
      </section>

      <section className="mx-auto grid max-w-5xl gap-4 px-6 pb-20 sm:grid-cols-2">
        {pillars.map(([title, body]) => (
          <div key={title} className="rounded-2xl border border-fd-border bg-fd-card p-6">
            <h3 className="text-lg font-semibold">{title}</h3>
            <p className="mt-2 text-fd-muted-foreground">{body}</p>
          </div>
        ))}
      </section>

      <section className="mx-auto max-w-5xl px-6 pb-20">
        <h2 className="text-center text-3xl font-bold tracking-tight">Four ways to share a chore</h2>
        <p className="mt-2 text-center text-fd-muted-foreground">Each person has a colour, and every task says whose it is.</p>
        <div className="mt-8 grid gap-3 sm:grid-cols-4">
          {shares.map(([k, name, job]) => (
            <div key={k} className="rounded-xl border border-fd-border bg-fd-card p-4">
              <div className="flex items-center gap-2 font-semibold">
                <ShareMark k={k} />
                {name}
              </div>
              <p className="mt-1.5 text-sm text-fd-muted-foreground">{job}</p>
            </div>
          ))}
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {features.map(([name, body]) => (
            <div key={name} className="rounded-xl border border-fd-border bg-fd-card p-4">
              <div className="font-semibold">{name}</div>
              <p className="mt-1.5 text-sm text-fd-muted-foreground">{body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-3xl px-6 pb-20">
        <h2 className="text-center text-3xl font-bold tracking-tight">Run it in three commands</h2>
        <p className="mt-2 text-center text-fd-muted-foreground">Docker on a Linux machine or NAS. Fill in .env with your address and sign-in keys first.</p>
        <pre className="mt-6 overflow-x-auto rounded-xl border border-fd-border bg-fd-card p-5 text-left font-mono text-sm leading-relaxed">
          <code>{`git clone ${repo}.git /srv/tandem && cd /srv/tandem
mkdir -p data secrets && sudo chown 1000:1000 data secrets && cp .env.example .env
docker compose up -d --build`}</code>
        </pre>
        <p className="mt-3 text-center text-sm text-fd-muted-foreground">
          Then put it behind HTTPS and sign in. Guides for{' '}
          <Link className="text-fd-primary hover:underline" href="/docs/sign-in/google">Google</Link>,{' '}
          <Link className="text-fd-primary hover:underline" href="/docs/sign-in/microsoft">Microsoft</Link> and{' '}
          <Link className="text-fd-primary hover:underline" href="/docs/getting-started/portainer">Portainer</Link>.
        </p>
      </section>

      <section className="mx-auto max-w-5xl px-6 pb-16">
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-fd-primary/30 bg-fd-primary/5 p-10 text-center">
          <TandemIcon size={48} animated />
          <h2 className="text-2xl font-bold tracking-tight">Yours to run</h2>
          <p className="max-w-xl text-fd-muted-foreground">
            Node and SQLite in one container, a vanilla JavaScript PWA, and no account with anyone but Google or Microsoft.
            Issues and pull requests welcome.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <a href={repo} className="inline-flex items-center gap-2 rounded-xl bg-fd-primary px-5 py-2.5 font-semibold text-fd-primary-foreground hover:opacity-90">
              <GitHubIcon /> rushabh31/tandem.ai
            </a>
            <Link href="/docs/reference/development" className="inline-flex items-center rounded-xl border border-fd-border bg-fd-card px-5 py-2.5 font-semibold hover:bg-fd-accent">
              Contribute
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-fd-border px-6 py-8 text-center text-sm text-fd-muted-foreground">
        <p>Tandem runs on your own server. Your tasks and calendar tokens never leave it, except to Google, Microsoft and, if you turn it on, Anthropic.</p>
        <p className="mt-2">
          <a className="hover:text-fd-foreground" href={repo}>GitHub</a> ·{' '}
          <Link className="hover:text-fd-foreground" href="/docs">Docs</Link>
        </p>
      </footer>
    </main>
  );
}
