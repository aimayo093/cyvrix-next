"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { breachedPasswordProblem } from "@/lib/breached-passwords";
import { clearSession, currentSessionId } from "@/lib/auth";
import { sendVerificationEmail } from "@/lib/email-verification";
import { legalVersionHash } from "@/lib/legal-notices-core";
import { newPasswordProblem } from "@/lib/password-reset-core";
import { enforcePublicSubmissionRateLimit, enforceRateLimit, RateLimitError } from "@/lib/rate-limit";
import { SITE_URL } from "@/lib/structured-data";
import {
  DAYS,
  ENGAGEMENT_PREFERENCES,
  normalisePhone,
  postcodeDistrict,
  poundsToPence,
  SKILL_LEVELS,
  type DayKey,
  type SkillLevel,
  type Verdict,
} from "./core";
import { forgetPushOnSignOut } from "./push";
import { drainQuietly } from "./outbox";
import { londonToUtc } from "./jobs-core";
import {
  acceptAgreement,
  addCertification,
  addLeave,
  addReference,
  recordAppEvent,
  registerEngineer,
  removeCertification,
  removeLeave,
  removeReference,
  respondInterview,
  saveCoverage,
  saveProfessional,
  savePushPrefs,
  saveSkills,
  saveTerms,
  setAccepting,
  setReminders,
  submitApplication,
  withdrawApplication,
  withdrawDocument,
} from "./service";
import { currentPrivacyText, recruitmentClosedReason, requireEngineer, SIGN_IN_PATH } from "./session";

/** What engineers and applicants can do. Every action checks the session itself; the page that shows the form is not trusted. */

const APP = "/engineer-app";
const go = (path: string, status: "success" | "error", message: string): never =>
  redirect(`${path}?status=${status}&message=${encodeURIComponent(message)}`);
const text = (fd: FormData, key: string) => {
  const v = fd.get(key);
  return typeof v === "string" ? v.trim() : "";
};
const on = (fd: FormData, key: string) => fd.get(key) === "on";
/** One line of plain text: no control characters or markup. */
const plain = (max: number) =>
  z
    .string()
    .transform((s) => s.replace(/[\u0000-\u001f\u007f<>]+/g, " ").replace(/\s+/g, " ").trim())
    .pipe(z.string().max(max));
const paragraph = (max: number) =>
  z
    .string()
    .transform((s) => s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f<>]+/g, " ").trim())
    .pipe(z.string().max(max));
const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form and try again.";

// ── Registration ───────────────────────────────────────────────────────────

const registration = z.object({
  name: plain(120).pipe(z.string().min(2, "Enter your full name.")),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address.")),
  phone: z.string(),
});

export type RegisterState = { error: string | null; values: { name: string; email: string; phone: string } };

export async function register(_previous: RegisterState, fd: FormData): Promise<RegisterState> {
  const values = { name: text(fd, "name").slice(0, 120), email: text(fd, "email").slice(0, 254), phone: text(fd, "phone").slice(0, 40) };
  const refuse = (error: string): RegisterState => ({ error, values });

  if (await recruitmentClosedReason()) return refuse("Registration is not open at the moment.");
  const parsed = registration.safeParse(values);
  if (!parsed.success) return refuse(firstIssue(parsed.error));
  const phone = normalisePhone(parsed.data.phone);
  if (!phone) return refuse("Enter a phone number, with the area code or country code.");
  if (!on(fd, "privacy")) return refuse("Please read the privacy policy and tick the box to continue.");

  const password = fd.get("password");
  const weak = newPasswordProblem(password, fd.get("confirm"));
  if (weak) return refuse(weak);

  // A field people never see. Something filled it in, so answer as if it worked.
  if (text(fd, "company_website")) redirect(`${APP}/register?sent=1`);

  try {
    await enforcePublicSubmissionRateLimit("engineer-register", parsed.data.email, await headers(), { ipLimit: 5, emailLimit: 3, windowMs: 3_600_000 });
  } catch (error) {
    if (error instanceof RateLimitError) return refuse("Too many registrations from here. Please wait an hour and try again.");
    throw error;
  }
  const breached = await breachedPasswordProblem(String(password));
  if (breached) return refuse(breached);

  await registerEngineer({
    name: parsed.data.name,
    email: parsed.data.email,
    phone,
    password: String(password),
    privacyVersionHash: legalVersionHash(await currentPrivacyText()),
  });
  // After the response, so the reply never waits on a mail server.
  after(drainQuietly);
  redirect(`${APP}/register?sent=1`);
}

export async function resendConfirmation() {
  const { user, profile } = await requireEngineer();
  if (profile.User.emailVerified) redirect(APP);
  try {
    await enforceRateLimit(`engineer-confirm:${user.id}`, { limit: 3, windowMs: 3_600_000 });
  } catch (error) {
    if (error instanceof RateLimitError) go(APP, "error", "We have sent several links already. Check your junk folder, or try again in an hour.");
    throw error;
  }
  const sent = await sendVerificationEmail(user.id, SITE_URL);
  if (!sent.ok) go(APP, "error", "The email could not be sent just now. Please try again in a few minutes.");
  go(APP, "success", "We have sent a new link. The earlier one no longer works.");
}

export async function engineerSignOut() {
  const sessionId = await currentSessionId();
  // Ending the session stops notifications by itself, so a problem here must not keep anyone signed in.
  if (sessionId) await forgetPushOnSignOut(sessionId).catch(() => {});
  await clearSession();
  redirect(SIGN_IN_PATH);
}

// ── The application ────────────────────────────────────────────────────────

const section = (key: string) => `${APP}/application/${key}`;

/** Saves one part and returns to the overview, or stays put with the reason. */
function finish(key: string, result: Verdict, saved: string): never {
  if (!result.ok) return go(section(key), "error", result.reason);
  return go(`${APP}/application`, "success", saved);
}

const professional = z.object({
  professionalTitle: plain(100).pipe(z.string().min(2, "Enter your job title.")),
  yearsExperience: z.coerce.number("Enter your years of experience as a number.").int("Enter whole years.").min(0).max(60, "Enter years between 0 and 60."),
  summary: paragraph(2000).pipe(z.string().min(40, "Write a little more about your work: at least 40 characters.")),
});

export async function saveProfessionalAction(fd: FormData) {
  const { user } = await requireEngineer();
  if (!text(fd, "yearsExperience")) go(section("professional"), "error", "Enter your years of experience as a number.");
  const parsed = professional.safeParse({
    professionalTitle: text(fd, "professionalTitle"),
    yearsExperience: text(fd, "yearsExperience"),
    summary: text(fd, "summary"),
  });
  if (!parsed.success) return go(section("professional"), "error", firstIssue(parsed.error));
  finish("professional", await saveProfessional(user.id, parsed.data), "Your experience is saved.");
}

export async function saveSkillsAction(fd: FormData) {
  const { user } = await requireEngineer();
  const skills: { skillId: string; level: SkillLevel }[] = [];
  for (const [key, value] of fd.entries()) {
    if (!key.startsWith("skill:") || typeof value !== "string" || !value) continue;
    const skillId = key.slice("skill:".length);
    if (!z.uuid().safeParse(skillId).success || !Object.hasOwn(SKILL_LEVELS, value)) return go(section("skills"), "error", "Reload the page and try again.");
    skills.push({ skillId, level: value as SkillLevel });
  }
  const result = await saveSkills(user.id, skills);
  go(section("skills"), result.ok ? "success" : "error", result.ok ? "Your skills are saved." : result.reason);
}

const date = (raw: string): Date | null | "invalid" => {
  if (!raw) return null;
  const d = new Date(`${raw}T00:00:00Z`);
  // Refuses dates that do not exist (2026-02-31) rather than letting them roll over.
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(raw) ? d : "invalid";
};

export async function addCertificationAction(fd: FormData) {
  const { user } = await requireEngineer();
  const fail = (m: string) => go(section("skills"), "error", m);
  const parsed = z
    .object({
      name: plain(120).pipe(z.string().min(2, "Enter the certification's name.")),
      issuer: plain(120).pipe(z.string().min(2, "Enter who issued it.")),
      reference: plain(120),
    })
    .safeParse({ name: text(fd, "name"), issuer: text(fd, "issuer"), reference: text(fd, "reference") });
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const issuedOn = date(text(fd, "issuedOn"));
  const expiresOn = date(text(fd, "expiresOn"));
  if (issuedOn === "invalid" || expiresOn === "invalid") return fail("Check the dates: one of them does not exist.");
  if (issuedOn && expiresOn && expiresOn < issuedOn) return fail("The expiry date is before the issue date.");
  const result = await addCertification(user.id, { name: parsed.data.name, issuer: parsed.data.issuer, reference: parsed.data.reference || null, issuedOn, expiresOn });
  go(section("skills"), result.ok ? "success" : "error", result.ok ? "Certification added. It shows as unverified until we have checked it." : result.reason);
}

export async function removeCertificationAction(fd: FormData) {
  const { user } = await requireEngineer();
  const result = await removeCertification(user.id, text(fd, "id"));
  go(section("skills"), result.ok ? "success" : "error", result.ok ? "Certification removed." : result.reason);
}

export async function addReferenceAction(fd: FormData) {
  const { user } = await requireEngineer();
  const fail = (m: string) => go(section("references"), "error", m);
  const parsed = z
    .object({
      name: plain(120).pipe(z.string().min(2, "Enter the referee's name.")),
      organisation: plain(160).pipe(z.string().min(2, "Enter where they work.")),
      relationship: plain(80).pipe(z.string().min(2, "Say how they know your work.")),
    })
    .safeParse({ name: text(fd, "name"), organisation: text(fd, "organisation"), relationship: text(fd, "relationship") });
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const rawEmail = text(fd, "email");
  const rawPhone = text(fd, "phone");
  const email = rawEmail ? z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address, or leave it blank.")).safeParse(rawEmail) : null;
  if (email && !email.success) return fail(firstIssue(email.error));
  const phone = rawPhone ? normalisePhone(rawPhone) : null;
  if (rawPhone && !phone) return fail("Enter a valid phone number, or leave it blank.");
  if (!email?.success && !phone) return fail("Give an email address or a phone number for the reference.");
  const result = await addReference(user.id, {
    ...parsed.data,
    email: email?.success ? email.data : null,
    phone,
  });
  go(section("references"), result.ok ? "success" : "error", result.ok ? "Reference added. It shows as not checked yet." : result.reason);
}

export async function removeReferenceAction(fd: FormData) {
  const { user } = await requireEngineer();
  const result = await removeReference(user.id, text(fd, "id"));
  go(section("references"), result.ok ? "success" : "error", result.ok ? "Reference removed." : result.reason);
}

export async function acceptAgreementAction(fd: FormData) {
  const { user } = await requireEngineer();
  if (!on(fd, "agree")) return go(section("agreements"), "error", "Tick the box to confirm you have read and accept the agreement.");
  const result = await acceptAgreement(user.id, text(fd, "agreementId"));
  go(section("agreements"), result.ok ? "success" : "error", result.ok ? "Agreement accepted. A record of this is kept on your application." : result.reason);
}

export async function respondInterviewAction(fd: FormData) {
  const { user } = await requireEngineer();
  const answer = text(fd, "answer");
  if (answer !== "accept" && answer !== "decline") return go("/engineer-app/interviews", "error", "Choose whether to accept or decline the interview.");
  const accept = answer === "accept";
  const result = await respondInterview(user.id, text(fd, "id"), accept);
  if (result.ok) after(drainQuietly);
  go("/engineer-app/interviews", result.ok ? "success" : "error", result.ok ? (accept ? "Interview confirmed. It is now booked." : "Interview declined.") : result.reason);
}

export async function saveCoverageAction(fd: FormData) {
  const { user } = await requireEngineer();
  const fail = (m: string) => go(section("coverage"), "error", m);
  const town = plain(80).pipe(z.string().min(2)).safeParse(text(fd, "town"));
  if (!town.success) return fail("Enter your town or city.");
  const district = postcodeDistrict(text(fd, "postcode"));
  if (!district) return fail("Enter a UK postcode, or just its first half (for example SA11).");
  const radius = z.coerce.number().int().min(1).max(500).safeParse(text(fd, "travelRadiusMiles"));
  if (!radius.success) return fail("Enter how many miles you will travel, between 1 and 500.");
  const days = fd.getAll("days").filter((d): d is DayKey => typeof d === "string" && Object.hasOwn(DAYS, d));
  if (days.length === 0) return fail("Choose at least one day you work.");
  const from = text(fd, "from");
  const to = text(fd, "to");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(from) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(to) || from >= to) return fail("Your finish time must be after your start time.");
  finish(
    "coverage",
    await saveCoverage(user.id, {
      town: town.data,
      postcodeDistrict: district,
      travelRadiusMiles: radius.data,
      ownTransport: on(fd, "ownTransport"),
      overnightTravel: on(fd, "overnightTravel"),
      availability: { days, from, to, nights: on(fd, "nights"), emergency: on(fd, "emergency") },
    }),
    "Where and when you work is saved."
  );
}

export async function addLeaveAction(fd: FormData) {
  const { user } = await requireEngineer();
  const fail = (m: string) => go(section("coverage"), "error", m);
  const from = londonToUtc(text(fd, "leaveFrom"));
  const to = londonToUtc(text(fd, "leaveTo"));
  if (!from || !to) return fail("Check the leave start and end date and time.");
  const note = text(fd, "note").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 120) || null;
  finish("coverage", await addLeave(user.id, { from: from.toISOString(), to: to.toISOString(), note }), "Leave period added.");
}

export async function removeLeaveAction(fd: FormData) {
  const { user } = await requireEngineer();
  const result = await removeLeave(user.id, text(fd, "id"));
  go(section("coverage"), result.ok ? "success" : "error", result.ok ? "Leave period removed." : result.reason);
}

export async function setAcceptingAction(fd: FormData) {
  const { user } = await requireEngineer();
  const result = await setAccepting(user.id, text(fd, "accepting") === "yes");
  if (!result.ok) go(APP, "error", result.reason);
  // Back to the page without any message still in its address.
  redirect(APP);
}

export async function saveTermsAction(fd: FormData) {
  const { user } = await requireEngineer();
  const fail = (m: string) => go(section("terms"), "error", m);
  const preference = text(fd, "engagementPreference");
  if (!Object.hasOwn(ENGAGEMENT_PREFERENCES, preference)) return fail("Choose how you would like to be engaged.");
  const hourly = poundsToPence(text(fd, "expectedHourly"));
  const daily = poundsToPence(text(fd, "expectedDaily"));
  if (hourly === "invalid" || daily === "invalid") return fail("Enter rates as an amount in pounds, for example 25 or 25.50.");
  const companyNumber = text(fd, "companyNumber").toUpperCase().replace(/\s+/g, "");
  if (companyNumber && !/^([0-9]{8}|[A-Z]{2}[0-9]{6})$/.test(companyNumber)) return fail("A company number is 8 characters, for example 01234567 or SC123456.");
  const business = plain(160).safeParse(text(fd, "businessName"));
  if (!business.success) return fail("That business name is too long.");
  finish(
    "terms",
    await saveTerms(user.id, {
      engagementPreference: preference,
      expectedHourlyPence: hourly,
      expectedDailyPence: daily,
      vatRegistered: on(fd, "vatRegistered"),
      businessName: business.data || null,
      companyNumber: companyNumber || null,
    }),
    "How you want to work is saved."
  );
}

export async function withdrawDocumentAction(fd: FormData) {
  const { user } = await requireEngineer();
  const result = await withdrawDocument(user.id, text(fd, "id"));
  go(section("documents"), result.ok ? "success" : "error", result.ok ? "The document has been deleted." : result.reason);
}

export async function submitApplicationAction() {
  const { user } = await requireEngineer();
  const result = await submitApplication(user.id);
  if (!result.ok) return go(`${APP}/application`, "error", result.reason);
  after(drainQuietly);
  go(APP, "success", "Your application has been submitted. A person will review it and email you.");
}

export async function withdrawApplicationAction(fd: FormData) {
  const { user } = await requireEngineer();
  if (!on(fd, "confirm")) return go(`${APP}/profile`, "error", "Tick the box to confirm you want to withdraw.");
  const result = await withdrawApplication(user.id);
  go(`${APP}/profile`, result.ok ? "success" : "error", result.ok ? "Your application has been withdrawn." : result.reason);
}

// ── The app itself ─────────────────────────────────────────────────────────

export async function savePushPrefsAction(fd: FormData) {
  const { user } = await requireEngineer();
  const categories = fd.getAll("category").filter((value): value is string => typeof value === "string");
  const result = await savePushPrefs(user.id, categories);
  go(`${APP}/profile`, result.ok ? "success" : "error", result.ok ? "Notification choices saved." : result.reason);
}

export async function setRemindersAction(fd: FormData) {
  const { user } = await requireEngineer();
  const off = text(fd, "off") === "true";
  await setReminders(user.id, off);
  go(`${APP}/profile`, "success", off ? "Installation reminders are off." : "Installation reminders are on.");
}

/** Called by the app when the browser says it was installed, or it is running as an installed app. */
export async function reportAppEvent(event: "installed" | "standalone"): Promise<void> {
  if (event !== "installed" && event !== "standalone") return;
  const { user } = await requireEngineer();
  await recordAppEvent(user.id, event);
}
