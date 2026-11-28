"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpDown, ExternalLink } from "lucide-react";
import type { DiscoveryRow } from "@/lib/services/catalog";
import { ProtocolLogo } from "@/components/protocol-logo";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UNKNOWN, formatAge, formatPercent, formatUsd } from "@/lib/utils";

type SortKey = "tvl" | "change7d" | "fees24h" | "volume24h" | "name";

export function DiscoverTable({ rows }: { rows: DiscoveryRow[] }) {
  const [sort, setSort] = useState<SortKey>("tvl");
  const [descending, setDescending] = useState(true);

  const sorted = useMemo(() => {
    return [...rows].sort((a, b) => {
      const av = a[sort];
      const bv = b[sort];
      if (typeof av === "string" || typeof bv === "string") {
        const result = String(av ?? "").localeCompare(String(bv ?? ""));
        return descending ? -result : result;
      }
      // Unknown values always sort last, regardless of direction.
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      return descending ? bv - av : av - bv;
    });
  }, [rows, sort, descending]);

  function toggle(key: SortKey) {
    if (key === sort) setDescending((v) => !v);
    else {
      setSort(key);
      setDescending(true);
    }
  }

  function SortHeader({ label, field }: { label: string; field: SortKey }) {
    return (
      <TableHead
        scope="col"
        aria-sort={sort === field ? (descending ? "descending" : "ascending") : "none"}
      >
        <button
          type="button"
          onClick={() => toggle(field)}
          aria-label={`Sort by ${label}`}
          className="inline-flex items-center gap-1 uppercase tracking-wide hover:text-slate-100"
        >
          {label}
          <ArrowUpDown aria-hidden="true" className={`h-3 w-3 ${sort === field ? "text-emerald-400" : "text-slate-400"}`} />
        </button>
      </TableHead>
    );
  }

  if (!rows.length) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-10 text-center text-sm text-slate-400">
        No protocols match these filters. Try clearing the search or category.
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/40">
      <Table>
        <caption className="sr-only">DeFi protocols ranked by the selected column. Unknown values sort last.</caption>
        <TableHeader>
          <TableRow className="bg-slate-900/80">
            <TableHead scope="col" className="w-12">#</TableHead>
            <SortHeader label="Protocol" field="name" />
            <TableHead scope="col">Category</TableHead>
            <TableHead scope="col">Chains</TableHead>
            <SortHeader label="TVL" field="tvl" />
            <SortHeader label="7d" field="change7d" />
            <SortHeader label="Fees 24h" field="fees24h" />
            <SortHeader label="Volume 24h" field="volume24h" />
            <TableHead scope="col">Source</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sorted.map((row, index) => {
            const change = row.change7d;
            return (
              <TableRow key={row.slug}>
                <TableCell className="font-mono text-xs text-slate-500">{index + 1}</TableCell>
                <TableCell>
                  <Link
                    href={`/protocol/${encodeURIComponent(row.slug)}`}
                    className="group flex items-center gap-3 hover:text-emerald-300"
                  >
                    <ProtocolLogo name={row.name} logo={row.logo} size={32} />
                    <span className="min-w-0">
                      <span className="block truncate font-medium group-hover:underline">{row.name}</span>
                      <span className="block truncate text-[11px] text-slate-500">{row.slug}</span>
                    </span>
                  </Link>
                </TableCell>
                <TableCell>
                  <Badge variant="secondary">{row.category ?? UNKNOWN}</Badge>
                </TableCell>
                <TableCell className="max-w-[190px]">
                  <span className="line-clamp-1 text-xs text-slate-400">
                    {row.chains.length ? row.chains.slice(0, 3).join(", ") : UNKNOWN}
                  </span>
                </TableCell>
                <TableCell className="font-medium tabular-nums">{formatUsd(row.tvl)}</TableCell>
                <TableCell
                  className={`tabular-nums ${
                    change === null ? "text-slate-500" : change >= 0 ? "text-emerald-400" : "text-red-400"
                  }`}
                >
                  {formatPercent(change)}
                </TableCell>
                <TableCell className="tabular-nums text-slate-300">{formatUsd(row.fees24h)}</TableCell>
                <TableCell className="tabular-nums text-slate-300">{formatUsd(row.volume24h)}</TableCell>
                <TableCell>
                  <span className="flex items-center gap-1 text-[11px] text-slate-400" title={formatAge(row.observedAt)}>
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500/70" />
                    <span className="truncate">{row.source}</span>
                    {row.sourceUrl && <ExternalLink className="h-3 w-3" aria-hidden="true" />}
                  </span>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
