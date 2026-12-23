"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import type { Staff } from "./jobs";
import { disableDestructiveRetention, enableDestructiveRetention, placeLegalHold, releaseLegalHold, runRetention, saveRetentionSettings } from "./retention";
import type { RetentionSettingsFacts } from "./retention-core";

const HOME = "/admin/field-services?tab=retention";
const text = (fd: FormData, key: string, max = 2000) => {
  const v = fd.get(key);
  return typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, " ").trim().slice(0, max) : "";
};
const number = (fd: FormData, key: string) => {
  const raw = text(fd, key, 12);
  return /^\d+$/.test(raw) ? Number(raw) : NaN;
};
const go = (status: "success" | "error", message: string): never =>
  redirect(`${HOME}&status=${status}&message=${encodeURIComponent(message)}`);
async function staffMember(): Promise<Staff> {
  const user = await requireAdmin();
  return { id: user.id, role: user.role };
}

export async function saveRetentionSettingsAction(fd: FormData) {
  const staff = await staffMember();
  const input: RetentionSettingsFacts = {
    workRecordsYears: number(fd, "workRecordsYears"),
    accountingYears: number(fd, "accountingYears"),
    accountingYearEndMonth: number(fd, "accountingYearEndMonth"),
    accountingYearEndDay: number(fd, "accountingYearEndDay"),
    photoMonths: number(fd, "photoMonths"),
    locationDays: number(fd, "locationDays"),
    applicationMonths: number(fd, "applicationMonths"),
    unconfirmedDays: number(fd, "unconfirmedDays"),
    destructiveDeletionEnabled: false,
  };
  const result = await saveRetentionSettings(staff, input);
  if (!result.ok) go("error", result.reason);
  go("success", "Retention settings saved.");
}

export async function runRetentionDryRunAction() {
  const staff = await staffMember();
  const result = await runRetention({ mode: "dry_run", trigger: "admin", actorId: staff.id });
  if (!result.ok) return go("error", result.reason);
  const s = result.summary;
  if (s.failures > 0) go("error", `Dry run finished with ${s.failures} failure(s). Review the run below.`);
  go(
    "success",
    `Dry run complete: ${s.jobsDue} job(s), ${s.photosDue} photo(s), ${s.invoicesDue} invoice(s), ${s.workOrdersDue} work order(s) and ${s.locationsDue} location record(s) would be processed; ${s.jobsHeld + s.workOrdersHeld} held.`
  );
}

export async function enableDestructiveRetentionAction(fd: FormData) {
  const staff = await staffMember();
  const result = await enableDestructiveRetention(staff, text(fd, "confirmation", 120));
  if (!result.ok) go("error", result.reason);
  go("success", "Destructive retention deletion enabled. The daily job will now apply the policy.");
}

export async function disableDestructiveRetentionAction() {
  const staff = await staffMember();
  const result = await disableDestructiveRetention(staff);
  if (!result.ok) go("error", result.reason);
  go("success", "Destructive retention deletion disabled. The daily job will only run dry-run checks.");
}

export async function placeLegalHoldAction(fd: FormData) {
  const staff = await staffMember();
  const result = await placeLegalHold(staff, {
    scope: text(fd, "scope", 40),
    targetId: text(fd, "targetId", 64) || null,
    category: text(fd, "category", 40),
    reason: text(fd, "reason", 500),
    note: text(fd, "note", 2000) || null,
  });
  if (!result.ok) go("error", result.reason);
  go("success", "Legal hold placed. Matching records will not be automatically deleted or anonymised.");
}

export async function releaseLegalHoldAction(fd: FormData) {
  const staff = await staffMember();
  const result = await releaseLegalHold(staff, text(fd, "holdId", 64), text(fd, "releaseReason", 500));
  if (!result.ok) go("error", result.reason);
  go("success", "Legal hold released. The daily job can process the records on its next run.");
}
