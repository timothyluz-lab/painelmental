/* ═══════════════════════════════════════════════════════════════
   PAINEL MENTAL — SERVICE WORKER v5.0
   Stale-While-Revalidate · Offline-First · Cache Versioning
   ═══════════════════════════════════════════════════════════════ */

const CACHE_VERSION = "v5";
const CACHE_STATIC = `painel-mental-static-${CACHE_VERSION}`;
const CACHE_DYNAMIC = `painel-mental-dynamic-${CACHE_VERSION}`;

// Core app shell — always cached on install
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.json",
  "./icons/icon-192.svg",
  "./icons/icon-512.svg"
];

// Max entries in dynamic cache to prevent storage bloat
const MAX_DYNAMIC_ENTRIES = 50;

// ─── Install: Pre-cache app shell ───
self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_STATIC)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

// ─── Activate: Clean old caches ───
self.addEventListener("activate", event => {
  const validCaches = [CACHE_STATIC, CACHE_DYNAMIC];
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => !validCaches.includes(key))
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

// ─── Fetch Strategy ───
self.addEventListener("fetch", event => {
  const { request } = event;

  // Only handle GET requests
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Strategy: Cache-first for app shell assets
  if (isAppShell(url)) {
    event.respondWith(cacheFirstWithRevalidate(request, CACHE_STATIC));
    return;
  }

  // Strategy: Network-first for navigation (HTML pages)
  if (request.mode === "navigate") {
    event.respondWith(networkFirstWithFallback(request));
    return;
  }

  // Strategy: Stale-while-revalidate for everything else
  event.respondWith(staleWhileRevalidate(request));
});

// ─── Strategies ───

/**
 * Cache-first with background revalidation
 * Best for: app shell assets that rarely change
 */
async function cacheFirstWithRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);

  // Return cached immediately, but also revalidate in background
  const networkPromise = fetch(request).then(response => {
    if (response && response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  }).catch(() => null);

  if (cached) {
    // Fire-and-forget revalidation
    networkPromise;
    return cached;
  }

  // No cache, wait for network
  const networkResponse = await networkPromise;
  if (networkResponse) return networkResponse;

  // Ultimate fallback
  return new Response("Offline", { status: 503, statusText: "Service Unavailable" });
}

/**
 * Network-first with offline fallback
 * Best for: HTML navigation requests
 */
async function networkFirstWithFallback(request) {
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const cache = await caches.open(CACHE_DYNAMIC);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    // Try dynamic cache first
    const cached = await caches.match(request);
    if (cached) return cached;

    // Fallback to app shell index
    return caches.match("./index.html");
  }
}

/**
 * Stale-while-revalidate
 * Best for: dynamic assets, images, fonts
 */
async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_DYNAMIC);
  const cached = await cache.match(request);

  const networkPromise = fetch(request).then(async response => {
    if (response && response.ok) {
      await cache.put(request, response.clone());
      await trimCache(CACHE_DYNAMIC, MAX_DYNAMIC_ENTRIES);
    }
    return response;
  }).catch(() => null);

  // Return cached if available, otherwise wait for network
  if (cached) return cached;

  const networkResponse = await networkPromise;
  if (networkResponse) return networkResponse;

  // Offline and no cache
  return new Response("Offline", { status: 503, statusText: "Service Unavailable" });
}

// ─── Helpers ───

function isAppShell(url) {
  const path = url.pathname;
  return APP_SHELL.some(asset => {
    const normalized = asset.replace("./", "/");
    return path.endsWith(normalized) || path === normalized;
  });
}

/**
 * Trim cache to prevent unbounded growth
 */
async function trimCache(cacheName, maxItems) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length > maxItems) {
    // Remove oldest entries (FIFO)
    const excess = keys.length - maxItems;
    for (let i = 0; i < excess; i++) {
      await cache.delete(keys[i]);
    }
  }
}

// ─── Background Sync placeholder (future) ───
self.addEventListener("message", event => {
  if (event.data === "skipWaiting") {
    self.skipWaiting();
  }
  if (event.data === "getVersion") {
    event.source?.postMessage({ type: "version", version: CACHE_VERSION });
  }
});
