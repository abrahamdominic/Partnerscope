import { OnchainPanel } from "@/components/onchain-panel";
import { Badge } from "@/components/ui/badge";
import { CHAINS } from "@/lib/chains";
import { UNKNOWN } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function OnchainPage({
  searchParams,
}: {
  searchParams: Promise<{ chain?: string | string[]; address?: string | string[]; protocol?: string | string[] }>;
}) {
  const query = await searchParams;
  const first = (value: string | string[] | undefined) =>
    Array.isArray(value) ? value[0] : value;

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <header>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-[0.18em] text-emerald-400">Phase 3</span>
          <Badge variant="outline">read-only</Badge>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">Onchain report</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-400">
          Turns a contract address into a sourced snapshot: verification status, ERC-20 metadata with explicit
          decimals, native balance, bounded transaction samples and an exact block range. No wallet, signing or
          transaction submission is involved.
        </p>
      </header>
      <OnchainPanel
        chains={CHAINS}
        initialChain={first(query.chain) ?? "ethereum"}
        initialAddress={first(query.address) ?? ""}
        initialProtocolSlug={first(query.protocol) ?? ""}
      />
      <p className="text-[11px] text-slate-600">Chain config: {CHAINS.map((chain) => chain.name).join(" · ") || UNKNOWN}</p>
    </div>
  );
}
