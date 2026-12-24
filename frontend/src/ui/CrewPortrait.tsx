import type { ReactNode } from 'react';
import type { CrewMember } from './crewRegistry';
export type { CrewMember };

interface Look {
  crest: string;
  shade?: string;
  screen?: ReactNode;
}

const lite = 'var(--member-lite)';

const PROMPT = <path fill="none" stroke={lite} strokeWidth="2.5" d="M15 21.5l4.5 4.5-4.5 4.5M23.5 30.5H32" />;

const LOOKS: Record<CrewMember, Look> = {
  Fern: { crest: 'M23 13V11C13 11 8 7 7.5 1.5 17 1.5 23 4.5 24 9.5 25 4 30.5 1 40 1 39.5 8 34 12 25 12v1z' },
  Orbit: {
    crest:
      'M24 1c10 0 17.5 2.3 17.5 5.5S34 12 24 12 6.5 9.7 6.5 6.5 14 1 24 1zm0 3.2c-7 0-12.5 1-12.5 2.3S17 8.8 24 8.8s12.5-1 12.5-2.3S31 4.2 24 4.2z',
  },
  Nori: { crest: 'M6 16V2l13 12zM42 16V2L29 14z', shade: 'M9.5 14V8.5L16 14zM38.5 14V8.5L32 14z' },
  Bolt: { crest: 'M27 0 17 9h5l-3 5h8l5-8h-6z' },
  Peach: { crest: 'M24 14c-9 0-13-3-13-7.5S16 0 24 4c8-4 13-2 13 2.5S33 14 24 14z', shade: 'M23 4h2v10h-2z' },
  Cove: { crest: 'M10 11a14 10 0 0 1 28 0z', shade: 'M5 10.5h38V14H5z' },
  Dusk: { crest: 'M16 14C8 14 3 9 2 2l10 5 7 7zM32 14c8 0 13-5 14-12L36 7l-7 7z' },
  Sunny: { crest: 'M15 14a9 7 0 0 1 18 0zM22.5 0h3v5h-3zM9 3l5 4-2 2.5-5-4zM39 3l-5 4 2 2.5 5-4z' },
  Rune: { crest: 'M10 14 24 0h9l-5 5 9 9z', shade: 'M10 14l2-2h23l2 2z' },
  Moss: { crest: 'M8 14V8a6 6 0 0 1 12 0v6zM28 14V8a6 6 0 0 1 12 0v6z' },
  Finn: { crest: 'M12 14C17 5 24 1 34 0l-3 14z', shade: 'M22 14c1-4 4-8 8-10l-2 10z' },
  Byte: { crest: 'M24 0a4.25 4.25 0 1 0 .01 0z', shade: 'M22.5 8h3v6h-3z' },
  Quill: {
    crest: 'M7 15V3l10 6h14l10-6v12z',
    screen: (
      <g fill={lite}>
        <path fillRule="evenodd" d="M17 20a6 6 0 1 0 .01 0zm0 3.5a2.5 2.5 0 1 1-.01 0zM31 20a6 6 0 1 0 .01 0zm0 3.5a2.5 2.5 0 1 1-.01 0z" />
      </g>
    ),
  },
  Pip: {
    crest: 'M9 10a15 9 0 0 1 30 0z',
    shade: 'M5 9.5h38V13H5z',
    screen: <path fill="none" stroke={lite} strokeWidth="2.25" d="M15 20h18v12H15zM15 20.5l9 7 9-7" />,
  },
  Ember: {
    crest: 'M5 16V1l14 13zM43 16V1L29 14zM15 14a9 8 0 0 1 18 0z',
    screen: <path fill={lite} d="M14 20h5v12h-5zM21.5 20h5v7h-5zM29 20h5v10h-5z" />,
  },
  Scout: {
    crest: 'M8 14a7.5 8 0 0 1 15 0zM25 14a7.5 8 0 0 1 15 0z',
    screen: <path fill="none" stroke={lite} strokeWidth="2.5" d="M22 19.5a5 5 0 1 0 .01 0zM26 28.5l5 4" />,
  },
  Nova: {
    crest: 'M24 0l2.7 5.3L32 8l-5.3 2.7L24 14l-2.7-3.3L16 8l5.3-2.7z',
    screen: <path fill={lite} d="M24 18l2.4 5.6L32 26l-5.6 2.4L24 34l-2.4-5.6L16 26l5.6-2.4z" />,
  },
  Mochi: {
    crest: 'M11 14C8 5 10 0 14 0s6 5 6 14zM37 14c3-9 1-14-3-14s-6 5-6 14z',
    shade: 'M13.5 14c-1-6 0-10 1-10s2.5 4 2.5 10zM34.5 14c1-6 0-10-1-10S31 8 31 14z',
    screen: <path fill={lite} d="M14 27h5v5h-5zM21.5 23h5v9h-5zM29 19h5v13h-5z" />,
  },
};

export function CrewPortrait({ member }: { member: CrewMember }) {
  const { crest, shade, screen = PROMPT } = LOOKS[member];
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" data-member={member} className="crew-face">
      <path fill="var(--member)" fillRule="evenodd" d={crest} />
      {shade && <path fill="var(--member-mid)" d={shade} />}
      <path fill="var(--member-mid)" d="M17 37h14v4H17z" />
      <path fill="var(--member)" d="M7 14h34l2.5 2.5v18L41 37H7l-2.5-2.5v-18zM14.5 40h19l5 4.5V48h-29v-3.5z" />
      <path fill="var(--member-deep)" d="M10.5 17.5h27L39 19v14l-1.5 1.5h-27L9 33V19z" />
      {screen}
    </svg>
  );
}
