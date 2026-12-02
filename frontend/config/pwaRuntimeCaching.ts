import type { VitePWAOptions } from "vite-plugin-pwa";

type RuntimeCaching = NonNullable<NonNullable<VitePWAOptions["workbox"]>["runtimeCaching"]>;

/**
 * Service-worker runtime cache rules.
 *
 * Workbox keys cached responses by URL only and ignores `Cache-Control`, so a
 * cached API response is replayed to whoever uses the browser next. Never add a
 * caching rule for an API route whose response depends on the session
 * (signed-in user, permissions, privacy choices); `/api/forum` is such a route.
 */
export const pwaRuntimeCaching: RuntimeCaching = [
  {
    // Never replay a POV or stored quote whose publication may have changed.
    urlPattern: /\/api\/pvp(?:\/|$)/,
    handler: "NetworkOnly",
  },
  {
    // cache static assets
    urlPattern: /\.(?:js|css|woff|woff2)$/,
    handler: "CacheFirst",
    options: {
      cacheName: "static-assets",
      expiration: {
        maxEntries: 100,
        maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
      },
    },
  },
  {
    // cache images
    urlPattern: /\.(?:png|jpg|jpeg|svg|gif|ico|webp)$/,
    handler: "CacheFirst",
    options: {
      cacheName: "images",
      expiration: {
        maxEntries: 50,
        maxAgeSeconds: 7 * 24 * 60 * 60, // 7 days
      },
    },
  },
  {
    // auction api - network first (needs fresh data); every auction GET is anonymous-identical
    urlPattern: /\/api\/auction/,
    handler: "NetworkFirst",
    options: {
      cacheName: "auction-cache",
      expiration: {
        maxEntries: 20,
        maxAgeSeconds: 60, // 1 minute
      },
      networkTimeoutSeconds: 5,
    },
  },
];

/**
 * Caches written by earlier service workers that held session-dependent API
 * responses. Removing a rule does not delete its cache, so the app purges these.
 */
export const retiredApiCacheNames = ["api-cache"] as const;
