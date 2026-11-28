import { NextResponse } from "next/server";
import { z } from "zod";
import {
  deleteLead,
  leadInputSchema,
  leadPatchSchema,
  listPipelineLeads,
  updateLead,
  upsertLead,
} from "@/lib/services/pipeline";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const leads = await listPipelineLeads();
  return NextResponse.json({ leads });
}

export async function POST(request: Request) {
  try {
    const lead = await upsertLead(leadInputSchema.parse(await request.json()));
    return NextResponse.json({ lead }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: `Invalid lead: ${String(error)}` }, { status: 400 });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const lead = await updateLead(leadPatchSchema.parse(await request.json()));
    return NextResponse.json({ lead });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: `Invalid update: ${String(error)}` }, { status: 400 });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: error instanceof Error && error.message === "Lead not found" ? 404 : 500 },
    );
  }
}

export async function DELETE(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing lead id" }, { status: 400 });
  const removed = await deleteLead(id);
  return NextResponse.json({ removed });
}
