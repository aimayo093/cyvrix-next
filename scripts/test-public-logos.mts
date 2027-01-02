/**
 * Public header/footer logo resolution: uploaded assets win over bundled
 * defaults, and empty seeded variants cannot shadow an uploaded logo.
 */
import { BUNDLED_BRAND_LOGOS, resolvePublicLogos } from "../lib/public-logo";

let passed = 0;
let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else failed += 1;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
}

console.log("\n  Public logo resolution");
const uploadedDefault = "https://storage.example/logo-default.png";
const uploadedWhite = "https://storage.example/logo-white.png";
const uploadedFooter = "https://storage.example/logo-footer.png";
const uploadedDark = "https://storage.example/logo-dark.png";
const uploadedSticky = "https://storage.example/logo-sticky.png";

const productionLike = resolvePublicLogos(
  [
    { assetKey: "logo_default", mediaUrl: uploadedDefault },
    { assetKey: "logo_white", mediaUrl: uploadedWhite },
    { assetKey: "logo_footer", mediaUrl: uploadedFooter },
    { assetKey: "logo_dark", mediaUrl: "" },
    { assetKey: "logo_sticky", mediaUrl: "" },
  ],
  { logoUrl: uploadedDefault, logoAlt: "CYVRIX" }
);
check("empty logo_dark falls back to the uploaded primary logo, not the bundled one", productionLike.logoDark, uploadedDefault);
check("empty logo_sticky resolves through the uploaded white logo, not bundled white", [productionLike.logoSticky, productionLike.logoWhite], [uploadedWhite, uploadedWhite]);
check("default and footer use their uploaded variants", [productionLike.logoDefault, productionLike.logoFooter, productionLike.logoAlt], [uploadedDefault, uploadedFooter, "CYVRIX"]);

const customVariants = resolvePublicLogos(
  [
    { assetKey: "logo_default", mediaUrl: uploadedDefault },
    { assetKey: "logo_white", mediaUrl: uploadedWhite },
    { assetKey: "logo_dark", mediaUrl: uploadedDark },
    { assetKey: "logo_sticky", mediaUrl: uploadedSticky },
  ],
  {}
);
check("uploaded dark and sticky variants are used when present", [customVariants.logoDark, customVariants.logoSticky], [uploadedDark, uploadedSticky]);

const settingsOnly = resolvePublicLogos([], { logoUrl: uploadedDefault });
check("legacy settings logo is used when no brand asset is uploaded", [settingsOnly.logoDefault, settingsOnly.logoDark], [uploadedDefault, uploadedDefault]);
check("white falls back to the bundled white when no white asset exists", settingsOnly.logoWhite, BUNDLED_BRAND_LOGOS.white);
check("footer and sticky fall back through white to primary before bundled white", [resolvePublicLogos([{ assetKey: "logo_white", mediaUrl: uploadedWhite }], {}).logoFooter, resolvePublicLogos([{ assetKey: "logo_default", mediaUrl: uploadedDefault }], {}).logoFooter, resolvePublicLogos([{ assetKey: "logo_default", mediaUrl: uploadedDefault }], {}).logoSticky], [uploadedWhite, uploadedDefault, uploadedDefault]);

const placeholderVariants = resolvePublicLogos(
  [
    { assetKey: "logo_default", mediaUrl: uploadedDefault },
    { assetKey: "logo_white", mediaUrl: uploadedWhite },
    { assetKey: "logo_dark", mediaUrl: "set in admin" },
    { assetKey: "logo_sticky", mediaUrl: "placeholder" },
  ],
  {}
);
check("placeholder dark/sticky variants do not shadow uploaded logos", [placeholderVariants.logoDark, placeholderVariants.logoSticky], [uploadedDefault, uploadedWhite]);

const placeholders = resolvePublicLogos(
  [
    { assetKey: "logo_default", mediaUrl: "set in admin" },
    { assetKey: "logo_dark", mediaUrl: "  " },
    { assetKey: "logo_white", mediaUrl: "configured in admin" },
  ],
  { logoUrl: "placeholder" }
);
check("placeholder and blank values use the bundled logos", [placeholders.logoDefault, placeholders.logoDark, placeholders.logoWhite], [BUNDLED_BRAND_LOGOS.colour, BUNDLED_BRAND_LOGOS.colour, BUNDLED_BRAND_LOGOS.white]);

console.log(`\n  ${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
