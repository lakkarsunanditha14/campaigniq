// Charts. Marks follow the data-viz spec: bars <= 24px with 4px rounded data-ends, 2px surface gaps, 2px lines,
// >= 8px markers with a surface ring, hairline solid grid, dashed reference lines in secondary ink,
// tooltips that lead with the value. Text always uses text tokens, never a series color.
import { useState } from "react";
import {
  Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { money, num } from "@/lib/format";

type TipRow = { color: string; name: string; value: string };

function TipBox({ title, rows }: { title: string; rows: TipRow[] }) {
  return (
    <div className="rounded-md border border-line bg-surface px-3 py-2 text-xs shadow-md">
      <div className="mb-1 text-ink-2">{title}</div>
      {rows.map((r) => (
        <div key={r.name} className="flex items-center gap-2">
          <span aria-hidden className="inline-block h-0.5 w-3 rounded" style={{ background: r.color }} />
          <span className="font-semibold text-ink tabular">{r.value}</span>
          <span className="text-ink-2">{r.name}</span>
        </div>
      ))}
    </div>
  );
}

const axisTick = { fill: "var(--ink-2)", fontSize: 12 };

/* ------------------------------------------------------------- budget by campaign */
export function BudgetBars({ rows }: { rows: { name: string; allocated: number; unallocated: number }[] }) {
  const height = rows.length * 44 + 40;
  return (
    <div style={{ height }} role="img" aria-label="Allocated and unallocated budget by campaign">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 56, bottom: 4, left: 8 }} barSize={20}>
          <CartesianGrid horizontal={false} />
          <XAxis type="number" tick={axisTick} tickFormatter={(v: number) => money(v)} axisLine={{ stroke: "var(--axis)" }} tickLine={false} tickCount={6} allowDecimals={false} />
          <YAxis type="category" dataKey="name" tick={axisTick} width={150} axisLine={{ stroke: "var(--axis)" }} tickLine={false} />
          <Tooltip cursor={{ fill: "var(--surface-2)" }} content={({ active, payload, label }) =>
            active && payload?.length ? <TipBox title={String(label)} rows={[
              { color: "var(--series-1)", name: "allocated", value: money(Number(payload[0]?.payload.allocated)) },
              { color: "var(--track)", name: "held back", value: money(Number(payload[0]?.payload.unallocated)) },
            ]} /> : null} />
          <Bar dataKey="allocated" stackId="b" fill="var(--series-1)" stroke="var(--surface)" strokeWidth={2} isAnimationActive={false} />
          <Bar dataKey="unallocated" stackId="b" fill="var(--track)" stroke="var(--surface)" strokeWidth={2} radius={[0, 4, 4, 0]} isAnimationActive={false}>
            <LabelList position="right" content={(p) => {
              const { x, y, width, height: h, index } = p as { x: number; y: number; width: number; height: number; index: number };
              const r = rows[index];
              const share = r.allocated + r.unallocated ? Math.round((100 * r.allocated) / (r.allocated + r.unallocated)) : 0;
              return <text x={x + width + 6} y={y + h / 2} dominantBaseline="central" fill="var(--ink-2)" fontSize={12} className="tabular">{share}%</text>;
            }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ------------------------------------------------------ baseline vs what-if, per pair */
export function ScenarioBars({ rows }: { rows: { pair: string; baseline: number; scenario: number }[] }) {
  const height = rows.length * 58 + 40;
  const label = (key: "baseline" | "scenario") => (p: unknown) => {
    const { x, y, width, height: h, index } = p as { x: number; y: number; width: number; height: number; index: number };
    return <text x={x + width + 6} y={y + h / 2} dominantBaseline="central" fill="var(--ink)" fontSize={12} className="tabular">
      {money(rows[index][key])}</text>;
  };
  return (
    <div style={{ height }} role="img" aria-label="Allocation per ad and market: current plan versus what-if plan">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 64, bottom: 4, left: 8 }} barSize={16} barGap={2}>
          <CartesianGrid horizontal={false} />
          <XAxis type="number" tick={axisTick} tickFormatter={(v: number) => money(v)} axisLine={{ stroke: "var(--axis)" }} tickLine={false} tickCount={6} allowDecimals={false} />
          <YAxis type="category" dataKey="pair" tick={axisTick} width={150} axisLine={{ stroke: "var(--axis)" }} tickLine={false} />
          <Tooltip cursor={{ fill: "var(--surface-2)" }} content={({ active, payload, label: l }) =>
            active && payload?.length ? <TipBox title={String(l)} rows={[
              { color: "var(--series-1)", name: "current plan", value: money(Number(payload[0]?.payload.baseline)) },
              { color: "var(--series-2)", name: "what-if plan", value: money(Number(payload[0]?.payload.scenario)) },
            ]} /> : null} />
          <Bar dataKey="baseline" fill="var(--series-1)" radius={[0, 4, 4, 0]} isAnimationActive={false}>
            <LabelList content={label("baseline")} />
          </Bar>
          <Bar dataKey="scenario" fill="var(--series-2)" radius={[0, 4, 4, 0]} isAnimationActive={false}>
            <LabelList content={label("scenario")} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/* --------------------------------------------------- rate ratio with 95% CI (forest) */
export type ForestRow = { id: string; label: string; ratio: number; lo: number; hi: number; note: string };

export function ForestPlot({ rows, onSelect }: { rows: ForestRow[]; onSelect?: (id: string) => void }) {
  const [hover, setHover] = useState<string | null>(null);
  const W = 640, rowH = 40, left = 170, right = 24, top = 28, bottom = 36;
  const H = top + rows.length * rowH + bottom;
  const lo = Math.min(0.5, ...rows.map((r) => r.lo)), hi = Math.max(2, ...rows.map((r) => r.hi));
  const x = (v: number) => left + ((Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))) * (W - left - right);
  const ticks = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4].filter((t) => t >= lo && t <= hi);
  const active = rows.find((r) => r.id === hover);
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img"
        aria-label="Rate ratio of the second arm to the first, with 95% confidence interval, per comparison">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={top - 8} y2={H - bottom} stroke="var(--grid)" strokeWidth={1} />
            <text x={x(t)} y={H - bottom + 18} textAnchor="middle" fontSize={12} fill="var(--ink-2)" className="tabular">{t}</text>
          </g>
        ))}
        <line x1={left} x2={W - right} y1={H - bottom} y2={H - bottom} stroke="var(--axis)" />
        {/* reference line: no difference */}
        <line x1={x(1)} x2={x(1)} y1={top - 8} y2={H - bottom} stroke="var(--ink-2)" strokeWidth={1.5} strokeDasharray="6 4" />
        <text x={x(1) + 6} y={top - 12} fontSize={11} fill="var(--ink-2)">No difference (1.0)</text>
        {rows.map((r, i) => {
          const cy = top + i * rowH + rowH / 2;
          return (
            <g key={r.id} tabIndex={0} role="button" aria-label={`${r.label}: rate ratio ${r.ratio}, 95% CI ${r.lo} to ${r.hi}. ${r.note}`}
              onMouseEnter={() => setHover(r.id)} onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(r.id)} onBlur={() => setHover(null)}
              onClick={() => onSelect?.(r.id)} onKeyDown={(e) => { if (e.key === "Enter") onSelect?.(r.id); }}
              className="cursor-pointer outline-none">
              <rect x={0} y={cy - rowH / 2} width={W} height={rowH} fill={hover === r.id ? "var(--surface-2)" : "transparent"} />
              <text x={8} y={cy} dominantBaseline="central" fontSize={12} fill="var(--ink)">{r.label}</text>
              <line x1={x(r.lo)} x2={x(r.hi)} y1={cy} y2={cy} stroke="var(--series-1)" strokeWidth={2} strokeLinecap="round" />
              <circle cx={x(r.ratio)} cy={cy} r={5} fill="var(--series-1)" stroke="var(--surface)" strokeWidth={2} />
            </g>
          );
        })}
        <text x={left} y={H - 4} fontSize={11} fill="var(--ink-2)">← first arm buys more per dollar</text>
        <text x={W - right} y={H - 4} fontSize={11} fill="var(--ink-2)" textAnchor="end">second arm buys more per dollar →</text>
      </svg>
      {active && (
        <div className="pointer-events-none absolute right-2 top-2">
          <TipBox title={active.label} rows={[{ color: "var(--series-1)", name: `rate ratio (95% CI ${active.lo}–${active.hi})`, value: String(active.ratio) }]} />
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------- video retention by segment */
export function RetentionLine({ points }: { points: { t: string; playbacks: number }[] }) {
  return (
    <div style={{ height: 240 }} role="img" aria-label="Playbacks remaining at each video segment boundary">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 8, right: 24, bottom: 4, left: 8 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="t" tick={axisTick} axisLine={{ stroke: "var(--axis)" }} tickLine={false} />
          <YAxis tick={axisTick} tickFormatter={(v: number) => num(v)} axisLine={false} tickLine={false} width={56} />
          <Tooltip cursor={{ stroke: "var(--axis)", strokeWidth: 1 }} content={({ active, payload, label }) =>
            active && payload?.length ? <TipBox title={`at ${label}`} rows={[
              { color: "var(--series-1)", name: "playbacks still watching", value: num(Number(payload[0]?.value)) }]} /> : null} />
          <Line type="linear" dataKey="playbacks" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round"
            strokeLinecap="round" dot={{ r: 4, fill: "var(--series-1)", stroke: "var(--surface)", strokeWidth: 2 }}
            activeDot={{ r: 6, stroke: "var(--surface)", strokeWidth: 2 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
