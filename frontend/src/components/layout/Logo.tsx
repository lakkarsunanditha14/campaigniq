/** CampaignIQ mark: three bars of a budget split, the funded one in the accent colour. */
export function LogoMark({ className = "size-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <rect width="24" height="24" rx="5" fill="var(--navy)" />
      <rect x="5.5" y="12" width="3" height="6.5" rx="1" fill="#94a3b8" />
      <rect x="10.5" y="9" width="3" height="9.5" rx="1" fill="#cbd5e1" />
      <rect x="15.5" y="5.5" width="3" height="13" rx="1" fill="#818cf8" />
    </svg>
  );
}

export function Wordmark({ collapsed }: { collapsed?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <LogoMark />
      {!collapsed && <span className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Campaign<span className="text-accent">IQ</span></span>}
    </span>
  );
}
