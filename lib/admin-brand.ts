import { cacheLife, cacheTag } from "next/cache";
import { prisma } from "@/lib/prisma";
import { PUBLIC_CACHE_TAGS } from "@/lib/public-cache";

export type AdminBrand = {
  /** Full logo for a light background. */
  logo: string;
  /** Full logo for the dark sidebar. */
  logoOnDark: string;
  /** Square mark for the collapsed sidebar. */
  icon: string;
  alt: string;
};

/** The bundled logo files, used whenever Brand Assets has nothing to say. */
export const DEFAULT_ADMIN_BRAND: AdminBrand = {
  logo: "/brand/cyvrix-logo-color.png",
  logoOnDark: "/brand/cyvrix-logo-white.png",
  icon: "/brand/cyvrix-icon.png",
  alt: "CYVRIX Technologies",
};

/**
 * The logo the admin sidebar shows, from Brand Assets.
 *
 * "Admin logo" (logo_admin) is the asset made for this place; until this
 * existed it was uploadable but never read. Without it the dark-on-light logo
 * is used, since the admin is light. The collapsed sidebar uses "Logo icon".
 * Cached under the same tag a Brand Assets save refreshes, so a new logo
 * appears on the next page load.
 *
 * Failures are thrown, never turned into a fallback here: a fallback returned
 * from inside the cache would be kept for hours after the database recovered.
 * Callers use getAdminBrandWithin, which falls back outside the cache.
 */
export async function getAdminBrand(): Promise<AdminBrand> {
  "use cache";
  cacheLife("hours");
  cacheTag(PUBLIC_CACHE_TAGS.brandAssets, PUBLIC_CACHE_TAGS.shell);

  const [assets, brandSetting] = await Promise.all([
    prisma.brandAsset.findMany({
      where: { isActive: true, assetKey: { in: ["logo_admin", "logo_white", "logo_default", "logo_icon", "favicon"] } },
      select: { assetKey: true, mediaUrl: true, altText: true },
    }),
    prisma.siteSetting.findUnique({ where: { key: "brand" } }),
  ]);
  const url = (key: string) => assets.find((asset) => asset.assetKey === key)?.mediaUrl?.trim() || "";
  const alt = (key: string) => assets.find((asset) => asset.assetKey === key)?.altText?.trim() || "";
  const brand = (brandSetting?.value ?? {}) as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

  return {
    logo: url("logo_admin") || url("logo_default") || text(brand.logoUrl) || DEFAULT_ADMIN_BRAND.logo,
    // The sidebar surface is dark in every preset. "Logo white" is the
    // monochrome asset intended for that surface; "Logo dark" is the dark-ink
    // logo used on light backgrounds and would disappear here.
    logoOnDark: url("logo_white") || DEFAULT_ADMIN_BRAND.logoOnDark,
    icon: url("logo_icon") || url("favicon") || DEFAULT_ADMIN_BRAND.icon,
    // The admin logo's own alt text wins, so editing it in Brand Assets
    // changes the sidebar's accessible name.
    alt: (url("logo_admin") && alt("logo_admin")) || text(brand.logoAlt) || DEFAULT_ADMIN_BRAND.alt,
  };
}

/**
 * getAdminBrand, never waited on for more than `ms`, and never failing. The
 * admin chrome waits for the brand, so a slow, failing or pool-starved query
 * must not hold administrators on a skeleton or cost them the sidebar. The
 * fallback to the bundled logo happens here, outside the cache, so it lasts
 * one request and is never cached.
 */
export async function getAdminBrandWithin(ms = 1500): Promise<AdminBrand> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<AdminBrand>((resolve) => {
    timer = setTimeout(() => resolve(DEFAULT_ADMIN_BRAND), ms);
  });
  const lookup = getAdminBrand().catch((error: unknown) => {
    console.warn("[admin-brand] could not load brand assets; using the bundled logo", error);
    return DEFAULT_ADMIN_BRAND;
  });
  try {
    return await Promise.race([lookup, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
