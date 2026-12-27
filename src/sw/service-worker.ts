/// <reference lib="webworker" />
import { CacheFirst, NetworkFirst, Serwist, StaleWhileRevalidate } from "serwist";

declare const self: ServiceWorkerGlobalScope & {
  __SW_MANIFEST?: Array<{ url: string; revision: string | null }>;
};

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST ?? [],
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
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
      handler: new NetworkFirst({ cacheName: "obaf-pages", networkTimeoutSeconds: 5 }),
    },
  ],
});

serwist.addEventListeners();
