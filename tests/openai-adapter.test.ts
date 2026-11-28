import { describe, expect, it, vi } from "vitest";
import { generateText, OPENAI_RESPONSES_URL } from "@/lib/adapters/openai";

describe("OpenAI Responses adapter", () => {
  it("posts to the documented endpoint with a server-only key and store disabled", async () => {
    const seen: Array<{ url: string; init: RequestInit | undefined }> = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      seen.push({ url: String(input), init });
      return new Response(JSON.stringify({
        id: "resp_test",
        output: [{
          type: "message",
          content: [{ type: "output_text", text: " A careful narrative. " }],
        }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;

    const result = await generateText(
      { instructions: "No numbers.", input: "Protocol: Aave" },
      { apiKey: "test-key", model: "test-model", fetchImpl, retries: 0, rps: 100, ttlMs: 0 },
    );

    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe(OPENAI_RESPONSES_URL);
    expect(seen[0].init?.method).toBe("POST");
    const headers = new Headers(seen[0].init?.headers);
    expect(headers.get("authorization")).toBe("Bearer test-key");
    const body = JSON.parse(String(seen[0].init?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ model: "test-model", instructions: "No numbers.", input: "Protocol: Aave", store: false });
    expect(result.text).toBe("A careful narrative.");
    expect(result.responseId).toBe("resp_test");
    expect(result.sourceUrl).toBe(OPENAI_RESPONSES_URL);
  });

  it("refuses to call the API without a key", async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    await expect(generateText(
      { instructions: "x", input: "y" },
      { apiKey: "", fetchImpl },
    )).rejects.toThrow(/OPENAI_API_KEY/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
