import { describe, expect, it } from "vitest";
import { parseProfile, weightSum } from "@/lib/profiles";
import { loadSeedProfile } from "@/lib/profiles/seed";

describe("partner profiles", () => {
  it("loads the Plether seed profile from editable config", () => {
    const seed = loadSeedProfile();
    expect(seed.id).toBe("plether-seed");
    expect(seed.partnerTypes.length).toBeGreaterThan(0);
    expect(weightSum(seed.weights)).toBe(100);
  });

  it("rejects weights that do not add up to 100", () => {
    const seed = loadSeedProfile();
    expect(() => parseProfile({ ...seed, weights: { ...seed.weights, traction: 99 } })).toThrow(/100/);
  });

  it("accepts a fully edited profile", () => {
    const seed = loadSeedProfile();
    const edited = parseProfile({
      ...seed,
      id: "custom-profile",
      name: "Custom thesis",
      chainPreferences: ["Base"],
      weights: {
        traction: 10,
        activity: 10,
        reachability: 10,
        chainFit: 30,
        transparency: 20,
        profileFit: 20,
      },
    });
    expect(edited.id).toBe("custom-profile");
    expect(edited.chainPreferences).toEqual(["Base"]);
  });
});
