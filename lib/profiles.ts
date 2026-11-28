import { z } from "zod";

const nonEmpty = z.string().trim().min(1);

export const scoreWeightsSchema = z.object({
  traction: z.number().min(0).max(100),
  activity: z.number().min(0).max(100),
  reachability: z.number().min(0).max(100),
  chainFit: z.number().min(0).max(100),
  transparency: z.number().min(0).max(100),
  profileFit: z.number().min(0).max(100),
});

export const profileSchema = z.object({
  id: nonEmpty,
  name: nonEmpty,
  description: z.string().nullish(),
  version: z.number().int().positive(),
  partnerTypes: z.array(nonEmpty),
  partnerTypeRules: z.array(
    z.object({
      type: nonEmpty,
      protocolType: z.string().nullish(),
      category: z.string().nullish(),
    }),
  ),
  chainPreferences: z.array(nonEmpty),
  categoryPreferences: z.array(nonEmpty),
  excludedCategories: z.array(nonEmpty),
  minTvlUsd: z.number().nonnegative().nullish(),
  weights: scoreWeightsSchema,
  thresholds: z.object({
    tvlFullUsd: z.number().positive(),
    feesFullUsd: z.number().positive(),
    volumeFullUsd: z.number().positive(),
    weeklyCommitsFull: z.number().positive(),
    activeWeeksFull: z.number().positive(),
    starsFull: z.number().positive(),
    freshnessMaxDays: z.number().positive(),
  }),
}).superRefine((profile, ctx) => {
  const sum = Object.values(profile.weights).reduce((total, weight) => total + weight, 0);
  if (Math.abs(sum - 100) > 0.001) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["weights"],
      message: `Weights must add up to 100 (currently ${sum}).`,
    });
  }
});

export type PartnerProfile = z.infer<typeof profileSchema>;
export type ScoreWeights = z.infer<typeof scoreWeightsSchema>;

export const CRITERIA_KEYS = Object.keys(scoreWeightsSchema.shape) as Array<keyof ScoreWeights>;

export function weightSum(weights: ScoreWeights): number {
  return CRITERIA_KEYS.reduce((sum, key) => sum + weights[key], 0);
}

export function parseProfile(input: unknown): PartnerProfile {
  return profileSchema.parse(input);
}
