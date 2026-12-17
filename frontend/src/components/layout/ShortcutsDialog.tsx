import { Dialog } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { SHORTCUTS } from "@/lib/shortcuts";

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Keyboard shortcuts"
      description="Single-key shortcuts are ignored while you type in a field.">
      <div className="space-y-4">
        {SHORTCUTS.map((g) => (
          <section key={g.group}>
            <h3 className="mb-1 text-[11px] font-medium text-ink-3">{g.group}</h3>
            <dl className="divide-y divide-line">
              {g.items.map((s) => (
                <div key={s.label + s.keys.join()} className="flex h-8 items-center justify-between gap-4 text-[13px]">
                  <dt className="text-ink">{s.label}</dt>
                  <dd className="flex shrink-0 items-center gap-1 text-[11px] text-ink-3">
                    {s.keys.map((k, i) => (
                      <span key={k} className="flex items-center gap-1">
                        {i > 0 && <span aria-hidden>{s.keys[0] === "G" ? "then" : "+"}</span>}
                        <Kbd>{k}</Kbd>
                      </span>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
