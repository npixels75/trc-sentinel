/* Stockage local dans le navigateur (IndexedDB).
   Trois magasins : trails (sentiers), points, photos (Blob). */
const DB = (() => {
  'use strict';
  const NAME = 'jalon'; // identifiant interne : ne pas changer (données existantes)
  const VERSION = 1;
  const STORES = ['trails', 'points', 'photos'];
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
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(new Error('Base locale bloquée par un autre onglet. Fermez les autres onglets de TRC-SENTINEL.'));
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
