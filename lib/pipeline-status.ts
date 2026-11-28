/**
 * Pipeline stages are local workflow labels. They never trigger emails,
 * messages, transactions or any other outbound action.
 */
export const PIPELINE_STATUSES = [
  "shortlisted",
  "researching",
  "outreach",
  "pilot",
  "partnered",
  "archived",
] as const;

export type PipelineStatus = (typeof PIPELINE_STATUSES)[number];

export const PIPELINE_STATUS_LABELS: Record<PipelineStatus, string> = {
  shortlisted: "Shortlisted",
  researching: "Researching",
  outreach: "Outreach prep",
  pilot: "Pilot scoping",
  partnered: "Partnered",
  archived: "Archived",
};

export function isPipelineStatus(value: string): value is PipelineStatus {
  return (PIPELINE_STATUSES as readonly string[]).includes(value);
}
