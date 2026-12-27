import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/login"],
        disallow: [
          "/api/",
          "/account",
          "/dashboard",
          "/platform-admin",
          "/module-disabled",
          "/billing",
          "/inventory",
          "/units",
          "/logistics",
          "/recovery",
          "/portal",
          "/broker",
          "/gate",
          "/rmc",
          "/ipd",
          "/events",
          "/jars",
          "/solar",
          "/mill",
          "/jewellery",
          "/print",
          "/verify",
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
