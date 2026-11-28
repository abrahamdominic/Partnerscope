/**
 * Protocol and stablecoin marks come from DefiLlama's icon CDN. Only that CDN
 * is allowed so a remote catalog value can never turn into an arbitrary tracked
 * image request. Anything else falls back to a readable initial, never an
 * invented logo.
 */

const ALLOWED_LOGO_HOSTS = ["llama.fi", "llamao.fi"] as const;

function isAllowedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return ALLOWED_LOGO_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

export function safeLogoUrl(value: string | null | undefined): string | null {
  if (!value || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:") return null;
    if (url.username || url.password || url.port) return null;
    if (!isAllowedHost(url.hostname)) return null;
    // The allowlisted hosts serve other content too; only icon paths are logos.
    if (!url.pathname.startsWith("/icons/")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * DefiLlama's icon service addresses protocol marks by `/icons/protocols/{slug}`
 * and stablecoin marks by `/icons/pegged/{slug}`. We only generate URLs on that
 * allowlisted CDN; a failed image still falls back to the initial.
 */
function defillamaIconUrl(kind: "protocols" | "pegged", slug: string | null | undefined): string | null {
  const trimmed = slug?.trim();
  if (!trimmed) return null;
  return `https://icons.llamao.fi/icons/${kind}/${encodeURIComponent(trimmed)}?w=48&h=48`;
}

export function defillamaProtocolLogoUrl(slug: string | null | undefined): string | null {
  return defillamaIconUrl("protocols", slug);
}

export function defillamaPeggedLogoUrl(slug: string | null | undefined): string | null {
  return defillamaIconUrl("pegged", slug);
}

export function logoInitial(name: string | null | undefined): string {
  const trimmed = name?.trim();
  return trimmed ? trimmed.slice(0, 1).toUpperCase() : "?";
}
