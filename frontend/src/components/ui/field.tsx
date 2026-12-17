import { forwardRef, type InputHTMLAttributes, type LabelHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/format";

const control = "w-full rounded-md border border-line-strong bg-surface text-[13px] text-ink placeholder:text-ink-3 " +
  "disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-negative";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => (
  <input ref={ref} className={cn(control, "h-8 px-2.5", className)} {...props} />
));
Input.displayName = "Input";

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...props }, ref) => (
  <textarea ref={ref} className={cn(control, "min-h-20 px-2.5 py-2 leading-snug", className)} {...props} />
));
Textarea.displayName = "Textarea";

export function Label({ className, ...props }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("text-xs font-medium text-ink-2", className)} {...props} />;
}

/** Label, control and an optional hint or error, stacked. */
export function Field({ label, htmlFor, hint, error, children, className }:
  { label: ReactNode; htmlFor: string; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error ? <p id={`${htmlFor}-error`} role="alert" className="text-xs text-negative">{error}</p>
        : hint ? <p id={`${htmlFor}-hint`} className="text-xs text-ink-3">{hint}</p> : null}
    </div>
  );
}

export function Checkbox({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input type="checkbox" className={cn("size-3.5 cursor-pointer rounded-sm accent-[var(--accent)]", className)} {...props} />;
}
