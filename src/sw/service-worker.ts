/// <reference lib="webworker" />
import { CacheFirst, NetworkFirst, NetworkOnly, Serwist, StaleWhileRevalidate } from "serwist";

declare const self: ServiceWorkerGlobalScope & {
  __SW_MANIFEST?: Array<{ url: string; revision: string | null }>;
};

const SENSITIVE_PREFIXES = [
  "/platform-admin",
  "/module-disabled",
  "/account",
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
  "/dashboard",
  "/api",
];

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST ?? [],
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    // Never cache authenticated tenant HTML/API responses on shared devices!
    {
      matcher: ({ url }) =>
        SENSITIVE_PREFIXES.some((p) => url.pathname === p || url.pathname.startsWith(`${p}/`)),
      handler: new NetworkOnly(),
    },
    {
      matcher: ({ request }) => request.destination === "font" || request.destination === "image",
      handler: new CacheFirst({ cacheName: "obaf-static-assets" }),
    },
    {
      matcher: ({ request }) => request.destination === "style" || request.destination === "script",
      handler: new StaleWhileRevalidate({ cacheName: "obaf-ui-bundles" }),
    },
    {
      matcher: ({ request }) => request.mode === "navigate",
      handler: new NetworkFirst({ cacheName: "obaf-public-pages", networkTimeoutSeconds: 5 }),
    },
  ],
});

serwist.addEventListeners();
