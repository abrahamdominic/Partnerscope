"use client";

import { useState } from "react";
import { AlertTriangle, ExternalLink, Search } from "lucide-react";
import type { ChainConfig } from "@/lib/chains";
import type { OnchainReport } from "@/lib/services/onchain";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { UNKNOWN, formatNumber, formatTimestamp, shortAddress } from "@/lib/utils";

interface Props {
  chains: ChainConfig[];
  initialChain: string;
  initialAddress: string;
  initialProtocolSlug: string;
}

interface ApiResponse {
  report?: OnchainReport;
  error?: string;
  saved?: boolean;
  saveError?: string | null;
}

function valueOrUnknown(value: string | number | null | undefined): string {
  return value === null || value === undefined || value === "" ? UNKNOWN : String(value);
}

export function OnchainPanel({ chains, initialChain, initialAddress, initialProtocolSlug }: Props) {
  const [chain, setChain] = useState(initialChain || chains[0]?.key || "ethereum");
  const [address, setAddress] = useState(initialAddress);
  const [protocolSlug, setProtocolSlug] = useState(initialProtocolSlug);
  const [report, setReport] = useState<OnchainReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function runReport(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setReport(null);
    try {
      const response = await fetch("/api/onchain", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chain,
          address,
          protocolSlug: protocolSlug.trim() || null,
        }),
      });
      const data = (await response.json()) as ApiResponse;
      if (!response.ok || !data.report) throw new Error(data.error ?? "Onchain report failed");
      setReport(data.report);
      if (data.saveError) setError(`Report built but could not be saved: ${data.saveError}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Read-only contract lookup</CardTitle>
          <CardDescription>
            Enter an EVM address. Every value below keeps its source, block and observation time; missing values stay unknown.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(event) => void runReport(event)} className="grid gap-3 md:grid-cols-[180px_1fr_220px_auto]">
            <Select value={chain} onValueChange={setChain}>
              <SelectTrigger aria-label="Chain"><SelectValue placeholder="Chain" /></SelectTrigger>
              <SelectContent>
                {chains.map((item) => (
                  <SelectItem key={item.key} value={item.key}>
                    {item.name}{item.isTestnet ? " (testnet)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              aria-label="Contract address"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              placeholder="0x0000000000000000000000000000000000000000"
              spellCheck={false}
              className="font-mono"
              required
            />
            <Input
              aria-label="Optional protocol slug"
              value={protocolSlug}
              onChange={(event) => setProtocolSlug(event.target.value)}
              placeholder="optional protocol slug"
            />
            <Button type="submit" disabled={busy || !address.trim()}>
              <Search className="h-4 w-4" /> {busy ? "Reading…" : "Build report"}
            </Button>
          </form>
          {error && <p role="alert" className="mt-3 text-xs text-amber-300">{error}</p>}
        </CardContent>
      </Card>

      {report && (
        <>
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="font-mono text-lg">{shortAddress(report.address)}</CardTitle>
                <span className="text-xs text-slate-500">{report.chainName}</span>
                <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">
                  read-only
                </span>
              </div>
              <CardDescription>
                Built {formatTimestamp(report.createdAt)} · {report.sources.length} provenance rows
                {report.protocolSlug ? ` · linked to ${report.protocolSlug}` : ""}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Verified contract" value={report.explorer ? (report.explorer.verified ? "yes" : "no") : UNKNOWN} />
              <Stat label="Contract name" value={valueOrUnknown(report.explorer?.contractName)} />
              <Stat label="Bytecode bytes" value={formatNumber(report.account.bytecodeBytes)} />
              <Stat label="Native balance" value={
                report.account.nativeBalance === null ? UNKNOWN : `${report.account.nativeBalance} ${report.account.nativeSymbol ?? ""}`
              } />
              <Stat label="Token symbol" value={valueOrUnknown(report.token?.symbol)} />
              <Stat label="Decimals" value={valueOrUnknown(report.token?.decimals)} />
              <Stat label="Total supply" value={valueOrUnknown(report.token?.totalSupply)} />
              <Stat label="Raw supply" value={valueOrUnknown(report.token?.totalSupplyRaw)} />
            </CardContent>
          </Card>

          {report.warnings.length > 0 && (
            <div role="status" className="flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-medium">Some sources were unavailable; those values remain unknown.</p>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-amber-200/80">
                  {report.warnings.map((warning) => <li key={warning}>{warning}</li>)}
                </ul>
              </div>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Block range</CardTitle>
                <CardDescription>Explorer timestamp lookup and viem latest block, both with nullable blocks.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <Row label="From block" value={valueOrUnknown(report.blockRange.fromBlock)} />
                <Row label="From time" value={formatTimestamp(report.blockRange.fromTimestamp)} />
                <Row label="To block" value={valueOrUnknown(report.blockRange.toBlock)} />
                <Row label="To time" value={formatTimestamp(report.blockRange.toTimestamp)} />
                <Row label="Lookback" value={`${report.lookbackDays} days`} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Activity sample</CardTitle>
                <CardDescription>{report.usage.note}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <Row label="Transactions" value={formatNumber(report.usage.transactions?.items.length ?? null)} />
                <Row label="Tx pages" value={formatNumber(report.usage.transactions?.pagesFetched ?? null)} />
                <Row label="Tx truncated" value={report.usage.transactions?.truncated ? "yes" : report.usage.transactions ? "no" : UNKNOWN} />
                <Row label="Token transfers" value={formatNumber(report.usage.tokenTransfers?.items.length ?? null)} />
                <Row label="Transfer pages" value={formatNumber(report.usage.tokenTransfers?.pagesFetched ?? null)} />
                <Row label="Transfer truncated" value={report.usage.tokenTransfers?.truncated ? "yes" : report.usage.tokenTransfers ? "no" : UNKNOWN} />
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Source ledger</CardTitle>
              <CardDescription>One row per upstream read, including cache status and nullable block number.</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <caption className="sr-only">Source ledger for the read-only onchain report.</caption>
                <thead className="uppercase tracking-wide text-slate-500">
                  <tr className="border-b border-slate-800">
                    <th scope="col" className="py-2 pr-3">Kind</th>
                    <th scope="col" className="py-2 pr-3">Source</th>
                    <th scope="col" className="py-2 pr-3">Chain</th>
                    <th scope="col" className="py-2 pr-3">Block</th>
                    <th scope="col" className="py-2 pr-3">Observed</th>
                    <th scope="col" className="py-2 pr-3">Cache</th>
                    <th scope="col" className="py-2 pr-3">URL</th>
                  </tr>
                </thead>
                <tbody>
                  {report.sources.length === 0 && (
                    <tr><td colSpan={7} className="py-6 text-center text-slate-400">No sources were reachable.</td></tr>
                  )}
                  {report.sources.map((source, index) => (
                    <tr key={`${source.kind}-${index}`} className="border-b border-slate-800/60 last:border-0">
                      <td className="py-2 pr-3 text-slate-200">{source.kind}</td>
                      <td className="py-2 pr-3 text-slate-400">{source.source}</td>
                      <td className="py-2 pr-3 text-slate-400">{source.chain}</td>
                      <td className="py-2 pr-3 font-mono text-slate-500">{source.blockNumber ?? "—"}</td>
                      <td className="py-2 pr-3 text-slate-500">{formatTimestamp(source.observedAt)}</td>
                      <td className="py-2 pr-3 text-slate-500">{source.fromCache ? "cached" : "live"}</td>
                      <td className="py-2 pr-3">
                        {source.sourceUrl ? (
                          <a href={source.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-emerald-400 hover:underline">
                            open <span className="sr-only">(opens in new tab)</span><ExternalLink aria-hidden="true" className="h-3 w-3" />
                          </a>
                        ) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-3">
      <p className="text-[11px] uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 truncate font-mono text-sm text-slate-100" title={value}>{value}</p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-800/60 py-1 last:border-0">
      <span className="text-slate-500">{label}</span>
      <span className="font-mono text-slate-200">{value}</span>
    </div>
  );
}
