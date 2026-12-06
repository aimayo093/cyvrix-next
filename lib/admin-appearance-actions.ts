"use server";

import { cookies } from "next/headers";
import { requireAdmin } from "@/lib/auth";
import {
  appearanceCookieName,
  parseAppearance,
  serialiseAppearance,
  type AppearancePreferences,
} from "@/lib/admin-appearance";

const ONE_YEAR = 60 * 60 * 24 * 365;

/**
 * Save the signed-in administrator's appearance preferences.
 *
 * The cookie name includes the user id, so two administrators sharing a
 * browser do not overwrite each other's theme. The value is the validated,
 * normalised preference object, not the client's raw JSON. It is per browser,
 * not synced across devices; the admin has no preference table to extend.
 */
export async function saveAppearancePreferences(input: unknown): Promise<{
  ok: true;
  preferences: AppearancePreferences;
}> {
  const user = await requireAdmin();
  const preferences = parseAppearance(JSON.stringify(input ?? {}));
  const store = await cookies();
  store.set(appearanceCookieName(user.id), serialiseAppearance(preferences), {
    path: "/admin",
    maxAge: ONE_YEAR,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    httpOnly: true,
    priority: "low",
  });
  return { ok: true, preferences };
}

/** Remove the saved preference; the next render uses the defaults. */
export async function clearAppearancePreferences(): Promise<{ ok: true }> {
  const user = await requireAdmin();
  const store = await cookies();
  store.delete(appearanceCookieName(user.id));
  return { ok: true };
}
