import type {
  BackupPayload,
  ObraRecord,
  StoredNetwork,
  VistoriaPonto,
  VistoriaRecord,
  VistoriaReport,
} from '../types';
import { estimateDataUrlBytes } from './imageCompress';

const DB_NAME = 'diario-obra-vistoria-db';
const DB_VERSION = 2;
const STORE_VISTORIAS = 'vistorias';
const STORE_MALHA = 'malha';
const STORE_OBRAS = 'obras';
const DRAFT_KEY = 'diario-obra-draft-v1';
const ACTIVE_OBRA_KEY = 'diario-obra-ativa-id-v1';
const LEGACY_VISTORIAS_LS_KEY = 'diario-obra-vistorias-fallback';
const LEGACY_MALHA_LS_KEY = 'diario-obra-malha-fallback';

let cachedDbPromise: Promise<IDBDatabase> | null = null;
let legacyMigrationDone = false;

function openDatabase(): Promise<IDBDatabase> {
  if (cachedDbPromise) {
    return cachedDbPromise;
  }

  cachedDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      cachedDbPromise = null;
      reject(
        new Error(
          'IndexedDB não disponível neste navegador. Não é possível armazenar fotos offline sem IndexedDB.'
        )
      );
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

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        cachedDbPromise = null;
      };
      db.onclose = () => {
        cachedDbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      cachedDbPromise = null;
      reject(request.error || new Error('Falha ao abrir banco local IndexedDB.'));
    };
  });

  return cachedDbPromise;
}

/**
 * Silently requests persistent storage so Safari/iOS and mobile browsers
 * avoid evicting offline IndexedDB inspection photos.
 */
export async function requestPersistentOfflineStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // ignore unsupported environments
  }
  return false;
}

export function isVistoriaReportObject(
  value: unknown
): value is VistoriaReport {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    typeof (value as VistoriaReport).id === 'string' &&
    Array.isArray((value as VistoriaReport).itens)
  );
}

function formatDefaultVistoriaTitle(dateStr: string): string {
  if (!dateStr) return 'Vistoria Técnica';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    const months = [
      'Jan',
      'Fev',
      'Mar',
      'Abr',
      'Mai',
      'Jun',
      'Jul',
      'Ago',
      'Set',
      'Out',
      'Nov',
      'Dez',
    ];
    const mIdx = Number(parts[1]) - 1;
    const mName = months[mIdx] || parts[1];
    return `Vistoria - ${parts[2]}/${mName}/${parts[0]}`;
  }
  return `Vistoria - ${dateStr}`;
}

/**
 * Converts legacy single-photo VistoriaRecord items into consolidated VistoriaReport
 * objects (grouping by Obra + Date so field photos from the same day become one report).
 */
export function normalizeToVistoriaReports(
  rawItems: Array<VistoriaReport | VistoriaRecord>
): { reports: VistoriaReport[]; migratedLegacyIds: string[] } {
  const reports: VistoriaReport[] = [];
  const legacyByGroup = new Map<string, VistoriaRecord[]>();
  const migratedLegacyIds: string[] = [];

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') continue;
    if (isVistoriaReportObject(raw)) {
      reports.push({
        ...raw,
        titulo: (raw.titulo || '').trim() || formatDefaultVistoriaTitle(raw.data),
        trechoSre: raw.trechoSre || raw.itens[0]?.trechoSre || 'Não informado',
        updatedAt: raw.updatedAt || raw.createdAt || Date.now(),
        createdAt: raw.createdAt || Date.now(),
      });
    } else {
      const legacy = raw as VistoriaRecord;
      migratedLegacyIds.push(legacy.id);
      const groupKey = [
        legacy.obraId || (legacy.nomeObra || '').trim().toLowerCase() || legacy.rodovia || 'sem-obra',
        legacy.data || 'sem-data',
      ].join('::');
      const bucket = legacyByGroup.get(groupKey) || [];
      bucket.push(legacy);
      legacyByGroup.set(groupKey, bucket);
    }
  }

  for (const group of legacyByGroup.values()) {
    group.sort((a, b) => a.createdAt - b.createdAt);
    const first = group[0];
    const last = group[group.length - 1];
    const itens: VistoriaPonto[] = group.map((item) => ({
      id: item.id,
      data: item.data,
      hora: item.hora,
      latitude: item.latitude,
      longitude: item.longitude,
      lote: item.lote,
      trechoSre: item.trechoSre || 'Não informado',
      estacaKm: item.estacaKm || '',
      categoria: item.categoria,
      status: item.status,
      observacoes: item.observacoes || '',
      fotoDataUrl: item.fotoDataUrl,
      fotoTamanhoKb: item.fotoTamanhoKb,
      fotoArquivoNome: item.fotoArquivoNome,
      createdAt: item.createdAt || Date.now(),
    }));

    const reportId = `migrated-${first.id}`;
    reports.push({
      id: reportId,
      titulo:
        first.tituloVistoria ||
        formatDefaultVistoriaTitle(first.data),
      data: first.data,
      obraId: first.obraId,
      nomeObra: first.nomeObra,
      rodovia: first.rodovia,
      trecho: first.trecho,
      lote: first.lote,
      trechoSre: first.trechoSre || 'Não informado',
      fiscalResponsavel: first.fiscalResponsavel,
      itens,
      createdAt: first.createdAt || Date.now(),
      updatedAt: last.createdAt || Date.now(),
    });
  }

  reports.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
  return { reports, migratedLegacyIds };
}

/**
 * Flattens one or more consolidated VistoriaReports into VistoriaRecord points
 * for map markers, PDF rows, Excel/KML/ZIP/GeoJSON exports, and technical prose.
 */
export function flattenVistoriaReports(reports: VistoriaReport[]): VistoriaRecord[] {
  const flat: VistoriaRecord[] = [];
  for (const report of reports) {
    for (const item of report.itens || []) {
      flat.push({
        id: item.id,
        vistoriaId: report.id,
        tituloVistoria: report.titulo,
        data: item.data || report.data,
        hora: item.hora || '',
        latitude: item.latitude,
        longitude: item.longitude,
        obraId: report.obraId,
        nomeObra: report.nomeObra,
        lote: item.lote || report.lote,
        fiscalResponsavel: report.fiscalResponsavel,
        trechoSre: item.trechoSre || report.trechoSre || 'Não informado',
        rodovia: report.rodovia,
        trecho: report.trecho,
        estacaKm: item.estacaKm || '',
        categoria: item.categoria,
        status: item.status,
        observacoes: item.observacoes || '',
        fotoDataUrl: item.fotoDataUrl,
        fotoTamanhoKb: item.fotoTamanhoKb,
        fotoArquivoNome: item.fotoArquivoNome,
        createdAt: item.createdAt || report.createdAt,
      });
    }
  }
  return flat;
}

/**
 * One-time migration: moves any legacy vistorias previously stored in localStorage
 * into IndexedDB and deletes the localStorage key so photos NEVER remain in localStorage.
 */
async function migrateLegacyLocalStorageToIndexedDb(db: IDBDatabase): Promise<void> {
  if (legacyMigrationDone) return;
  legacyMigrationDone = true;

  try {
    const raw = localStorage.getItem(LEGACY_VISTORIAS_LS_KEY);
    if (raw) {
      const legacyItems = JSON.parse(raw) as Array<VistoriaReport | VistoriaRecord>;
      if (Array.isArray(legacyItems) && legacyItems.length > 0) {
        const { reports } = normalizeToVistoriaReports(legacyItems);
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE_VISTORIAS, 'readwrite');
          const store = tx.objectStore(STORE_VISTORIAS);
          for (const rep of reports) {
            store.put(rep);
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      }
      localStorage.removeItem(LEGACY_VISTORIAS_LS_KEY);
    }
    if (localStorage.getItem(LEGACY_MALHA_LS_KEY)) {
      localStorage.removeItem(LEGACY_MALHA_LS_KEY);
    }
  } catch {
    // ignore legacy cleanup issues
  }
}

// --- Storage Usage Metrics ---

export interface StorageUsageStats {
  vistoriasBytes: number;
  photosBytes: number;
  photosCount: number;
  recordsCount: number;
  reportsCount: number;
  browserUsageBytes: number | null;
  browserQuotaBytes: number | null;
  engine: 'IndexedDB';
}

export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) {
    return `${mb.toFixed(mb >= 100 ? 0 : 1).replace('.', ',')} MB`;
  }
  return `${(mb / 1024).toFixed(2).replace('.', ',')} GB`;
}

export async function getStorageUsageStats(
  reports: VistoriaReport[]
): Promise<StorageUsageStats> {
  let photosBytes = 0;
  let photosCount = 0;
  let metadataBytes = 0;
  let recordsCount = 0;

  for (const report of reports) {
    metadataBytes += 300 + (report.titulo?.length || 0) * 2 + (report.nomeObra?.length || 0) * 2;
    for (const item of report.itens || []) {
      recordsCount += 1;
      if (item.fotoDataUrl) {
        photosCount += 1;
        photosBytes += estimateDataUrlBytes(item.fotoDataUrl);
      } else if (item.fotoTamanhoKb && item.fotoTamanhoKb > 0) {
        photosCount += 1;
        photosBytes += item.fotoTamanhoKb * 1024;
      }
      metadataBytes += 200 + (item.observacoes?.length || 0) * 2;
    }
  }

  let browserUsageBytes: number | null = null;
  let browserQuotaBytes: number | null = null;

  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number' && Number.isFinite(est.usage)) {
        browserUsageBytes = est.usage;
      }
      if (typeof est.quota === 'number' && Number.isFinite(est.quota) && est.quota > 0) {
        browserQuotaBytes = est.quota;
      }
    }
  } catch {
    // Safari private mode / older iOS may omit estimate()
  }

  return {
    vistoriasBytes: photosBytes + metadataBytes,
    photosBytes,
    photosCount,
    recordsCount,
    reportsCount: reports.length,
    browserUsageBytes,
    browserQuotaBytes,
    engine: 'IndexedDB',
  };
}

// --- Vistorias Consolidated Reports (Exclusively IndexedDB — NEVER localStorage) ---

export async function getAllVistorias(): Promise<VistoriaReport[]> {
  const db = await openDatabase();
  await migrateLegacyLocalStorageToIndexedDb(db);

  const rawItems = await new Promise<Array<VistoriaReport | VistoriaRecord>>(
    (resolve, reject) => {
      const tx = db.transaction(STORE_VISTORIAS, 'readonly');
      const store = tx.objectStore(STORE_VISTORIAS);
      const req = store.getAll();
      req.onsuccess = () =>
        resolve((req.result as Array<VistoriaReport | VistoriaRecord>) || []);
      req.onerror = () =>
        reject(req.error || new Error('Erro ao carregar vistorias do IndexedDB.'));
    }
  );

  const { reports, migratedLegacyIds } = normalizeToVistoriaReports(rawItems);

  // If legacy single-photo records were found in IndexedDB, upgrade them in-place seamlessly
  if (migratedLegacyIds.length > 0) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_VISTORIAS, 'readwrite');
        const store = tx.objectStore(STORE_VISTORIAS);
        for (const legacyId of migratedLegacyIds) {
          store.delete(legacyId);
        }
        for (const rep of reports) {
          store.put(rep);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // Keep normalized in-memory reports even if cleanup transaction fails
    }
  }

  return reports;
}

export async function saveVistoria(report: VistoriaReport): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_VISTORIAS, 'readwrite');
    const store = tx.objectStore(STORE_VISTORIAS);
    const req = store.put(report);
    req.onsuccess = () => resolve();
    req.onerror = () =>
      reject(
        req.error ||
          new Error(
            'Não foi possível salvar a vistoria no IndexedDB. Verifique o espaço disponível no aparelho.'
          )
      );
  });
}

export async function deleteVistoria(id: string): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_VISTORIAS, 'readwrite');
    const store = tx.objectStore(STORE_VISTORIAS);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('Erro ao excluir vistoria do IndexedDB.'));
  });
}

// --- Obras ---

export async function getAllObras(): Promise<ObraRecord[]> {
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
    req.onerror = () => reject(req.error || new Error('Erro ao carregar obras do IndexedDB.'));
  });
}

export async function saveObra(record: ObraRecord): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_OBRAS, 'readwrite');
    const store = tx.objectStore(STORE_OBRAS);
    const req = store.put(record);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('Erro ao salvar obra no IndexedDB.'));
  });
}

export async function deleteObra(id: string): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_OBRAS, 'readwrite');
    const store = tx.objectStore(STORE_OBRAS);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('Erro ao excluir obra do IndexedDB.'));
  });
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

// --- Malha Rodoviária (IndexedDB only) ---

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
    return null;
  }
}

export async function saveStoredNetwork(network: StoredNetwork): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_MALHA, 'readwrite');
    const store = tx.objectStore(STORE_MALHA);
    const req = store.put(network);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('Erro ao salvar malha no IndexedDB.'));
  });
}

export async function clearStoredNetwork(): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_MALHA, 'readwrite');
    const store = tx.objectStore(STORE_MALHA);
    const req = store.delete('active-network');
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

// --- Backup Export / Import (supports both v1 flat and v2 consolidated reports) ---

export async function buildBackupPayload(activeObraId: string | null): Promise<BackupPayload> {
  const [obras, vistorias] = await Promise.all([getAllObras(), getAllVistorias()]);
  return {
    app: 'diario-obra-vistoria',
    version: 2,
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
  if (
    !obj ||
    typeof obj !== 'object' ||
    (!Array.isArray(obj.obras) && !Array.isArray(obj.vistorias))
  ) {
    throw new Error(
      'Este arquivo não corresponde a um backup válido do Diário de Obra & Vistoria.'
    );
  }

  const obrasToImport = Array.isArray(obj.obras) ? obj.obras : [];
  const rawVistorias = Array.isArray(obj.vistorias) ? obj.vistorias : [];
  const { reports } = normalizeToVistoriaReports(rawVistorias);

  for (const obra of obrasToImport) {
    if (obra && typeof obra.id === 'string' && typeof obra.nome === 'string') {
      await saveObra(obra);
    }
  }

  for (const report of reports) {
    await saveVistoria(report);
  }

  const importedActiveId =
    typeof obj.activeObraId === 'string' ? obj.activeObraId : null;
  if (importedActiveId) {
    saveActiveObraId(importedActiveId);
  }

  return {
    obrasCount: obrasToImport.length,
    vistoriasCount: reports.length,
    activeObraId: importedActiveId,
  };
}

// --- Draft Meta (tiny text preference only — never photos) ---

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
