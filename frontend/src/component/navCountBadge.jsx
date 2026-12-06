export default function NavCountBadge({ count }) {
  const value = Number(count || 0);
  // A zero badge is noise. Hide it everywhere so a tab only lights up when
  // there is something new or actionable.
  if (!Number.isFinite(value) || value <= 0) return null;

  return (
    <span
      className="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-[#D4AF37]/20 px-1.5 py-0.5 text-[10px] font-black leading-none text-[#D4AF37]"
      aria-label={`${value} items`}
    >
      {value}
    </span>
  );
}
