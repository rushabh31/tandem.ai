// The Tandem mark: a green tile with a white house, and two of the household's members inside it
// (the blue circle and the amber square, as in the app). With `animated`, the two slide in,
// then every few seconds lean together and a "done" badge pops (CSS in app/global.css).
export function TandemIcon({
  size = 28,
  animated = false,
  className,
}: {
  size?: number;
  animated?: boolean;
  className?: string;
}) {
  // No gradients, clip paths or ids: the docs layout renders the nav title twice, and a duplicate id
  // pointing into a hidden copy would blank the visible one.
  const house = 'M14 30.5 32 15.5l18 15V47a3 3 0 0 1-3 3H17a3 3 0 0 1-3-3z';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={['tandem-mark', animated ? 'is-animated' : '', className].filter(Boolean).join(' ')}
      aria-hidden="true"
    >
      <rect x="1" y="1" width="62" height="62" rx="16" fill="#2F6B52" />
      <path d="M1 17A16 16 0 0 1 17 1h30a16 16 0 0 1 16 16v9C46 21 18 21 1 26z" fill="#fff" fillOpacity=".08" />
      <rect x="1.5" y="1.5" width="61" height="61" rx="15.5" fill="none" stroke="#fff" strokeOpacity=".14" />
      <path d={house} fill="#fff" className="tm-house" />
      <circle cx="25.5" cy="38.5" r="5.4" fill="#2B59C3" className="tm-a" />
      <rect x="33.2" y="33.4" width="10.4" height="10.4" rx="3" fill="#C2600F" className="tm-b" />
      {animated && (
        <g className="tm-badge">
          <circle cx="49" cy="49" r="9" fill="#7CC4A0" stroke="#2F6B52" strokeWidth="2.4" />
          <path
            d="M44.6 49.2l3 3 5.8-6"
            fill="none"
            stroke="#fff"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="tm-check"
          />
        </g>
      )}
    </svg>
  );
}
