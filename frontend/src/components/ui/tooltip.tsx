import { Info } from "lucide-react";
import { Tooltip as T } from "radix-ui";
import type { ReactNode } from "react";

export const TooltipProvider = T.Provider;

export function Tip({ content, children }: { content: ReactNode; children: ReactNode }) {
  return (
    <T.Root>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content sideOffset={6} collisionPadding={8}
          className="z-50 max-w-72 rounded-md bg-navy px-2.5 py-1.5 text-xs leading-snug text-white shadow-pop dark:border dark:border-line">
          {content}
          <T.Arrow className="fill-navy" />
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}

/** A small "i" that explains how a figure is defined and where it comes from. */
export function Definition({ term, children }: { term: string; children: ReactNode }) {
  return (
    <Tip content={children}>
      <button type="button" aria-label={`How ${term} is calculated`}
        className="inline-flex cursor-help rounded-full text-ink-3 hover:text-ink">
        <Info aria-hidden className="size-3.5" />
      </button>
    </Tip>
  );
}
