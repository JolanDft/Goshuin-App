// Stockage local (IndexedDB) : temples, achats, photos.
const DB_NAME = 'goshuin';
const DB_VERSION = 1;
let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('temples')) db.createObjectStore('temples', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('purchases')) {
        const s = db.createObjectStore('purchases', { keyPath: 'id' });
        s.createIndex('templeId', 'templeId');
      }
      if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(stores, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let result;
    Promise.resolve(fn(t)).then(r => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const getAll = store => tx([store], 'readonly', t => reqP(t.objectStore(store).getAll()));
export const get = (store, id) => tx([store], 'readonly', t => reqP(t.objectStore(store).get(id)));
export const put = (store, obj) => tx([store], 'readwrite', t => { t.objectStore(store).put(obj); return obj; });
export const del = (store, id) => tx([store], 'readwrite', t => { t.objectStore(store).delete(id); });

export async function deletePurchase(p) {
  await tx(['purchases', 'photos'], 'readwrite', t => {
    t.objectStore('purchases').delete(p.id);
    (p.photoIds || []).forEach(id => t.objectStore('photos').delete(id));
  });
}

export async function deleteTemple(id) {
  const purchases = (await getAll('purchases')).filter(p => p.templeId === id);
  const temple = await get('temples', id);
  await tx(['temples', 'purchases', 'photos'], 'readwrite', t => {
    t.objectStore('temples').delete(id);
    if (temple?.photoId) t.objectStore('photos').delete(temple.photoId);
    purchases.forEach(p => {
      t.objectStore('purchases').delete(p.id);
      (p.photoIds || []).forEach(pid => t.objectStore('photos').delete(pid));
    });
  });
}

export async function clearAll() {
  await tx(['temples', 'purchases', 'photos'], 'readwrite', t => {
    ['temples', 'purchases', 'photos'].forEach(s => t.objectStore(s).clear());
  });
}

export async function bulkPut(data) {
  await tx(['temples', 'purchases', 'photos'], 'readwrite', t => {
    data.temples.forEach(o => t.objectStore('temples').put(o));
    data.purchases.forEach(o => t.objectStore('purchases').put(o));
    data.photos.forEach(o => t.objectStore('photos').put(o));
  });
}
