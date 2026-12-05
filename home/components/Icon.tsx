/** Small line icons drawn in the Muse demo's stroke (16px grid, 1.5 stroke). */
const paths = {
  replay: <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M12 1.8v2.9H9.1" />,
  workflow: (
    <>
      <circle cx="4" cy="4" r="2" />
      <circle cx="12" cy="12" r="2" />
      <path d="M6 4h3a3 3 0 0 1 3 3v3" />
    </>
  ),
  check: (
    <>
      <circle cx="8" cy="8" r="6.6" />
      <path d="M5.2 8.3l1.9 1.9 3.8-4" />
    </>
  ),
  chevron: <path d="M6 3.5 10.5 8 6 12.5" />
} as const;

export function Icon({ name, size = 12, className }: { name: keyof typeof paths; size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {paths[name]}
    </svg>
  );
}
