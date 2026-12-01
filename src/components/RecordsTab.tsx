import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  Globe,
  HardDrive,
  Loader2,
  MapPin,
  OctagonAlert,
  Plus,
  ScrollText,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  VISTORIA_CATEGORIAS,
  VISTORIA_STATUSES,
  type ObraRecord,
  type VistoriaCategoria,
  type VistoriaPonto,
  type VistoriaRecord,
  type VistoriaReport,
  type VistoriaStatus,
} from '../types';
import { exportVistoriasAsGeoJson, parseKmValueInput } from '../utils/geoParser';
import {
  exportVistoriasAsExcel,
  exportVistoriasAsKml,
  exportVistoriasAsZip,
  formatDateBr,
  formatKmPlusNotation,
  generateTechnicalProseByKm,
  sortVistoriasByKmAscending,
} from '../utils/officeExports';
import {
  flattenVistoriaReports,
  formatStorageBytes,
  getStorageUsageStats,
  type StorageUsageStats,
} from '../utils/storage';
import { exportVistoriasAsWord } from '../utils/wordExport';
import { PrintableReport } from './PrintableReport';
import { StatusIndicator } from './StatusIndicator';

interface RecordsTabProps {
  vistorias: VistoriaReport[];
  obras: ObraRecord[];
  activeObraId: string | null;
  networkFileName: string | null;
  initialSelectedReportId?: string | null;
  onClearInitialSelectedReport?: () => void;
  onSaveVistoria: (report: VistoriaReport) => Promise<void>;
  onDeleteVistoria: (id: string) => Promise<void>;
  onContinueVistoria: (reportId: string) => void;
  onGoToNewInspection: () => void;
}

const REPORTS_PAGE_SIZE = 30;
const ITEMS_PAGE_SIZE = 60;

function computeKmRangeLabel(itens: VistoriaPonto[]): string | null {
  const nums = itens
    .map((i) => parseKmValueInput(i.estacaKm))
    .filter((v): v is number => v !== null && Number.isFinite(v));
  if (nums.length === 0) return null;
  const minKm = Math.min(...nums);
  const maxKm = Math.max(...nums);
  const minStr = formatKmPlusNotation(minKm.toFixed(3));
  const maxStr = formatKmPlusNotation(maxKm.toFixed(3));
  return Math.abs(maxKm - minKm) < 0.001 ? minStr : `${minStr} → ${maxStr}`;
}

export function RecordsTab({
  vistorias,
  obras,
  activeObraId,
  networkFileName,
  initialSelectedReportId,
  onClearInitialSelectedReport,
  onSaveVistoria,
  onDeleteVistoria,
  onContinueVistoria,
  onGoToNewInspection,
}: RecordsTabProps) {
  const [statusFilter, setStatusFilter] = useState<'Todos' | VistoriaStatus>('Todos');
  const [obraFilterId, setObraFilterId] = useState<string>('todas');
  const [searchTerm, setSearchTerm] = useState('');

  const [selectedReportId, setSelectedReportId] = useState<string | null>(
    initialSelectedReportId || null
  );
  const [confirmDeleteReportId, setConfirmDeleteReportId] = useState<string | null>(null);
  const [expandedPhoto, setExpandedPhoto] = useState<{
    dataUrl: string;
    title: string;
    subtitle: string;
  } | null>(null);

  // Inline item editor inside Relatório Corrido view
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    estacaKm: string;
    categoria: VistoriaCategoria;
    status: VistoriaStatus;
    observacoes: string;
  } | null>(null);
  const [isSavingItemEdit, setIsSavingItemEdit] = useState(false);

  const [reportsVisibleLimit, setReportsVisibleLimit] = useState(REPORTS_PAGE_SIZE);
  const [itemsVisibleLimit, setItemsVisibleLimit] = useState(ITEMS_PAGE_SIZE);

  // Storage usage telemetry (IndexedDB)
  const [storageStats, setStorageStats] = useState<StorageUsageStats | null>(null);

  // Export & technical prose modal states
  const [showReportPdf, setShowReportPdf] = useState(false);
  const [isExportingWord, setIsExportingWord] = useState(false);
  const [isExportingZip, setIsExportingZip] = useState(false);
  const [exportNotice, setExportNotice] = useState<{
    type: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);
  const [showTechnicalTextModal, setShowTechnicalTextModal] = useState(false);
  const [technicalTextScopeId, setTechnicalTextScopeId] = useState<string>('atual');
  const [technicalTextContent, setTechnicalTextContent] = useState('');
  const [copiedTechnicalText, setCopiedTechnicalText] = useState(false);

  useEffect(() => {
    if (initialSelectedReportId) {
      setSelectedReportId(initialSelectedReportId);
      onClearInitialSelectedReport?.();
    }
  }, [initialSelectedReportId, onClearInitialSelectedReport]);

  useEffect(() => {
    let cancelled = false;
    getStorageUsageStats(vistorias).then((stats) => {
      if (!cancelled) setStorageStats(stats);
    });
    return () => {
      cancelled = true;
    };
  }, [vistorias]);

  const selectedReport = useMemo(
    () => (selectedReportId ? vistorias.find((v) => v.id === selectedReportId) || null : null),
    [selectedReportId, vistorias]
  );

  // Clear selection if selected report was deleted
  useEffect(() => {
    if (selectedReportId && !selectedReport) {
      setSelectedReportId(null);
    }
  }, [selectedReportId, selectedReport]);

  const filteredReports = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return vistorias.filter((rep) => {
      if (obraFilterId !== 'todas' && rep.obraId !== obraFilterId) return false;
      if (statusFilter !== 'Todos') {
        const hasStatus = rep.itens.some((i) => i.status === statusFilter);
        if (!hasStatus) return false;
      }
      if (!query) return true;
      const headerMatch =
        (rep.titulo || '').toLowerCase().includes(query) ||
        (rep.nomeObra || '').toLowerCase().includes(query) ||
        (rep.rodovia || '').toLowerCase().includes(query) ||
        (rep.trecho || '').toLowerCase().includes(query) ||
        (rep.lote || '').toLowerCase().includes(query) ||
        (rep.trechoSre || '').toLowerCase().includes(query) ||
        (rep.data || '').includes(query);
      if (headerMatch) return true;
      return rep.itens.some(
        (item) =>
          item.estacaKm.toLowerCase().includes(query) ||
          item.categoria.toLowerCase().includes(query) ||
          item.observacoes.toLowerCase().includes(query) ||
          item.trechoSre.toLowerCase().includes(query)
      );
    });
  }, [vistorias, obraFilterId, statusFilter, searchTerm]);

  useEffect(() => {
    setReportsVisibleLimit(REPORTS_PAGE_SIZE);
  }, [statusFilter, obraFilterId, searchTerm]);

  useEffect(() => {
    setItemsVisibleLimit(ITEMS_PAGE_SIZE);
    setEditingItemId(null);
    setEditDraft(null);
  }, [selectedReportId]);

  // Active export scope: either the currently opened VistoriaReport, or the current filter
  const activeExportRecords: VistoriaRecord[] = useMemo(() => {
    if (selectedReport) {
      return sortVistoriasByKmAscending(flattenVistoriaReports([selectedReport]));
    }
    const flat = flattenVistoriaReports(filteredReports);
    const byStatus =
      statusFilter === 'Todos' ? flat : flat.filter((item) => item.status === statusFilter);
    return sortVistoriasByKmAscending(byStatus);
  }, [selectedReport, filteredReports, statusFilter]);

  const activeExportObra = useMemo(() => {
    if (selectedReport?.obraId) {
      return obras.find((o) => o.id === selectedReport.obraId) || null;
    }
    if (obraFilterId !== 'todas') {
      return obras.find((o) => o.id === obraFilterId) || null;
    }
    if (activeObraId) {
      return obras.find((o) => o.id === activeObraId) || null;
    }
    return null;
  }, [selectedReport, obraFilterId, activeObraId, obras]);

  const activeExportLabel = useMemo(() => {
    if (selectedReport) {
      return [selectedReport.rodovia, selectedReport.titulo].filter(Boolean).join('_');
    }
    if (obraFilterId !== 'todas') {
      const obra = obras.find((o) => o.id === obraFilterId);
      if (obra) return [obra.rodovia, obra.nome].filter(Boolean).join('_');
    }
    return undefined;
  }, [selectedReport, obraFilterId, obras]);

  const globalCounts = useMemo(() => {
    let totalPontos = 0;
    let totalFotos = 0;
    let conforme = 0;
    let pendencia = 0;
    let paralisado = 0;

    for (const rep of filteredReports) {
      for (const item of rep.itens) {
        if (statusFilter !== 'Todos' && item.status !== statusFilter) continue;
        totalPontos += 1;
        if (item.fotoDataUrl) totalFotos += 1;
        if (item.status === 'Conforme') conforme += 1;
        else if (item.status === 'Pendência') pendencia += 1;
        else if (item.status === 'Paralisado') paralisado += 1;
      }
    }

    return {
      vistorias: filteredReports.length,
      totalPontos,
      totalFotos,
      conforme,
      pendencia,
      paralisado,
    };
  }, [filteredReports, statusFilter]);

  const orderedSelectedItems = useMemo(() => {
    if (!selectedReport) return [];
    return sortVistoriasByKmAscending(selectedReport.itens);
  }, [selectedReport]);

  // --- Export Handlers ---

  const handleExportExcel = () => {
    if (activeExportRecords.length === 0) return;
    try {
      exportVistoriasAsExcel(activeExportRecords, obras, activeExportLabel);
      setExportNotice({
        type: 'success',
        text: `Planilha Excel (.xlsx) gerada com ${activeExportRecords.length} ${
          activeExportRecords.length === 1 ? 'ocorrência' : 'ocorrências'
        } em ordem crescente de Km.`,
      });
    } catch {
      setExportNotice({
        type: 'error',
        text: 'Erro ao gerar a planilha Excel (.xlsx). Tente novamente.',
      });
    }
  };

  const handleExportKml = () => {
    if (activeExportRecords.length === 0) return;
    try {
      const { exportedCount, skippedNoGps } = exportVistoriasAsKml(
        activeExportRecords,
        obras,
        activeExportLabel
      );
      if (exportedCount === 0) {
        setExportNotice({
          type: 'info',
          text: 'Nenhum dos pontos selecionados possui coordenadas GPS para exportar em KML.',
        });
        return;
      }
      setExportNotice({
        type: 'success',
        text: `Arquivo KML exportado com ${exportedCount} ${
          exportedCount === 1 ? 'ponto georreferenciado' : 'pontos georreferenciados'
        } para o Google Earth${
          skippedNoGps > 0
            ? ` (${skippedNoGps} ${skippedNoGps === 1 ? 'ponto sem GPS ignorado' : 'pontos sem GPS ignorados'})`
            : ''
        }.`,
      });
    } catch {
      setExportNotice({
        type: 'error',
        text: 'Erro ao gerar o arquivo KML (.kml). Tente novamente.',
      });
    }
  };

  const handleExportZip = async () => {
    if (activeExportRecords.length === 0 || isExportingZip) return;
    setIsExportingZip(true);
    setExportNotice(null);
    try {
      const { photoCount, totalCount } = await exportVistoriasAsZip(
        activeExportRecords,
        obras,
        activeExportLabel
      );
      setExportNotice({
        type: 'success',
        text: `Pacote .ZIP exportado com ${totalCount} ${
          totalCount === 1 ? 'ocorrência' : 'ocorrências'
        } e ${photoCount} ${photoCount === 1 ? 'foto comprimida' : 'fotos comprimidas'}.`,
      });
    } catch {
      setExportNotice({
        type: 'error',
        text: 'Erro ao gerar o pacote .ZIP. Tente novamente.',
      });
    } finally {
      setIsExportingZip(false);
    }
  };

  const handleExportWord = async () => {
    if (activeExportRecords.length === 0 || isExportingWord) return;
    setIsExportingWord(true);
    setExportNotice(null);
    try {
      const { fileName, photoCount, totalCount } = await exportVistoriasAsWord({
        vistorias: activeExportRecords,
        selectedObra: activeExportObra,
        obras,
        reportTitle: selectedReport?.titulo,
        reportDate: selectedReport?.data,
      });
      setExportNotice({
        type: 'success',
        text: `Relatório Word (${fileName}) gerado com ${totalCount} ${
          totalCount === 1 ? 'ocorrência' : 'ocorrências'
        } e ${photoCount} ${photoCount === 1 ? 'foto' : 'fotos'} em ordem crescente de Km.`,
      });
    } catch {
      setExportNotice({
        type: 'error',
        text: 'Erro ao gerar o relatório Word (.docx). Tente novamente.',
      });
    } finally {
      setIsExportingWord(false);
    }
  };

  const buildProseForScope = (scopeId: string): string => {
    if (scopeId === 'atual') {
      return generateTechnicalProseByKm(
        activeExportRecords,
        activeExportObra,
        obras,
        selectedReport?.titulo
      );
    }
    const rep = vistorias.find((v) => v.id === scopeId);
    if (rep) {
      const repObra = rep.obraId ? obras.find((o) => o.id === rep.obraId) || null : null;
      return generateTechnicalProseByKm(
        flattenVistoriaReports([rep]),
        repObra,
        obras,
        rep.titulo
      );
    }
    const targetObra = obras.find((o) => o.id === scopeId) || null;
    const byObraReports = vistorias.filter((r) => r.obraId === scopeId);
    return generateTechnicalProseByKm(
      flattenVistoriaReports(byObraReports),
      targetObra,
      obras
    );
  };

  const handleOpenTechnicalTextModal = () => {
    setTechnicalTextScopeId('atual');
    setTechnicalTextContent(buildProseForScope('atual'));
    setCopiedTechnicalText(false);
    setShowTechnicalTextModal(true);
  };

  const handleChangeTechnicalTextScope = (nextScope: string) => {
    setTechnicalTextScopeId(nextScope);
    setTechnicalTextContent(buildProseForScope(nextScope));
    setCopiedTechnicalText(false);
  };

  const handleCopyTechnicalText = async () => {
    if (!technicalTextContent) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(technicalTextContent);
      } else {
        const temp = document.createElement('textarea');
        temp.value = technicalTextContent;
        temp.style.position = 'fixed';
        temp.style.opacity = '0';
        document.body.appendChild(temp);
        temp.select();
        document.execCommand('copy');
        document.body.removeChild(temp);
      }
      setCopiedTechnicalText(true);
      setTimeout(() => setCopiedTechnicalText(false), 2600);
    } catch {
      setExportNotice({
        type: 'error',
        text: 'Não foi possível copiar automaticamente. Selecione o texto na caixa e copie manualmente.',
      });
    }
  };

  // --- Inline Item Editing inside Relatório Corrido ---

  const startEditingItem = (item: VistoriaPonto) => {
    setEditingItemId(item.id);
    setEditDraft({
      estacaKm: item.estacaKm,
      categoria: item.categoria,
      status: item.status,
      observacoes: item.observacoes,
    });
  };

  const saveEditedItem = async () => {
    if (!selectedReport || !editingItemId || !editDraft) return;
    setIsSavingItemEdit(true);
    try {
      const updatedReport: VistoriaReport = {
        ...selectedReport,
        updatedAt: Date.now(),
        itens: selectedReport.itens.map((item) =>
          item.id === editingItemId
            ? {
                ...item,
                estacaKm: editDraft.estacaKm.trim(),
                categoria: editDraft.categoria,
                status: editDraft.status,
                observacoes: editDraft.observacoes.trim(),
              }
            : item
        ),
      };
      await onSaveVistoria(updatedReport);
      setEditingItemId(null);
      setEditDraft(null);
      setExportNotice({
        type: 'success',
        text: 'Ocorrência atualizada e salva no IndexedDB.',
      });
    } finally {
      setIsSavingItemEdit(false);
    }
  };

  const removeItemFromSelectedReport = async (itemId: string) => {
    if (!selectedReport) return;
    const updatedReport: VistoriaReport = {
      ...selectedReport,
      updatedAt: Date.now(),
      itens: selectedReport.itens.filter((i) => i.id !== itemId),
    };
    await onSaveVistoria(updatedReport);
    setExportNotice({
      type: 'info',
      text: 'Ponto removido desta vistoria.',
    });
  };

  // Reusable Office Export Toolbar
  const renderExportButtons = () => (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        onClick={() => setShowReportPdf(true)}
        disabled={activeExportRecords.length === 0}
        className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-950 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-slate-800 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:flex-initial whitespace-nowrap"
      >
        <FileText className="h-4 w-4 text-amber-400" aria-hidden="true" />
        <span>Relatório (PDF)</span>
      </button>

      <button
        type="button"
        onClick={handleExportWord}
        disabled={activeExportRecords.length === 0 || isExportingWord}
        className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border-2 border-indigo-700 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-950 shadow-sm transition-colors hover:bg-indigo-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:flex-initial whitespace-nowrap"
      >
        {isExportingWord ? (
          <Loader2 className="h-4 w-4 animate-spin text-indigo-700" aria-hidden="true" />
        ) : (
          <FileText className="h-4 w-4 text-indigo-700" aria-hidden="true" />
        )}
        <span>{isExportingWord ? 'Gerando Word...' : 'Relatório Word (.docx)'}</span>
      </button>

      <button
        type="button"
        onClick={handleExportZip}
        disabled={activeExportRecords.length === 0 || isExportingZip}
        className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border-2 border-slate-900 bg-white px-3.5 py-2 text-xs font-bold text-slate-950 shadow-sm transition-colors hover:bg-slate-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:flex-initial whitespace-nowrap"
      >
        {isExportingZip ? (
          <Loader2 className="h-4 w-4 animate-spin text-slate-800" aria-hidden="true" />
        ) : (
          <Archive className="h-4 w-4 text-slate-800" aria-hidden="true" />
        )}
        <span>{isExportingZip ? 'Gerando ZIP...' : 'Exportar ZIP'}</span>
      </button>

      <button
        type="button"
        onClick={handleExportExcel}
        disabled={activeExportRecords.length === 0}
        className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border-2 border-emerald-700 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-950 shadow-sm transition-colors hover:bg-emerald-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:flex-initial whitespace-nowrap"
      >
        <FileSpreadsheet className="h-4 w-4 text-emerald-700" aria-hidden="true" />
        <span>Excel (.xlsx)</span>
      </button>

      <button
        type="button"
        onClick={handleExportKml}
        disabled={activeExportRecords.length === 0}
        className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border-2 border-blue-700 bg-blue-50 px-3.5 py-2 text-xs font-bold text-blue-950 shadow-sm transition-colors hover:bg-blue-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:flex-initial whitespace-nowrap"
      >
        <Globe className="h-4 w-4 text-blue-700" aria-hidden="true" />
        <span>KML (Google Earth)</span>
      </button>

      <button
        type="button"
        onClick={handleOpenTechnicalTextModal}
        disabled={activeExportRecords.length === 0}
        className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-amber-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:flex-initial whitespace-nowrap"
      >
        <ScrollText className="h-4 w-4 text-white" aria-hidden="true" />
        <span>Gerar Texto Técnico por Km</span>
      </button>

      <button
        type="button"
        onClick={() => exportVistoriasAsGeoJson(activeExportRecords)}
        disabled={activeExportRecords.length === 0}
        className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 shadow-sm transition-colors hover:bg-slate-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:flex-initial whitespace-nowrap"
      >
        <Download className="h-4 w-4 text-slate-700" aria-hidden="true" />
        <span>GeoJSON</span>
      </button>
    </div>
  );

  // =========================================================================
  // VIEW B: RELATÓRIO CORRIDO DA VISTORIA SELECIONADA
  // =========================================================================
  if (selectedReport) {
    const linkedObra = selectedReport.obraId
      ? obras.find((o) => o.id === selectedReport.obraId) || null
      : null;
    const repConforme = selectedReport.itens.filter((i) => i.status === 'Conforme').length;
    const repPendencia = selectedReport.itens.filter((i) => i.status === 'Pendência').length;
    const repParalisado = selectedReport.itens.filter((i) => i.status === 'Paralisado').length;
    const repFotosCount = selectedReport.itens.filter((i) => Boolean(i.fotoDataUrl)).length;
    const kmRangeLabel = computeKmRangeLabel(selectedReport.itens);
    const visibleItems = orderedSelectedItems.slice(0, itemsVisibleLimit);

    return (
      <div className="h-full overflow-y-auto bg-slate-50 px-3 py-4 pb-24 sm:px-6 sm:py-6">
        <div className="mx-auto max-w-5xl space-y-4">
          {/* Top Navigation & Add More Photos CTA */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={() => setSelectedReportId(null)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-900 shadow-sm hover:bg-slate-100"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Voltar às Vistorias</span>
            </button>

            <button
              type="button"
              onClick={() => onContinueVistoria(selectedReport.id)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-amber-700 active:scale-[0.98]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>+ Adicionar mais fotos nesta vistoria</span>
            </button>
          </div>

          {/* Consolidated Report Header */}
          <section className="rounded-2xl border-2 border-slate-900 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <span className="text-[11px] font-extrabold tracking-wider text-amber-700 uppercase">
                  Relatório Corrido da Vistoria · Ordem Crescente de Km
                </span>
                <h1 className="font-display mt-0.5 text-xl font-extrabold text-slate-950 sm:text-2xl">
                  {selectedReport.titulo}
                </h1>
                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-semibold text-slate-700">
                  {selectedReport.nomeObra && (
                    <span className="font-bold text-slate-950">{selectedReport.nomeObra}</span>
                  )}
                  {(selectedReport.rodovia || linkedObra?.rodovia) && (
                    <span className="font-mono-tabular text-red-700 font-bold">
                      {selectedReport.rodovia || linkedObra?.rodovia}
                    </span>
                  )}
                  {(selectedReport.trecho || linkedObra?.trecho) && (
                    <span>· {selectedReport.trecho || linkedObra?.trecho}</span>
                  )}
                  {linkedObra?.numeroContrato && (
                    <span className="font-mono-tabular text-slate-600">
                      · Contrato {linkedObra.numeroContrato}
                    </span>
                  )}
                </div>
                <div className="font-mono-tabular mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                  <span>
                    Data: <strong className="text-slate-950">{formatDateBr(selectedReport.data)}</strong>
                  </span>
                  {kmRangeLabel && (
                    <span>
                      Faixa: <strong className="text-amber-800">{kmRangeLabel}</strong>
                    </span>
                  )}
                  <span>
                    <strong className="text-slate-950">{selectedReport.itens.length}</strong>{' '}
                    {selectedReport.itens.length === 1 ? 'ocorrência' : 'ocorrências'} ({repFotosCount}{' '}
                    {repFotosCount === 1 ? 'foto' : 'fotos'})
                  </span>
                </div>
              </div>

              <div className="font-mono-tabular flex shrink-0 flex-wrap gap-1.5 text-xs font-bold">
                <span className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-emerald-900">
                  {repConforme} conforme
                </span>
                <span className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-amber-900">
                  {repPendencia} pendência
                </span>
                <span className="rounded-lg border border-red-300 bg-red-50 px-2.5 py-1 text-red-900">
                  {repParalisado} paralisado
                </span>
              </div>
            </div>

            <div className="mt-4 border-t border-slate-200 pt-3.5">{renderExportButtons()}</div>
          </section>

          {exportNotice && (
            <div
              className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                exportNotice.type === 'success'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : exportNotice.type === 'error'
                  ? 'border-red-300 bg-red-50 text-red-950'
                  : 'border-amber-300 bg-amber-50 text-amber-950'
              }`}
            >
              <span>{exportNotice.text}</span>
              <button
                type="button"
                onClick={() => setExportNotice(null)}
                className="shrink-0 rounded-lg p-1 hover:bg-black/5"
                aria-label="Fechar aviso"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Continuous Report Items Ordered by Ascending Km */}
          {orderedSelectedItems.length === 0 ? (
            <div className="rounded-2xl border border-slate-300 bg-white p-8 text-center">
              <p className="text-sm font-bold text-slate-900">
                Esta vistoria ainda não possui fotos ou ocorrências.
              </p>
              <button
                type="button"
                onClick={() => onContinueVistoria(selectedReport.id)}
                className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700"
              >
                <Plus className="h-4 w-4" />
                <span>+ Adicionar fotos nesta vistoria</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3.5">
              {visibleItems.map((item, idx) => {
                const kmDisplay = formatKmPlusNotation(item.estacaKm) || 'Sem Km informado';
                const isEditing = editingItemId === item.id && editDraft !== null;

                return (
                  <article
                    key={item.id}
                    className="rounded-2xl border border-slate-300 bg-white p-4 shadow-sm"
                  >
                    {/* Occurrence Header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="font-mono-tabular text-xs font-bold text-slate-500">
                          #{String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="font-mono-tabular text-base font-extrabold text-amber-900">
                          {kmDisplay}
                        </span>
                        <span className="text-sm font-bold text-slate-950">· {item.categoria}</span>
                        {item.lote && (
                          <span className="text-xs font-semibold text-slate-600">
                            · {item.lote}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <StatusIndicator status={item.status} />
                        {!isEditing && (
                          <button
                            type="button"
                            onClick={() => startEditingItem(item)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-800 hover:bg-slate-100"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>Editar</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Occurrence Body (View or Inline Edit) */}
                    <div className="mt-3 flex flex-col gap-4 sm:flex-row">
                      {item.fotoDataUrl ? (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedPhoto({
                              dataUrl: item.fotoDataUrl!,
                              title: `${kmDisplay} · ${item.categoria}`,
                              subtitle: `${selectedReport.titulo} · ${formatDateBr(item.data)} ${
                                item.hora
                              }${item.fotoTamanhoKb ? ` · ${item.fotoTamanhoKb} KB` : ''}`,
                            })
                          }
                          className="h-44 w-full shrink-0 overflow-hidden rounded-xl border border-slate-300 bg-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-950 sm:h-40 sm:w-56"
                          aria-label="Ampliar foto"
                        >
                          <img
                            src={item.fotoDataUrl}
                            alt={`Foto ${kmDisplay} ${item.categoria}`}
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover"
                          />
                        </button>
                      ) : (
                        <div className="flex h-32 w-full shrink-0 flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-400 sm:w-44">
                          <CameraOff className="h-5 w-5" />
                          <span className="mt-1 text-xs font-medium">Sem foto</span>
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        {isEditing && editDraft ? (
                          <div className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50/40 p-3">
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <div>
                                <label className="mb-1 block text-[11px] font-bold text-slate-700">
                                  Km / Estaca
                                </label>
                                <input
                                  type="text"
                                  value={editDraft.estacaKm}
                                  onChange={(e) =>
                                    setEditDraft({ ...editDraft, estacaKm: e.target.value })
                                  }
                                  className="font-mono-tabular min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-950 focus:border-slate-950 focus:outline-none"
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-[11px] font-bold text-slate-700">
                                  Categoria
                                </label>
                                <select
                                  value={editDraft.categoria}
                                  onChange={(e) =>
                                    setEditDraft({
                                      ...editDraft,
                                      categoria: e.target.value as VistoriaCategoria,
                                    })
                                  }
                                  className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-950 focus:border-slate-950 focus:outline-none"
                                >
                                  {VISTORIA_CATEGORIAS.map((cat) => (
                                    <option key={cat} value={cat}>
                                      {cat}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>

                            <div className="grid grid-cols-3 gap-1.5">
                              {VISTORIA_STATUSES.map((st) => {
                                const active = editDraft.status === st;
                                const activeClasses =
                                  st === 'Conforme'
                                    ? 'border-emerald-700 bg-emerald-700 text-white'
                                    : st === 'Pendência'
                                    ? 'border-amber-600 bg-amber-600 text-white'
                                    : 'border-red-700 bg-red-700 text-white';
                                return (
                                  <button
                                    key={st}
                                    type="button"
                                    onClick={() => setEditDraft({ ...editDraft, status: st })}
                                    className={`inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg border px-2 py-1 text-xs font-bold ${
                                      active
                                        ? activeClasses
                                        : 'border-slate-300 bg-white text-slate-700'
                                    }`}
                                  >
                                    {st === 'Conforme' && <CheckCircle2 className="h-3.5 w-3.5" />}
                                    {st === 'Pendência' && <AlertTriangle className="h-3.5 w-3.5" />}
                                    {st === 'Paralisado' && <OctagonAlert className="h-3.5 w-3.5" />}
                                    <span>{st}</span>
                                  </button>
                                );
                              })}
                            </div>

                            <div>
                              <label className="mb-1 block text-[11px] font-bold text-slate-700">
                                Observação Técnica
                              </label>
                              <textarea
                                rows={3}
                                value={editDraft.observacoes}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, observacoes: e.target.value })
                                }
                                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-950 focus:border-slate-950 focus:outline-none"
                              />
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => removeItemFromSelectedReport(item.id)}
                                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold text-red-700 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>Remover ponto</span>
                              </button>

                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingItemId(null);
                                    setEditDraft(null);
                                  }}
                                  className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100"
                                >
                                  Cancelar
                                </button>
                                <button
                                  type="button"
                                  disabled={isSavingItemEdit}
                                  onClick={saveEditedItem}
                                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-slate-950 px-3.5 py-1 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                                >
                                  <Check className="h-3.5 w-3.5 text-amber-400" />
                                  <span>Salvar item</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="font-mono-tabular flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                              <span>
                                {formatDateBr(item.data)} {item.hora}
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="h-3.5 w-3.5 text-slate-400" />
                                {item.latitude !== null && item.longitude !== null
                                  ? `${item.latitude.toFixed(6)}, ${item.longitude.toFixed(6)}`
                                  : 'Sem GPS'}
                              </span>
                              {item.trechoSre && item.trechoSre !== 'Não informado' && (
                                <span>SRE {item.trechoSre}</span>
                              )}
                            </div>

                            <p className="mt-2.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-900">
                              {item.observacoes || 'Sem observações técnicas registradas.'}
                            </p>
                          </>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}

              {orderedSelectedItems.length > itemsVisibleLimit && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={() => setItemsVisibleLimit((prev) => prev + ITEMS_PAGE_SIZE)}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-xl border-2 border-slate-900 bg-white px-5 py-2 text-xs font-bold text-slate-950 hover:bg-slate-100"
                  >
                    Mostrar mais ocorrências ({visibleItems.length} de{' '}
                    {orderedSelectedItems.length})
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modals */}
        {renderModals()}
      </div>
    );
  }

  // =========================================================================
  // MODALS RENDERER (Shared between List & Detail Views)
  // =========================================================================
  function renderModals() {
    return (
      <>
        {/* Technical Prose Modal */}
        {showTechnicalTextModal && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3 sm:p-6"
            onClick={() => setShowTechnicalTextModal(false)}
          >
            <div
              className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-5">
                <div>
                  <h2 className="font-display text-base font-extrabold text-slate-950 sm:text-lg">
                    Texto Técnico Consolidado por Km
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Relatório corrido em ordem crescente de quilometragem/estaqueamento, pronto para
                    colar em relatórios e e-mails.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTechnicalTextModal(false)}
                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100"
                  aria-label="Fechar texto técnico"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 sm:px-5">
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    htmlFor="tech-text-scope-select"
                    className="text-xs font-bold text-slate-700"
                  >
                    Escopo:
                  </label>
                  <select
                    id="tech-text-scope-select"
                    value={technicalTextScopeId}
                    onChange={(e) => handleChangeTechnicalTextScope(e.target.value)}
                    className="min-h-[38px] max-w-xs rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-900 focus:border-slate-950 focus:outline-none"
                  >
                    <option value="atual">
                      {selectedReport
                        ? `Esta vistoria (${selectedReport.titulo})`
                        : `Filtro atual (${activeExportRecords.length} pontos)`}
                    </option>
                    {vistorias.map((rep) => (
                      <option key={rep.id} value={rep.id}>
                        Vistoria: {formatDateBr(rep.data)} · {rep.titulo} ({rep.itens.length})
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={handleCopyTechnicalText}
                  className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm transition-colors ${
                    copiedTechnicalText
                      ? 'bg-emerald-700 hover:bg-emerald-800'
                      : 'bg-slate-950 hover:bg-slate-800'
                  }`}
                >
                  {copiedTechnicalText ? (
                    <>
                      <Check className="h-4 w-4" aria-hidden="true" />
                      <span>Texto Copiado!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4 text-amber-400" aria-hidden="true" />
                      <span>Copiar Texto</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-5">
                <textarea
                  value={technicalTextContent}
                  onChange={(e) => setTechnicalTextContent(e.target.value)}
                  rows={14}
                  aria-label="Texto técnico corrido gerado por quilometragem"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3.5 text-sm leading-relaxed text-slate-900 focus:border-slate-950 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-5">
                <button
                  type="button"
                  onClick={() => setShowTechnicalTextModal(false)}
                  className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  onClick={handleCopyTechnicalText}
                  className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm transition-colors ${
                    copiedTechnicalText
                      ? 'bg-emerald-700 hover:bg-emerald-800'
                      : 'bg-amber-600 hover:bg-amber-700'
                  }`}
                >
                  {copiedTechnicalText ? (
                    <>
                      <Check className="h-4 w-4" aria-hidden="true" />
                      <span>Texto Copiado!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" aria-hidden="true" />
                      <span>Copiar Texto</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Photo Lightbox Modal */}
        {expandedPhoto && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4"
            onClick={() => setExpandedPhoto(null)}
          >
            <div
              className="relative max-h-[90vh] w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                <div>
                  <div className="font-mono-tabular text-sm font-bold text-slate-950">
                    {expandedPhoto.title}
                  </div>
                  <div className="text-xs text-slate-600">{expandedPhoto.subtitle}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setExpandedPhoto(null)}
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100"
                  aria-label="Fechar foto"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <img
                src={expandedPhoto.dataUrl}
                alt="Foto ampliada da vistoria"
                className="max-h-[75vh] w-full bg-slate-100 object-contain"
              />
            </div>
          </div>
        )}

        {/* Printable PDF Continuous Report Overlay */}
        {showReportPdf && (
          <PrintableReport
            vistorias={activeExportRecords}
            obras={obras}
            activeObraId={activeObraId}
            selectedObraFilterId={selectedReport?.obraId || obraFilterId}
            networkFileName={networkFileName}
            reportTitle={selectedReport?.titulo}
            reportDate={selectedReport?.data}
            onClose={() => setShowReportPdf(false)}
          />
        )}
      </>
    );
  }

  // =========================================================================
  // VIEW A: LISTA CONSOLIDADA (1 CARTÃO POR VISTORIA)
  // =========================================================================
  const visibleReports = filteredReports.slice(0, reportsVisibleLimit);

  return (
    <div className="h-full overflow-y-auto bg-slate-50 px-3 py-4 pb-24 sm:px-6 sm:py-6">
      <div className="mx-auto max-w-6xl">
        {/* Top Action Bar */}
        <div className="flex flex-col gap-3 border-b border-slate-200 pb-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h1 className="font-display text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">
                Registros Salvos (Vistorias)
              </h1>
              <div className="font-mono-tabular mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-slate-600">
                <span>
                  <strong className="text-slate-950">{globalCounts.vistorias}</strong>{' '}
                  {globalCounts.vistorias === 1 ? 'vistoria' : 'vistorias'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="text-slate-950">{globalCounts.totalFotos}</strong> fotos (
                  {globalCounts.totalPontos} pontos)
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-800">
                  <strong>{globalCounts.conforme}</strong> conforme
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-amber-800">
                  <strong>{globalCounts.pendencia}</strong> pendência
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-red-800">
                  <strong>{globalCounts.paralisado}</strong> paralisado
                </span>
              </div>

              {/* IndexedDB Offline Storage Meter */}
              {storageStats && (
                <div className="mt-2 inline-flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700">
                  <HardDrive className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                  <span>
                    Armazenamento offline (<strong>IndexedDB</strong>):{' '}
                    <strong className="font-mono-tabular text-slate-950">
                      {formatStorageBytes(storageStats.vistoriasBytes)}
                    </strong>
                  </span>
                  <span aria-hidden="true" className="text-slate-300">
                    |
                  </span>
                  <span className="font-mono-tabular text-slate-600">
                    {storageStats.photosCount}{' '}
                    {storageStats.photosCount === 1 ? 'foto' : 'fotos'} (1600px · JPEG 80%)
                  </span>
                  {storageStats.browserQuotaBytes && (
                    <>
                      <span aria-hidden="true" className="text-slate-300">
                        |
                      </span>
                      <span className="font-mono-tabular text-slate-500">
                        Cota do aparelho:{' '}
                        {formatStorageBytes(
                          storageStats.browserUsageBytes ?? storageStats.vistoriasBytes
                        )}{' '}
                        / {formatStorageBytes(storageStats.browserQuotaBytes)}
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>

            {renderExportButtons()}
          </div>

          {exportNotice && (
            <div
              className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                exportNotice.type === 'success'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : exportNotice.type === 'error'
                  ? 'border-red-300 bg-red-50 text-red-950'
                  : 'border-amber-300 bg-amber-50 text-amber-950'
              }`}
            >
              <span>{exportNotice.text}</span>
              <button
                type="button"
                onClick={() => setExportNotice(null)}
                className="shrink-0 rounded-lg p-1 hover:bg-black/5"
                aria-label="Fechar aviso"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Filter & Search Bar */}
        {vistorias.length > 0 && (
          <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 overflow-x-auto rounded-xl border border-slate-300 bg-white p-1">
                {(['Todos', 'Conforme', 'Pendência', 'Paralisado'] as const).map((tab) => {
                  const active = statusFilter === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setStatusFilter(tab)}
                      className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-slate-950 text-white'
                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                      }`}
                    >
                      {tab}
                    </button>
                  );
                })}
              </div>

              {obras.length > 0 && (
                <select
                  value={obraFilterId}
                  onChange={(e) => setObraFilterId(e.target.value)}
                  aria-label="Filtrar vistorias por obra"
                  className="min-h-[44px] max-w-xs rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-slate-950 focus:outline-none"
                >
                  <option value="todas">Todas as obras</option>
                  {obras.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.rodovia ? `${o.rodovia} · ` : ''}
                      {o.nome}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="relative w-full lg:max-w-xs">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar vistoria, obra, km, nota..."
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-950 placeholder:text-slate-400 focus:border-slate-950 focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* Empty State or Consolidated Vistoria Cards */}
        {vistorias.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-slate-300 bg-white p-8 text-center shadow-sm">
            <p className="text-base font-bold text-slate-950">
              Nenhuma vistoria registrada neste aparelho
            </p>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-600">
              Crie uma vistoria e adicione múltiplas fotos em sequência. Todas as fotos são
              comprimidas (1600px · JPEG 80%) e salvas exclusivamente no IndexedDB offline.
            </p>
            <button
              type="button"
              onClick={onGoToNewInspection}
              className="mt-5 inline-flex min-h-[48px] items-center justify-center rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-amber-700"
            >
              Iniciar Primeira Vistoria
            </button>
          </div>
        ) : filteredReports.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-slate-300 bg-white p-6 text-center text-sm text-slate-600">
            Nenhuma vistoria encontrada para o filtro aplicado.
          </div>
        ) : (
          <>
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              {visibleReports.map((rep) => {
                const repFotos = rep.itens.filter((i) => Boolean(i.fotoDataUrl));
                const repConforme = rep.itens.filter((i) => i.status === 'Conforme').length;
                const repPendencia = rep.itens.filter((i) => i.status === 'Pendência').length;
                const repParalisado = rep.itens.filter((i) => i.status === 'Paralisado').length;
                const kmRange = computeKmRangeLabel(rep.itens);
                const previewThumbs = repFotos.slice(0, 4);

                return (
                  <article
                    key={rep.id}
                    className="group flex flex-col justify-between rounded-2xl border border-slate-300 bg-white p-4 shadow-sm transition-colors hover:border-slate-900"
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedReportId(rep.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedReportId(rep.id);
                        }
                      }}
                      className="cursor-pointer focus:outline-none"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h2 className="font-display truncate text-base font-extrabold text-slate-950 group-hover:text-amber-800">
                            {rep.titulo}
                          </h2>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs font-semibold text-slate-700">
                            {rep.rodovia && (
                              <span className="font-mono-tabular font-bold text-red-700">
                                {rep.rodovia}
                              </span>
                            )}
                            {rep.nomeObra && <span className="truncate">{rep.nomeObra}</span>}
                          </div>
                          {rep.trecho && (
                            <div className="mt-0.5 truncate text-xs text-slate-500">
                              Trecho: {rep.trecho}
                            </div>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-900">
                          <span className="font-mono-tabular">{formatDateBr(rep.data)}</span>
                          <ChevronRight className="h-4 w-4 text-slate-500" />
                        </div>
                      </div>

                      {/* Photos & Status Summary */}
                      <div className="font-mono-tabular mt-3 flex flex-wrap items-center gap-2 text-xs font-bold">
                        <span className="inline-flex items-center gap-1 rounded-lg bg-slate-950 px-2.5 py-1 text-white">
                          <Camera className="h-3.5 w-3.5 text-amber-400" />
                          <span>
                            {repFotos.length} {repFotos.length === 1 ? 'foto' : 'fotos'}
                            {rep.itens.length !== repFotos.length
                              ? ` · ${rep.itens.length} pts`
                              : ''}
                          </span>
                        </span>

                        {kmRange && (
                          <span className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-amber-900">
                            {kmRange}
                          </span>
                        )}

                        {repConforme > 0 && (
                          <span className="rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-emerald-900">
                            {repConforme} conf.
                          </span>
                        )}
                        {repPendencia > 0 && (
                          <span className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-amber-900">
                            {repPendencia} pend.
                          </span>
                        )}
                        {repParalisado > 0 && (
                          <span className="rounded-lg border border-red-300 bg-red-50 px-2 py-1 text-red-900">
                            {repParalisado} paral.
                          </span>
                        )}
                      </div>

                      {/* Compact Photo Preview Strip */}
                      {previewThumbs.length > 0 && (
                        <div className="mt-3 grid grid-cols-4 gap-1.5">
                          {previewThumbs.map((thumb, idx) => (
                            <div
                              key={thumb.id}
                              className="relative h-16 overflow-hidden rounded-lg border border-slate-200 bg-slate-100"
                            >
                              <img
                                src={thumb.fotoDataUrl}
                                alt={`Prévia ${idx + 1}`}
                                loading="lazy"
                                decoding="async"
                                className="h-full w-full object-cover"
                              />
                              {idx === 3 && repFotos.length > 4 && (
                                <div className="font-mono-tabular absolute inset-0 flex items-center justify-center bg-slate-950/70 text-xs font-extrabold text-white">
                                  +{repFotos.length - 4}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Card Footer */}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedReportId(rep.id)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-slate-100 px-3 py-1 text-xs font-bold text-slate-900 hover:bg-slate-200"
                        >
                          <span>Abrir Relatório Corrido</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onContinueVistoria(rep.id)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-amber-400 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-900 hover:bg-amber-100"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Fotos</span>
                        </button>
                      </div>

                      {confirmDeleteReportId === rep.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteVistoria(rep.id);
                              setConfirmDeleteReportId(null);
                            }}
                            className="min-h-[36px] rounded-lg bg-red-700 px-2.5 py-1 text-xs font-bold text-white hover:bg-red-800"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteReportId(null)}
                            className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteReportId(rep.id)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-red-50 hover:text-red-800"
                          aria-label="Excluir vistoria"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Excluir</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>

            {filteredReports.length > reportsVisibleLimit && (
              <div className="mt-5 flex justify-center">
                <button
                  type="button"
                  onClick={() => setReportsVisibleLimit((prev) => prev + REPORTS_PAGE_SIZE)}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border-2 border-slate-900 bg-white px-5 py-2 text-xs font-bold text-slate-950 shadow-sm hover:bg-slate-100"
                >
                  Mostrar mais vistorias ({visibleReports.length} de {filteredReports.length})
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {renderModals()}
    </div>
  );
}
