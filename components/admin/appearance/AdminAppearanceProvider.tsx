"use client";

import * as React from "react";
import {
  DEFAULT_APPEARANCE,
  appearanceStyle,
  parseAppearance,
  type AppearancePreferences,
} from "@/lib/admin-appearance";
import { saveAppearancePreferences, saveSidebarCollapsed as saveSidebarCollapsedAction } from "@/lib/admin-appearance-actions";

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
  saveSidebarCollapsed: (collapsed: boolean) => Promise<boolean>;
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
        // Keep edits made while the request was in flight; only adopt the
        // server-normalised value if the draft has not moved on.
        setPreferencesState((current) => (same(current, value) ? result.preferences : current));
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

  const saveSidebarCollapsed = React.useCallback(async (collapsed: boolean) => {
    try {
      await saveSidebarCollapsedAction(collapsed);
      // The action updates only the sidebar flag in the cookie; keep any
      // staged appearance draft untouched.
      setSaved((current) => ({ ...current, sidebarCollapsed: collapsed }));
      setSavedAt(Date.now());
      return true;
    } catch {
      setError("The sidebar state could not be saved.");
      return false;
    }
  }, []);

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
      saveSidebarCollapsed,
      cancel,
      reset,
    }),
    [preferences, saved, dirty, saving, savedAt, error, setPreference, setPreferences, save, saveSidebarCollapsed, cancel, reset],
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
