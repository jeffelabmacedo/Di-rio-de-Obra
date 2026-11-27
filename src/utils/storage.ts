import type { BackupPayload, ObraRecord, StoredNetwork, VistoriaRecord } from '../types';

const DB_NAME = 'diario-obra-vistoria-db';
const DB_VERSION = 2;
const STORE_VISTORIAS = 'vistorias';
const STORE_MALHA = 'malha';
const STORE_OBRAS = 'obras';
const DRAFT_KEY = 'diario-obra-draft-v1';
const ACTIVE_OBRA_KEY = 'diario-obra-ativa-id-v1';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB não suportado neste navegador.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_VISTORIAS)) {
        db.createObjectStore(STORE_VISTORIAS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_MALHA)) {
        db.createObjectStore(STORE_MALHA, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_OBRAS)) {
        db.createObjectStore(STORE_OBRAS, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Falha ao abrir banco local.'));
  });
}

// --- Vistorias ---

export async function getAllVistorias(): Promise<VistoriaRecord[]> {
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_VISTORIAS, 'readonly');
      const store = tx.objectStore(STORE_VISTORIAS);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as VistoriaRecord[]) || [];
        items.sort((a, b) => b.createdAt - a.createdAt);
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    try {
      const raw = localStorage.getItem('diario-obra-vistorias-fallback');
      if (!raw) return [];
      const items = JSON.parse(raw) as VistoriaRecord[];
      return items.sort((a, b) => b.createdAt - a.createdAt);
    } catch {
      return [];
    }
  }
}

export async function saveVistoria(record: VistoriaRecord): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_VISTORIAS, 'readwrite');
      const store = tx.objectStore(STORE_VISTORIAS);
      const req = store.put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    const existing = await getAllVistorias();
    const updated = [record, ...existing.filter((item) => item.id !== record.id)];
    localStorage.setItem('diario-obra-vistorias-fallback', JSON.stringify(updated));
  }
}

export async function deleteVistoria(id: string): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_VISTORIAS, 'readwrite');
      const store = tx.objectStore(STORE_VISTORIAS);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    const existing = await getAllVistorias();
    const updated = existing.filter((item) => item.id !== id);
    localStorage.setItem('diario-obra-vistorias-fallback', JSON.stringify(updated));
  }
}

// --- Obras ---

export async function getAllObras(): Promise<ObraRecord[]> {
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_OBRAS, 'readonly');
      const store = tx.objectStore(STORE_OBRAS);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as ObraRecord[]) || [];
        items.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    try {
      const raw = localStorage.getItem('diario-obra-obras-fallback');
      if (!raw) return [];
      const items = JSON.parse(raw) as ObraRecord[];
      return items.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
    } catch {
      return [];
    }
  }
}

export async function saveObra(record: ObraRecord): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_OBRAS, 'readwrite');
      const store = tx.objectStore(STORE_OBRAS);
      const req = store.put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    const existing = await getAllObras();
    const updated = [record, ...existing.filter((item) => item.id !== record.id)];
    localStorage.setItem('diario-obra-obras-fallback', JSON.stringify(updated));
  }
}

export async function deleteObra(id: string): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_OBRAS, 'readwrite');
      const store = tx.objectStore(STORE_OBRAS);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    const existing = await getAllObras();
    const updated = existing.filter((item) => item.id !== id);
    localStorage.setItem('diario-obra-obras-fallback', JSON.stringify(updated));
  }
}

export function saveActiveObraId(id: string | null): void {
  try {
    if (id) {
      localStorage.setItem(ACTIVE_OBRA_KEY, id);
    } else {
      localStorage.removeItem(ACTIVE_OBRA_KEY);
    }
  } catch {
    // ignore storage restriction
  }
}

export function loadActiveObraId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_OBRA_KEY);
  } catch {
    return null;
  }
}

// --- Malha Rodoviária ---

export async function getStoredNetwork(): Promise<StoredNetwork | null> {
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_MALHA, 'readonly');
      const store = tx.objectStore(STORE_MALHA);
      const req = store.get('active-network');
      req.onsuccess = () => resolve((req.result as StoredNetwork) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    try {
      const raw = localStorage.getItem('diario-obra-malha-fallback');
      return raw ? (JSON.parse(raw) as StoredNetwork) : null;
    } catch {
      return null;
    }
  }
}

export async function saveStoredNetwork(network: StoredNetwork): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_MALHA, 'readwrite');
      const store = tx.objectStore(STORE_MALHA);
      const req = store.put(network);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    localStorage.setItem('diario-obra-malha-fallback', JSON.stringify(network));
  }
}

export async function clearStoredNetwork(): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_MALHA, 'readwrite');
      const store = tx.objectStore(STORE_MALHA);
      const req = store.delete('active-network');
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    localStorage.removeItem('diario-obra-malha-fallback');
  }
}

// --- Backup Export / Import ---

export async function buildBackupPayload(activeObraId: string | null): Promise<BackupPayload> {
  const [obras, vistorias] = await Promise.all([getAllObras(), getAllVistorias()]);
  return {
    app: 'diario-obra-vistoria',
    version: 1,
    exportedAt: new Date().toISOString(),
    activeObraId,
    obras,
    vistorias,
  };
}

export async function importBackupPayload(
  rawText: string
): Promise<{ obrasCount: number; vistoriasCount: number; activeObraId: string | null }> {
  const trimmed = (rawText || '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    throw new Error('O arquivo de backup está vazio ou incompleto.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error(
      'O arquivo de backup está corrompido, cortado ou não é um JSON válido.'
    );
  }

  const obj = parsed as Partial<BackupPayload> | null;
  if (!obj || typeof obj !== 'object' || (!Array.isArray(obj.obras) && !Array.isArray(obj.vistorias))) {
    throw new Error(
      'Este arquivo não corresponde a um backup válido do Diário de Obra & Vistoria.'
    );
  }

  const obrasToImport = Array.isArray(obj.obras) ? obj.obras : [];
  const vistoriasToImport = Array.isArray(obj.vistorias) ? obj.vistorias : [];

  for (const obra of obrasToImport) {
    if (obra && typeof obra.id === 'string' && typeof obra.nome === 'string') {
      await saveObra(obra);
    }
  }

  for (const vistoria of vistoriasToImport) {
    if (vistoria && typeof vistoria.id === 'string' && typeof vistoria.data === 'string') {
      await saveVistoria(vistoria);
    }
  }

  const importedActiveId =
    typeof obj.activeObraId === 'string' ? obj.activeObraId : null;
  if (importedActiveId) {
    saveActiveObraId(importedActiveId);
  }

  return {
    obrasCount: obrasToImport.length,
    vistoriasCount: vistoriasToImport.length,
    activeObraId: importedActiveId,
  };
}

// --- Draft Meta ---

export function saveDraftMeta(meta: { estacaKm?: string; trechoSre?: string }): void {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(meta));
  } catch {
    // ignore quota errors
  }
}

export function loadDraftMeta(): { estacaKm?: string; trechoSre?: string } {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}
