/** The ◈ mark (brand commitment), drawn rather than typed. */
export function Mark({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className={className}>
      <path
        d="M16 2.5 29.5 16 16 29.5 2.5 16Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <path d="M16 10.5 21.5 16 16 21.5 10.5 16Z" fill="currentColor" />
    </svg>
  );
}
