import { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin/", "/portal/", "/engineer-app"],
    },
    sitemap: "https://cyvrix.co.uk/sitemap.xml",
  };
}
