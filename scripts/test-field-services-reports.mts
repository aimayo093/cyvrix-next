/**
 * Configurable report form rules, answer validation and customer signatures.
 * Run with: npm run test:field-services-reports
 */
import {
  cleanReportAnswers, reportAnswerEntries, reportFieldKey, reportFieldKindLabel, reportFieldProblems,
  resolveReportFields, signatureProblem, type ReportFieldInput,
} from "../lib/field-services/report-forms-core";

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else failed += 1;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
}

const field = (over: Partial<ReportFieldInput> = {}): ReportFieldInput => ({
  key: "serial_numbers", label: "Serial numbers", kind: "text", required: false, options: [], helpText: null,
  sortOrder: 10, serviceId: null, serviceCategory: null, ...over,
});

console.log("\n  Report form fields");
{
  check("a valid field passes", reportFieldProblems(field()), []);
  check("bad keys, kinds and select options are named", [
    reportFieldProblems(field({ key: "Bad Key" })).length > 0,
    reportFieldProblems(field({ key: "1abc" })).length > 0,
    reportFieldProblems(field({ kind: "magic" })).length > 0,
    reportFieldProblems(field({ kind: "select", options: [] })).length > 0,
    reportFieldProblems(field({ kind: "text", options: ["x"] })).length > 0,
    reportFieldProblems(field({ serviceId: "s", serviceCategory: "Network" })).length > 0,
    reportFieldProblems(field({ kind: "select", options: ["a", "A"] })).length > 0,
  ], [true, true, true, true, true, true, true]);
  check("field keys and labels are friendly", [reportFieldKey("Serial Numbers!"), reportFieldKindLabel("select"), reportFieldKindLabel("unknown")], ["serial_numbers", "Choose from a list", "unknown"]);
  const fields = [
    { id: "g", key: "site_clean", label: "Site left clean", kind: "checkbox", required: false, options: [], helpText: null, sortOrder: 1, serviceId: null, serviceCategory: null },
    { id: "c", key: "serial_numbers", label: "Serial numbers (category)", kind: "text", required: false, options: [], helpText: null, sortOrder: 2, serviceId: null, serviceCategory: "Network engineering" },
    { id: "s", key: "serial_numbers", label: "Serial numbers (service)", kind: "text", required: true, options: [], helpText: null, sortOrder: 3, serviceId: "svc-1", serviceCategory: null },
    { id: "other", key: "rack", label: "Rack number", kind: "text", required: false, options: [], helpText: null, sortOrder: 1, serviceId: "svc-2", serviceCategory: null },
    { id: "off", key: "retired", label: "Retired", kind: "text", required: false, options: [], helpText: null, sortOrder: 0, serviceId: "svc-1", serviceCategory: null, active: false },
  ];
  const forJob = resolveReportFields(fields, { serviceId: "svc-1", serviceCategory: "Network engineering" });
  check("service-specific fields override category and global fields with the same key", [forJob.map((f) => f.id), forJob.find((f) => f.key === "serial_numbers")?.required], [["g", "s"], true]);
  const categoryOnly = resolveReportFields(fields, { serviceId: "svc-3", serviceCategory: "Network engineering" });
  check("category and global fields apply when no service field matches", categoryOnly.map((f) => f.id), ["g", "c"]);
  const globalOnly = resolveReportFields(fields, {});
  check("global fields apply everywhere; inactive fields never do", [globalOnly.map((f) => f.id), resolveReportFields(fields, { serviceId: "svc-1", serviceCategory: "Network engineering" }).some((f) => f.id === "off")], [["g"], false]);
}

console.log("\n  Answers and signatures");
{
  const fields = [
    { key: "serial", label: "Serial number", kind: "text", required: true, options: [] },
    { key: "cable_m", label: "Cable length (m)", kind: "number", required: false, options: [] },
    { key: "tested_on", label: "Date tested", kind: "date", required: false, options: [] },
    { key: "clean", label: "Site left clean", kind: "checkbox", required: true, options: [] },
    { key: "result", label: "Result", kind: "select", required: true, options: ["Pass", "Fail"] },
  ];
  const good = cleanReportAnswers(fields, { serial: "  ABC123  ", cable_m: "12.5", tested_on: "2026-12-17", clean: "on", result: "Pass", unknown: "discard me" });
  check("valid answers are cleaned and unknown keys discarded", good, { ok: true, answers: { serial: "ABC123", cable_m: "12.5", tested_on: "2026-12-17", clean: true, result: "Pass" } });
  const missing = cleanReportAnswers(fields, { cable_m: "12.5", result: "Pass" });
  check("required fields and invalid values are named", missing.ok ? [] : missing.problems, [
    "Serial number is required.", "Site left clean must be ticked.",
  ]);
  const missingSelect = cleanReportAnswers(fields, { serial: "ABC", clean: "on" });
  check("a missing required select is named", missingSelect.ok ? [] : missingSelect.problems, ["Result is required."]);
  const invalid = cleanReportAnswers(fields, { serial: "ABC", cable_m: "twelve", tested_on: "2026-02-30", clean: true, result: "Maybe" });
  check("bad number, date and option are refused", invalid.ok ? [] : invalid.problems, ["Cable length (m) must be a number.", "Date tested must be a valid date.", "Choose a listed option for Result."]);
  check("boolean false checkboxes stay false for required checking", cleanReportAnswers([{ key: "agree", label: "Agree", kind: "checkbox", required: true, options: [] }], { agree: "no" }), { ok: false, problems: ["Agree must be ticked."] });
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZbGQAAAAASUVORK5CYII=";
  check("a valid signature PNG is accepted only with a name", [signatureProblem("Sam Jones", png), signatureProblem("", png), signatureProblem("Sam Jones", null)], [null, "Enter the name of the person who signed, or remove the signature.", null]);
  check("non-PNG, forged magic and oversized signatures are refused", [
    /PNG image/.test(signatureProblem("Sam", "data:image/jpeg;base64,/9j/4AAQ") ?? ""),
    /PNG image/.test(signatureProblem("Sam", "data:image/png;base64,aGVsbG8=") ?? ""),
    /too large/.test(signatureProblem("Sam", `data:image/png;base64,${"A".repeat(180_001)}`) ?? ""),
  ], [true, true, true]);
  check("stored answers only expose strings and booleans", reportAnswerEntries({ a: "x", b: true, c: { nested: 1 }, d: 7 }), { a: "x", b: true });
}

console.log(`\n  ${passed} passed, ${failed} failed\n`);
if (failed) process.exit(1);
