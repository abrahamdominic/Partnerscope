"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function GithubRefreshButton({ slug, disabled }: { slug: string; disabled?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function refresh() {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/github/sync", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slugs: [slug] }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "GitHub sync failed");
      setMessage(data.updated ? "GitHub signals refreshed." : "No GitHub repository or signals available.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={busy || disabled}>
        <RefreshCw className={cn("h-3.5 w-3.5", busy && "animate-spin")} /> Refresh GitHub
      </Button>
      {message && <span role="status" className="text-[11px] text-slate-400">{message}</span>}
    </div>
  );
}
