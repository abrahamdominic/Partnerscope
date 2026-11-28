import { NextResponse } from "next/server";
import { z } from "zod";
import { addNote, listLeadNotes, noteInputSchema } from "@/lib/services/pipeline";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const slug = new URL(request.url).searchParams.get("slug");
  if (!slug) return NextResponse.json({ error: "Missing slug" }, { status: 400 });
  return NextResponse.json({ notes: await listLeadNotes(slug) });
}

export async function POST(request: Request) {
  try {
    await addNote(noteInputSchema.parse(await request.json()));
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: `Invalid note: ${String(error)}` }, { status: 400 });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}
