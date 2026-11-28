"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { BellRing, CheckCheck, RefreshCw } from "lucide-react";
import type { AlertKind, AlertSeverity, AlertView } from "@/lib/alerts";
import type { SyncStatus } from "@/lib/services/catalog";
import { SourceStatus } from "@/components/source-status";
import { Badge } from "@/components/ui/badge";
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
import { formatAge, formatTimestamp } from "@/lib/utils";

interface Option {
  slug: string;
  name: string;
}

interface ScanResult {
  created: number;
  tvlAlerts: number;
  noteAlerts: number;
  scannedHistoryRows: number;
  scannedNotes: number;
  generatedAt: number;
}

const KIND_LABELS: Record<AlertKind, string> = {
  tvl_move: "TVL move",
  admin_change: "Admin change",
  incident: "Incident",
};

const SEVERITY_LABELS: Record<AlertSeverity, string> = {
  info: "Information",
  warning: "Warning",
  critical: "Critical",
};

function severityVariant(severity: AlertSeverity): "danger" | "warning" | "secondary" {
  if (severity === "critical") return "danger";
  if (severity === "warning") return "warning";
  return "secondary";
}

export function AlertsPanel({
  initialAlerts,
  options,
  statuses,
}: {
  initialAlerts: AlertView[];
  options: Option[];
  statuses: SyncStatus[];
}) {
  const [alerts, setAlerts] = useState(initialAlerts);
  const [kind, setKind] = useState<AlertKind | "all">("all");
  const [severity, setSeverity] = useState<AlertSeverity | "all">("all");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [slug, setSlug] = useState(options[0]?.slug ?? "");
  const [alertKind, setAlertKind] = useState<AlertKind>("admin_change");
  const [alertSeverity, setAlertSeverity] = useState<AlertSeverity>("warning");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scan, setScan] = useState<ScanResult | null>(null);

  const refresh = useCallback(async (overrides: {
    kind?: AlertKind | "all";
    severity?: AlertSeverity | "all";
    unreadOnly?: boolean;
  } = {}) => {
    const nextKind = overrides.kind ?? kind;
    const nextSeverity = overrides.severity ?? severity;
    const nextUnread = overrides.unreadOnly ?? unreadOnly;
    const params = new URLSearchParams();
    if (nextKind !== "all") params.set("kind", nextKind);
    if (nextSeverity !== "all") params.set("severity", nextSeverity);
    if (nextUnread) params.set("unreadOnly", "true");
    const response = await fetch(`/api/alerts?${params.toString()}`, { cache: "no-store" });
    const data = (await response.json()) as { alerts?: AlertView[]; error?: string };
    if (!response.ok) throw new Error(data.error ?? "Could not refresh alerts");
    setAlerts(data.alerts ?? []);
  }, [kind, severity, unreadOnly]);

  const visible = useMemo(() => alerts, [alerts]);
  const unread = visible.filter((alert) => alert.readAt === null).length;

  async function wrap(action: () => Promise<void>, success?: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await action();
      if (success) setMessage(success);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  function runScan() {
    void wrap(async () => {
      const response = await fetch("/api/alerts/scan", { method: "POST" });
      const data = (await response.json()) as ScanResult & { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Alert scan failed");
      setScan(data);
      await refresh();
    }, "Local scan complete. New alerts were stored; existing dedupe keys were kept.");
  }

  function addAlert() {
    void wrap(async () => {
      const response = await fetch("/api/alerts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          protocolSlug: slug,
          kind: alertKind,
          severity: alertSeverity,
          title,
          body,
          sourceUrl: sourceUrl || null,
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Could not save alert");
      setTitle("");
      setBody("");
      setSourceUrl("");
      await refresh();
    }, "Manual alert saved in this workspace.");
  }

  function toggleRead(alert: AlertView) {
    void wrap(async () => {
      const response = await fetch("/api/alerts", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: alert.id, read: alert.readAt === null }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Could not update alert");
      await refresh();
    });
  }

  return (
    <div className="space-y-6">
      <SourceStatus statuses={statuses} />
      <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs text-emerald-200">
        Alerts are local records derived from cached data or entered by you. Nothing here sends a message, email or transaction.
      </div>
      {message && <div role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300">{message}</div>}
      {error && <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error}</div>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card><CardContent className="p-4"><p className="text-[11px] uppercase text-slate-500">Visible alerts</p><p className="mt-1 text-lg font-semibold text-slate-100">{visible.length}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-[11px] uppercase text-slate-500">Unread</p><p className="mt-1 text-lg font-semibold text-amber-300">{unread}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-[11px] uppercase text-slate-500">TVL candidates</p><p className="mt-1 text-lg font-semibold text-slate-100">{scan?.tvlAlerts ?? "—"}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-[11px] uppercase text-slate-500">Manual notes</p><p className="mt-1 text-lg font-semibold text-slate-100">{scan?.noteAlerts ?? "—"}</p></CardContent></Card>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Local scan</CardTitle>
              <CardDescription>
                Compares the two most recent sourced daily TVL observations per protocol and promotes manual incident/admin notes. A missing or zero baseline stays unknown.
              </CardDescription>
            </div>
            <Button type="button" onClick={runScan} disabled={busy}>
              <RefreshCw className="h-4 w-4" /> {busy ? "Scanning…" : "Scan local data"}
            </Button>
          </div>
        </CardHeader>
        {scan && (
          <CardContent>
            <p role="status" className="text-xs text-slate-400">
              {scan.created} new · {scan.scannedHistoryRows} history rows · {scan.scannedNotes} notes · {formatTimestamp(scan.generatedAt)}
            </p>
          </CardContent>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Add a manual alert</CardTitle>
          <CardDescription>Use for an observed admin change, incident or material TVL event. Include a public source URL when available.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 md:grid-cols-3">
            <Select value={slug} onValueChange={setSlug}>
              <SelectTrigger aria-label="Protocol"><SelectValue /></SelectTrigger>
              <SelectContent>
                {options.map((option) => <SelectItem key={option.slug} value={option.slug}>{option.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={alertKind} onValueChange={(value) => setAlertKind(value as AlertKind)}>
              <SelectTrigger aria-label="Alert kind"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(["admin_change", "incident", "tvl_move"] as const).map((item) => (
                  <SelectItem key={item} value={item}>{KIND_LABELS[item]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={alertSeverity} onValueChange={(value) => setAlertSeverity(value as AlertSeverity)}>
              <SelectTrigger aria-label="Severity"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(["info", "warning", "critical"] as const).map((item) => (
                  <SelectItem key={item} value={item}>{SEVERITY_LABELS[item]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Input aria-label="Alert title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Short title" />
          <textarea
            aria-label="Alert body"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="What was observed, and how was it verified?"
            className="min-h-24 w-full rounded-md border border-slate-700 bg-slate-950/60 p-3 text-sm text-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-400"
          />
          <Input aria-label="Source URL" value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} placeholder="https://… (optional)" />
          <Button type="button" onClick={addAlert} disabled={busy || !title.trim() || !body.trim() || !slug}>
            <BellRing className="h-4 w-4" /> Save alert
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Alert feed</CardTitle>
          <CardDescription>Filters run against the local store. Read state is a workspace label only.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Select value={kind} onValueChange={(value) => { const next = value as AlertKind | "all"; setKind(next); void refresh({ kind: next }); }}>
              <SelectTrigger aria-label="Filter kind"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All kinds</SelectItem>
                {(["tvl_move", "admin_change", "incident"] as const).map((item) => (
                  <SelectItem key={item} value={item}>{KIND_LABELS[item]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={severity} onValueChange={(value) => { const next = value as AlertSeverity | "all"; setSeverity(next); void refresh({ severity: next }); }}>
              <SelectTrigger aria-label="Filter severity"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All severities</SelectItem>
                {(["info", "warning", "critical"] as const).map((item) => <SelectItem key={item} value={item}>{SEVERITY_LABELS[item]}</SelectItem>)}
              </SelectContent>
            </Select>
            <label className="flex items-center gap-2 rounded-md border border-slate-700 px-3 text-sm text-slate-300">
              <input type="checkbox" checked={unreadOnly} onChange={(event) => { const next = event.target.checked; setUnreadOnly(next); void refresh({ unreadOnly: next }); }} />
              Unread only
            </label>
          </div>

          {visible.length === 0 && <p className="text-sm text-slate-400">No alerts match these filters.</p>}
          <div className="space-y-3">
            {visible.map((alert) => (
              <div key={alert.id} className="rounded-lg border border-slate-800 bg-slate-950/50 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={severityVariant(alert.severity)}>{SEVERITY_LABELS[alert.severity]}</Badge>
                      <Badge variant="outline">{KIND_LABELS[alert.kind]}</Badge>
                      {alert.readAt === null && <Badge variant="secondary">unread</Badge>}
                    </div>
                    <p className="mt-2 font-medium text-slate-100">{alert.title}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      <Link href={`/protocol/${encodeURIComponent(alert.protocolSlug)}`} className="text-emerald-400 hover:underline">{alert.name}</Link>
                      {" · "}{formatAge(alert.createdAt)} · {formatTimestamp(alert.createdAt)}
                    </p>
                  </div>
                  <Button type="button" variant="secondary" size="sm" onClick={() => toggleRead(alert)} disabled={busy}>
                    <CheckCheck className="h-3.5 w-3.5" /> {alert.readAt === null ? "Mark read" : "Mark unread"}
                  </Button>
                </div>
                <p className="mt-3 whitespace-pre-wrap text-sm text-slate-300">{alert.body}</p>
                <p className="mt-2 font-mono text-[10px] text-slate-400">dedupe: {alert.dedupeKey}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
