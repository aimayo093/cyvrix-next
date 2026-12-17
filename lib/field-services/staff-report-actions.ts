"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { saveReportField, setReportFieldActive } from "./report-forms";
import type { Staff } from "./jobs";

const HOME = "/admin/field-services";
const text = (fd: FormData, key: string, max = 2000) => {
  const v = fd.get(key);
  return typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim().slice(0, max) : "";
};
const go = (path: string, status: "success" | "error", message: string): never =>
  redirect(`${path}${path.includes("?") ? "&" : "?"}status=${status}&message=${encodeURIComponent(message)}`);

async function staffMember(): Promise<Staff> {
  const user = await requireAdmin();
  return { id: user.id, role: user.role };
}

export async function saveReportFieldAction(fd: FormData) {
  const staff = await staffMember();
  const id = text(fd, "fieldId", 64) || undefined;
  const options = text(fd, "options", 4000).split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
  const result = await saveReportField(staff, {
    key: text(fd, "fieldKey", 41), label: text(fd, "label", 160), kind: text(fd, "kind", 20),
    required: ["on", "1", "yes"].includes(String(fd.get("required") ?? "")),
    options, helpText: text(fd, "helpText", 500) || null, sortOrder: Number(text(fd, "sortOrder", 6) || "0"),
    serviceId: text(fd, "serviceId", 64) || null, serviceCategory: text(fd, "serviceCategory", 80) || null,
  }, id);
  if (!result.ok) return go(`${HOME}?tab=services`, "error", result.reason);
  go(`${HOME}?tab=services`, "success", "Report form field saved.");
}

export async function setReportFieldActiveAction(fd: FormData) {
  const staff = await staffMember();
  const result = await setReportFieldActive(staff, text(fd, "fieldId", 64), text(fd, "active", 5) === "yes");
  if (!result.ok) return go(`${HOME}?tab=services`, "error", result.reason);
  go(`${HOME}?tab=services`, "success", "Report form field updated.");
}
