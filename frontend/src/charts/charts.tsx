// Charts. Thin marks with 4px rounded data-ends, 2px surface gaps between stacked fills, hairline grid, recessive
// axes, tooltips that lead with the value. Text uses text tokens, never a series colour. Every chart sits next to a
// table view of the same numbers (see ChartTable), so no value depends on reading a colour.
import { useState, type ReactNode } from "react";
import {
  Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis,
} from "recharts";
import { money, num } from "@/lib/format";

type TipRow = { color: string; name: string; value: string };

function TipBox({ title, rows, note }: { title: string; rows: TipRow[]; note?: string }) {
  return (
    <div className="rounded-md border border-line bg-surface px-2.5 py-2 text-xs shadow-pop">
      <div className="mb-1 font-medium text-ink">{title}</div>
      {rows.map((r) => (
        <div key={r.name} className="flex items-center gap-2">
          <span aria-hidden className="inline-block size-2 rounded-[2px]" style={{ background: r.color }} />
          <span className="font-semibold text-ink tabular">{r.value}</span>
          <span className="text-ink-2">{r.name}</span>
        </div>
      ))}
      {note && <div className="mt-1 max-w-64 text-ink-3">{note}</div>}
    </div>
  );
}

const tick = { fill: "var(--ink-3)", fontSize: 11 };
const yTick = { fill: "var(--ink-2)", fontSize: 12 };

/** Round 0..max up to a 1-2-2.5-5 step so money axes read $0, $50, $100... rather than $55, $110. */
function moneyTicks(max: number, count = 4) {
  if (!(max > 0)) return [0, 1];
  const raw = max / count, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((v) => v >= raw) ?? raw;
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

/* ---------------------------------------------------- allocated vs held back, per row */
export function AllocationBars({ rows, label }: { rows: { name: string; allocated: number; unallocated: number }[]; label: string }) {
  const height = rows.length * 34 + 36;
  const ticks = moneyTicks(Math.max(0, ...rows.map((r) => r.allocated + r.unallocated)));
  // The share label sits at the end of the bar: on the unallocated segment, or on the recommended one when nothing
  // is held back (a zero-width segment gets no label from Recharts).
  const endLabel = (seg: "allocated" | "unallocated") => (p: unknown) => {
    const { x, y, width, height: h, index } = p as { x: number; y: number; width: number; height: number; index: number };
    const r = rows[index];
    const total = r.allocated + r.unallocated;
    if ((seg === "unallocated") !== (r.unallocated > 0)) return null;
    return <text x={x + width + 6} y={y + h / 2} dominantBaseline="central" fill="var(--ink-2)" fontSize={11} className="tabular">
      {total ? `${Math.round((100 * r.allocated) / total)}%` : "–"}</text>;
  };
  return (
    <div style={{ height }} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 48, bottom: 0, left: 0 }} barSize={16}>
          <CartesianGrid horizontal={false} />
          <XAxis type="number" tick={tick} tickFormatter={(v: number) => money(v)} axisLine={false} tickLine={false} ticks={ticks} domain={[0, ticks[ticks.length - 1]]} />
          <YAxis type="category" dataKey="name" tick={yTick} width={128} axisLine={{ stroke: "var(--axis)" }} tickLine={false} />
          <Tooltip cursor={{ fill: "var(--surface-2)" }} content={({ active, payload, label: l }) => {
            const r = payload?.[0]?.payload as (typeof rows)[number] | undefined;
            return active && r ? <TipBox title={String(l)} rows={[
              { color: "var(--series-1)", name: "recommended", value: money(r.allocated) },
              { color: "var(--track)", name: "unallocated", value: money(r.unallocated) },
            ]} /> : null;
          }} />
          <Bar dataKey="allocated" stackId="b" fill="var(--series-1)" stroke="var(--surface)" strokeWidth={2} isAnimationActive={false}>
            <LabelList position="right" content={endLabel("allocated")} />
          </Bar>
          <Bar dataKey="unallocated" stackId="b" fill="var(--track)" stroke="var(--surface)" strokeWidth={2} radius={[0, 4, 4, 0]} isAnimationActive={false}>
            <LabelList position="right" content={endLabel("unallocated")} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ------------------------------------------- original vs scenario, per ad and market */
export function CompareBars({ rows, aName, bName }:
  { rows: { pair: string; a: number; b: number }[]; aName: string; bName: string }) {
  const height = rows.length * 46 + 32;
  const ticks = moneyTicks(Math.max(0, ...rows.flatMap((r) => [r.a, r.b])));
  const label = (key: "a" | "b") => (p: unknown) => {
    const { x, y, width, height: h, index } = p as { x: number; y: number; width: number; height: number; index: number };
    return <text x={x + width + 5} y={y + h / 2} dominantBaseline="central" fill="var(--ink-2)" fontSize={11} className="tabular">{money(rows[index][key])}</text>;
  };
  return (
    <div style={{ height }} role="img" aria-label={`Allocation per ad and market: ${aName} versus ${bName}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 56, bottom: 0, left: 0 }} barSize={12} barGap={2}>
          <CartesianGrid horizontal={false} />
          <XAxis type="number" tick={tick} tickFormatter={(v: number) => money(v)} axisLine={false} tickLine={false} ticks={ticks} domain={[0, ticks[ticks.length - 1]]} />
          <YAxis type="category" dataKey="pair" tick={yTick} width={136} axisLine={{ stroke: "var(--axis)" }} tickLine={false} />
          <Tooltip cursor={{ fill: "var(--surface-2)" }} content={({ active, payload, label: l }) => {
            const r = payload?.[0]?.payload as (typeof rows)[number] | undefined;
            return active && r ? <TipBox title={String(l)} rows={[
              { color: "var(--series-2)", name: aName, value: money(r.a) },
              { color: "var(--series-1)", name: bName, value: money(r.b) },
            ]} note={r.a === r.b ? "No change" : `Change ${r.b > r.a ? "+" : "−"}${money(Math.abs(r.b - r.a))}`} /> : null;
          }} />
          <Bar dataKey="a" fill="var(--series-2)" radius={[0, 4, 4, 0]} isAnimationActive={false}><LabelList content={label("a")} /></Bar>
          <Bar dataKey="b" fill="var(--series-1)" radius={[0, 4, 4, 0]} isAnimationActive={false}><LabelList content={label("b")} /></Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ------------------------------------------------- segmented distribution (one bar) */
export function DistributionBar({ parts, label, format = String }:
  { parts: { key: string; label: string; value: number; color: string }[]; label: string; format?: (v: number) => string }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (!total) return <p className="text-[13px] text-ink-3">No items.</p>;
  return (
    <div>
      <div role="img" aria-label={`${label}: ${parts.map((p) => `${p.label} ${p.value}`).join(", ")}`}
        className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-[3px]">
        {parts.filter((p) => p.value).map((p) => (
          <div key={p.key} title={`${p.label}: ${format(p.value)}`} style={{ width: `${(100 * p.value) / total}%`, background: p.color }} />
        ))}
      </div>
      <ul className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-1.5 text-ink-2">
            <span aria-hidden className="inline-block size-2 shrink-0 rounded-[2px]" style={{ background: p.color }} />
            {p.label}<span className="ml-auto font-medium text-ink tabular">{format(p.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* -------------------------------------------------- interval plot (estimate + 95% CI) */
export type IntervalRow = { id: string; label: ReactNode; value: number; lo: number; hi: number; note?: string; muted?: boolean };

/**
 * Horizontal interval plot. `scale` "log" suits ratios (reference 1); "linear" suits counts and percentages.
 * A dashed reference line marks no difference or a limit.
 */
export function IntervalPlot({ rows, scale = "log", reference, referenceLabel, format = (v) => String(v), ariaLabel, leftNote, rightNote, onSelect }:
  { rows: IntervalRow[]; scale?: "log" | "linear"; reference?: number; referenceLabel?: string; format?: (v: number) => string;
    ariaLabel: string; leftNote?: string; rightNote?: string; onSelect?: (id: string) => void }) {
  const [hover, setHover] = useState<string | null>(null);
  const W = 640, rowH = 30, left = 150, right = 20, top = 26, bottom = leftNote || rightNote ? 40 : 26;
  const H = top + rows.length * rowH + bottom;
  const vals = rows.flatMap((r) => [r.lo, r.hi]).concat(reference ?? []);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  let step = 1;
  if (scale === "log") { lo = Math.min(lo / 1.1, 0.5); hi = Math.max(hi * 1.1, 2); } else {
    // round the axis to a 1-2-5 step so the ticks read as plain numbers
    const raw = (hi - lo || 1) / 4, mag = 10 ** Math.floor(Math.log10(raw));
    step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((v) => v >= raw) ?? raw;
    lo = Math.max(0, Math.floor(lo / step) * step); hi = Math.ceil(hi / step) * step;
  }
  const t = (v: number) => (scale === "log" ? Math.log(v) : v);
  const x = (v: number) => left + ((t(v) - t(lo)) / (t(hi) - t(lo))) * (W - left - right);
  const ticks = scale === "log" ? [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4].filter((v) => v >= lo && v <= hi)
    : Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => Math.round((lo + step * i) * 1e6) / 1e6);
  const active = rows.find((r) => r.id === hover);
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[760px]" role="img" aria-label={ariaLabel}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={x(v)} x2={x(v)} y1={top - 6} y2={H - bottom} stroke="var(--grid)" />
            <text x={x(v)} y={H - bottom + 14} textAnchor="middle" fontSize={11} fill="var(--ink-3)" className="tabular">{format(v)}</text>
          </g>
        ))}
        {reference != null && <>
          <line x1={x(reference)} x2={x(reference)} y1={top - 6} y2={H - bottom} stroke="var(--ink-2)" strokeWidth={1.25} strokeDasharray="4 3" />
          {referenceLabel && <text x={x(reference) + 5} y={top - 10} fontSize={11} fill="var(--ink-2)">{referenceLabel}</text>}
        </>}
        {rows.map((r, i) => {
          const cy = top + i * rowH + rowH / 2;
          const color = r.muted ? "var(--series-2)" : "var(--series-1)";
          return (
            <g key={r.id} tabIndex={onSelect ? 0 : -1} role={onSelect ? "button" : undefined}
              aria-label={`${r.id}: ${format(r.value)}, 95% interval ${format(r.lo)} to ${format(r.hi)}. ${r.note ?? ""}`}
              onMouseEnter={() => setHover(r.id)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(r.id)} onBlur={() => setHover(null)}
              onClick={() => onSelect?.(r.id)} onKeyDown={(e) => { if (e.key === "Enter") onSelect?.(r.id); }}
              className={onSelect ? "cursor-pointer outline-none" : "outline-none"}>
              <rect x={0} y={cy - rowH / 2} width={W} height={rowH} fill={hover === r.id ? "var(--surface-2)" : "transparent"} />
              <text x={4} y={cy} dominantBaseline="central" fontSize={12} fill="var(--ink)">{r.label}</text>
              <line x1={x(r.lo)} x2={x(r.hi)} y1={cy} y2={cy} stroke={color} strokeWidth={2} strokeLinecap="round" />
              <circle cx={x(r.value)} cy={cy} r={4.5} fill={color} stroke="var(--surface)" strokeWidth={2} />
            </g>
          );
        })}
        {leftNote && <text x={left} y={H - 4} fontSize={11} fill="var(--ink-3)">{leftNote}</text>}
        {rightNote && <text x={W - right} y={H - 4} fontSize={11} fill="var(--ink-3)" textAnchor="end">{rightNote}</text>}
      </svg>
      {active && (
        <div className="pointer-events-none absolute right-1 top-1">
          <TipBox title={active.id} rows={[{ color: active.muted ? "var(--series-2)" : "var(--series-1)", name: `95% interval ${format(active.lo)} – ${format(active.hi)}`, value: format(active.value) }]} note={active.note} />
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------- cost per outcome vs guardrail (scatter) */
export function PairScatter({ points, limit, guardrail }:
  { points: { id: string; cost: number; secondary: number; spend: number; fundable: boolean }[]; limit: number | null; guardrail: string }) {
  const funded = points.filter((p) => p.fundable), other = points.filter((p) => !p.fundable);
  return (
    <div style={{ height: 260 }} role="img" aria-label={`Cost per outcome against ${guardrail} for each ad and market`}>
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 12, right: 20, bottom: 18, left: 0 }}>
          <CartesianGrid />
          <XAxis type="number" dataKey="cost" name="Cost per outcome" tick={tick} tickFormatter={(v: number) => money(v)} axisLine={{ stroke: "var(--axis)" }} tickLine={false}
            label={{ value: "Cost per outcome", position: "insideBottom", offset: -10, fill: "var(--ink-3)", fontSize: 11 }} />
          <YAxis type="number" dataKey="secondary" name={guardrail} tick={tick} tickFormatter={(v: number) => `${v}%`} axisLine={false} tickLine={false} width={44} />
          <ZAxis type="number" dataKey="spend" range={[50, 260]} />
          <Tooltip cursor={false} content={({ active, payload }) => {
            const p = payload?.[0]?.payload as (typeof points)[number] | undefined;
            return active && p ? <TipBox title={p.id} rows={[
              { color: p.fundable ? "var(--series-1)" : "var(--series-2)", name: "cost per outcome", value: money(p.cost, true) },
              { color: "transparent", name: guardrail, value: `${num(p.secondary, 2)}%` },
              { color: "transparent", name: "observed spend", value: money(p.spend) },
            ]} note={p.fundable ? "Fundable" : "Not fundable: fails the guardrail or lacks settled results"} /> : null;
          }} />
          {limit != null && <ReferenceLine y={limit} stroke="var(--ink-2)" strokeDasharray="4 3"
            label={{ value: `limit ${limit}%`, position: "insideTopRight", fill: "var(--ink-2)", fontSize: 11 }} />}
          <Scatter name="Fundable" data={funded} fill="var(--series-1)" stroke="var(--surface)" strokeWidth={2} isAnimationActive={false} />
          <Scatter name="Not fundable" data={other} fill="var(--series-2)" stroke="var(--surface)" strokeWidth={2} shape="diamond" isAnimationActive={false} />
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ------------------------------------------------------- video retention by segment */
export function RetentionLine({ points }: { points: { t: string; playbacks: number }[] }) {
  return (
    <div style={{ height: 220 }} role="img" aria-label="Playbacks still watching at each video segment boundary">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 8, right: 20, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="t" tick={tick} axisLine={{ stroke: "var(--axis)" }} tickLine={false} />
          <YAxis tick={tick} tickFormatter={(v: number) => num(v)} axisLine={false} tickLine={false} width={52} />
          <Tooltip cursor={{ stroke: "var(--axis)" }} content={({ active, payload, label }) =>
            active && payload?.length ? <TipBox title={`At ${label}`} rows={[
              { color: "var(--series-1)", name: "playbacks still watching", value: num(Number(payload[0]?.value)) }]} /> : null} />
          <Line type="linear" dataKey="playbacks" stroke="var(--series-1)" strokeWidth={2} dot={{ r: 3.5, fill: "var(--series-1)", stroke: "var(--surface)", strokeWidth: 2 }}
            activeDot={{ r: 5, stroke: "var(--surface)", strokeWidth: 2 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
