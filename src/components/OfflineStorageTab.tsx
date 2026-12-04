import {
  CheckCircle2,
  Database,
  Download,
  FileText,
  HardDrive,
  Loader2,
  Map as MapIcon,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { ObraRecord, RoadSegment, VistoriaReport } from '../types';
import { triggerBlobDownload } from '../utils/officeExports';
import {
  buildBackupPayload,
  flattenVistoriaReports,
  formatStorageBytes,
  getStorageUsageStats,
  importBackupPayload,
  type StorageUsageStats,
} from '../utils/storage';
import { exportVistoriasAsWord } from '../utils/wordExport';
import { PWAInstallButton } from './PWAInstallButton';

interface OfflineStorageTabProps {
  obras: ObraRecord[];
  vistorias: VistoriaReport[];
  activeObraId: string | null;
  segments: RoadSegment[];
  networkFileName: string | null;
  onRefreshAfterImport: (importedActiveId?: string | null) => Promise<void>;
  onOpenRoute: (route: 'diario' | 'malhas' | 'obras') => void;
}

export function OfflineStorageTab({
  obras,
  vistorias,
  activeObraId,
  segments,
  networkFileName,
  onRefreshAfterImport,
  onOpenRoute,
}: OfflineStorageTabProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [stats, setStats] = useState<StorageUsageStats | null>(null);
  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [isImportingBackup, setIsImportingBackup] = useState(false);
  const [isExportingWord, setIsExportingWord] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    getStorageUsageStats(vistorias).then((res) => {
      if (!cancelled) setStats(res);
    });
    return () => {
      cancelled = true;
    };
  }, [vistorias]);

  const activeObra = activeObraId ? obras.find((o) => o.id === activeObraId) || null : null;

  const handleExportBackup = async () => {
    if (isExportingBackup) return;
    setIsExportingBackup(true);
    setNotice(null);
    try {
      const payload = await buildBackupPayload(activeObraId);
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const stamp = new Date().toISOString().slice(0, 10);
      triggerBlobDownload(blob, `backup-diario-obra-${stamp}.json`);
      setNotice({
        type: 'success',
        text: `Backup exportado com ${payload.obras.length} obra(s) e ${payload.vistorias.length} vistoria(s).`,
      });
    } catch {
      setNotice({
        type: 'error',
        text: 'Não foi possível gerar o arquivo de backup JSON.',
      });
    } finally {
      setIsExportingBackup(false);
    }
  };

  const handleImportBackup = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isImportingBackup) return;
    setIsImportingBackup(true);
    setNotice(null);
    try {
      const raw = await file.text();
      const result = await importBackupPayload(raw);
      await onRefreshAfterImport(result.activeObraId);
      setNotice({
        type: 'success',
        text: `Backup restaurado no IndexedDB: ${result.obrasCount} obra(s) e ${result.vistoriasCount} vistoria(s).`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao importar backup.',
      });
    } finally {
      setIsImportingBackup(false);
    }
  };

  const handleQuickExportWord = async () => {
    if (isExportingWord || vistorias.length === 0) return;
    setIsExportingWord(true);
    setNotice(null);
    try {
      const targetReports = activeObra
        ? vistorias.filter((v) => v.obraId === activeObra.id)
        : vistorias;
      const reportsToUse = targetReports.length > 0 ? targetReports : vistorias;
      const flat = flattenVistoriaReports(reportsToUse);
      const { fileName, photoCount, totalCount } = await exportVistoriasAsWord({
        vistorias: flat,
        selectedObra: activeObra,
        obras,
        reportTitle: reportsToUse.length === 1 ? reportsToUse[0].titulo : undefined,
        reportDate: reportsToUse.length === 1 ? reportsToUse[0].data : undefined,
      });
      setNotice({
        type: 'success',
        text: `Word (${fileName}) gerado em grade 2 colunas (5,5 × 7,5 cm) com ${totalCount} registro(s) e ${photoCount} foto(s).`,
      });
    } catch {
      setNotice({
        type: 'error',
        text: 'Erro ao exportar relatório Word (.docx).',
      });
    } finally {
      setIsExportingWord(false);
    }
  };

  const quotaPct =
    stats?.browserUsageBytes !== null &&
    stats?.browserUsageBytes !== undefined &&
    stats?.browserQuotaBytes
      ? Math.min(100, Math.round((stats.browserUsageBytes / stats.browserQuotaBytes) * 100))
      : null;

  return (
    <div className="h-full overflow-y-auto bg-[#070B14] text-slate-100 p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-5">
          <div>
            <p className="font-mono-tabular text-xs text-amber-400">IndexedDB · Offline-First</p>
            <h1 className="font-display text-2xl font-bold tracking-tight text-white mt-0.5">
              Armazenamento Local e Backup
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Todas as obras, malhas KML/KMZ e fotografias comprimidas (1600 px JPEG 0.80) permanecem gravadas localmente no dispositivo.
            </p>
          </div>
          <PWAInstallButton />
        </header>

        {notice && (
          <div
            className={`rounded-xl border px-4 py-3 text-xs font-medium ${
              notice.type === 'success'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border-red-500/30 bg-red-500/10 text-red-200'
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* Storage Metrics */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5">
            <p className="text-xs text-slate-400">Vistorias salvas</p>
            <p className="font-mono-tabular text-3xl font-bold text-white mt-1.5">
              {stats?.reportsCount ?? vistorias.length}
            </p>
            <p className="font-mono-tabular text-xs text-slate-500 mt-1">
              {stats?.recordsCount ?? 0} pontos registrados
            </p>
          </div>

          <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5">
            <p className="text-xs text-slate-400">Fotos no IndexedDB</p>
            <p className="font-mono-tabular text-3xl font-bold text-sky-400 mt-1.5">
              {stats?.photosCount ?? 0}
            </p>
            <p className="font-mono-tabular text-xs text-slate-500 mt-1">
              {stats ? formatStorageBytes(stats.photosBytes) : 'Calculando...'}
            </p>
          </div>

          <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5">
            <p className="text-xs text-slate-400">Obras cadastradas</p>
            <p className="font-mono-tabular text-3xl font-bold text-amber-400 mt-1.5">
              {obras.length}
            </p>
            <p className="font-mono-tabular text-xs text-slate-500 mt-1">
              {segments.length} segmentos na malha ativa
            </p>
          </div>

          <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5">
            <p className="text-xs text-slate-400">Uso estimado do navegador</p>
            <p className="font-mono-tabular text-2xl font-bold text-emerald-400 mt-2">
              {stats
                ? formatStorageBytes(stats.browserUsageBytes ?? stats.vistoriasBytes)
                : '—'}
            </p>
            <p className="font-mono-tabular text-xs text-slate-500 mt-1">
              {stats?.browserQuotaBytes
                ? `de ${formatStorageBytes(stats.browserQuotaBytes)} (${quotaPct ?? 0}%)`
                : 'Armazenamento persistente'}
            </p>
          </div>
        </section>

        {/* Actions */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-4">
            <div className="flex items-start gap-3">
              <Database className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h2 className="text-base font-semibold text-white">Backup Completo (.json)</h2>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  Exporte todas as obras, faixas de KM, lotes, relatórios corridos e fotografias para transferir entre celular e computador.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleExportBackup}
                disabled={isExportingBackup}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2 text-xs font-semibold text-slate-950 transition disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {isExportingBackup ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{isExportingBackup ? 'Gerando backup...' : 'Exportar Backup (.json)'}</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isImportingBackup}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-100 transition disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {isImportingBackup ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Upload className="w-4 h-4 text-amber-400" aria-hidden="true" />
                )}
                <span>{isImportingBackup ? 'Restaurando...' : 'Importar Backup (.json)'}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportBackup}
                className="hidden"
              />
            </div>
          </div>

          <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-4">
            <div className="flex items-start gap-3">
              <HardDrive className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h2 className="text-base font-semibold text-white">Malha Carregada &amp; Exportação Word</h2>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  {networkFileName
                    ? `Malha em cache: ${networkFileName} (${segments.length} segmentos georreferenciados).`
                    : 'Nenhuma malha estadual carregada no mapa geral. Você pode importar arquivos KML/KMZ por obra ou no mapa.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleQuickExportWord}
                disabled={vistorias.length === 0 || isExportingWord}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-semibold text-slate-950 transition disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                {isExportingWord ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <FileText className="w-4 h-4" aria-hidden="true" />
                )}
                <span>
                  {isExportingWord ? 'Gerando Word...' : 'Relatório Word (.docx)'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onOpenRoute('malhas')}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-100 transition cursor-pointer whitespace-nowrap"
              >
                <MapIcon className="w-4 h-4 text-amber-400" aria-hidden="true" />
                <span>Abrir Mapa &amp; Malhas</span>
              </button>
            </div>
          </div>
        </section>

        <section className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" aria-hidden="true" />
            <div className="text-xs text-slate-300">
              <p className="font-semibold text-white">Padrão de Relatório Word (.docx) Ativo</p>
              <p className="text-slate-400 mt-0.5">
                Texto técnico corrido em ordem crescente de Km seguido de grade fotográfica de 2 colunas (7,5 × 5,5 cm horizontal · 5,5 × 7,5 cm vertical sem distorção).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenRoute('diario')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-amber-400 transition cursor-pointer whitespace-nowrap"
          >
            Ver Relatórios Salvos
          </button>
        </section>
      </div>
    </div>
  );
}
