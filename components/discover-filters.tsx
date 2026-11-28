"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CHAINS } from "@/lib/chains";

const ALL = "__all__";

export function DiscoverFilters({ categories }: { categories: string[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [category, setCategory] = useState(params.get("category") ?? ALL);
  const [chain, setChain] = useState(params.get("chain") ?? ALL);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const next = new URLSearchParams();
    if (q.trim()) next.set("q", q.trim());
    if (category !== ALL) next.set("category", category);
    if (chain !== ALL) next.set("chain", chain);
    router.push(`/discover${next.toString() ? `?${next}` : ""}`);
  }

  return (
    <form onSubmit={submit} className="mb-5 flex flex-col gap-3 sm:flex-row">
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search protocols, categories, tokens…"
          className="pl-9"
          aria-label="Search protocols"
        />
      </div>
      <Select value={category} onValueChange={setCategory}>
        <SelectTrigger className="sm:w-52" aria-label="Filter by category">
          <SelectValue placeholder="All categories" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>All categories</SelectItem>
          {categories.map((c) => (
            <SelectItem key={c} value={c}>
              {c}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={chain} onValueChange={setChain}>
        <SelectTrigger className="sm:w-48" aria-label="Filter by chain">
          <SelectValue placeholder="All chains" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>All chains</SelectItem>
          {CHAINS.map((c) => (
            <SelectItem key={c.key} value={c.name}>
              {c.name}
              {c.isTestnet ? " (testnet)" : ""}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button type="submit" variant="secondary">
        Apply
      </Button>
    </form>
  );
}
