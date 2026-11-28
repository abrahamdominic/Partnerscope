import seedProfile from "@/config/profile-plether.json";
import { parseProfile, type PartnerProfile } from "@/lib/profiles";

/**
 * The Plether profile is data, never a branch in scoring logic. Edit the JSON
 * config to change the partnership thesis; the engine only reads parsed fields.
 */
export function loadSeedProfile(): PartnerProfile {
  return parseProfile(seedProfile);
}
