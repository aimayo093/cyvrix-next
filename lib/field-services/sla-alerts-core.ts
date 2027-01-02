/**
 * Pure rules for external SLA alerts: which unmet targets warrant a message,
 * and the stable dedupe key that stops the daily or manual check repeating one.
 */
import type { SlaTargetKey, SlaTargetState, SlaTargetStatus } from "./sla-core";

export type SlaAlertState = "due_soon" | "breached";
export type SlaAlert = {
  targetKey: SlaTargetKey;
  targetLabel: string;
  state: SlaAlertState;
  dueAt: Date;
  minutesLate: number;
};

/** Only unmet targets in the warning lead time or already breached. Met targets never alert. */
export function slaAlertsFromStatuses(targets: SlaTargetStatus[]): SlaAlert[] {
  return targets
    .filter((t) => !t.metAt && (t.state === "due_soon" || t.state === "breached"))
    .map((t) => ({
      targetKey: t.key,
      targetLabel: t.label,
      state: t.state as SlaAlertState,
      dueAt: t.dueAt,
      minutesLate: t.minutesLate,
    }));
}

export const slaAlertDedupeKey = (jobId: string, targetKey: string, state: SlaAlertState, userId: string) =>
  `sla_alert:${jobId}:${targetKey}:${state}:${userId}`;

/** A warning that has since become a breach is not sent late; the breach alert takes over. */
export function slaAlertStillApplies(current: SlaTargetState, alertState: SlaAlertState): boolean {
  return alertState === "breached" ? current === "breached" : current === "due_soon";
}
