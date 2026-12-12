/** Rootwire mark: a sprout whose root becomes a copper wire ending in a pin. */
export function Logo({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" role="img" aria-label="Rootwire">
      <rect width="40" height="40" rx="10" fill="#2B1D14" />
      <path d="M20 21c0-6 4-10 10-10 0 6-4 10-10 10Z" fill="#1FBF5B" />
      <path d="M20 21c0-5-3-8-8-8 0 5 3 8 8 8Z" fill="#B8F35A" />
      <path
        d="M20 21v5c0 3-2 4-5 4h-3"
        fill="none"
        stroke="#D9822B"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <circle cx="10" cy="30" r="2.5" fill="#FFC21A" stroke="#14110F" strokeWidth="1" />
    </svg>
  )
}
