import type { ProjectSnapshot } from '../types/project';
import { clearAllCustomLutsFromDb } from './lutStorage';

export interface FileSystemFileHandleLike {
  name: string;
  kind?: 'file';
  getFile: () => Promise<File>;
  queryPermission?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

interface OpenFilePickerOptionsLike {
  multiple?: boolean;
  types?: Array<{
    description?: string;
    accept: Record<string, string[]>;
  }>;
}

interface WindowWithFilePicker extends Window {
  showOpenFilePicker?: (opts?: OpenFilePickerOptionsLike) => Promise<FileSystemFileHandleLike[]>;
}

export interface StoredMediaRecord {
  assetId: string;
  mode: 'handle' | 'blob' | 'ref';
  name: string;
  sizeBytes?: number;
  mimeType?: string;
  handle?: FileSystemFileHandleLike;
  blob?: Blob;
  updatedAt: number;
}

export const IDB_MAX_BLOB_BYTES = 250 * 1024 * 1024; // 250 MB

const DB_NAME = 'resolvelite_project_db';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const STORE_MEDIA = 'media_files';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_MEDIA)) {
        db.createObjectStore(STORE_MEDIA, { keyPath: 'assetId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open project DB'));
  });
}

export function canUseFileSystemPicker(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof (window as WindowWithFilePicker).showOpenFilePicker !== 'function') return false;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (/Electron/i.test(ua)) return false;
  if ('Capacitor' in (window as unknown as Record<string, unknown>)) return false;
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return false;
  const proto = window.location?.protocol || '';
  if (proto !== 'http:' && proto !== 'https:') return false;
  return true;
}

export async function openLocalMediaPicker(): Promise<Array<{ file: File; handle?: FileSystemFileHandleLike }> | null> {
  if (!canUseFileSystemPicker()) return null;
  const picker = (window as WindowWithFilePicker).showOpenFilePicker!;

  try {
    const handles = await picker({
      multiple: true,
      types: [
        {
          description: 'Media & LUTs',
          accept: {
            'video/*': ['.mp4', '.mov', '.webm', '.mkv', '.m4v'],
            'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif'],
            'audio/*': ['.mp3', '.wav', '.m4a', '.ogg', '.aac', '.flac'],
            'text/plain': ['.cube']
          }
        }
      ]
    });
    const out: Array<{ file: File; handle?: FileSystemFileHandleLike }> = [];
    for (const handle of handles) {
      const file = await handle.getFile();
      out.push({ file, handle });
    }
    return out;
  } catch (err) {
    const e = err as { name?: string };
    if (e?.name === 'AbortError') return [];
    // SecurityError / unsupported context (e.g., mobile/iframe) -> fallback to <input type="file">
    return null;
  }
}

export async function saveMediaBlobToDb(assetId: string, file: File): Promise<'idb' | 'session'> {
  try {
    const db = await openDb();
    const fitsInIdb = file.size <= IDB_MAX_BLOB_BYTES;
    const record: StoredMediaRecord = {
      assetId,
      mode: fitsInIdb ? 'blob' : 'ref',
      name: file.name,
      sizeBytes: file.size,
      mimeType: file.type,
      blob: fitsInIdb ? file : undefined,
      updatedAt: Date.now()
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_MEDIA, 'readwrite');
      tx.objectStore(STORE_MEDIA).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return fitsInIdb ? 'idb' : 'session';
  } catch {
    return 'session';
  }
}

export async function saveMediaHandleToDb(
  assetId: string,
  file: File,
  handle: FileSystemFileHandleLike
): Promise<'handle' | 'idb' | 'session'> {
  try {
    const db = await openDb();
    const record: StoredMediaRecord = {
      assetId,
      mode: 'handle',
      name: file.name,
      sizeBytes: file.size,
      mimeType: file.type,
      handle,
      updatedAt: Date.now()
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_MEDIA, 'readwrite');
      tx.objectStore(STORE_MEDIA).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return 'handle';
  } catch {
    // Fallback if structured cloning the handle fails in this browser
    return saveMediaBlobToDb(assetId, file);
  }
}

export async function getMediaRecordFromDb(assetId: string): Promise<StoredMediaRecord | null> {
  try {
    const db = await openDb();
    const record = await new Promise<StoredMediaRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const req = tx.objectStore(STORE_MEDIA).get(assetId);
      req.onsuccess = () => resolve(req.result as StoredMediaRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record ?? null;
  } catch {
    return null;
  }
}

export async function getAllMediaRecordsFromDb(): Promise<Map<string, StoredMediaRecord>> {
  const map = new Map<string, StoredMediaRecord>();
  try {
    const db = await openDb();
    const rows = await new Promise<StoredMediaRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const req = tx.objectStore(STORE_MEDIA).getAll();
      req.onsuccess = () => resolve((req.result as StoredMediaRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    for (const r of rows) {
      map.set(r.assetId, r);
    }
  } catch {
    // ignore
  }
  return map;
}

export async function deleteMediaRecordsFromDb(assetIds: string[]): Promise<void> {
  if (assetIds.length === 0) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_MEDIA, 'readwrite');
      const store = tx.objectStore(STORE_MEDIA);
      for (const id of assetIds) store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function pruneUnusedMediaRecords(activeAssetIds: string[]): Promise<void> {
  try {
    const keep = new Set(activeAssetIds);
    const db = await openDb();
    const keys = await new Promise<string[]>((resolve, reject) => {
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const req = tx.objectStore(STORE_MEDIA).getAllKeys();
      req.onsuccess = () => resolve(((req.result as string[]) || []).map(String));
      req.onerror = () => reject(req.error);
    });
    const toDelete = keys.filter((k) => !keep.has(k));
    if (toDelete.length > 0) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_MEDIA, 'readwrite');
        const store = tx.objectStore(STORE_MEDIA);
        for (const k of toDelete) store.delete(k);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
    db.close();
  } catch {
    // ignore
  }
}

export async function requestStoredHandlePermission(assetId: string): Promise<File | null> {
  const rec = await getMediaRecordFromDb(assetId);
  if (!rec || rec.mode !== 'handle' || !rec.handle) return null;
  try {
    let perm: 'granted' | 'denied' | 'prompt' = 'granted';
    if (typeof rec.handle.queryPermission === 'function') {
      perm = await rec.handle.queryPermission({ mode: 'read' });
    }
    if (perm !== 'granted' && typeof rec.handle.requestPermission === 'function') {
      perm = await rec.handle.requestPermission({ mode: 'read' });
    }
    if (perm !== 'granted') return null;
    return await rec.handle.getFile();
  } catch {
    return null;
  }
}

export async function saveProjectToDb(snapshot: ProjectSnapshot): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    tx.objectStore(STORE_PROJECTS).put({ id: 'latest', snapshot });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function loadProjectFromDb(): Promise<ProjectSnapshot | null> {
  try {
    const db = await openDb();
    const row = await new Promise<{ id: string; snapshot?: ProjectSnapshot } | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).get('latest');
      req.onsuccess = () => resolve(req.result as { id: string; snapshot?: ProjectSnapshot } | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return row?.snapshot ?? null;
  } catch {
    return null;
  }
}

export async function getStorageUsageSummary(): Promise<{
  usageBytes: number;
  mediaCount: number;
  mediaBytes: number;
}> {
  let usageBytes = 0;
  try {
    const est = await navigator.storage?.estimate?.();
    if (est?.usage && Number.isFinite(est.usage)) usageBytes = est.usage;
  } catch {
    // ignore
  }

  let mediaCount = 0;
  let mediaBytes = 0;
  try {
    const records = await getAllMediaRecordsFromDb();
    mediaCount = records.size;
    records.forEach((rec) => {
      if (rec.mode === 'blob' && rec.blob) {
        mediaBytes += rec.blob.size;
      }
    });
  } catch {
    // ignore
  }

  return { usageBytes, mediaCount, mediaBytes };
}

export async function clearAppCacheStorage(options: { includeLutsAndKeys: boolean }): Promise<void> {
  // 1. Clear project & cached media files in IndexedDB
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_PROJECTS, STORE_MEDIA], 'readwrite');
      tx.objectStore(STORE_PROJECTS).clear();
      tx.objectStore(STORE_MEDIA).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }

  // 2. Remove autosave snapshot from localStorage
  try {
    localStorage.removeItem('resolvelite_studio_autosave_v2');
  } catch {
    // ignore
  }

  // 3. Clear service worker offline shell caches
  try {
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.toLowerCase().includes('resolvelite'))
          .map((k) => caches.delete(k))
      );
    }
  } catch {
    // ignore
  }

  // 4. Optional: clear custom .cube LUTs and saved free API keys (keeps language setting)
  if (options.includeLutsAndKeys) {
    await clearAllCustomLutsFromDb();
    try {
      localStorage.removeItem('resolvelite_ai_cfg_v2');
      const toRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('resolvelite_speech')) toRemove.push(key);
      }
      toRemove.forEach((k) => localStorage.removeItem(k));
    } catch {
      // ignore
    }
  }
}
