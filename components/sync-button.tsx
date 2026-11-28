"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

export function SyncButton() {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [, startTransition] = useTransition();

  async function run() {
    setPending(true);
    setMessage("Syncing sources…");
    try {
      const response = await fetch("/api/sync", { method: "POST" });
      const data = (await response.json()) as {
        results?: Array<{ status: string }>;
        error?: string;
      };
      if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`);
      const failed = data.results?.filter((r) => r.status === "failed").length ?? 0;
      setMessage(failed ? `Sync finished with ${failed} source failure(s)` : "Sync complete");
      startTransition(() => router.refresh());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Sync failed");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      {message && <span role="status" className="text-xs text-slate-400">{message}</span>}
      <Button variant="outline" size="sm" onClick={run} disabled={pending}>
        <RefreshCw className={`h-3.5 w-3.5 ${pending ? "animate-spin" : ""}`} />
        {pending ? "Syncing" : "Sync sources"}
      </Button>
    </div>
  );
}
