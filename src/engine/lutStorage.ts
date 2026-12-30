import type { LutDefinition } from '../types/project';

const DB_NAME = 'resolvelite_luts_db';
const STORE_NAME = 'custom_luts';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

interface StoredLutRecord {
  id: string;
  name: string;
  size: number;
  data: ArrayBuffer;
  previewGradient?: string;
}

export async function saveCustomLutToDb(lut: LutDefinition): Promise<void> {
  try {
    const db = await openDb();
    const copy = new Uint8Array(lut.data);
    const record: StoredLutRecord = {
      id: lut.id,
      name: lut.name,
      size: lut.size,
      data: copy.buffer,
      previewGradient: lut.previewGradient
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore storage errors on restricted private windows
  }
}

export async function loadCustomLutsFromDb(): Promise<LutDefinition[]> {
  try {
    const db = await openDb();
    const rows = await new Promise<StoredLutRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result || []) as StoredLutRecord[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      size: r.size,
      data: new Uint8Array(r.data),
      isCustom: true,
      previewGradient: r.previewGradient || 'linear-gradient(135deg, #334155, #f97316, #fde047)'
    }));
  } catch {
    return [];
  }
}

export async function deleteCustomLutFromDb(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function clearAllCustomLutsFromDb(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}
