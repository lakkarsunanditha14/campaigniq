import { Check, ChevronDown } from "lucide-react";
import { Select as S } from "radix-ui";
import { cn } from "@/lib/format";

export type Option = { value: string; label: string; hint?: string };

/** Single-choice dropdown (Radix Select): keyboard and screen-reader support, styled to the app's controls. */
export function Select({ value, onChange, options, label, id, className, placeholder }:
  { value: string; onChange: (v: string) => void; options: Option[]; label: string; id?: string; className?: string; placeholder?: string }) {
  return (
    <S.Root value={value} onValueChange={onChange}>
      <S.Trigger id={id} aria-label={label}
        className={cn("inline-flex h-8 min-w-0 cursor-pointer items-center justify-between gap-2 rounded-md border border-line-strong " +
          "bg-surface px-2.5 text-[13px] text-ink hover:bg-surface-2 data-[placeholder]:text-ink-3", className)}>
        <span className="truncate"><S.Value placeholder={placeholder} /></span>
        <S.Icon><ChevronDown aria-hidden className="size-3.5 text-ink-3" /></S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content position="popper" sideOffset={4}
          className="z-50 max-h-[min(22rem,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-md border border-line bg-surface shadow-pop">
          <S.Viewport className="p-1">
            {options.map((o) => (
              <S.Item key={o.value} value={o.value}
                className="relative flex cursor-pointer select-none items-center gap-2 rounded-sm py-1.5 pl-7 pr-2 text-[13px] text-ink outline-none data-[highlighted]:bg-surface-2">
                <S.ItemIndicator className="absolute left-2"><Check aria-hidden className="size-3.5 text-accent" /></S.ItemIndicator>
                <S.ItemText>{o.label}</S.ItemText>
                {o.hint && <span className="ml-auto pl-3 text-xs text-ink-3 tabular">{o.hint}</span>}
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}
