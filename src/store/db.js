// ============================================================================
// RISONATORE — Persistance Local-First IndexedDB (2 bases physiquement séparées)
// 1) `risonatore_operations` : groupes, journal d'événements, réglages (exportable)
// 2) `risonatore_emotions_private` : vécu privé du préposé (JAMAIS exporté avec ops)
// Fallback transparent mémoire/localStorage si navigation privée iOS bloque IDB.
// ============================================================================

const OPS_DB_NAME = 'risonatore_operations';
const OPS_DB_VERSION = 1;
const EMO_DB_NAME = 'risonatore_emotions_private';
const EMO_DB_VERSION = 2;
const EMO_LS_FALLBACK_KEY = 'risonatore_emotions_private_v1';
const DRAWINGS_LS_FALLBACK_KEY = 'risonatore_private_drawings_v1';

function readAllEmoFallback() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(EMO_LS_FALLBACK_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return null;
  }
}

function writeAllEmoFallback(allDrops) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(EMO_LS_FALLBACK_KEY, JSON.stringify(allDrops));
  } catch {}
}

function readAllDrawingsFallback() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(DRAWINGS_LS_FALLBACK_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return null;
  }
}

function writeAllDrawingsFallback(allDrawings) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(DRAWINGS_LS_FALLBACK_KEY, JSON.stringify(allDrawings));
  } catch {}
}

const DEFAULT_SETTINGS = Object.freeze({
  activeMuseum: 'biodome',
  stationMode: 'caisse', // 'caisse' | 'scan'
  showTimer: false, // caché par défaut (zéro stress au comptoir)
  cdjVilleDivisor: 11,
  pondNightMode: false
});

function hasIndexedDB() {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openDB(name, version, onUpgrade) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, version);
    req.onupgradeneeded = (ev) => onUpgrade(ev.target.result);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error(`IndexedDB open failed: ${name}`));
  });
}

function idbTx(db, storeName, mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result;
    try {
      result = fn(store);
    } catch (err) {
      reject(err);
      return;
    }
    tx.oncomplete = () => resolve(result?.result !== undefined ? result.result : result);
    tx.onerror = () => reject(tx.error || new Error(`IndexedDB tx failed: ${storeName}`));
  });
}

function reqPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function getTodayISO(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export class RisonatoreStore {
  constructor() {
    this.opsDb = null;
    this.emoDb = null;
    this.memoryMode = false;
    this.mem = {
      groups: new Map(),
      events: [],
      settings: { ...DEFAULT_SETTINGS },
      emotions: [],
      drawings: []
    };
  }

  async init() {
    if (!hasIndexedDB()) {
      this.memoryMode = true;
      return;
    }
    try {
      this.opsDb = await openDB(OPS_DB_NAME, OPS_DB_VERSION, (db) => {
        if (!db.objectStoreNames.contains('groups')) {
          const g = db.createObjectStore('groups', { keyPath: 'storageKey' });
          g.createIndex('byShiftDate', 'shiftDateISO', { unique: false });
        }
        if (!db.objectStoreNames.contains('events')) {
          const e = db.createObjectStore('events', { keyPath: 'eventId' });
          e.createIndex('byShiftDate', 'shiftDateISO', { unique: false });
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'key' });
        }
      });

      this.emoDb = await openDB(EMO_DB_NAME, EMO_DB_VERSION, (db) => {
        if (!db.objectStoreNames.contains('drops')) {
          const d = db.createObjectStore('drops', { keyPath: 'id' });
          d.createIndex('byShiftDate', 'shiftDateISO', { unique: false });
        }
        if (!db.objectStoreNames.contains('drawings')) {
          const dr = db.createObjectStore('drawings', { keyPath: 'id' });
          dr.createIndex('byCreatedAt', 'createdAtMs', { unique: false });
        }
      });
    } catch {
      this.memoryMode = true;
    }
  }

  async getSettings() {
    if (this.memoryMode || !this.opsDb) {
      return { ...DEFAULT_SETTINGS, ...this.mem.settings };
    }
    const tx = this.opsDb.transaction('settings', 'readonly');
    const row = await reqPromise(tx.objectStore('settings').get('app_settings'));
    return { ...DEFAULT_SETTINGS, ...(row?.value || {}) };
  }

  async saveSettings(partial) {
    const merged = { ...(await this.getSettings()), ...partial };
    this.mem.settings = merged;
    if (!this.memoryMode && this.opsDb) {
      await idbTx(this.opsDb, 'settings', 'readwrite', (store) =>
        store.put({ key: 'app_settings', value: merged })
      );
    }
    return merged;
  }

  async listGroupsForDate(shiftDateISO) {
    if (this.memoryMode || !this.opsDb) {
      return [...this.mem.groups.values()]
        .filter((g) => g.shiftDateISO === shiftDateISO)
        .sort(sortGroupsChrono);
    }
    const tx = this.opsDb.transaction('groups', 'readonly');
    const idx = tx.objectStore('groups').index('byShiftDate');
    const rows = await reqPromise(idx.getAll(shiftDateISO));
    return (rows || []).sort(sortGroupsChrono);
  }

  async saveGroup(group) {
    const shiftDateISO = group.shiftDateISO || getTodayISO();
    const record = {
      ...group,
      shiftDateISO,
      storageKey: `${shiftDateISO}::${group.id}`,
      updatedAtMs: Date.now()
    };
    this.mem.groups.set(record.storageKey, record);
    if (!this.memoryMode && this.opsDb) {
      await idbTx(this.opsDb, 'groups', 'readwrite', (store) => store.put(record));
    }
    return record;
  }

  async deleteGroup(shiftDateISO, groupId) {
    const key = `${shiftDateISO}::${groupId}`;
    this.mem.groups.delete(key);
    if (!this.memoryMode && this.opsDb) {
      await idbTx(this.opsDb, 'groups', 'readwrite', (store) => store.delete(key));
    }
  }

  async clearDateGroups(shiftDateISO) {
    for (const [k, v] of this.mem.groups.entries()) {
      if (v.shiftDateISO === shiftDateISO) this.mem.groups.delete(k);
    }
    if (!this.memoryMode && this.opsDb) {
      const existing = await this.listGroupsForDate(shiftDateISO);
      await idbTx(this.opsDb, 'groups', 'readwrite', (store) => {
        for (const g of existing) store.delete(g.storageKey);
      });
    }
  }

  async appendEvent(type, shiftDateISO, payload = {}) {
    const event = {
      eventId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type,
      shiftDateISO,
      tsMs: Date.now(),
      payload
    };
    this.mem.events.push(event);
    if (!this.memoryMode && this.opsDb) {
      await idbTx(this.opsDb, 'events', 'readwrite', (store) => store.put(event));
    }
    return event;
  }

  async listEventsForDate(shiftDateISO) {
    if (this.memoryMode || !this.opsDb) {
      return this.mem.events.filter((e) => e.shiftDateISO === shiftDateISO);
    }
    const tx = this.opsDb.transaction('events', 'readonly');
    const idx = tx.objectStore('events').index('byShiftDate');
    return (await reqPromise(idx.getAll(shiftDateISO))) || [];
  }

  // --------------------------------------------------------------------------
  // Physically isolated Private Emotions DB (`risonatore_emotions_private`)
  // NEVER included in exportOperationsSnapshot() or future multi-station sync!
  // --------------------------------------------------------------------------
  async listEmotionDrops(shiftDateISO) {
    if (this.memoryMode || !this.emoDb) {
      const ls = readAllEmoFallback();
      const source = ls !== null ? ls : this.mem.emotions;
      return source
        .filter((d) => d.shiftDateISO === shiftDateISO)
        .sort((a, b) => a.minuteOfDay - b.minuteOfDay || a.tsMs - b.tsMs);
    }
    const tx = this.emoDb.transaction('drops', 'readonly');
    const idx = tx.objectStore('drops').index('byShiftDate');
    const rows = (await reqPromise(idx.getAll(shiftDateISO))) || [];
    return rows.sort((a, b) => a.minuteOfDay - b.minuteOfDay || a.tsMs - b.tsMs);
  }

  async addEmotionDrop(drop) {
    const record = {
      id: drop.id || `drop-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      shiftDateISO: drop.shiftDateISO || getTodayISO(),
      minuteOfDay: Number(drop.minuteOfDay),
      tsMs: drop.tsMs || Date.now(),
      emotionId: drop.emotionId,
      intensity: Math.max(1, Math.min(3, Number(drop.intensity || 1))),
      tag: drop.tag || null
    };
    this.mem.emotions.push(record);
    if (!this.memoryMode && this.emoDb) {
      await idbTx(this.emoDb, 'drops', 'readwrite', (store) => store.put(record));
    } else {
      const ls = readAllEmoFallback();
      if (ls !== null) writeAllEmoFallback([...ls, record]);
    }
    return record;
  }

  async deleteLastEmotionDrop(shiftDateISO) {
    const list = await this.listEmotionDrops(shiftDateISO);
    if (!list.length) return null;
    const latest = [...list].sort((a, b) => b.tsMs - a.tsMs)[0];
    this.mem.emotions = this.mem.emotions.filter((d) => d.id !== latest.id);
    if (!this.memoryMode && this.emoDb) {
      await idbTx(this.emoDb, 'drops', 'readwrite', (store) => store.delete(latest.id));
    } else {
      const ls = readAllEmoFallback();
      if (ls !== null) writeAllEmoFallback(ls.filter((d) => d.id !== latest.id));
    }
    return latest;
  }

  async clearEmotionDrops(shiftDateISO) {
    this.mem.emotions = this.mem.emotions.filter((d) => d.shiftDateISO !== shiftDateISO);
    if (!this.memoryMode && this.emoDb) {
      const list = await this.listEmotionDrops(shiftDateISO);
      await idbTx(this.emoDb, 'drops', 'readwrite', (store) => {
        for (const d of list) store.delete(d.id);
      });
    } else {
      const ls = readAllEmoFallback();
      if (ls !== null) writeAllEmoFallback(ls.filter((d) => d.shiftDateISO !== shiftDateISO));
    }
  }

  // Private practice drawings (Galerie — strictly local on phone, NEVER in ops export)
  async listMirrorDrawings() {
    if (this.memoryMode || !this.emoDb) {
      const ls = readAllDrawingsFallback();
      const source = ls !== null ? ls : this.mem.drawings;
      return [...source].sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
    }
    const tx = this.emoDb.transaction('drawings', 'readonly');
    const rows = (await reqPromise(tx.objectStore('drawings').getAll())) || [];
    return rows.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
  }

  async addMirrorDrawing(drawing) {
    const record = {
      id: drawing.id || `draw-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      practiceId: drawing.practiceId || 'mandala',
      practiceTitle: drawing.practiceTitle || 'Mandala de l’instant',
      shiftDateISO: drawing.shiftDateISO || getTodayISO(),
      createdAtMs: drawing.createdAtMs || Date.now(),
      dataUrl: drawing.dataUrl || '',
      note: typeof drawing.note === 'string' ? drawing.note.trim() : '',
      moment: drawing.moment || null
    };
    this.mem.drawings.push(record);
    if (!this.memoryMode && this.emoDb) {
      await idbTx(this.emoDb, 'drawings', 'readwrite', (store) => store.put(record));
    } else {
      const ls = readAllDrawingsFallback();
      if (ls !== null) writeAllDrawingsFallback([record, ...ls]);
    }
    return record;
  }

  async deleteMirrorDrawing(id) {
    this.mem.drawings = this.mem.drawings.filter((d) => d.id !== id);
    if (!this.memoryMode && this.emoDb) {
      await idbTx(this.emoDb, 'drawings', 'readwrite', (store) => store.delete(id));
    } else {
      const ls = readAllDrawingsFallback();
      if (ls !== null) writeAllDrawingsFallback(ls.filter((d) => d.id !== id));
    }
  }

  /**
   * Builds a clean, PII-free, emotion-free operational JSON export for the shift.
   */
  async exportOperationsSnapshot(shiftDateISO) {
    const groups = await this.listGroupsForDate(shiftDateISO);
    const events = await this.listEventsForDate(shiftDateISO);
    return {
      app: 'Risonatore',
      exportType: 'operations_only_no_emotions_no_pii',
      shiftDateISO,
      exportedAtISO: new Date().toISOString(),
      groups: groups.map((g) => ({
        reservationId: g.reservationId,
        groupName: g.groupName,
        groupType: g.groupType,
        museum: g.museum,
        visitOrderIndex: g.visitOrderIndex,
        multiSiteMuseums: g.multiSiteMuseums,
        scheduledTime: g.scheduledTime,
        expectedCount: g.expectedCount,
        status: g.status,
        arrivedAtMs: g.arrivedAtMs,
        billedAtMs: g.billedAtMs,
        billingDurationSec: g.billingDurationSec,
        arrivalPunctuality: g.arrivalPunctuality,
        binNumber: g.binNumber || '',
        orderNumber: g.orderNumber || '',
        calculation: g.lastCalculation
          ? {
              tariffMode: g.lastCalculation.tariffMode,
              isXtraRequired: g.lastCalculation.isXtraRequired,
              netPaying: g.lastCalculation.netPaying,
              groupGratuities: g.lastCalculation.groupGratuities,
              totalPresent: g.lastCalculation.totalPresent
            }
          : null
      })),
      eventCount: events.length
    };
  }
}

function sortGroupsChrono(a, b) {
  const ta = a.scheduledTime || '99:99';
  const tb = b.scheduledTime || '99:99';
  if (ta !== tb) return ta.localeCompare(tb);
  return String(a.groupName || '').localeCompare(String(b.groupName || ''));
}
