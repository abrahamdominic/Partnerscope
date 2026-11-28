"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Bell,
  Compass,
  Download,
  FileText,
  GitCompareArrows,
  Radar,
  Search,
  Settings2,
  Workflow,
} from "lucide-react";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/discover", label: "Discover", icon: Compass },
  { href: "/protocol", label: "Protocol", icon: FileText },
  { href: "/onchain", label: "Onchain", icon: Search },
  { href: "/compare", label: "Compare", icon: GitCompareArrows },
  { href: "/pipeline", label: "Pipeline", icon: Workflow },
  { href: "/my-protocol", label: "My Protocol", icon: Settings2 },
  { href: "/alerts", label: "Alerts", icon: Bell },
  { href: "/export", label: "Export", icon: Download },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="app-backdrop min-h-screen lg:grid lg:grid-cols-[248px_1fr]">
      <aside className="border-b border-slate-800 bg-slate-950/80 px-4 py-5 backdrop-blur lg:sticky lg:top-0 lg:h-screen lg:border-b-0 lg:border-r lg:py-7">
        <Link href="/discover" className="mb-8 flex items-center gap-3 px-2">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
            <Radar className="h-5 w-5" />
          </span>
          <span>
            <span className="block text-sm font-semibold tracking-tight text-slate-50">PartnerScope</span>
            <span className="block text-[11px] text-slate-500">DeFi partnership intelligence</span>
          </span>
        </Link>
        <nav aria-label="Primary navigation" className="flex flex-wrap gap-1 lg:flex-col">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-10 items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                  active
                    ? "bg-emerald-500/10 font-medium text-emerald-300 ring-1 ring-emerald-500/20"
                    : "text-slate-400 hover:bg-slate-900 hover:text-slate-100",
                )}
              >
                <Icon className="h-4 w-4" />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-8 hidden border-t border-slate-800 px-3 pt-5 text-xs text-slate-500 lg:block">
          <div className="mb-2 flex items-center gap-2 text-slate-400">
            <Activity className="h-3.5 w-3.5 text-emerald-400" />
            Read-only by design
          </div>
          No wallets, no signing, no outbound messages.
        </div>
      </aside>
      <main id="main-content" tabIndex={-1} className="min-w-0 px-4 py-6 sm:px-8 lg:px-10 lg:py-8">
        {children}
      </main>
    </div>
  );
}
