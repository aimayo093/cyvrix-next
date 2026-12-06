"use client";

import * as React from "react";
import {
  DEFAULT_APPEARANCE,
  appearanceStyle,
  parseAppearance,
  type AppearancePreferences,
} from "@/lib/admin-appearance";
import { saveAppearancePreferences } from "@/lib/admin-appearance-actions";

type AdminAppearanceContextValue = {
  preferences: AppearancePreferences;
  saved: AppearancePreferences;
  dirty: boolean;
  saving: boolean;
  savedAt: number | null;
  error: string | null;
  setPreference: <K extends keyof AppearancePreferences>(key: K, value: AppearancePreferences[K]) => void;
  setPreferences: (next: AppearancePreferences) => void;
  save: (next?: AppearancePreferences) => Promise<boolean>;
  cancel: () => void;
  reset: () => void;
};

const AdminAppearanceContext = React.createContext<AdminAppearanceContextValue | null>(null);

function same(a: AppearancePreferences, b: AppearancePreferences) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Owns the live appearance draft for the admin. The server layout supplies the
 * cookie-backed initial value, so the first paint is already in the right
 * palette and there is no flash. Changes apply immediately through CSS custom
 * properties; Save writes the user's cookie.
 */
export function AdminAppearanceProvider({
  initial,
  children,
}: {
  initial: AppearancePreferences;
  children: React.ReactNode;
}) {
  const [preferences, setPreferencesState] = React.useState<AppearancePreferences>(initial);
  const [saved, setSaved] = React.useState<AppearancePreferences>(initial);
  const [saving, setSaving] = React.useState(false);
  const [savedAt, setSavedAt] = React.useState<number | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const setPreferences = React.useCallback((next: AppearancePreferences) => {
    setError(null);
    setPreferencesState(parseAppearance(JSON.stringify(next)));
  }, []);

  const setPreference = React.useCallback(
    <K extends keyof AppearancePreferences>(key: K, value: AppearancePreferences[K]) => {
      setPreferencesState((current) => ({ ...current, [key]: value }));
      setError(null);
    },
    [],
  );

  const save = React.useCallback(
    async (next?: AppearancePreferences) => {
      const value = next ?? preferences;
      setSaving(true);
      setError(null);
      try {
        const result = await saveAppearancePreferences(value);
        setPreferencesState(result.preferences);
        setSaved(result.preferences);
        setSavedAt(Date.now());
        return true;
      } catch {
        setError("Your appearance settings could not be saved. Try again.");
        return false;
      } finally {
        setSaving(false);
      }
    },
    [preferences],
  );

  const cancel = React.useCallback(() => {
    setPreferencesState(saved);
    setError(null);
  }, [saved]);

  const reset = React.useCallback(() => {
    setPreferencesState(DEFAULT_APPEARANCE);
    setError(null);
  }, []);

  const dirty = !same(preferences, saved);
  const value = React.useMemo<AdminAppearanceContextValue>(
    () => ({
      preferences,
      saved,
      dirty,
      saving,
      savedAt,
      error,
      setPreference,
      setPreferences,
      save,
      cancel,
      reset,
    }),
    [preferences, saved, dirty, saving, savedAt, error, setPreference, setPreferences, save, cancel, reset],
  );

  return (
    <AdminAppearanceContext.Provider value={value}>
      <div
        className="admin-shell h-screen overflow-hidden"
        data-admin-mode={preferences.mode}
        data-palette={preferences.palette}
        data-density={preferences.density}
        data-reduced-motion={preferences.reducedMotion ? "true" : "false"}
        style={appearanceStyle(preferences)}
      >
        {children}
      </div>
    </AdminAppearanceContext.Provider>
  );
}

export function useAdminAppearance(): AdminAppearanceContextValue {
  const context = React.useContext(AdminAppearanceContext);
  if (!context) throw new Error("useAdminAppearance must be used inside AdminAppearanceProvider");
  return context;
}
