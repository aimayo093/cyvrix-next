/**
 * Resolve the public header/footer logo URLs from Brand Assets and the legacy
 * SiteSetting brand.logoUrl. Empty or placeholder asset URLs count as unset so
 * a blank variant (for example logo_dark on the seeded row) cannot shadow an
 * uploaded primary logo.
 */
export const BUNDLED_BRAND_LOGOS = {
  colour: "/brand/cyvrix-logo-color.png",
  white: "/brand/cyvrix-logo-white.png",
  black: "/brand/cyvrix-logo-black.png",
} as const;

type BrandAssetLike = { assetKey: string; mediaUrl?: string | null };
type BrandSettingsLike = { logoUrl?: string | null; logoAlt?: string | null };

function usable(value?: string | null): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed || /set in admin|configured in admin|placeholder/i.test(trimmed)) return undefined;
  return trimmed;
}

export function resolvePublicLogos(brandAssets: BrandAssetLike[], brandData: BrandSettingsLike) {
  const asset = (key: string) => usable(brandAssets.find((entry) => entry.assetKey === key)?.mediaUrl);
  const settingLogo = usable(brandData.logoUrl);
  const uploadedPrimary = asset("logo_default") ?? settingLogo;
  const uploadedWhite = asset("logo_white");
  const logoDefault = uploadedPrimary ?? BUNDLED_BRAND_LOGOS.colour;
  const logoWhite = uploadedWhite ?? BUNDLED_BRAND_LOGOS.white;
  // A blank logo_dark must fall back to the uploaded primary logo, not the bundled one.
  const logoDark = asset("logo_dark") ?? uploadedPrimary ?? BUNDLED_BRAND_LOGOS.colour;
  const logoFooter = asset("logo_footer") ?? uploadedWhite ?? uploadedPrimary ?? BUNDLED_BRAND_LOGOS.white;
  // A custom sticky logo wins; otherwise use an uploaded white/primary logo before bundled white.
  const logoSticky = asset("logo_sticky") ?? uploadedWhite ?? uploadedPrimary ?? "";
  const logoAlt = brandData.logoAlt?.trim() || "CYVRIX Technologies";
  return { logoDefault, logoWhite, logoDark, logoFooter, logoSticky, logoAlt };
}
