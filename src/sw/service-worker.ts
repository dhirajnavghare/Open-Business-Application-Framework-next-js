/// <reference lib="webworker" />
import {
  CacheableResponsePlugin,
  CacheFirst,
  ExpirationPlugin,
  NetworkOnly,
  Serwist,
  StaleWhileRevalidate,
} from "serwist";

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
  fallbacks: {
    entries: [
      {
        url: "/offline",
        matcher({ request }) {
          return request.destination === "document";
        },
      },
    ],
  },
  runtimeCaching: [
    // Never cache authenticated tenant HTML/API responses or nonce-bearing SSR pages on shared devices!
    {
      matcher: ({ url }) =>
        SENSITIVE_PREFIXES.some((p) => url.pathname === p || url.pathname.startsWith(`${p}/`)),
      handler: new NetworkOnly(),
    },
    {
      matcher: ({ request }) => request.mode === "navigate",
      handler: new NetworkOnly(),
    },
    {
      matcher: ({ request, url }) =>
        url.origin === self.location.origin &&
        (request.destination === "font" || request.destination === "image"),
      handler: new CacheFirst({
        cacheName: "obaf-static-assets",
        plugins: [
          new CacheableResponsePlugin({ statuses: [200] }),
          new ExpirationPlugin({ maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 30 }),
        ],
      }),
    },
    {
      matcher: ({ request, url }) =>
        url.origin === self.location.origin &&
        (request.destination === "style" || request.destination === "script"),
      handler: new StaleWhileRevalidate({
        cacheName: "obaf-ui-bundles",
        plugins: [
          new CacheableResponsePlugin({ statuses: [200] }),
          new ExpirationPlugin({ maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 7 }),
        ],
      }),
    },
  ],
});

serwist.addEventListeners();
