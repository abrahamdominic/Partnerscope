import Link from "next/link";
import { ArrowRight, Construction } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function Placeholder({ phase, title, description }: { phase: number; title: string; description: string }) {
  return (
    <div className="mx-auto max-w-3xl py-10">
      <Card>
        <CardHeader>
          <div className="mb-2 flex items-center gap-2">
            <Badge variant="outline">Phase {phase}</Badge>
            <Construction className="h-4 w-4 text-amber-400" />
          </div>
          <CardTitle className="text-xl">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/discover" className="inline-flex items-center gap-2 text-sm text-emerald-400 hover:underline">
            Back to Discover <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
