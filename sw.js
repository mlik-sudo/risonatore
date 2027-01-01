const CACHE_NAME = 'risonatore-v2.18-decharge-sans-forme';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/icon.svg',
  './styles/risonatore.css',
  './rules/eplv-2025.json',
  './src/rules/index.js',
  './src/rules/config.js',
  './src/rules/calculator.js',
  './src/rules/auditor.js',
  './src/ingestion/masterParser.js',
  './src/ingestion/billingParser.js',
  './src/ingestion/voiceParser.js',
  './src/ingestion/pdfExtractor.js',
  './src/ingestion/photoOcr.js',
  './src/store/db.js',
  './src/store/shiftStats.js',
  './src/store/demoShift.js',
  './src/viz/fluxEngine.js',
  './src/viz/pondCanvas.js',
  './src/viz/causticDrawer.js',
  './src/viz/watercolorBrush.js',
  './src/viz/mirrorCanvas.js',
  './src/bassin3d/bassin.mjs',
  './src/bassin3d/eau.mjs',
  './src/bassin3d/poissons.mjs',
  './src/bassin3d/plantes.mjs',
  './src/bassin3d/reserve.mjs',
  './src/bassin3d/lib/three.module.min.js',
  './src/bassin3d/lib/GLTFLoader.js',
  './src/bassin3d/lib/BufferGeometryUtils.js',
  './src/bassin3d/lib/SkeletonUtils.js',
  './src/ui/icons.js',
  './src/ui/bassinView.js',
  './src/ui/mandalaEngine.js',
  './src/ui/dechargeEngine.js',
  './src/ui/mirrorPractices.js',
  './src/ui/miroirView.js',
  './src/ui/app.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('risonatore-v') && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  // Let reserve.mjs manage its own dedicated 3D asset cache (risonatore-bassin-3) without duplicating 5 MB
  if (url.pathname.includes('/src/bassin3d/decor/') || url.pathname.includes('/src/bassin3d/modeles/')) return;

  // Network-first so updates on GitHub Pages appear immediately on iPhone,
  // with seamless offline fallback to the local cache when offline.
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});
