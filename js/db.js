/* Stockage local dans le navigateur (IndexedDB).
   Magasins : trails (sentiers), points, photos (Blob), shapes (dessins), structures (ouvrages). */
const DB = (() => {
  'use strict';
  const NAME = 'jalon'; // identifiant interne : ne pas changer (données existantes)
  const VERSION = 3;
  const STORES = ['trails', 'points', 'photos', 'shapes', 'structures'];
  let dbPromise = null;

  function open() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        if (!('indexedDB' in window)) {
          reject(new Error("Ce navigateur ne permet pas le stockage local (IndexedDB)."));
          return;
        }
        const req = indexedDB.open(NAME, VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('trails')) db.createObjectStore('trails', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('points')) db.createObjectStore('points', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('photos')) {
            const s = db.createObjectStore('photos', { keyPath: 'id' });
            s.createIndex('pointId', 'pointId');
          }
          if (!db.objectStoreNames.contains('shapes')) db.createObjectStore('shapes', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('structures')) db.createObjectStore('structures', { keyPath: 'id' });
        };
        req.onsuccess = () => {
          const db = req.result;
          // Une version plus récente s'ouvre ailleurs (Safari ou app) : on libère la base pour ne pas la bloquer.
          db.onversionchange = () => {
            db.close();
            dbPromise = null;
            window.dispatchEvent(new CustomEvent('db-outdated'));
          };
          resolve(db);
        };
        req.onerror = () => { dbPromise = null; reject(req.error); };
        // Une ancienne version reste ouverte ailleurs : on attend qu'elle se ferme au lieu d'échouer.
        req.onblocked = () => window.dispatchEvent(new CustomEvent('db-blocked'));
      });
    }
    return dbPromise;
  }

  function request(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function write(stores, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Écriture annulée'));
      fn(tx);
    });
  }

  return {
    async getAll(store) {
      const db = await open();
      return request(db.transaction(store).objectStore(store).getAll());
    },
    async get(store, id) {
      const db = await open();
      return request(db.transaction(store).objectStore(store).get(id));
    },
    put(store, obj) {
      return write(store, tx => tx.objectStore(store).put(obj));
    },
    bulkPut(store, list) {
      if (!list.length) return Promise.resolve();
      return write(store, tx => { const s = tx.objectStore(store); list.forEach(o => s.put(o)); });
    },
    del(store, ids) {
      const list = Array.isArray(ids) ? ids : [ids];
      if (!list.length) return Promise.resolve();
      return write(store, tx => { const s = tx.objectStore(store); list.forEach(id => s.delete(id)); });
    },
    clearAll() {
      return write(STORES, tx => STORES.forEach(n => tx.objectStore(n).clear()));
    },
  };
})();
