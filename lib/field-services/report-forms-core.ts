/**
 * Configurable service report forms and customer signature validation.
 * Pure rules, tested without a database.
 */

export const REPORT_FIELD_KINDS = {
  text: "Short text",
  textarea: "Long text",
  number: "Number",
  date: "Date",
  checkbox: "Yes / no",
  select: "Choose from a list",
} as const;
export type ReportFieldKind = keyof typeof REPORT_FIELD_KINDS;
export const reportFieldKindLabel = (kind: string) => (Object.hasOwn(REPORT_FIELD_KINDS, kind) ? REPORT_FIELD_KINDS[kind as ReportFieldKind] : kind);

export type ReportFieldInput = {
  key: string;
  label: string;
  kind: string;
  required: boolean;
  options: string[];
  helpText: string | null;
  sortOrder: number;
  serviceId: string | null;
  serviceCategory: string | null;
};

export const reportFieldKey = (label: string) =>
  label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^[^a-z]+/, "").slice(0, 41) || "field";

export function reportFieldProblems(f: ReportFieldInput): string[] {
  const out: string[] = [];
  if (!/^[a-z][a-z0-9_]{0,40}$/.test(f.key)) out.push("The field key must start with a lowercase letter and use only lowercase letters, numbers and underscores (up to 41 characters).");
  if (f.label.trim().length < 1 || f.label.trim().length > 160) out.push("Give the field a label of 1 to 160 characters.");
  if (!Object.hasOwn(REPORT_FIELD_KINDS, f.kind)) out.push("Choose a valid field type.");
  if (!Number.isInteger(f.sortOrder) || f.sortOrder < 0 || f.sortOrder > 10_000) out.push("Sort order must be a whole number from 0 to 10,000.");
  if ((f.helpText ?? "").length > 500) out.push("Help text must be 500 characters or fewer.");
  if (f.serviceId && f.serviceCategory) out.push("Scope the field to either a service or a service category, not both.");
  if ((f.serviceCategory ?? "").length > 80) out.push("The service category is too long.");
  const options = f.options.map((o) => o.trim()).filter(Boolean);
  if (f.kind === "select" && options.length === 0) out.push("A choose-from-list field needs at least one option.");
  if (f.kind !== "select" && options.length > 0) out.push("Options only apply to a choose-from-list field.");
  if (options.length > 50) out.push("Use no more than 50 options.");
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) out.push("Each option must be different.");
  if (options.some((o) => o.length > 120)) out.push("Each option must be 120 characters or fewer.");
  return [...new Set(out)];
}

export type ReportFieldView = Pick<ReportFieldInput, "key" | "label" | "kind" | "required" | "options" | "helpText" | "sortOrder"> & { id: string; serviceId: string | null; serviceCategory: string | null };

function scopeScore(f: Pick<ReportFieldInput, "serviceId" | "serviceCategory">): number {
  return (f.serviceId ? 2 : 0) + (f.serviceCategory ? 1 : 0);
}

/**
 * Active fields that apply to a job's service/category. A service-specific
 * field overrides a category field with the same key; a global field is last.
 */
export function resolveReportFields<T extends ReportFieldView & { active?: boolean }>(fields: T[], context: { serviceId?: string | null; serviceCategory?: string | null }): T[] {
  const matches = fields.filter((f) => {
    if (f.active === false) return false;
    if (f.serviceId && f.serviceId !== (context.serviceId ?? null)) return false;
    if (f.serviceCategory && f.serviceCategory !== (context.serviceCategory ?? null)) return false;
    return true;
  });
  const chosen = new Map<string, T>();
  for (const f of matches) {
    const current = chosen.get(f.key);
    if (!current || scopeScore(f) > scopeScore(current)) chosen.set(f.key, f);
  }
  return [...chosen.values()].sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label) || a.key.localeCompare(b.key));
}

export type CleanAnswers = { ok: true; answers: Record<string, string | boolean> } | { ok: false; problems: string[] };

/** Validate and tidy answers against the resolved fields. Unknown keys are discarded. */
export function cleanReportAnswers(fields: Pick<ReportFieldView, "key" | "label" | "kind" | "required" | "options">[], raw: Record<string, unknown>): CleanAnswers {
  const problems: string[] = [];
  const answers: Record<string, string | boolean> = {};
  for (const f of fields) {
    const value = raw[f.key];
    if (f.kind === "checkbox") {
      const checked = value === true || ["on", "true", "1", "yes"].includes(String(value ?? "").trim().toLowerCase());
      if (f.required && !checked) problems.push(`${f.label} must be ticked.`);
      answers[f.key] = checked;
      continue;
    }
    const text = value === null || value === undefined || typeof value === "boolean" ? (typeof value === "boolean" ? String(value) : "") : String(value).replace(/\r\n?/g, "\n").trim();
    if (!text) {
      if (f.required) problems.push(`${f.label} is required.`);
      answers[f.key] = "";
      continue;
    }
    if (text.length > 4000) { problems.push(`${f.label} is too long (4,000 characters maximum).`); continue; }
    if (f.kind === "number") {
      if (!/^-?\d+(\.\d+)?$/.test(text) || !Number.isFinite(Number(text))) { problems.push(`${f.label} must be a number.`); continue; }
    } else if (f.kind === "date") {
      const date = new Date(`${text}T00:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) { problems.push(`${f.label} must be a valid date.`); continue; }
    } else if (f.kind === "select") {
      if (!f.options.includes(text)) { problems.push(`Choose a listed option for ${f.label}.`); continue; }
    }
    answers[f.key] = text;
  }
  return problems.length ? { ok: false, problems } : { ok: true, answers };
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * A signature is optional. When present it must be a small PNG data URL and
 * have the name of the person who signed.
 */
export function signatureProblem(name: string | null, png: string | null | undefined): string | null {
  if (!png) return null;
  if (!name || name.trim().length < 2 || name.trim().length > 120) return "Enter the name of the person who signed, or remove the signature.";
  if (png.length > 180_000) return "That signature image is too large. Clear it and sign again.";
  if (!/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(png)) return "The signature must be a PNG image drawn in the signature box.";
  let bytes: Buffer;
  try {
    bytes = Buffer.from(png.slice("data:image/png;base64,".length), "base64");
  } catch {
    return "The signature image could not be read. Clear it and sign again.";
  }
  if (bytes.length > 130_000) return "That signature image is too large. Clear it and sign again.";
  if (bytes.length < PNG_MAGIC.length || !bytes.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) return "The signature must be a PNG image drawn in the signature box.";
  return null;
}

export function reportAnswerEntries(answers: unknown): Record<string, string | boolean> {
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return {};
  const out: Record<string, string | boolean> = {};
  for (const [k, v] of Object.entries(answers as Record<string, unknown>)) {
    if (typeof v === "string" || typeof v === "boolean") out[k] = v;
  }
  return out;
}
