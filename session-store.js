/**
 * Persistencia local automática en IndexedDB para HUMTAP (Paso 5).
 *
 * Guarda la sesión completa en el propio dispositivo (BPM, compases, latencia,
 * frecuencia de muestreo y cada pista por separado con sus muestras PCM mono).
 * Si IndexedDB falla o no está disponible, la app sigue operando en memoria.
 */
(function (global) {
  "use strict";

  const DB_NAME = "humtap-db";
  const DB_VERSION = 1;
  const STORE_NAME = "sessions";
  const SESSION_KEY = "current";

  class HumtapSessionStore {
    constructor() {
      this.dbPromise = null;
      this.writeChain = Promise.resolve();
      this.available = typeof global.indexedDB !== "undefined";
    }

    isSupported() {
      return this.available;
    }

    openDatabase() {
      if (!this.available) {
        return Promise.reject(new Error("IndexedDB no disponible en este navegador."));
      }

      if (this.dbPromise) {
        return this.dbPromise;
      }

      this.dbPromise = new Promise((resolve, reject) => {
        try {
          const request = global.indexedDB.open(DB_NAME, DB_VERSION);

          request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
              db.createObjectStore(STORE_NAME, { keyPath: "id" });
            }
          };

          request.onsuccess = (event) => {
            const db = event.target.result;
            db.onversionchange = () => {
              db.close();
              this.dbPromise = null;
            };
            resolve(db);
          };

          request.onerror = () => {
            this.dbPromise = null;
            reject(request.error || new Error("No se pudo abrir IndexedDB."));
          };

          request.onblocked = () => {
            this.dbPromise = null;
            reject(new Error("Base de datos local bloqueada."));
          };
        } catch (err) {
          this.dbPromise = null;
          reject(err);
        }
      });

      return this.dbPromise;
    }

    /**
     * Lee la sesión guardada si existe; devuelve `null` si está vacía.
     */
    async loadSession() {
      if (!this.available) {
        return null;
      }

      const db = await this.openDatabase();
      return new Promise((resolve, reject) => {
        try {
          const tx = db.transaction(STORE_NAME, "readonly");
          const store = tx.objectStore(STORE_NAME);
          const req = store.get(SESSION_KEY);

          req.onsuccess = () => {
            resolve(req.result || null);
          };

          req.onerror = () => {
            reject(req.error || new Error("No se pudo leer la sesión guardada."));
          };
        } catch (err) {
          reject(err);
        }
      });
    }

    /**
     * Serializa las escrituras para que cambios rápidos (TAP, latencia) no pisen transacciones.
     */
    saveSession(snapshot) {
      if (!this.available) {
        return Promise.reject(new Error("IndexedDB no disponible."));
      }

      const record = {
        id: SESSION_KEY,
        bpm: snapshot.bpm,
        bars: snapshot.bars || 4,
        latencyOffsetMs: snapshot.latencyOffsetMs || 0,
        sampleRate: snapshot.sampleRate || null,
        nextTrackNumber: snapshot.nextTrackNumber || 1,
        updatedAt: Date.now(),
        tracks: (snapshot.tracks || []).map((track) => ({
          id: track.id,
          name: track.name,
          sampleRate: track.sampleRate,
          durationSec: track.durationSec,
          samples: track.samples
        }))
      };

      this.writeChain = this.writeChain
        .catch(() => {})
        .then(async () => {
          const db = await this.openDatabase();
          return new Promise((resolve, reject) => {
            try {
              const tx = db.transaction(STORE_NAME, "readwrite");
              const store = tx.objectStore(STORE_NAME);
              store.put(record);

              tx.oncomplete = () => resolve(true);
              tx.onerror = () => reject(tx.error || new Error("Error al guardar la sesión."));
              tx.onabort = () => reject(tx.error || new Error("Guardado local abortado."));
            } catch (err) {
              reject(err);
            }
          });
        });

      return this.writeChain;
    }

    /**
     * Elimina por completo la sesión guardada en IndexedDB.
     */
    clearSession() {
      if (!this.available) {
        return Promise.resolve();
      }

      this.writeChain = this.writeChain
        .catch(() => {})
        .then(async () => {
          const db = await this.openDatabase();
          return new Promise((resolve, reject) => {
            try {
              const tx = db.transaction(STORE_NAME, "readwrite");
              const store = tx.objectStore(STORE_NAME);
              store.delete(SESSION_KEY);

              tx.oncomplete = () => resolve(true);
              tx.onerror = () => reject(tx.error || new Error("Error al borrar la sesión."));
              tx.onabort = () => reject(tx.error || new Error("Borrado local abortado."));
            } catch (err) {
              reject(err);
            }
          });
        });

      return this.writeChain;
    }
  }

  global.HUMTAPSessionStore = HumtapSessionStore;
})(window);
