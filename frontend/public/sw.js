/*
 * Keeps the app and the last library it saw on this device, so a shelf can be
 * checked in a shop with no signal. Looking works offline; changing needs a
 * connection, and says so.
 */
const APP = 'bookbinder-app-1';
const DATA = 'bookbinder-data-1';

/** What is worth keeping. Admin pages, searches and one-time links never are. */
const KEEP = /^\/api\/(auth\/me|auth\/registration-status|bookshelves(\/preview|\/\d+)?|copies\/(current|places)|stats)$|^\/uploads\//;
/** After any of these the browser may belong to someone else. */
const CHANGES_PERSON = /^\/api\/(auth\/(login|logout|impersonate\/\d+|unimpersonate)|invites\/join|password-reset)$/;

const SLOW_MS = 8000;
const REFRESH_MS = 6 * 60 * 60 * 1000;
const SAVED_AT = 'x-saved-at';

const say = (body) => new Response(JSON.stringify({ error: body }), { status: 503, headers: { 'Content-Type': 'application/json' } });

/** Saves the page together with the files it names. Files from the last version go. */
async function keepApp(response) {
  const cache = await caches.open(APP);
  const html = await response.clone().text();
  const files = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);
  const before = await cache.match('/');
  if (before && (await before.text()) !== html) {
    await Promise.all((await cache.keys()).map((key) => cache.delete(key)));
  }
  await Promise.all(files.map(async (file) => (await cache.match(file, { ignoreVary: true })) || cache.add(file)));
  await cache.put('/', response);
}

self.addEventListener('install', (event) => {
  event.waitUntil(fetch('/', { cache: 'no-store' }).then(keepApp).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (![APP, DATA].includes(name)) await caches.delete(name);
    await self.clients.claim();
  })());
});

/** Tell open pages whether the server can be reached. A phone can be online and still not reach a home server. */
let offline = null;
async function tell(now) {
  // Repeated while offline: a page still opening misses the first one
  if (!now && offline === false) return;
  offline = now;
  for (const client of await self.clients.matchAll()) client.postMessage({ offline: now });
}

/*
 * Goes up whenever saved data is wiped. An answer asked for before that belongs
 * to the person before, so it is not saved when it arrives after.
 */
let person = 0;
async function forget() {
  person += 1;
  await caches.delete(DATA);
}

async function save(url, response, forPerson) {
  const headers = new Headers(response.headers);
  headers.set(SAVED_AT, String(Date.now()));
  const copy = new Response(await response.blob(), { status: response.status, headers });
  const cache = await caches.open(DATA);
  if (forPerson === person) await cache.put(url, copy);
}

/** Fetch who is signed in, then each shelf once in a while, so one never opened here is still there offline. */
async function saveShelves(shelves, forPerson) {
  const cache = await caches.open(DATA);
  for (const url of ['/api/auth/me', ...shelves.map(({ id }) => `/api/bookshelves/${id}`)]) {
    if (forPerson !== person) return;
    const held = await cache.match(url, { ignoreVary: true });
    if (held && Date.now() - Number(held.headers.get(SAVED_AT)) < REFRESH_MS) continue;
    const res = await fetch(url).catch(() => null);
    if (!res) return;
    if (res.ok) await save(url, res, forPerson);
  }
}

async function read(event, url) {
  const key = url.pathname + url.search;
  const keep = KEEP.test(url.pathname);
  const forPerson = person;

  const asking = fetch(event.request).then(async (res) => {
    tell(false);
    if (res.status === 401) await forget();
    // Gone, or no longer shared: do not go on showing it offline
    else if (keep && (res.status === 403 || res.status === 404)) await (await caches.open(DATA)).delete(key);
    else if (keep && res.ok) {
      const copies = [res.clone(), res.clone()];
      event.waitUntil(save(key, copies[0], forPerson).then(async () => {
        if (key === '/api/bookshelves') await saveShelves(await copies[1].json(), forPerson);
      }).catch(() => {}));
    }
    return res;
  });
  asking.catch(() => {});

  const held = keep && (await (await caches.open(DATA)).match(key, { ignoreVary: true }));
  try {
    if (!held) return await asking;
    return await Promise.race([asking, new Promise((_, reject) => setTimeout(() => reject(new Error('slow')), SLOW_MS))]);
  } catch {
    tell(true);
    return held || say('You are offline, and this has not been saved on this device yet.');
  }
}

async function change(request, url) {
  const newPerson = CHANGES_PERSON.test(url.pathname);
  // Before as well as after: signing out must clear this device even with no connection
  if (newPerson) await forget();
  try {
    const res = await fetch(request);
    tell(false);
    if (newPerson || res.status === 401) await forget();
    return res;
  } catch {
    tell(true);
    return say('You are offline. You can look at your books, but changes need a connection.');
  }
}

async function page(event) {
  try {
    const res = await fetch(event.request);
    tell(false);
    if (res.ok) event.waitUntil(keepApp(res.clone()).catch(() => {}));
    return res;
  } catch {
    tell(true);
    return (await caches.match('/', { ignoreVary: true })) || Response.error();
  }
}

async function file(request) {
  // The server varies answers by Origin, which a page's own scripts send and keepApp does not
  const held = await caches.match(request, { ignoreVary: true });
  if (held) return held;
  const res = await fetch(request);
  if (res.ok) (await caches.open(APP)).put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const isApi = url.pathname.startsWith('/api/');

  // Downloads and backups are left to the browser
  if (isApi && url.pathname.startsWith('/api/admin/')) return;
  if (request.mode === 'navigate' && !isApi) event.respondWith(page(event));
  else if (request.mode === 'navigate') return;
  else if (request.method !== 'GET') { if (isApi) event.respondWith(change(request, url)); }
  else if (isApi || url.pathname.startsWith('/uploads/')) event.respondWith(read(event, url));
  else if (url.pathname.startsWith('/assets/') || /\.(png|webmanifest)$/.test(url.pathname)) event.respondWith(file(request));
});
