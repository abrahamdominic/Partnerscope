import { describe, expect, it } from "vitest";
import { parseCsv, parseManualCsv } from "@/lib/adapters/manual";

describe("manual/CSV adapter", () => {
  it("parses quoted fields, escaped quotes and CRLF line endings", () => {
    const rows = parseCsv('slug,note\r\naave-v3,"notes, with commas and ""quotes"""\r\n');
    expect(rows).toEqual([
      ["slug", "note"],
      ["aave-v3", 'notes, with commas and "quotes"'],
    ]);
  });

  it("accepts header aliases and keeps missing cells null", () => {
    const parsed = parseManualCsv(
      "\uFEFFprotocol_slug,stage,nextstep,owner,repo,notes\n" +
      "aave-v3,Researching,Check audit ,,DefiLlama/aave,\n",
    );
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows).toEqual([{
      slug: "aave-v3",
      github: "DefiLlama/aave",
      status: "researching",
      nextStep: "Check audit",
      owner: null,
      note: null,
    }]);
  });

  it("normalizes a github.com URL to owner/repo", () => {
    const parsed = parseManualCsv("slug,github\nuniswap-v3,https://github.com/Uniswap/v3-ui.git\n");
    expect(parsed.rows[0]?.github).toBe("Uniswap/v3-ui");
  });

  it("reports bad rows without inventing values", () => {
    const parsed = parseManualCsv(
      "slug,status,github\n" +
      "aave-v3,not-a-stage,owner/repo\n" +
      "near,candidate,not a repo\n" +
      ",shortlisted,owner/repo\n",
    );
    expect(parsed.rows).toEqual([]);
    expect(parsed.errors).toHaveLength(3);
    expect(parsed.errors[0]).toMatch(/unknown status/);
    expect(parsed.errors[1]).toMatch(/github must be owner\/repo/);
    expect(parsed.errors[2]).toMatch(/slug is blank/);
  });

  it("requires a slug column", () => {
    const parsed = parseManualCsv("name,owner\nAave,Analyst\n");
    expect(parsed.rows).toEqual([]);
    expect(parsed.errors[0]).toMatch(/Missing required column: slug/);
  });
});
