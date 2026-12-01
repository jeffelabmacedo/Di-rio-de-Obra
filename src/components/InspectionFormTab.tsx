import {
  AlertTriangle,
  ArrowUpDown,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  Crosshair,
  FilePlus2,
  ImagePlus,
  Loader2,
  MapPin,
  OctagonAlert,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  VISTORIA_CATEGORIAS,
  VISTORIA_STATUSES,
  type GpsPosition,
  type MatchedSegment,
  type ObraRecord,
  type RoadSegment,
  type VistoriaCategoria,
  type VistoriaPonto,
  type VistoriaReport,
  type VistoriaStatus,
} from '../types';
import { readPhotoExif } from '../utils/exifReader';
import {
  calculateObraProportionalKm,
  findMatchingObra,
  parseKmValueInput,
  resolveLoteByKm,
  resolveObraLinkedSegments,
} from '../utils/geoParser';
import {
  applyTechnicalFooterToDataUrl,
  compressImageFile,
  PHOTO_JPEG_QUALITY,
  PHOTO_MAX_DIMENSION_PX,
} from '../utils/imageCompress';
import {
  buildVistoriaPhotoFileName,
  formatDateBr,
  sortVistoriasByKmAscending,
} from '../utils/officeExports';

interface InspectionFormTabProps {
  gpsPosition: GpsPosition | null;
  matchedSegment: MatchedSegment | null;
  segments: RoadSegment[];
  obras: ObraRecord[];
  activeObraId: string | null;
  vistorias: VistoriaReport[];
  editingVistoriaId: string | null;
  onSaveVistoria: (report: VistoriaReport) => Promise<void>;
  onUpdatePosition: (pos: GpsPosition) => void;
  onSavedNavigateToRecords: (openReportId?: string) => void;
  onClearEditingVistoria: () => void;
}

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getCurrentTimeString(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function buildSuggestedTitle(dateStr: string): string {
  const parts = dateStr.split('-');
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
  if (parts.length === 3) {
    const mName = months[Number(parts[1]) - 1] || parts[1];
    return `Vistoria Técnica - ${mName}/${parts[0]}`;
  }
  return 'Vistoria Técnica';
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function getCurrentPositionPromise(timeoutMs = 7000): Promise<GpsPosition | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: Date.now(),
        });
      },
      () => resolve(null),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 15000 }
    );
  });
}

function resolveTargetSegmentsForObra(
  obra: ObraRecord | null,
  networkSegments: RoadSegment[]
): RoadSegment[] {
  if (obra) {
    const linked = resolveObraLinkedSegments(obra, networkSegments);
    if (linked.length > 0) return linked;
  }
  return networkSegments;
}

export function InspectionFormTab({
  gpsPosition,
  matchedSegment,
  segments,
  obras,
  activeObraId,
  vistorias,
  editingVistoriaId,
  onSaveVistoria,
  onUpdatePosition,
  onSavedNavigateToRecords,
  onClearEditingVistoria,
}: InspectionFormTabProps) {
  const galleryMultiInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  // Keeps unstamped base images in memory only during active editing session for clean re-stamping if Km is edited
  const rawPhotoCacheRef = useRef<Map<string, string>>(new Map());

  const [reportId, setReportId] = useState<string>(() => generateId());
  const [createdAt, setCreatedAt] = useState<number>(() => Date.now());
  const [isExistingReport, setIsExistingReport] = useState(false);

  const [obraId, setObraId] = useState<string>('');
  const [titulo, setTitulo] = useState<string>(() => buildSuggestedTitle(getTodayDateString()));
  const [dataVistoria, setDataVistoria] = useState<string>(getTodayDateString);
  const [rodovia, setRodovia] = useState<string>('');
  const [trecho, setTrecho] = useState<string>('');
  const [loteBase, setLoteBase] = useState<string>('');
  const [trechoSreBase, setTrechoSreBase] = useState<string>('');
  const [fiscalResponsavel, setFiscalResponsavel] = useState<string>('');

  const [itens, setItens] = useState<VistoriaPonto[]>([]);
  const [expandedPhotoItem, setExpandedPhotoItem] = useState<VistoriaPonto | null>(null);

  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
    stage: string;
  } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );
  const [restampingItemId, setRestampingItemId] = useState<string | null>(null);

  const selectedObra = useMemo(
    () => (obraId ? obras.find((o) => o.id === obraId) || null : null),
    [obraId, obras]
  );

  const applyObraToHeader = (obra: ObraRecord | null) => {
    if (!obra) {
      setObraId('');
      setRodovia(
        matchedSegment?.segment.rodovia &&
          matchedSegment.segment.rodovia !== 'Rodovia não informada'
          ? matchedSegment.segment.rodovia
          : ''
      );
      setTrecho('');
      setLoteBase('');
      setTrechoSreBase(matchedSegment?.segment.sreCode || '');
      setFiscalResponsavel('');
      return;
    }
    setObraId(obra.id);
    setRodovia(obra.rodovia || '');
    setTrecho(obra.trecho || '');
    setLoteBase(obra.lote || '');
    setFiscalResponsavel(obra.fiscalResponsavel || '');
    const firstSre = obra.sreReferencias
      ? obra.sreReferencias.split(/[,;\n]+/)[0]?.trim() || ''
      : '';
    setTrechoSreBase(firstSre || matchedSegment?.segment.sreCode || '');
  };

  const loadExistingReport = (report: VistoriaReport) => {
    rawPhotoCacheRef.current.clear();
    setReportId(report.id);
    setCreatedAt(report.createdAt || Date.now());
    setIsExistingReport(true);
    setTitulo(report.titulo || buildSuggestedTitle(report.data));
    setDataVistoria(report.data || getTodayDateString());
    setObraId(report.obraId || '');
    setRodovia(report.rodovia || '');
    setTrecho(report.trecho || '');
    setLoteBase(report.lote || '');
    setTrechoSreBase(report.trechoSre || '');
    setFiscalResponsavel(report.fiscalResponsavel || '');
    setItens(report.itens || []);
    setLastSavedAt(null);
    setFeedback({
      type: 'info',
      text: `Editando "${report.titulo}" (${report.itens.length} ${
        report.itens.length === 1 ? 'ponto' : 'pontos'
      }). Adicione mais fotos ou edite os itens abaixo.`,
    });
  };

  const startFreshReport = () => {
    rawPhotoCacheRef.current.clear();
    onClearEditingVistoria();
    const today = getTodayDateString();
    setReportId(generateId());
    setCreatedAt(Date.now());
    setIsExistingReport(false);
    setTitulo(buildSuggestedTitle(today));
    setDataVistoria(today);
    setItens([]);
    setLastSavedAt(null);
    setFeedback(null);

    const defaultObra =
      (activeObraId ? obras.find((o) => o.id === activeObraId) : null) ||
      (gpsPosition
        ? findMatchingObra(obras, activeObraId, gpsPosition.lat, gpsPosition.lng, segments, 500)
            ?.obra || null
        : null) ||
      obras[0] ||
      null;
    applyObraToHeader(defaultObra);
  };

  // Load requested existing report when user clicks "+ Adicionar mais fotos nesta vistoria" from Registros
  useEffect(() => {
    if (editingVistoriaId) {
      const target = vistorias.find((v) => v.id === editingVistoriaId);
      if (target) {
        loadExistingReport(target);
        return;
      }
    }
    // Otherwise initialize default Obra on first mount if empty
    if (!isExistingReport && !obraId && obras.length > 0) {
      const defaultObra =
        (activeObraId ? obras.find((o) => o.id === activeObraId) : null) || obras[0] || null;
      applyObraToHeader(defaultObra);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingVistoriaId]);

  // Sync activeObraId if user hasn't added items yet and isn't editing an existing report
  useEffect(() => {
    if (editingVistoriaId || isExistingReport || itens.length > 0) return;
    if (activeObraId) {
      const found = obras.find((o) => o.id === activeObraId);
      if (found && found.id !== obraId) {
        applyObraToHeader(found);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeObraId, obras]);

  const buildReportSnapshot = (nextItens: VistoriaPonto[]): VistoriaReport => {
    const resolvedObra = selectedObra;
    const cleanTitle = titulo.trim() || buildSuggestedTitle(dataVistoria);
    const firstSre =
      trechoSreBase.trim() ||
      nextItens.find((i) => i.trechoSre && i.trechoSre !== 'Não informado')?.trechoSre ||
      'Não informado';

    return {
      id: reportId,
      titulo: cleanTitle,
      data: dataVistoria || getTodayDateString(),
      obraId: resolvedObra?.id || obraId || undefined,
      nomeObra: resolvedObra?.nome || undefined,
      rodovia: rodovia.trim() || resolvedObra?.rodovia || undefined,
      trecho: trecho.trim() || resolvedObra?.trecho || undefined,
      lote: loteBase.trim() || resolvedObra?.lote || undefined,
      trechoSre: firstSre,
      fiscalResponsavel: fiscalResponsavel.trim() || resolvedObra?.fiscalResponsavel || undefined,
      itens: nextItens,
      createdAt,
      updatedAt: Date.now(),
    };
  };

  const persistSnapshot = async (nextItens: VistoriaPonto[], silent = false) => {
    const snapshot = buildReportSnapshot(nextItens);
    await onSaveVistoria(snapshot);
    setIsExistingReport(true);
    setLastSavedAt(getCurrentTimeString());
    if (!silent) {
      setFeedback({
        type: 'success',
        text: `Vistoria "${snapshot.titulo}" salva no IndexedDB com ${nextItens.length} ${
          nextItens.length === 1 ? 'ocorrência' : 'ocorrências'
        }.`,
      });
    }
    return snapshot;
  };

  /**
   * Processes one or multiple photos sequentially (Safari/iOS safe), extracting EXIF GPS/Date,
   * calculating Km/Estaca & Lote automatically, compressing to max 1600px JPEG 0.80,
   * stamping the technical footer, appending to the running list, and auto-saving to IndexedDB.
   */
  const handleAddPhotosFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const files = Array.from(fileList);
    e.target.value = '';

    setFeedback(null);
    const total = files.length;
    setBatchProgress({
      current: 1,
      total,
      stage: `Preparando ${total} ${total === 1 ? 'foto' : 'fotos'}...`,
    });

    // Resolve live GPS once as fallback for photos without EXIF GPS
    let fallbackGps: GpsPosition | null = gpsPosition;
    const targetSegs = resolveTargetSegmentsForObra(selectedObra, segments);
    const newlyAdded: VistoriaPonto[] = [];
    let failedCount = 0;

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setBatchProgress({
          current: i + 1,
          total,
          stage: `Processando foto ${i + 1} de ${total} (EXIF, Km e compressão 1600px)...`,
        });

        try {
          const exif = await readPhotoExif(file);

          let resolvedLat: number | null = null;
          let resolvedLng: number | null = null;
          let gpsOrigem = 'Sem GPS';

          if (exif.hasGps && exif.latitude !== null && exif.longitude !== null) {
            resolvedLat = exif.latitude;
            resolvedLng = exif.longitude;
            gpsOrigem = 'GPS da foto (EXIF)';
          } else {
            if (!fallbackGps) {
              fallbackGps = await getCurrentPositionPromise(5000);
              if (fallbackGps) onUpdatePosition(fallbackGps);
            }
            if (fallbackGps) {
              resolvedLat = fallbackGps.lat;
              resolvedLng = fallbackGps.lng;
              gpsOrigem = 'GPS atual do aparelho';
            }
          }

          const itemData = exif.hasDate && exif.data ? exif.data : dataVistoria || getTodayDateString();
          const itemHora = exif.hasDate && exif.hora ? exif.hora : getCurrentTimeString();

          let itemKm = '';
          let itemSre = trechoSreBase.trim() || 'Não informado';
          let itemLote = loteBase.trim() || selectedObra?.lote || '';
          const itemRodovia = rodovia.trim() || selectedObra?.rodovia || '';
          const itemTrecho = trecho.trim() || selectedObra?.trecho || '';

          if (resolvedLat !== null && resolvedLng !== null && targetSegs.length > 0) {
            const kmRes = calculateObraProportionalKm(
              selectedObra,
              resolvedLat,
              resolvedLng,
              targetSegs
            );
            if (kmRes) {
              itemKm = kmRes.formattedKm;
              if (kmRes.sreCode) itemSre = kmRes.sreCode;
              const matchedLote = resolveLoteByKm(selectedObra, kmRes.totalKm);
              if (matchedLote) itemLote = matchedLote;
            }
          }

          const compressed = await compressImageFile(
            file,
            PHOTO_MAX_DIMENSION_PX,
            PHOTO_JPEG_QUALITY
          );
          const stamped = await applyTechnicalFooterToDataUrl(
            compressed.dataUrl,
            {
              nomeObra: selectedObra?.nome || titulo.trim(),
              lote: itemLote,
              rodovia: itemRodovia,
              trecho: itemTrecho,
              estacaKm: itemKm,
              latitude: resolvedLat !== null ? resolvedLat.toFixed(6) : '',
              longitude: resolvedLng !== null ? resolvedLng.toFixed(6) : '',
              data: itemData,
              hora: itemHora,
            },
            PHOTO_JPEG_QUALITY,
            PHOTO_MAX_DIMENSION_PX
          );

          const pointId = generateId();
          // Keep unstamped base in session cache only for reasonable batches (<= 40) to preserve iOS RAM
          if (rawPhotoCacheRef.current.size < 40) {
            rawPhotoCacheRef.current.set(pointId, compressed.dataUrl);
          }

          const pointBase: VistoriaPonto = {
            id: pointId,
            data: itemData,
            hora: itemHora,
            latitude: resolvedLat,
            longitude: resolvedLng,
            lote: itemLote || undefined,
            trechoSre: itemSre,
            estacaKm: itemKm,
            categoria: 'Pavimento',
            status: 'Conforme',
            observacoes: '',
            fotoDataUrl: stamped.dataUrl,
            fotoTamanhoKb: stamped.sizeKb,
            gpsOrigem,
            createdAt: Date.now() + i,
          };

          const fotoArquivoNome = buildVistoriaPhotoFileName({
            ...pointBase,
            obraId: selectedObra?.id,
            nomeObra: selectedObra?.nome,
            rodovia: itemRodovia,
            trecho: itemTrecho,
          });

          newlyAdded.push({
            ...pointBase,
            fotoArquivoNome,
          });

          // Update GPS on map with last EXIF coordinate
          if (i === files.length - 1 && exif.hasGps && resolvedLat !== null && resolvedLng !== null) {
            onUpdatePosition({
              lat: resolvedLat,
              lng: resolvedLng,
              timestamp: Date.now(),
            });
          }

          // Yield one tick between photos so Safari/iOS can GC canvas buffers smoothly
          await new Promise((r) => setTimeout(r, 15));
        } catch {
          failedCount += 1;
        }
      }

      if (newlyAdded.length > 0) {
        const nextItens = [...itens, ...newlyAdded];
        setItens(nextItens);
        await persistSnapshot(nextItens, true);
        setFeedback({
          type: 'success',
          text: `${newlyAdded.length} ${
            newlyAdded.length === 1 ? 'foto adicionada' : 'fotos adicionadas'
          } e salvas automaticamente no IndexedDB${
            failedCount > 0 ? ` (${failedCount} não pôde ser lida)` : ''
          }.`,
        });
      } else if (failedCount > 0) {
        setFeedback({
          type: 'error',
          text: 'Não foi possível processar a(s) imagem(ns) selecionada(s).',
        });
      }
    } finally {
      setBatchProgress(null);
    }
  };

  const handleAddPointWithoutPhoto = async () => {
    setFeedback(null);
    let pos = gpsPosition;
    if (!pos) {
      pos = await getCurrentPositionPromise(5000);
      if (pos) onUpdatePosition(pos);
    }

    const targetSegs = resolveTargetSegmentsForObra(selectedObra, segments);
    let itemKm = '';
    let itemSre = trechoSreBase.trim() || 'Não informado';
    let itemLote = loteBase.trim() || selectedObra?.lote || '';

    if (pos && targetSegs.length > 0) {
      const kmRes = calculateObraProportionalKm(selectedObra, pos.lat, pos.lng, targetSegs);
      if (kmRes) {
        itemKm = kmRes.formattedKm;
        if (kmRes.sreCode) itemSre = kmRes.sreCode;
        const matchedLote = resolveLoteByKm(selectedObra, kmRes.totalKm);
        if (matchedLote) itemLote = matchedLote;
      }
    }

    const newPoint: VistoriaPonto = {
      id: generateId(),
      data: dataVistoria || getTodayDateString(),
      hora: getCurrentTimeString(),
      latitude: pos ? pos.lat : null,
      longitude: pos ? pos.lng : null,
      lote: itemLote || undefined,
      trechoSre: itemSre,
      estacaKm: itemKm,
      categoria: 'Pavimento',
      status: 'Conforme',
      observacoes: '',
      gpsOrigem: pos ? 'GPS atual do aparelho' : 'Sem GPS',
      createdAt: Date.now(),
    };

    const nextItens = [...itens, newPoint];
    setItens(nextItens);
    await persistSnapshot(nextItens, true);
  };

  const updateItemField = <K extends keyof VistoriaPonto>(
    itemId: string,
    key: K,
    value: VistoriaPonto[K]
  ) => {
    setItens((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        const updated = { ...item, [key]: value };
        if (key === 'estacaKm' && selectedObra) {
          const kmNum = parseKmValueInput(String(value || ''));
          if (kmNum !== null) {
            const matchedLote = resolveLoteByKm(selectedObra, kmNum);
            if (matchedLote) updated.lote = matchedLote;
          }
        }
        return updated;
      })
    );
  };

  const handleRestampItemPhoto = async (item: VistoriaPonto) => {
    const rawBase = rawPhotoCacheRef.current.get(item.id);
    if (!rawBase) return;
    setRestampingItemId(item.id);
    try {
      const stamped = await applyTechnicalFooterToDataUrl(
        rawBase,
        {
          nomeObra: selectedObra?.nome || titulo.trim(),
          lote: item.lote || loteBase,
          rodovia: rodovia || selectedObra?.rodovia,
          trecho: trecho || selectedObra?.trecho,
          estacaKm: item.estacaKm,
          latitude: item.latitude !== null ? item.latitude.toFixed(6) : '',
          longitude: item.longitude !== null ? item.longitude.toFixed(6) : '',
          data: item.data,
          hora: item.hora,
        },
        PHOTO_JPEG_QUALITY,
        PHOTO_MAX_DIMENSION_PX
      );
      setItens((prev) =>
        prev.map((p) =>
          p.id === item.id
            ? { ...p, fotoDataUrl: stamped.dataUrl, fotoTamanhoKb: stamped.sizeKb }
            : p
        )
      );
    } finally {
      setRestampingItemId(null);
    }
  };

  const handleRefreshItemGps = async (itemId: string) => {
    const pos = await getCurrentPositionPromise(6000);
    if (!pos) {
      setFeedback({
        type: 'error',
        text: 'Não foi possível capturar o GPS atual. Verifique a permissão de localização.',
      });
      return;
    }
    onUpdatePosition(pos);
    const targetSegs = resolveTargetSegmentsForObra(selectedObra, segments);
    let nextKm = '';
    let nextSre = '';
    let nextLote = '';
    if (targetSegs.length > 0) {
      const kmRes = calculateObraProportionalKm(selectedObra, pos.lat, pos.lng, targetSegs);
      if (kmRes) {
        nextKm = kmRes.formattedKm;
        nextSre = kmRes.sreCode || '';
        nextLote = resolveLoteByKm(selectedObra, kmRes.totalKm) || '';
      }
    }
    setItens((prev) =>
      prev.map((p) =>
        p.id === itemId
          ? {
              ...p,
              latitude: pos.lat,
              longitude: pos.lng,
              estacaKm: nextKm || p.estacaKm,
              trechoSre: nextSre || p.trechoSre,
              lote: nextLote || p.lote,
              gpsOrigem: 'GPS atual do aparelho',
            }
          : p
      )
    );
  };

  const handleRemoveItem = async (itemId: string) => {
    rawPhotoCacheRef.current.delete(itemId);
    const nextItens = itens.filter((p) => p.id !== itemId);
    setItens(nextItens);
    if (isExistingReport) {
      await persistSnapshot(nextItens, true);
    }
  };

  const handleSortItemsByKm = () => {
    setItens((prev) => sortVistoriasByKmAscending(prev));
    setFeedback({
      type: 'info',
      text: 'Pontos ordenados em ordem crescente de quilometragem/estaqueamento.',
    });
  };

  const handleSaveAndFinish = async (navigateAfter: boolean) => {
    if (itens.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Adicione pelo menos 1 foto ou ponto antes de salvar a vistoria.',
      });
      return;
    }

    setIsSaving(true);
    setFeedback(null);
    try {
      const saved = await persistSnapshot(itens, false);
      if (navigateAfter) {
        onClearEditingVistoria();
        onSavedNavigateToRecords(saved.id);
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao salvar a vistoria no IndexedDB.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const summaryCounts = useMemo(
    () => ({
      total: itens.length,
      fotos: itens.filter((i) => Boolean(i.fotoDataUrl)).length,
      conforme: itens.filter((i) => i.status === 'Conforme').length,
      pendencia: itens.filter((i) => i.status === 'Pendência').length,
      paralisado: itens.filter((i) => i.status === 'Paralisado').length,
    }),
    [itens]
  );

  return (
    <div className="h-full overflow-y-auto bg-slate-50 px-3 py-4 pb-28 sm:px-6 sm:py-6">
      <div className="mx-auto max-w-4xl space-y-4">
        {/* Top Bar: New or Resume Vistoria */}
        <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">
              {isExistingReport ? 'Vistoria em Andamento' : 'Nova Vistoria (Relatório Corrido)'}
            </h1>
            <p className="mt-0.5 text-xs text-slate-600">
              Selecione a obra uma única vez e adicione múltiplas fotos/ocorrências nesta mesma
              vistoria.
              {lastSavedAt ? (
                <span className="ml-1.5 font-semibold text-emerald-800">
                  · Salvo às {lastSavedAt}
                </span>
              ) : null}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {vistorias.length > 0 && (
              <select
                value={isExistingReport ? reportId : ''}
                onChange={(e) => {
                  const chosen = vistorias.find((v) => v.id === e.target.value);
                  if (chosen) loadExistingReport(chosen);
                }}
                aria-label="Continuar vistoria salva"
                className="min-h-[42px] max-w-[230px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-slate-950 focus:outline-none"
              >
                <option value="">Continuar vistoria salva...</option>
                {vistorias.map((rep) => (
                  <option key={rep.id} value={rep.id}>
                    {formatDateBr(rep.data)} · {rep.titulo} ({rep.itens.length})
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={startFreshReport}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 hover:bg-slate-100 whitespace-nowrap"
            >
              <FilePlus2 className="h-4 w-4 text-amber-600" aria-hidden="true" />
              <span>Nova Vistoria</span>
            </button>
          </div>
        </div>

        {/* 1. Header Card: Obra + Título + Data (Defined ONCE for the whole Vistoria) */}
        <section className="rounded-2xl border border-slate-300 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center gap-2 text-xs font-extrabold tracking-wide text-slate-800 uppercase">
            <Building2 className="h-4 w-4 text-amber-600" aria-hidden="true" />
            <span>1. Dados Gerais da Vistoria</span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="sm:col-span-6">
              <label
                htmlFor="vistoria-obra"
                className="mb-1 block text-xs font-bold text-slate-800"
              >
                Obra / Rodovia
              </label>
              <select
                id="vistoria-obra"
                value={obraId}
                onChange={(e) => {
                  const chosen = obras.find((o) => o.id === e.target.value) || null;
                  applyObraToHeader(chosen);
                }}
                className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
              >
                <option value="">Sem obra vinculada (usar malha geral)</option>
                {obras.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.rodovia ? `${o.rodovia} · ` : ''}
                    {o.nome}
                    {o.lote ? ` (${o.lote})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-4">
              <label
                htmlFor="vistoria-titulo"
                className="mb-1 block text-xs font-bold text-slate-800"
              >
                Título da Vistoria
              </label>
              <input
                id="vistoria-titulo"
                type="text"
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder="Ex: Vistoria Mensal - Out/2026"
                className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-950 placeholder:text-slate-400 focus:border-slate-950 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="vistoria-data"
                className="mb-1 block text-xs font-bold text-slate-800"
              >
                Data
              </label>
              <input
                id="vistoria-data"
                type="date"
                value={dataVistoria}
                onChange={(e) => setDataVistoria(e.target.value)}
                className="font-mono-tabular min-h-[46px] w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-2 text-sm font-semibold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* Auto-filled Rodovia, Trecho, SRE, Fiscal Strip */}
          <div className="mt-3 grid grid-cols-1 gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-4">
            <div>
              <label className="block text-[11px] font-bold text-slate-500">Rodovia</label>
              <input
                type="text"
                value={rodovia}
                onChange={(e) => setRodovia(e.target.value)}
                placeholder="Ex: SC-156"
                className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-950 focus:border-slate-950 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500">Trecho</label>
              <input
                type="text"
                value={trecho}
                onChange={(e) => setTrecho(e.target.value)}
                placeholder="Ex: São Domingos / Galvão"
                className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-950 focus:border-slate-950 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500">SRE / Lote</label>
              <div className="mt-0.5 flex gap-1.5">
                <input
                  type="text"
                  value={trechoSreBase}
                  onChange={(e) => setTrechoSreBase(e.target.value)}
                  placeholder="SRE"
                  className="font-mono-tabular w-1/2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-950 focus:border-slate-950 focus:outline-none"
                />
                <input
                  type="text"
                  value={loteBase}
                  onChange={(e) => setLoteBase(e.target.value)}
                  placeholder="Lote"
                  className="w-1/2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-950 focus:border-slate-950 focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500">
                Fiscal Responsável
              </label>
              <input
                type="text"
                value={fiscalResponsavel}
                onChange={(e) => setFiscalResponsavel(e.target.value)}
                placeholder="Nome do fiscal"
                className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-950 focus:border-slate-950 focus:outline-none"
              />
            </div>
          </div>
        </section>

        {/* 2. Multi-Photo & Sequential Capture Action Bar */}
        <section className="rounded-2xl border-2 border-amber-500 bg-amber-50/70 p-4 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-sm font-extrabold text-slate-950">
                2. Adicionar Fotos e Pontos nesta Vistoria
              </div>
              <p className="mt-0.5 text-xs text-slate-700">
                Selecione várias fotos da galeria de uma só vez ou tire fotos em sequência. O Km,
                carimbo técnico e compressão (1600px · JPEG 80%) são aplicados automaticamente.
              </p>
            </div>

            <div className="font-mono-tabular shrink-0 text-xs font-bold text-slate-900">
              {summaryCounts.total} {summaryCounts.total === 1 ? 'ponto' : 'pontos'} ·{' '}
              {summaryCounts.fotos} {summaryCounts.fotos === 1 ? 'foto' : 'fotos'}
            </div>
          </div>

          <input
            ref={galleryMultiInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleAddPhotosFiles}
            className="hidden"
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleAddPhotosFiles}
            className="hidden"
          />

          <div className="mt-3 flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={Boolean(batchProgress)}
              onClick={() => galleryMultiInputRef.current?.click()}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-extrabold text-white shadow-sm transition-colors hover:bg-amber-700 active:scale-[0.98] disabled:opacity-50 sm:flex-initial"
            >
              <ImagePlus className="h-5 w-5" aria-hidden="true" />
              <span>+ Adicionar Foto / Ponto (Galeria)</span>
            </button>

            <button
              type="button"
              disabled={Boolean(batchProgress)}
              onClick={() => cameraInputRef.current?.click()}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-slate-800 active:scale-[0.98] disabled:opacity-50 sm:flex-initial"
            >
              <Camera className="h-5 w-5 text-amber-400" aria-hidden="true" />
              <span>Câmera (Em Sequência)</span>
            </button>

            <button
              type="button"
              disabled={Boolean(batchProgress)}
              onClick={handleAddPointWithoutPhoto}
              className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border-2 border-slate-900 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-950 hover:bg-slate-100 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Ponto sem Foto</span>
            </button>
          </div>

          {batchProgress && (
            <div className="mt-3 flex items-center gap-2.5 rounded-xl border border-amber-300 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-900">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-amber-600" />
              <div className="min-w-0 flex-1">
                <div>{batchProgress.stage}</div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full bg-amber-600 transition-all"
                    style={{
                      width: `${Math.round((batchProgress.current / batchProgress.total) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Feedback Banner */}
        {feedback && (
          <div
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-semibold ${
              feedback.type === 'success'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                : feedback.type === 'error'
                ? 'border-red-300 bg-red-50 text-red-950'
                : 'border-blue-300 bg-blue-50 text-blue-950'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="rounded-lg p-1 hover:bg-black/5"
              aria-label="Fechar aviso"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* 3. Running List of Photos / Points in This Vistoria */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-mono-tabular flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-bold text-slate-700">
              <span className="text-slate-950 uppercase">
                Lista Corrida da Vistoria ({itens.length})
              </span>
              {itens.length > 0 && (
                <>
                  <span className="text-emerald-800">{summaryCounts.conforme} conforme</span>
                  <span className="text-amber-800">{summaryCounts.pendencia} pendência</span>
                  <span className="text-red-800">{summaryCounts.paralisado} paralisado</span>
                </>
              )}
            </div>

            {itens.length > 1 && (
              <button
                type="button"
                onClick={handleSortItemsByKm}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-bold text-slate-800 hover:bg-slate-100"
              >
                <ArrowUpDown className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                <span>Ordenar por Km crescente</span>
              </button>
            )}
          </div>

          {itens.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
              <p className="text-sm font-bold text-slate-900">
                Nenhuma foto ou ocorrência adicionada ainda
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs text-slate-600">
                Toque em <strong>+ Adicionar Foto / Ponto (Galeria)</strong> para importar várias
                fotos de uma vez ou em <strong>Câmera</strong> para fotografar em sequência. Cada
                foto aparecerá abaixo em lista corrida.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {itens.map((item, idx) => {
                const canRestamp = rawPhotoCacheRef.current.has(item.id);
                return (
                  <article
                    key={item.id}
                    className="rounded-2xl border border-slate-300 bg-white p-3.5 shadow-sm sm:p-4"
                  >
                    <div className="flex flex-col gap-3.5 sm:flex-row">
                      {/* Left: Stamped Photo Thumbnail */}
                      <div className="flex shrink-0 flex-row items-center gap-3 sm:w-40 sm:flex-col sm:items-stretch">
                        {item.fotoDataUrl ? (
                          <button
                            type="button"
                            onClick={() => setExpandedPhotoItem(item)}
                            className="relative h-28 w-28 shrink-0 overflow-hidden rounded-xl border border-slate-300 bg-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-950 sm:h-32 sm:w-full"
                            aria-label={`Ampliar foto #${idx + 1}`}
                          >
                            <img
                              src={item.fotoDataUrl}
                              alt={`Foto ponto #${idx + 1} ${item.estacaKm}`}
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover"
                            />
                            <span className="font-mono-tabular absolute top-1.5 left-1.5 rounded-md bg-slate-950/85 px-1.5 py-0.5 text-[10px] font-bold text-white">
                              #{String(idx + 1).padStart(2, '0')}
                            </span>
                            {item.fotoTamanhoKb && (
                              <span className="font-mono-tabular absolute right-1.5 bottom-1.5 rounded-md bg-slate-950/80 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                                {item.fotoTamanhoKb} KB
                              </span>
                            )}
                          </button>
                        ) : (
                          <div className="flex h-24 w-24 shrink-0 flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500 sm:h-28 sm:w-full">
                            <span className="font-mono-tabular text-xs font-bold text-slate-700">
                              #{String(idx + 1).padStart(2, '0')}
                            </span>
                            <span className="mt-1 text-[11px]">Sem foto</span>
                          </div>
                        )}

                        <div className="flex flex-1 flex-col gap-1.5 text-[11px] text-slate-600 sm:flex-none">
                          <div className="font-mono-tabular flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            <span className="truncate">
                              {item.latitude !== null && item.longitude !== null
                                ? `${item.latitude.toFixed(5)}, ${item.longitude.toFixed(5)}`
                                : 'Sem GPS'}
                            </span>
                          </div>
                          <div className="font-mono-tabular text-[10px] text-slate-500">
                            {formatDateBr(item.data)} {item.hora}
                            {item.gpsOrigem ? ` · ${item.gpsOrigem}` : ''}
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleRefreshItemGps(item.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                              title="Atualizar coordenadas pelo GPS atual"
                            >
                              <Crosshair className="h-3 w-3" />
                              <span>GPS</span>
                            </button>

                            {canRestamp && (
                              <button
                                type="button"
                                disabled={restampingItemId === item.id}
                                onClick={() => handleRestampItemPhoto(item)}
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                                title="Atualizar carimbo da foto com Km/dados editados"
                              >
                                <RefreshCw
                                  className={`h-3 w-3 ${
                                    restampingItemId === item.id ? 'animate-spin' : ''
                                  }`}
                                />
                                <span>Recarimbar</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Right: Km/Estaca + Categoria + Status + Observação */}
                      <div className="min-w-0 flex-1 space-y-2.5">
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                          <div className="sm:col-span-5">
                            <label className="mb-1 block text-[11px] font-bold text-slate-700">
                              Km / Estaca
                            </label>
                            <input
                              type="text"
                              value={item.estacaKm}
                              onChange={(e) => updateItemField(item.id, 'estacaKm', e.target.value)}
                              placeholder="Ex: Km 48+550"
                              className="font-mono-tabular min-h-[40px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm font-extrabold text-amber-900 focus:border-slate-950 focus:bg-white focus:outline-none"
                            />
                          </div>

                          <div className="sm:col-span-5">
                            <label className="mb-1 block text-[11px] font-bold text-slate-700">
                              Categoria
                            </label>
                            <select
                              value={item.categoria}
                              onChange={(e) =>
                                updateItemField(
                                  item.id,
                                  'categoria',
                                  e.target.value as VistoriaCategoria
                                )
                              }
                              className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                            >
                              {VISTORIA_CATEGORIAS.map((cat) => (
                                <option key={cat} value={cat}>
                                  {cat}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="flex items-end justify-end sm:col-span-2">
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(item.id)}
                              className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:border-red-300 hover:bg-red-50 hover:text-red-800"
                              aria-label={`Remover ponto #${idx + 1}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span className="sm:hidden">Remover</span>
                            </button>
                          </div>
                        </div>

                        {/* Status Selector */}
                        <div className="grid grid-cols-3 gap-1.5">
                          {VISTORIA_STATUSES.map((st) => {
                            const active = item.status === st;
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
                                onClick={() => updateItemField(item.id, 'status', st as VistoriaStatus)}
                                className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border px-2 py-1 text-xs font-bold transition-colors ${
                                  active
                                    ? activeClasses
                                    : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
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

                        {/* Observation Field */}
                        <div>
                          <label className="mb-1 block text-[11px] font-bold text-slate-700">
                            Observação Técnica
                          </label>
                          <textarea
                            rows={2}
                            value={item.observacoes}
                            onChange={(e) =>
                              updateItemField(item.id, 'observacoes', e.target.value)
                            }
                            placeholder="Descreva o serviço executado, anomalia ou pendência observada neste ponto..."
                            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-950 placeholder:text-slate-400 focus:border-slate-950 focus:bg-white focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Bottom Save / Finalize Bar */}
        {itens.length > 0 && (
          <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-300 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs text-slate-600">
              <strong className="text-slate-950">{titulo || 'Vistoria Técnica'}</strong> ·{' '}
              {itens.length} {itens.length === 1 ? 'ocorrência' : 'ocorrências'} prontas para o
              relatório corrido.
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => handleSaveAndFinish(false)}
                className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl border-2 border-slate-900 bg-white px-4 py-2 text-xs font-bold text-slate-950 hover:bg-slate-100 disabled:opacity-50 sm:flex-initial"
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>Salvar Alterações</span>
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={() => handleSaveAndFinish(true)}
                className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-slate-950 px-5 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-slate-800 disabled:opacity-50 sm:flex-initial"
              >
                {isSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
                ) : (
                  <Check className="h-4 w-4 text-amber-400" />
                )}
                <span>Salvar e Abrir Relatório Corrido</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Photo Lightbox */}
      {expandedPhotoItem && expandedPhotoItem.fotoDataUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4"
          onClick={() => setExpandedPhotoItem(null)}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <div className="font-mono-tabular text-sm font-bold text-slate-950">
                  {expandedPhotoItem.estacaKm || 'Sem Km'} · {expandedPhotoItem.categoria}
                </div>
                <div className="text-xs text-slate-600">
                  {formatDateBr(expandedPhotoItem.data)} {expandedPhotoItem.hora}
                  {expandedPhotoItem.fotoTamanhoKb ? ` · ${expandedPhotoItem.fotoTamanhoKb} KB` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExpandedPhotoItem(null)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100"
                aria-label="Fechar foto"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <img
              src={expandedPhotoItem.fotoDataUrl}
              alt="Foto carimbada ampliada"
              className="max-h-[75vh] w-full bg-slate-100 object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
