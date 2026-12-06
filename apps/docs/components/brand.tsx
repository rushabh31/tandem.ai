import type { CSSProperties } from 'react';
import { TandemIcon } from './logo';

// Member colours from the app (web/app.css): look 1 blue, look 2 amber, "anyone" (key either) neutral.
export const memberColors = {
  one: '#2B59C3',
  two: '#B4530A',
  either: '#786D62',
} as const;

export type MemberKey = keyof typeof memberColors;

export function Brand({ name }: { name: string }) {
  return (
    <span className="flex items-center gap-2.5">
      <TandemIcon size={26} animated />
      <b className="text-[16px] font-bold tracking-[-0.02em]">{name}</b>
      <span className="whitespace-nowrap rounded-md border border-fd-primary/40 bg-fd-primary/10 px-1.5 py-px text-[10px] font-semibold tracking-[0.12em] text-fd-primary">
        SELF-HOSTED
      </span>
    </span>
  );
}

/** Inline member chip for MDX: <Member who="one">Alex</Member> */
export function Member({ who, children }: { who: MemberKey; children?: React.ReactNode }) {
  return (
    <span className="whitespace-nowrap">
      <span className={who === 'two' ? 'member-dot is-square' : 'member-dot'} style={{ '--c': memberColors[who] } as CSSProperties} />
      {children ?? who}
    </span>
  );
}
