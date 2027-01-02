"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import type { Verdict } from "./core";
import { createAgreementDraft, publishAgreement, retireAgreement, updateAgreementDraft } from "./service";

/** Agreement wording is supplied by CYVRIX staff; these actions only manage its versions. */

const HOME = "/admin/field-services?tab=agreements";
const go = (status: "success" | "error", message: string): never =>
  redirect(`${HOME}&status=${status}&message=${encodeURIComponent(message)}`);
const text = (fd: FormData, key: string, max: number, multiline = false) => {
  const v = fd.get(key);
  if (typeof v !== "string") return "";
  const cleaned = multiline ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "") : v.replace(/[\u0000-\u001f\u007f]+/g, " ");
  return cleaned.trim().slice(0, max);
};

async function reviewer() {
  const user = await requireAdmin();
  return { id: user.id, role: user.role };
}

const done = (result: Verdict, message: string): never => go(result.ok ? "success" : "error", result.ok ? message : result.reason);

export async function createAgreementDraftAction(fd: FormData) {
  const who = await reviewer();
  const result = await createAgreementDraft(who, {
    key: text(fd, "key", 64),
    title: text(fd, "title", 160),
    body: text(fd, "body", 20000, true),
    required: fd.get("required") === "on",
  });
  done(result, "Agreement draft saved.");
}

export async function updateAgreementDraftAction(fd: FormData) {
  const who = await reviewer();
  done(
    await updateAgreementDraft(who, text(fd, "agreementId", 64), {
      title: text(fd, "title", 160),
      body: text(fd, "body", 20000, true),
      required: fd.get("required") === "on",
    }),
    "Agreement draft updated."
  );
}

export async function publishAgreementAction(fd: FormData) {
  const who = await reviewer();
  done(await publishAgreement(who, text(fd, "agreementId", 64)), "Agreement published. Engineers are asked to accept this version.");
}

export async function retireAgreementAction(fd: FormData) {
  const who = await reviewer();
  done(await retireAgreement(who, text(fd, "agreementId", 64)), "Agreement retired. Existing acceptances are kept.");
}
