import { isPipelineStatus, type PipelineStatus } from "@/lib/pipeline-status";

/**
 * Manual/CSV input is a first-class adapter: every value it writes carries a
 * `manual:csv` source and an observation timestamp. Blank cells become null,
 * never zero or an inferred average. No network request is made here.
 *
 * Accepted headers (case-insensitive, aliases in parentheses):
 *   slug (protocol, protocol_slug), github (github_repo, repo),
 *   status (stage), next_step (nextstep), owner, note (notes)
 */

export interface ManualRow {
  slug: string;
  github: string | null;
  status: PipelineStatus | null;
  nextStep: string | null;
  owner: string | null;
  note: string | null;
}

export interface ManualParseResult {
  rows: ManualRow[];
  errors: string[];
}

const HEADER_ALIASES: Record<string, keyof ManualRow> = {
  slug: "slug",
  protocol: "slug",
  protocol_slug: "slug",
  github: "github",
  github_repo: "github",
  repo: "github",
  status: "status",
  stage: "status",
  next_step: "nextStep",
  nextstep: "nextStep",
  owner: "owner",
  note: "note",
  notes: "note",
};

/** Minimal RFC 4180-style parser: quoted fields, doubled quotes, CRLF and BOM. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");

  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index++;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && field.length === 0) {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char === "\r") {
      if (source[index + 1] === "\n") index++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((item) => item.some((cell) => cell.trim().length > 0));
}

function canonicalRepo(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const fromUrl = value.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+)/i);
  const parts = fromUrl ? [fromUrl[1], fromUrl[2]] : value.split("/");
  if (parts.length !== 2) return null;
  const [owner, repoRaw] = parts.map((part) => part.trim());
  const repo = repoRaw.replace(/\.git$/i, "");
  if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) return null;
  return `${owner}/${repo}`;
}

export function parseManualCsv(text: string): ManualParseResult {
  const table = parseCsv(text);
  if (!table.length) return { rows: [], errors: ["CSV is empty; expected a header row."] };

  const header = table[0].map((cell) => cell.trim().toLowerCase());
  const columns = new Map<keyof ManualRow, number>();
  header.forEach((name, index) => {
    const key = HEADER_ALIASES[name];
    if (key && !columns.has(key)) columns.set(key, index);
  });
  if (!columns.has("slug")) {
    return { rows: [], errors: ["Missing required column: slug (or protocol / protocol_slug)."] };
  }

  const rows: ManualRow[] = [];
  const errors: string[] = [];
  for (let index = 1; index < table.length; index++) {
    const cells = table[index];
    const cell = (key: keyof ManualRow) => {
      const position = columns.get(key);
      return position === undefined ? "" : (cells[position] ?? "").trim();
    };
    const slug = cell("slug");
    if (!slug) {
      errors.push(`Row ${index + 1}: slug is blank.`);
      continue;
    }
    const githubRaw = cell("github");
    const github = githubRaw ? canonicalRepo(githubRaw) : null;
    if (githubRaw && !github) {
      errors.push(`Row ${index + 1}: github must be owner/repo or a github.com URL.`);
      continue;
    }
    const statusRaw = cell("status");
    if (statusRaw && !isPipelineStatus(statusRaw.toLowerCase())) {
      errors.push(`Row ${index + 1}: unknown status "${statusRaw}".`);
      continue;
    }
    rows.push({
      slug,
      github,
      status: statusRaw ? (statusRaw.toLowerCase() as PipelineStatus) : null,
      nextStep: cell("nextStep") || null,
      owner: cell("owner") || null,
      note: cell("note") || null,
    });
  }
  return { rows, errors };
}
