"use client";

import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TvlChartPoint } from "@/lib/services/shortlist";
import { formatUsd } from "@/lib/utils";

export function TvlChart({ data, chains }: { data: TvlChartPoint[]; chains: string[] }) {
  const available = useMemo(() => chains.filter((chain) => data.some((point) => point[chain] !== null)), [chains, data]);
  const [chain, setChain] = useState(available[0] ?? "all");
  const selected = available.includes(chain) ? chain : (available[0] ?? "all");
  const points = data.filter((point) => point[selected] !== null);
  const firstRaw = points[0]?.[selected] ?? null;
  const lastRaw = points[points.length - 1]?.[selected] ?? null;
  const firstValue = typeof firstRaw === "number" ? firstRaw : null;
  const lastValue = typeof lastRaw === "number" ? lastRaw : null;
  const chartLabel = `TVL history for ${selected}: ${points.length} daily observations, from ${formatUsd(firstValue)} to ${formatUsd(lastValue)}.`;

  if (!points.length) {
    return (
      <div className="grid h-56 place-items-center rounded-lg border border-dashed border-slate-700 text-sm text-slate-400">
        TVL history is unknown for this protocol and chain.
      </div>
    );
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500">{points.length} daily observations · chain: {selected}</p>
        <select
          value={selected}
          onChange={(event) => setChain(event.target.value)}
          className="h-9 rounded-md border border-slate-700 bg-slate-950 px-2 text-xs text-slate-200"
          aria-label="Chart chain"
        >
          {available.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </div>
      <div role="img" aria-label={chartLabel} className="h-72 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: 12 }}>
            <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
            <XAxis dataKey="date" tick={{ fill: "#94a3b8", fontSize: 10 }} minTickGap={48} />
            <YAxis tickFormatter={(value) => formatUsd(Number(value))} tick={{ fill: "#94a3b8", fontSize: 10 }} width={64} />
            <Tooltip
              contentStyle={{ background: "#0f172a", border: "1px solid #334155", borderRadius: 8, fontSize: 12 }}
              formatter={(value) => [formatUsd(Number(value)), "TVL"]}
            />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Area type="monotone" dataKey={selected} stroke="#34d399" fill="rgba(52,211,153,0.18)" strokeWidth={2} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
