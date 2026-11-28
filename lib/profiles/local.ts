import { profileSchema, type PartnerProfile } from "@/lib/profiles";

const PROFILES_KEY = "partnerscope:profiles:v1";
const ACTIVE_KEY = "partnerscope:active-profile-id:v1";

function safeParse(value: string | null): PartnerProfile[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      const result = profileSchema.safeParse(item);
      return result.success ? [result.data] : [];
    });
  } catch {
    return [];
  }
}

export function loadLocalProfiles(): PartnerProfile[] {
  if (typeof window === "undefined") return [];
  return safeParse(window.localStorage.getItem(PROFILES_KEY));
}

export function saveLocalProfiles(profiles: PartnerProfile[]): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
}

export function loadActiveProfile(seed: PartnerProfile): PartnerProfile {
  if (typeof window === "undefined") return seed;
  const activeId = window.localStorage.getItem(ACTIVE_KEY);
  const found = loadLocalProfiles().find((profile) => profile.id === activeId);
  return found ?? seed;
}

export function saveActiveProfile(profile: PartnerProfile): PartnerProfile[] {
  const saved = loadLocalProfiles();
  const index = saved.findIndex((item) => item.id === profile.id);
  if (index >= 0) saved[index] = profile;
  else saved.push(profile);
  saveLocalProfiles(saved);
  window.localStorage.setItem(ACTIVE_KEY, profile.id);
  return saved;
}

export function clearLocalProfiles(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(PROFILES_KEY);
  window.localStorage.removeItem(ACTIVE_KEY);
}
