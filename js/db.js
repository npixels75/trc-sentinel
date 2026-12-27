/* Stockage local dans le navigateur (IndexedDB).
   Magasins : trails (sentiers), points, photos (Blob, notes vocales comprises), shapes (dessins), structures (ouvrages),
   projects (projets), checklists (modèles), rounds (tournées), regions (régions et secteurs), closures (fermetures datées),
   deletions (registre des suppressions), outbox (fiches modifiées ici, à envoyer),
   meta (état de la synchronisation).
   Champs internes, jamais envoyés ni exportés : _by (auteur de la version reçue), _cby (propriétaire),
   _up (photo déjà envoyée), _denied (création refusée par les droits du compte : fiche gardée ici, non partagée). */
const DB = (() => {
  'use strict';
  const NAME = 'jalon'; // identifiant interne : ne pas changer (données existantes)
  const VERSION = 7;
  const STORES = ['trails', 'points', 'photos', 'shapes', 'structures', 'projects', 'checklists', 'rounds', 'regions', 'closures'];
  const tombKey = (store, id) => `${store}:${id}`;
  const outEntry = (store, id) => ({ key: tombKey(store, id), store, id, stamp: `${Date.now()}-${Math.random()}` });
  // Contenu reçu, sans les champs internes qu'il pourrait contenir ; l'identifiant et la date sont ceux du serveur.
  const ownFields = (data, r) => ({ ...Object.fromEntries(Object.entries(data || {}).filter(([k]) => k[0] !== '_' && k !== 'blob')), id: r.id, updated: r.updated });
  const changed = () => window.dispatchEvent(new CustomEvent('db-changed'));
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
          ['projects', 'checklists', 'rounds', 'regions', 'closures'].forEach(n => {
            if (!db.objectStoreNames.contains(n)) db.createObjectStore(n, { keyPath: 'id' });
          });
          if (!db.objectStoreNames.contains('deletions')) db.createObjectStore('deletions', { keyPath: 'key' });
          ['outbox', 'meta'].forEach(n => {
            if (!db.objectStoreNames.contains(n)) db.createObjectStore(n, { keyPath: 'key' });
          });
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
    // Une fiche écrite existe : elle sort du registre des suppressions et entre dans la file d'envoi,
    // dans la même transaction. Sa date avance toujours, même si l'horloge de l'appareil retarde.
    put(store, obj) {
      return this.bulkPut(store, [obj]);
    },
    async bulkPut(store, list) {
      if (!list.length) return;
      await write([store, 'deletions', 'outbox'], tx => {
        const s = tx.objectStore(store);
        const d = tx.objectStore('deletions');
        const out = tx.objectStore('outbox');
        list.forEach(o => {
          s.get(o.id).onsuccess = e => {
            const cur = e.target.result;
            if (cur && (cur.updated || 0) >= (o.updated || 0)) o.updated = (cur.updated || 0) + 1;
            delete o._by;
            delete o._denied; // modifiée : elle est représentée au réseau partagé
            s.put(o);
            d.delete(tombKey(store, o.id));
            out.put(outEntry(store, o.id));
          };
        });
      });
      changed();
    },
    async del(store, ids) {
      const list = Array.isArray(ids) ? ids : [ids];
      if (!list.length) return;
      const now = Date.now();
      await write([store, 'deletions', 'outbox'], tx => {
        const s = tx.objectStore(store);
        const d = tx.objectStore('deletions');
        const out = tx.objectStore('outbox');
        list.forEach(id => {
          s.get(id).onsuccess = e => {
            const deleted = Math.max(now, (e.target.result?.updated || 0) + 1);
            s.delete(id);
            d.put({ key: tombKey(store, id), store, id, deleted });
            out.put(outEntry(store, id));
          };
        });
      });
      changed();
    },
    // Remise à zéro de cet appareil : volontairement absente du registre et de la file d'envoi, pour
    // qu'elle ne soit jamais propagée comme une suppression de toutes les fiches.
    clearAll() {
      return write([...STORES, 'outbox', 'meta'], tx => [...STORES, 'outbox', 'meta'].forEach(n => tx.objectStore(n).clear()));
    },

    /* ---------- Synchronisation ---------- */
    async meta(key) {
      return (await this.get('meta', key)) || { key };
    },
    async setMeta(key, values) {
      await write(['meta'], tx => {
        const m = tx.objectStore('meta');
        m.get(key).onsuccess = e => m.put({ ...(e.target.result || {}), ...values, key });
      });
    },
    // Première connexion : toutes les fiches de l'appareil sont à envoyer.
    enqueueAll() {
      return write([...STORES, 'outbox'], tx => {
        const out = tx.objectStore('outbox');
        out.clear();
        STORES.forEach(n => {
          tx.objectStore(n).getAllKeys().onsuccess = e => e.target.result.forEach(id => out.put(outEntry(n, id)));
        });
      });
    },
    // Les droits du compte ont changé : les créations refusées jusque-là repartent.
    async retryDenied() {
      let any = false;
      await write([...STORES, 'outbox'], tx => {
        const out = tx.objectStore('outbox');
        STORES.forEach(n => {
          tx.objectStore(n).getAll().onsuccess = e => e.target.result.forEach(o => { if (o._denied) { any = true; out.put(outEntry(n, o.id)); } });
        });
      });
      return any;
    },
    // Retire de la file ce qui vient d'être envoyé, sauf si la fiche a encore changé entre-temps.
    clearOutbox(entries) {
      return write(['outbox'], tx => {
        const out = tx.objectStore('outbox');
        entries.forEach(it => {
          out.get(it.key).onsuccess = e => { if (e.target.result?.stamp === it.stamp) out.delete(it.key); };
        });
      });
    },
    // Complète une fiche sans la considérer comme modifiée : rien n'est à envoyer.
    patchPhoto(id, values) { return this.patch('photos', id, values); },
    patch(store, id, values) {
      return write([store], tx => {
        const s = tx.objectStore(store);
        s.get(id).onsuccess = e => { if (e.target.result) s.put({ ...e.target.result, ...values }); };
      });
    },
    // Retire des fiches de cet appareil, sans que ce soit une suppression à envoyer.
    dropLocal(items) {
      return write([...STORES, 'outbox'], tx => items.forEach(({ store, id }) => {
        tx.objectStore(store).delete(id);
        tx.objectStore('outbox').delete(tombKey(store, id));
      }));
    },
    // Applique des lignes reçues du serveur et avance le curseur, en une seule transaction.
    // Une fiche modifiée ici plus récemment est gardée : elle partira au prochain envoi.
    async applyRemote(rows, rev) {
      const applied = [];
      await write([...STORES, 'deletions', 'outbox', 'meta'], tx => {
        const d = tx.objectStore('deletions');
        const out = tx.objectStore('outbox');
        const m = tx.objectStore('meta');
        rows.filter(r => STORES.includes(r.store) && Clean.id(r.id)).forEach(r => {
          const s = tx.objectStore(r.store);
          const key = tombKey(r.store, r.id);
          let entry, local;
          out.get(key).onsuccess = e => { entry = e.target.result; };
          s.get(r.id).onsuccess = e => { local = e.target.result; };
          d.get(key).onsuccess = e => {
            const mine = local ? (local.updated || 0) : (e.target.result?.deleted || 0);
            if (r.hidden) {
              // Fiche devenue privée chez un autre membre : elle quitte cet appareil dans tous les cas.
              if (entry) out.delete(key);
              if (!local) return;
              s.delete(r.id);
              applied.push({ store: r.store, id: r.id, deleted: true, hidden: true, by: r.updated_by, lost: !!entry, same: false });
              return;
            }
            if (entry && mine >= r.updated) return;
            const got = r.deleted ? null : Clean.record(r.store, ownFields(r.data, r));
            if (!r.deleted && !got) { console.warn('Fiche reçue inutilisable, ignorée :', key); return; }
            if (entry) out.delete(key);
            if (r.deleted) {
              s.delete(r.id);
              d.put({ key, store: r.store, id: r.id, deleted: r.updated });
            } else {
              const o = { ...got, _by: r.updated_by, _cby: r.created_by };
              if (r.store === 'photos') { o._up = true; if (local?.blob) o.blob = local.blob; }
              s.put(o);
              d.delete(key);
            }
            // prev : statut connu sur cet appareil avant le changement (sert à repérer les travaux terminés ailleurs)
            applied.push({ store: r.store, id: r.id, deleted: r.deleted, by: r.updated_by, lost: !!entry, same: !!local && local.updated === r.updated, prev: r.store === 'points' ? local?.status : undefined });
          };
        });
        m.get('sync').onsuccess = e => m.put({ ...(e.target.result || {}), key: 'sync', rev });
      });
      return applied;
    },
  };
})();
