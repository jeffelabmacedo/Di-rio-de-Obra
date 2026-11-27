import {
  AlertTriangle,
  ArrowLeftRight,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  ClipboardPlus,
  Crosshair,
  Download,
  Edit3,
  FolderUp,
  Layers,
  Loader2,
  Map as MapIcon,
  MapPin,
  Navigation,
  Plus,
  RotateCcw,
  Scissors,
  Search,
  Star,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  OBRA_SITUACOES,
  type ObraLoteFaixa,
  type ObraRecord,
  type ObraSituacao,
  type RoadSegment,
} from '../types';
import { readPhotoExif } from '../utils/exifReader';
import {
  buildFreehandPolylineFromWaypoints,
  buildObraConcatenatedLine,
  buildSegmentAutoFillMeta,
  buildSegmentXmlSummary,
  calculateKmAlongTrace,
  extractSegmentsKmRange,
  fetchOsrmRoadRouteWaypoints,
  findNearestSegment,
  getSegmentsTotalLengthKm,
  isProjectGeometrySegment,
  matchesSegmentUniversalQuery,
  mergeRoadSegmentsInOrder,
  parseKmValueInput,
  parseNetworkUploadedFileDetailed,
  parseSignedKmOffset,
  sliceObraTraceByPoints,
  snapPointToTrace,
  toKmDecimal,
  type ParseNetworkProgress,
} from '../utils/geoParser';
import { buildBackupPayload, importBackupPayload } from '../utils/storage';
import { ObraSegmentMiniMap } from './ObraSegmentMiniMap';

interface ObrasTabProps {
  obras: ObraRecord[];
  activeObraId: string | null;
  networkSegments: RoadSegment[];
  onSaveObra: (obra: ObraRecord) => Promise<void>;
  onDeleteObra: (id: string) => Promise<void>;
  onSelectActiveObra: (id: string | null) => void;
  onStartInspectionForObra: (obraId: string) => void;
  onViewObraOnMap?: (obraId: string) => void;
  onRefreshAfterImport: (importedActiveId: string | null) => Promise<void>;
}

interface LoteFaixaFormRow {
  id: string;
  nome: string;
  kmInicio: string;
  kmFim: string;
}

interface ObraFormState {
  id?: string;
  createdAt?: number;
  nome: string;
  rodovia: string;
  trecho: string;
  lote: string;
  lotesFaixas: LoteFaixaFormRow[];
  sreReferencias: string;
  extensaoKm: string;
  kmInicialReferencia: string;
  kmFimObra: string;
  kmOffsetAjuste: string;
  inverterEstaqueamento: boolean;
  numeroContrato: string;
  empresaExecutora: string;
  fiscalResponsavel: string;
  dataInicio: string;
  dataTerminoPrevisto: string;
  situacao: ObraSituacao;
  geometriaSegments: RoadSegment[];
  geometriaArquivoNome: string;
}

const EMPTY_FORM: ObraFormState = {
  nome: '',
  rodovia: '',
  trecho: '',
  lote: '',
  lotesFaixas: [],
  sreReferencias: '',
  extensaoKm: '',
  kmInicialReferencia: '',
  kmFimObra: '',
  kmOffsetAjuste: '',
  inverterEstaqueamento: false,
  numeroContrato: '',
  empresaExecutora: '',
  fiscalResponsavel: '',
  dataInicio: '',
  dataTerminoPrevisto: '',
  situacao: 'Em andamento',
  geometriaSegments: [],
  geometriaArquivoNome: '',
};

function formatDateBr(dateStr: string): string {
  if (!dateStr) return '—';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function ObrasTab({
  obras,
  activeObraId,
  networkSegments,
  onSaveObra,
  onDeleteObra,
  onSelectActiveObra,
  onStartInspectionForObra,
  onViewObraOnMap,
  onRefreshAfterImport,
}: ObrasTabProps) {
  const geomFileInputRef = useRef<HTMLInputElement | null>(null);
  const photoDetectInputRef = useRef<HTMLInputElement | null>(null);
  const photoCalibrateInputRef = useRef<HTMLInputElement | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);

  const [isEditing, setIsEditing] = useState(false);
  const [form, setForm] = useState<ObraFormState>(EMPTY_FORM);
  const [showMapLinkPicker, setShowMapLinkPicker] = useState(false);
  const [focusSegmentId, setFocusSegmentId] = useState<string | null>(null);
  const [photoDetectLatLng, setPhotoDetectLatLng] = useState<[number, number] | null>(null);
  const [photoDetectHint, setPhotoDetectHint] = useState<string | null>(null);
  const [isDetectingPhoto, setIsDetectingPhoto] = useState(false);
  const [isCalibratingPhoto, setIsCalibratingPhoto] = useState(false);
  const [calibrationSession, setCalibrationSession] = useState<{
    traceKm: number;
    formattedTraceKm: string;
    sreUsed: string;
    realKmInput: string;
  } | null>(null);
  const [calibrationNotice, setCalibrationNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [trimMode, setTrimMode] = useState(false);
  const [trimSourceSegments, setTrimSourceSegments] = useState<RoadSegment[]>([]);
  const [trimSourceFileName, setTrimSourceFileName] = useState<string>('');
  const [trimSourceExtensao, setTrimSourceExtensao] = useState<string>('');
  const [trimSourceKmInicio, setTrimSourceKmInicio] = useState<string>('');
  const [trimSourceKmFim, setTrimSourceKmFim] = useState<string>('');
  const [trimPointA, setTrimPointA] = useState<[number, number] | null>(null);
  const [trimPointB, setTrimPointB] = useState<[number, number] | null>(null);
  const [activeTrimPin, setActiveTrimPin] = useState<'A' | 'B'>('A');
  const [trimError, setTrimError] = useState<string | null>(null);
  const [kmAutoNotice, setKmAutoNotice] = useState<string | null>(null);
  const [uploadedFileSegments, setUploadedFileSegments] = useState<RoadSegment[]>([]);
  const [checkedUploadedIds, setCheckedUploadedIds] = useState<string[]>([]);
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [uploadedSegmentSearch, setUploadedSegmentSearch] = useState<string>('');
  const [uploadedRodoviaDropdown, setUploadedRodoviaDropdown] = useState<string>('');
  const [uploadedVisibleLimit, setUploadedVisibleLimit] = useState<number>(100);
  const [uploadedRodoviaFilterApplied, setUploadedRodoviaFilterApplied] = useState<string | null>(
    null
  );
  const [uploadedTrechoFilterApplied, setUploadedTrechoFilterApplied] = useState<string | null>(
    null
  );
  const [uploadedTotalInFile, setUploadedTotalInFile] = useState<number>(0);
  const [uploadedFilterEmptyNotice, setUploadedFilterEmptyNotice] = useState<{
    rodovia: string | null;
    trecho: string | null;
    totalInFile: number;
  } | null>(null);
  const [uploadedProjectFallbackNotice, setUploadedProjectFallbackNotice] = useState<string | null>(
    null
  );
  const [useUploadedFileOnMap, setUseUploadedFileOnMap] = useState<boolean>(false);

  // Interactive multi-waypoint route tracing mode (OSRM road-following OR freehand polyline)
  const [routeMode, setRouteMode] = useState(false);
  const [routeWaypoints, setRouteWaypoints] = useState<Array<[number, number]>>([]);
  const [routeFollowRoads, setRouteFollowRoads] = useState(true);
  const [isFetchingRoute, setIsFetchingRoute] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routeDistanceKm, setRouteDistanceKm] = useState<number | null>(null);
  const routeRequestSeqRef = useRef(0);
  const routeKeepCustomKmRef = useRef(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  const lastUploadedFileRef = useRef<File | null>(null);
  const [isLoadingGeom, setIsLoadingGeom] = useState(false);
  const [geomLoadingProgress, setGeomLoadingProgress] = useState<ParseNetworkProgress | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [isImportingBackup, setIsImportingBackup] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const filteredObras = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return obras;
    return obras.filter(
      (o) =>
        o.nome.toLowerCase().includes(q) ||
        o.rodovia.toLowerCase().includes(q) ||
        (o.trecho || '').toLowerCase().includes(q) ||
        o.lote.toLowerCase().includes(q) ||
        o.sreReferencias.toLowerCase().includes(q) ||
        o.empresaExecutora.toLowerCase().includes(q) ||
        o.fiscalResponsavel.toLowerCase().includes(q)
    );
  }, [obras, searchTerm]);

  const linkedAxisTotalKm = useMemo(
    () => getSegmentsTotalLengthKm(form.geometriaSegments),
    [form.geometriaSegments]
  );

  const xmlReadoutSummary = useMemo(
    () => buildSegmentXmlSummary(form.geometriaSegments),
    [form.geometriaSegments]
  );

  const uploadedUniqueRodovias = useMemo(() => {
    const counts = new Map<string, number>();
    for (const seg of uploadedFileSegments) {
      const label = seg.rodovia || 'Rodovia não informada';
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'));
  }, [uploadedFileSegments]);

  const filteredUploadedSegments = useMemo(() => {
    const q = uploadedSegmentSearch.trim();
    const rodFilter = uploadedRodoviaDropdown;
    if (!q && !rodFilter) return uploadedFileSegments;
    return uploadedFileSegments.filter((seg) => {
      if (rodFilter && (seg.rodovia || 'Rodovia não informada') !== rodFilter) {
        return false;
      }
      if (!q) return true;
      return matchesSegmentUniversalQuery(seg, q);
    });
  }, [uploadedFileSegments, uploadedSegmentSearch, uploadedRodoviaDropdown]);

  // Never dump > 50 uploaded polylines onto Leaflet simultaneously — wait until filtered or selected
  const mapPickerSegments = useMemo(() => {
    if (useUploadedFileOnMap && uploadedFileSegments.length > 0) {
      if (uploadedFileSegments.length <= 50) return uploadedFileSegments;
      if (filteredUploadedSegments.length > 0 && filteredUploadedSegments.length <= 50) {
        return filteredUploadedSegments;
      }
      return form.geometriaSegments;
    }
    return networkSegments;
  }, [
    useUploadedFileOnMap,
    uploadedFileSegments,
    filteredUploadedSegments,
    form.geometriaSegments,
    networkSegments,
  ]);

  const checkedUploadedIdSet = useMemo(() => new Set(checkedUploadedIds), [checkedUploadedIds]);

  const checkedUploadedSummary = useMemo(() => {
    if (checkedUploadedIds.length === 0) return null;
    const picked = uploadedFileSegments.filter((s) => checkedUploadedIdSet.has(s.id));
    if (picked.length === 0) return null;
    const kmVals: number[] = [];
    for (const seg of picked) {
      if (typeof seg.kmInicio === 'number' && Number.isFinite(seg.kmInicio)) {
        kmVals.push(seg.kmInicio);
      }
      if (typeof seg.kmFim === 'number' && Number.isFinite(seg.kmFim)) {
        kmVals.push(seg.kmFim);
      }
    }
    return {
      count: picked.length,
      minKm: kmVals.length > 0 ? Math.min(...kmVals) : null,
      maxKm: kmVals.length > 0 ? Math.max(...kmVals) : null,
    };
  }, [checkedUploadedIds, checkedUploadedIdSet, uploadedFileSegments]);

  const clearUploadedFilePickerState = () => {
    lastUploadedFileRef.current = null;
    setUploadedFileSegments([]);
    setCheckedUploadedIds([]);
    setUploadedFileName('');
    setUploadedSegmentSearch('');
    setUploadedRodoviaDropdown('');
    setUploadedVisibleLimit(100);
    setUploadedRodoviaFilterApplied(null);
    setUploadedTrechoFilterApplied(null);
    setUploadedTotalInFile(0);
    setUploadedFilterEmptyNotice(null);
    setUploadedProjectFallbackNotice(null);
    setUseUploadedFileOnMap(false);
    setGeomLoadingProgress(null);
  };

  const resetTrimState = () => {
    setTrimMode(false);
    setTrimSourceSegments([]);
    setTrimSourceFileName('');
    setTrimSourceExtensao('');
    setTrimSourceKmInicio('');
    setTrimSourceKmFim('');
    setTrimPointA(null);
    setTrimPointB(null);
    setActiveTrimPin('A');
    setTrimError(null);
  };

  const resetRouteState = () => {
    routeRequestSeqRef.current += 1;
    routeKeepCustomKmRef.current = false;
    setRouteMode(false);
    setRouteWaypoints([]);
    setRouteFollowRoads(true);
    setIsFetchingRoute(false);
    setRouteError(null);
    setRouteDistanceKm(null);
  };

  const openNewForm = () => {
    setForm(EMPTY_FORM);
    setShowMapLinkPicker(false);
    setFocusSegmentId(null);
    setPhotoDetectLatLng(null);
    setPhotoDetectHint(null);
    setCalibrationSession(null);
    setCalibrationNotice(null);
    setKmAutoNotice(null);
    clearUploadedFilePickerState();
    resetTrimState();
    resetRouteState();
    setFeedback(null);
    setIsEditing(true);
  };

  const openEditForm = (obra: ObraRecord) => {
    const existingOffset = parseSignedKmOffset(obra.kmOffsetAjuste);
    const existingKmIni =
      toKmDecimal(obra.kmInicioObra) ?? toKmDecimal(obra.kmInicialReferencia);
    const existingKmFim = toKmDecimal(obra.kmFimObra);
    setForm({
      id: obra.id,
      createdAt: obra.createdAt,
      nome: obra.nome,
      rodovia: obra.rodovia,
      trecho: obra.trecho || '',
      lote: obra.lote,
      lotesFaixas: (obra.lotesFaixas || []).map((f) => {
        const iniNum = toKmDecimal(f.kmInicio);
        const fimNum = toKmDecimal(f.kmFim);
        return {
          id: f.id,
          nome: f.nome,
          kmInicio: iniNum !== null ? iniNum.toFixed(3) : String(f.kmInicio ?? ''),
          kmFim: fimNum !== null ? fimNum.toFixed(3) : String(f.kmFim ?? ''),
        };
      }),
      sreReferencias: obra.sreReferencias,
      extensaoKm: obra.extensaoKm,
      kmInicialReferencia:
        existingKmIni !== null ? existingKmIni.toFixed(3) : obra.kmInicialReferencia || '',
      kmFimObra: existingKmFim !== null ? existingKmFim.toFixed(3) : '',
      kmOffsetAjuste:
        existingOffset !== 0
          ? `${existingOffset > 0 ? '+' : ''}${existingOffset.toFixed(3)}`
          : '',
      inverterEstaqueamento: Boolean(obra.inverterEstaqueamento),
      numeroContrato: obra.numeroContrato,
      empresaExecutora: obra.empresaExecutora,
      fiscalResponsavel: obra.fiscalResponsavel,
      dataInicio: obra.dataInicio,
      dataTerminoPrevisto: obra.dataTerminoPrevisto,
      situacao: obra.situacao,
      geometriaSegments: obra.geometriaSegments || [],
      geometriaArquivoNome: obra.geometriaArquivoNome || '',
    });
    setShowMapLinkPicker(false);
    setFocusSegmentId(null);
    setPhotoDetectLatLng(null);
    setPhotoDetectHint(null);
    setCalibrationSession(null);
    setCalibrationNotice(null);
    setKmAutoNotice(null);
    clearUploadedFilePickerState();
    resetTrimState();
    resetRouteState();
    setFeedback(null);
    setIsEditing(true);
  };

  const formatKmAutoNotice = (
    formattedKmIni: string,
    formattedKmFim: string,
    kmRange: ReturnType<typeof extractSegmentsKmRange>,
    contextLabel: string
  ): string => {
    if (kmRange.source === 'milestones') {
      return `Km Início (${formattedKmIni}) e Km Fim (${formattedKmFim}) preenchidos automaticamente pelos marcos quilométricos (${
        kmRange.milestonesRef || 'S_KmPRE'
      }).`;
    }
    if (kmRange.source === 'attributes') {
      const refSuffix = kmRange.milestonesRef
        ? ` · Marcos de referência: ${kmRange.milestonesRef}`
        : '';
      return `Km Início (${formattedKmIni}) e Km Fim (${formattedKmFim}) preenchidos automaticamente pelos atributos ${contextLabel}${refSuffix}.`;
    }
    return `Km Início (${formattedKmIni}) e Km Fim (${formattedKmFim}) preenchidos automaticamente pelo comprimento do traçado (turf.length).`;
  };

  const applySegmentsSelection = (
    nextSegs: RoadSegment[],
    fileNameLabel: string,
    noticeContext: string,
    options?: { preserveUserFields?: boolean }
  ) => {
    const kmRange = nextSegs.length > 0 ? extractSegmentsKmRange(nextSegs) : null;
    const formattedKmIni = kmRange ? kmRange.kmInicio.toFixed(3) : null;
    const formattedKmFim = kmRange ? kmRange.kmFim.toFixed(3) : null;
    const nextAutoMeta = buildSegmentAutoFillMeta(nextSegs);
    const nextExtStr = kmRange ? `${kmRange.lengthKm.toFixed(3).replace('.', ',')} km` : '';
    const isProjectNoSreKm =
      Boolean(options?.preserveUserFields) ||
      (nextSegs.length > 0 && nextSegs.every(isProjectGeometrySegment)) ||
      kmRange?.source === 'length';

    const curHasManualKmIni = form.kmInicialReferencia.trim().length > 0;
    const curHasManualKmFim = form.kmFimObra.trim().length > 0;
    const curParsedIni = Number(form.kmInicialReferencia.trim().replace(',', '.'));
    const computedFimFromManualIni =
      isProjectNoSreKm &&
      curHasManualKmIni &&
      !curHasManualKmFim &&
      kmRange &&
      Number.isFinite(curParsedIni)
        ? (curParsedIni + kmRange.lengthKm).toFixed(3)
        : null;

    setForm((prev) => {
      const prevAutoMeta = buildSegmentAutoFillMeta(prev.geometriaSegments);
      const prevRange =
        prev.geometriaSegments.length > 0 ? extractSegmentsKmRange(prev.geometriaSegments) : null;
      const prevAutoExt = prevRange ? `${prevRange.lengthKm.toFixed(3).replace('.', ',')} km` : '';
      const prevAutoSres = Array.from(
        new Set(prev.geometriaSegments.map((s) => s.sreCode))
      ).join(', ');

      const shouldSyncSre =
        !prev.sreReferencias.trim() ||
        prev.sreReferencias === prevAutoSres ||
        prev.sreReferencias === prevAutoMeta.sreReferencias ||
        prev.geometriaArquivoNome.startsWith('Vinculado do mapa');

      const shouldSyncRodovia =
        Boolean(nextAutoMeta.rodovia) &&
        (!prev.rodovia.trim() ||
          (!isProjectNoSreKm &&
            Boolean(prevAutoMeta.rodovia) &&
            prev.rodovia === prevAutoMeta.rodovia));

      const shouldSyncTrecho =
        Boolean(nextAutoMeta.trecho) &&
        (!prev.trecho.trim() ||
          (!isProjectNoSreKm &&
            Boolean(prevAutoMeta.trecho) &&
            prev.trecho === prevAutoMeta.trecho));

      const shouldSyncExtensao =
        !prev.extensaoKm.trim() ||
        (Boolean(prevAutoExt) && prev.extensaoKm === prevAutoExt);

      const hasManualKmIni = prev.kmInicialReferencia.trim().length > 0;
      const hasManualKmFim = prev.kmFimObra.trim().length > 0;
      const parsedPrevIni = Number(prev.kmInicialReferencia.trim().replace(',', '.'));

      const nextKmIni =
        isProjectNoSreKm && hasManualKmIni
          ? prev.kmInicialReferencia
          : formattedKmIni !== null
          ? formattedKmIni
          : prev.kmInicialReferencia;

      const nextKmFim =
        isProjectNoSreKm && hasManualKmFim
          ? prev.kmFimObra
          : isProjectNoSreKm && hasManualKmIni && kmRange && Number.isFinite(parsedPrevIni)
          ? (parsedPrevIni + kmRange.lengthKm).toFixed(3)
          : formattedKmFim !== null
          ? formattedKmFim
          : prev.kmFimObra;

      return {
        ...prev,
        geometriaSegments: nextSegs,
        geometriaArquivoNome: nextSegs.length > 0 ? fileNameLabel : '',
        sreReferencias: shouldSyncSre ? nextAutoMeta.sreReferencias : prev.sreReferencias,
        rodovia: shouldSyncRodovia ? nextAutoMeta.rodovia : prev.rodovia,
        trecho: shouldSyncTrecho ? nextAutoMeta.trecho : prev.trecho,
        extensaoKm: shouldSyncExtensao && nextExtStr ? nextExtStr : prev.extensaoKm,
        kmInicialReferencia: nextKmIni,
        kmFimObra: nextKmFim,
      };
    });

    if (kmRange && formattedKmIni && formattedKmFim) {
      if (isProjectNoSreKm && curHasManualKmIni && curHasManualKmFim) {
        setKmAutoNotice(
          `Traçado desenhado no mapa (${nextExtStr}). Os valores já digitados de Rodovia, Trecho, Km Início e Km Fim foram preservados.`
        );
      } else if (computedFimFromManualIni) {
        setKmAutoNotice(
          `Traçado desenhado no mapa (${nextExtStr}). Km Início (${form.kmInicialReferencia.trim()}) preservado e Km Fim (${computedFimFromManualIni}) calculado pela extensão real — editável manualmente.`
        );
      } else if (isProjectNoSreKm && curHasManualKmFim) {
        setKmAutoNotice(
          `Traçado desenhado no mapa (${nextExtStr}). Km Início definido como ${formattedKmIni} e Km Fim (${form.kmFimObra.trim()}) preservado.`
        );
      } else {
        setKmAutoNotice(
          formatKmAutoNotice(formattedKmIni, formattedKmFim, kmRange, noticeContext)
        );
      }
    } else {
      setKmAutoNotice(null);
    }
  };

  const processUploadedGeometryFile = async (
    file: File,
    rodoviaFilterOverride?: string | null,
    trechoFilterOverride?: string | null
  ) => {
    const effectiveRodovia =
      rodoviaFilterOverride !== undefined
        ? (rodoviaFilterOverride || '').trim()
        : form.rodovia.trim();
    const effectiveTrecho =
      trechoFilterOverride !== undefined
        ? (trechoFilterOverride || '').trim()
        : form.trecho.trim();
    const activeFilterSummary = [effectiveRodovia, effectiveTrecho].filter(Boolean).join(' · ');

    lastUploadedFileRef.current = file;
    setIsLoadingGeom(true);
    setGeomLoadingProgress({
      stage: activeFilterSummary
        ? `Processando malha KML (filtrando ${activeFilterSummary})...`
        : 'Processando malha KML...',
      percent: 0,
      matchedCount: 0,
    });
    setFeedback(null);
    setPhotoDetectHint(null);
    setPhotoDetectLatLng(null);
    setUploadedFilterEmptyNotice(null);
    setUploadedProjectFallbackNotice(null);
    setCheckedUploadedIds([]);
    resetTrimState();
    resetRouteState();

    // Yield once so React paints the "Processando malha KML..." spinner before file I/O starts
    await new Promise((resolve) => setTimeout(resolve, 20));

    try {
      const result = await parseNetworkUploadedFileDetailed(file, {
        rodoviaFilter: effectiveRodovia || undefined,
        trechoFilter: effectiveTrecho || undefined,
        onProgress: (prog) => setGeomLoadingProgress(prog),
      });

      const parsed = result.segments;
      setUploadedFileName(file.name);
      setUploadedSegmentSearch('');
      setUploadedRodoviaDropdown('');
      setUploadedVisibleLimit(100);
      setUploadedRodoviaFilterApplied(result.appliedRodoviaFilter);
      setUploadedTrechoFilterApplied(result.appliedTrechoFilter);
      setUploadedTotalInFile(result.totalLinePlacemarks);

      if (result.usedProjectFallback) {
        setUploadedProjectFallbackNotice(
          `Arquivo sem metadados SRE-SC (${parsed.length} ${
            parsed.length === 1 ? 'polilinha carregada' : 'polilinhas carregadas'
          }${
            result.fallbackSkippedFilter
              ? `; filtro "${result.fallbackSkippedFilter}" ignorado automaticamente`
              : ''
          }). Seus campos preenchidos de Rodovia, Trecho, Km Início e Km Fim serão preservados.`
        );
      }

      if (parsed.length === 0) {
        setUploadedFileSegments([]);
        setUseUploadedFileOnMap(false);
        setShowMapLinkPicker(false);
        if (
          (result.appliedRodoviaFilter || result.appliedTrechoFilter) &&
          result.totalLinePlacemarks > 0
        ) {
          setUploadedFilterEmptyNotice({
            rodovia: result.appliedRodoviaFilter,
            trecho: result.appliedTrechoFilter,
            totalInFile: result.totalLinePlacemarks,
          });
        } else {
          setFeedback({
            type: 'error',
            text: 'O arquivo foi lido, mas não possui linhas de rodovia válidas (<LineString>, <MultiGeometry> ou <gx:Track>).',
          });
        }
        return;
      }

      setUploadedFileSegments(parsed);
      const appliedLabel = [result.appliedRodoviaFilter, result.appliedTrechoFilter]
        .filter(Boolean)
        .join(' · ');

      if (parsed.length === 1) {
        setCheckedUploadedIds([parsed[0].id]);
        setUseUploadedFileOnMap(true);
        applySegmentsSelection(parsed, file.name, 'do arquivo', {
          preserveUserFields: Boolean(result.usedProjectFallback),
        });
        setFocusSegmentId(parsed[0].id);
        setShowMapLinkPicker(true);
      } else if (parsed.length > 50) {
        // Lightweight mode: keep map hidden until user picks a segment or narrows down to <= 50 lines
        setUseUploadedFileOnMap(false);
        setShowMapLinkPicker(false);
        setKmAutoNotice(
          `Malha "${file.name}" lida em modo leve (${parsed.length} segmentos${
            result.skippedNonLinePlacemarks > 0
              ? `, ${result.skippedNonLinePlacemarks} pontos/marcos ignorados`
              : ''
          }). Marque um ou mais segmentos abaixo e clique em "Carregar Segmentos Selecionados".`
        );
      } else {
        setUseUploadedFileOnMap(true);
        setShowMapLinkPicker(true);
        setKmAutoNotice(
          result.usedProjectFallback
            ? `Arquivo "${file.name}" carregado com ${parsed.length} polilinhas. Marque a(s) linha(s) desejada(s) nos checkboxes abaixo para carregar individualmente ou unir em ordem.`
            : appliedLabel
            ? `Filtro automático "${appliedLabel}": ${parsed.length} de ${result.totalLinePlacemarks} segmentos encontrados em "${file.name}". Marque um ou mais segmentos na lista abaixo ou clique no mapa.`
            : `Arquivo "${file.name}" carregado com ${parsed.length} segmentos. Marque um ou mais segmentos na lista abaixo ou clique diretamente na linha desejada no mapa.`
        );
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Não foi possível ler a geometria do arquivo selecionado.',
      });
    } finally {
      setIsLoadingGeom(false);
      setGeomLoadingProgress(null);
    }
  };

  const handleUploadGeometry = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processUploadedGeometryFile(file);
  };

  const toggleCheckedUploadedSegment = (segId: string) => {
    setCheckedUploadedIds((prev) =>
      prev.includes(segId) ? prev.filter((id) => id !== segId) : [...prev, segId]
    );
  };

  const handleLoadCheckedUploadedSegments = () => {
    const chosen = uploadedFileSegments.filter((s) => checkedUploadedIdSet.has(s.id));
    if (chosen.length === 0) return;

    if (trimMode) {
      resetTrimState();
    }
    if (routeMode) {
      resetRouteState();
    }

    const merged = mergeRoadSegmentsInOrder(chosen);
    if (!merged) return;

    const label = uploadedFileName
      ? chosen.length === 1
        ? `${uploadedFileName} (${merged.sreCode})`
        : `${uploadedFileName} (${chosen.length} segmentos unidos)`
      : chosen.length === 1
      ? 'Vinculado do mapa'
      : `${chosen.length} segmentos unidos`;

    applySegmentsSelection(
      [merged],
      label,
      chosen.length > 1
        ? `dos ${chosen.length} segmentos unidos (menor Km Início e maior Km Fim)`
        : 'do segmento selecionado'
    );
    setFocusSegmentId(merged.id);
    setUseUploadedFileOnMap(true);
    setShowMapLinkPicker(true);
  };

  const selectSingleUploadedSegment = (seg: RoadSegment) => {
    if (trimMode) {
      resetTrimState();
    }
    if (routeMode) {
      resetRouteState();
    }
    setCheckedUploadedIds([seg.id]);
    const label = uploadedFileName ? `${uploadedFileName} (${seg.sreCode})` : 'Vinculado do mapa';
    applySegmentsSelection([seg], label, 'do segmento selecionado');
    setFocusSegmentId(seg.id);
    setUseUploadedFileOnMap(true);
    setShowMapLinkPicker(true);
  };

  const selectAllUploadedSegments = () => {
    if (uploadedFileSegments.length === 0) return;
    if (trimMode) {
      resetTrimState();
    }
    if (routeMode) {
      resetRouteState();
    }
    const merged = mergeRoadSegmentsInOrder(uploadedFileSegments);
    if (!merged) return;
    setCheckedUploadedIds(uploadedFileSegments.map((s) => s.id));
    applySegmentsSelection(
      [merged],
      uploadedFileName
        ? `${uploadedFileName} (${uploadedFileSegments.length} segmentos unidos)`
        : 'Arquivo importado',
      'dos segmentos unidos'
    );
    setFocusSegmentId(merged.id);
  };

  const toggleLinkedSegment = (seg: RoadSegment) => {
    if (trimMode) {
      resetTrimState();
    }
    if (routeMode) {
      resetRouteState();
    }

    const exists = form.geometriaSegments.some((s) => s.id === seg.id);
    const nextSegs = exists
      ? form.geometriaSegments.filter((s) => s.id !== seg.id)
      : [...form.geometriaSegments, seg];

    const label =
      useUploadedFileOnMap && uploadedFileName
        ? `${uploadedFileName} (${nextSegs.length} ${nextSegs.length === 1 ? 'segmento' : 'segmentos'})`
        : 'Vinculado do mapa';

    applySegmentsSelection(nextSegs, label, 'do trecho vinculado');
  };

  const applyDrawnRouteSegment = (
    geometry: GeoJSON.LineString,
    distanceKm: number,
    followRoads: boolean,
    pointCount: number
  ) => {
    const extLabel = `${distanceKm.toFixed(3).replace('.', ',')} km`;
    const modeLabel = followRoads ? 'Rota Viária OSRM' : 'Traçado Livre no Mapa';
    const idPrefix = followRoads ? 'osrm-' : 'livre-';
    const rodoviaLabel = form.rodovia.trim() || `Rodovia (${modeLabel})`;
    const trechoParts = form.trecho
      .split(/[\/;|,\u2013\u2014]|\s+-\s+/)
      .map((p) => p.trim())
      .filter(Boolean);
    const localInicioLabel = trechoParts[0] || `Início (${modeLabel})`;
    const localFimLabel =
      trechoParts.length > 1 ? trechoParts[trechoParts.length - 1] : `Fim (${modeLabel})`;

    const existingKmIni = toKmDecimal(form.kmInicialReferencia);
    const existingKmFim = toKmDecimal(form.kmFimObra);
    const kmIni = existingKmIni !== null ? existingKmIni : 0;
    const kmFim =
      routeKeepCustomKmRef.current && existingKmFim !== null
        ? existingKmFim
        : kmIni + distanceKm;

    const drawnSegment: RoadSegment = {
      id: `${idPrefix}${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sreCode: form.sreReferencias.trim() || rodoviaLabel,
      rodovia: rodoviaLabel,
      localInicio: localInicioLabel,
      localFim: localFimLabel,
      extensao: extLabel,
      kmInicio: kmIni,
      kmFim,
      rawAttributes: {
        origem_geometria: modeLabel,
        pontos_marcados: String(pointCount),
        SGRODOVIA: rodoviaLabel,
        NMTRECHOIN: localInicioLabel,
        NMTRECHOFI: localFimLabel,
        NUKMTRECHO: kmIni.toFixed(3),
        NUKMTREC_1: kmFim.toFixed(3),
        _nukmtrecho_base: kmIni.toFixed(3),
        _nukmtrec_1_base: kmFim.toFixed(3),
        extensao_tracada_km: distanceKm.toFixed(3),
      },
      geometry,
    };

    setRouteDistanceKm(distanceKm);
    setFocusSegmentId(drawnSegment.id);

    setForm((prev) => ({
      ...prev,
      geometriaSegments: [drawnSegment],
      geometriaArquivoNome: `${followRoads ? 'Rota OSRM' : 'Traçado Livre'} (${extLabel} · ${pointCount} pts)`,
      extensaoKm: extLabel,
      kmInicialReferencia:
        routeKeepCustomKmRef.current && prev.kmInicialReferencia.trim()
          ? prev.kmInicialReferencia
          : kmIni.toFixed(3),
      kmFimObra:
        routeKeepCustomKmRef.current && prev.kmFimObra.trim()
          ? prev.kmFimObra
          : kmFim.toFixed(3),
    }));

    setKmAutoNotice(
      `${modeLabel} traçado (${extLabel} · ${pointCount} pontos): Km Início (${kmIni.toFixed(
        3
      )}) e Km Fim (${kmFim.toFixed(3)}) prontos — ajuste abaixo se possuir os marcos oficiais.`
    );
  };

  const computeAndApplyRouteWaypoints = async (
    waypoints: Array<[number, number]>,
    followRoads: boolean
  ) => {
    const reqId = ++routeRequestSeqRef.current;

    if (waypoints.length < 2) {
      setIsFetchingRoute(false);
      setRouteError(null);
      setRouteDistanceKm(null);
      setForm((prev) => {
        const hadDrawnOnly =
          prev.geometriaSegments.length > 0 &&
          prev.geometriaSegments.every(
            (s) => s.id.startsWith('osrm-') || s.id.startsWith('livre-')
          );
        if (!hadDrawnOnly) return prev;
        return {
          ...prev,
          geometriaSegments: [],
          geometriaArquivoNome: '',
        };
      });
      return;
    }

    if (!followRoads) {
      setIsFetchingRoute(false);
      setRouteError(null);
      const freehand = buildFreehandPolylineFromWaypoints(waypoints);
      if (!freehand) {
        setRouteError('Adicione pelo menos 2 pontos distintos no mapa para traçar a linha livre.');
        return;
      }
      applyDrawnRouteSegment(freehand.geometry, freehand.distanceKm, false, waypoints.length);
      return;
    }

    setIsFetchingRoute(true);
    setRouteError(null);

    try {
      const result = await fetchOsrmRoadRouteWaypoints(waypoints);
      if (reqId !== routeRequestSeqRef.current) return;
      applyDrawnRouteSegment(result.geometry, result.distanceKm, true, waypoints.length);
    } catch (err) {
      if (reqId !== routeRequestSeqRef.current) return;
      setRouteError(
        err instanceof Error
          ? err.message
          : 'Não foi possível obter a rota viária pelo OSRM.'
      );
    } finally {
      if (reqId === routeRequestSeqRef.current) {
        setIsFetchingRoute(false);
      }
    }
  };

  const handleToggleRouteMode = () => {
    if (routeMode) {
      setRouteMode(false);
      setRouteError(null);
      return;
    }
    if (trimMode) {
      resetTrimState();
    }
    // Preserve custom Km bounds if the user already filled Km Início & Km Fim before tracing
    routeKeepCustomKmRef.current = Boolean(
      form.kmInicialReferencia.trim() && form.kmFimObra.trim()
    );
    setRouteMode(true);
    setRouteError(null);
    setShowMapLinkPicker(true);
  };

  const handleAddRouteWaypoint = (latLng: [number, number]) => {
    setRouteError(null);
    const nextWaypoints = [...routeWaypoints, latLng];
    setRouteWaypoints(nextWaypoints);
    void computeAndApplyRouteWaypoints(nextWaypoints, routeFollowRoads);
  };

  const handleMoveRouteWaypoint = (index: number, latLng: [number, number]) => {
    setRouteError(null);
    const nextWaypoints = routeWaypoints.map((pt, i) => (i === index ? latLng : pt));
    setRouteWaypoints(nextWaypoints);
    void computeAndApplyRouteWaypoints(nextWaypoints, routeFollowRoads);
  };

  const handleUndoRouteWaypoint = () => {
    if (routeWaypoints.length === 0) return;
    setRouteError(null);
    const nextWaypoints = routeWaypoints.slice(0, -1);
    setRouteWaypoints(nextWaypoints);
    void computeAndApplyRouteWaypoints(nextWaypoints, routeFollowRoads);
  };

  const handleToggleRouteFollowRoads = (nextFollow: boolean) => {
    setRouteFollowRoads(nextFollow);
    setRouteError(null);
    if (routeWaypoints.length >= 2) {
      void computeAndApplyRouteWaypoints(routeWaypoints, nextFollow);
    }
  };

  const handleReverseRouteWaypoints = () => {
    if (routeWaypoints.length < 2) return;
    const reversed = [...routeWaypoints].reverse();
    setRouteWaypoints(reversed);
    void computeAndApplyRouteWaypoints(reversed, routeFollowRoads);
  };

  const handleClearRoutePoints = () => {
    routeRequestSeqRef.current += 1;
    setRouteWaypoints([]);
    setIsFetchingRoute(false);
    setRouteError(null);
    setRouteDistanceKm(null);
    setForm((prev) => {
      const hadDrawnOnly =
        prev.geometriaSegments.length > 0 &&
        prev.geometriaSegments.every(
          (s) => s.id.startsWith('osrm-') || s.id.startsWith('livre-')
        );
      if (!hadDrawnOnly) return prev;
      return {
        ...prev,
        geometriaSegments: [],
        geometriaArquivoNome: '',
      };
    });
  };

  const handleUpdateOfficialRouteKm = (field: 'inicio' | 'fim', value: string) => {
    routeKeepCustomKmRef.current = true;
    setForm((prev) => {
      const nextKmIniStr = field === 'inicio' ? value : prev.kmInicialReferencia;
      const nextKmFimStr = field === 'fim' ? value : prev.kmFimObra;
      const parsedIni = toKmDecimal(nextKmIniStr);
      const parsedFim = toKmDecimal(nextKmFimStr);

      const updatedSegs = prev.geometriaSegments.map((seg) => {
        if (!seg.id.startsWith('osrm-') && !seg.id.startsWith('livre-')) return seg;
        return {
          ...seg,
          kmInicio: parsedIni !== null ? parsedIni : seg.kmInicio,
          kmFim: parsedFim !== null ? parsedFim : seg.kmFim,
          rawAttributes: {
            ...seg.rawAttributes,
            ...(parsedIni !== null
              ? {
                  NUKMTRECHO: parsedIni.toFixed(3),
                  _nukmtrecho_base: parsedIni.toFixed(3),
                }
              : {}),
            ...(parsedFim !== null
              ? {
                  NUKMTREC_1: parsedFim.toFixed(3),
                  _nukmtrec_1_base: parsedFim.toFixed(3),
                }
              : {}),
          },
        };
      });

      return {
        ...prev,
        kmInicialReferencia: nextKmIniStr,
        kmFimObra: nextKmFimStr,
        geometriaSegments: updatedSegs,
      };
    });
  };

  const handleToggleTrimMode = () => {
    if (trimMode) {
      setTrimMode(false);
      setTrimError(null);
      return;
    }
    if (routeMode) {
      setRouteMode(false);
      setRouteError(null);
    }
    if (form.geometriaSegments.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Vincule ao menos um trecho no mapa, trace uma rota ou envie um arquivo KMZ/GeoJSON antes de ajustar Início e Fim.',
      });
      return;
    }
    const baseRange = extractSegmentsKmRange(form.geometriaSegments);
    const snapKmIni =
      toKmDecimal(form.kmInicialReferencia) !== null
        ? form.kmInicialReferencia
        : baseRange.kmInicio.toFixed(3);
    const snapKmFim =
      toKmDecimal(form.kmFimObra) !== null
        ? form.kmFimObra
        : baseRange.kmFim.toFixed(3);

    setTrimSourceSegments(form.geometriaSegments);
    setTrimSourceFileName(form.geometriaArquivoNome);
    setTrimSourceExtensao(form.extensaoKm);
    setTrimSourceKmInicio(snapKmIni);
    setTrimSourceKmFim(snapKmFim);
    setTrimPointA(null);
    setTrimPointB(null);
    setActiveTrimPin('A');
    setTrimError(null);
    setShowMapLinkPicker(true);
    setTrimMode(true);
  };

  const applySliceWithPoints = (
    source: RoadSegment[],
    ptA: [number, number],
    ptB: [number, number],
    inverted: boolean
  ) => {
    const extractedBase = extractSegmentsKmRange(source);
    const parsedBaseIni = toKmDecimal(trimSourceKmInicio);
    const parsedBaseFim = toKmDecimal(trimSourceKmFim);
    const kmBaseInicio = parsedBaseIni !== null ? parsedBaseIni : extractedBase.kmInicio;
    const kmBaseFim =
      parsedBaseFim !== null
        ? parsedBaseFim
        : parsedBaseIni !== null
        ? parsedBaseIni + extractedBase.lengthKm
        : extractedBase.kmFim;

    const res = sliceObraTraceByPoints(source, ptA, ptB, inverted, {
      kmInicio: kmBaseInicio,
      kmFim: kmBaseFim,
    });
    if (!res || res.lengthKm < 0.01) {
      setTrimError(
        'Escolha Pontos A e B distintos sobre o traçado (distância mínima de 10 metros).'
      );
      return;
    }

    const newKmInicio =
      res.slicedSegment.kmInicio ??
      (inverted
        ? kmBaseFim - (kmBaseFim - kmBaseInicio) * res.rawPropA
        : kmBaseInicio + (kmBaseFim - kmBaseInicio) * res.rawPropA);
    const newKmFim =
      res.slicedSegment.kmFim ??
      (inverted
        ? kmBaseFim - (kmBaseFim - kmBaseInicio) * res.rawPropB
        : kmBaseInicio + (kmBaseFim - kmBaseInicio) * res.rawPropB);
    const formattedIni = newKmInicio.toFixed(3);
    const formattedFim = newKmFim.toFixed(3);

    setTrimError(null);
    setTrimPointA(res.snappedALatLng);
    setTrimPointB(res.snappedBLatLng);
    setForm((prev) => ({
      ...prev,
      geometriaSegments: [res.slicedSegment],
      geometriaArquivoNome: 'Trecho recortado no mapa',
      extensaoKm: `${res.lengthKm.toFixed(3).replace('.', ',')} km`,
      kmInicialReferencia: formattedIni,
      kmFimObra: formattedFim,
    }));
    setKmAutoNotice(
      `Recorte A → B recalculado proporcionalmente: Km Início ${formattedIni} (${(
        res.rawPropA * 100
      ).toFixed(1)}%) → Km Fim ${formattedFim} (${(res.rawPropB * 100).toFixed(
        1
      )}%) sobre a linha base (${kmBaseInicio.toFixed(3)}–${kmBaseFim.toFixed(3)})${
        inverted ? ' · Km decrescente' : ''
      }.`
    );
  };

  const handleSetTrimPoint = (pin: 'A' | 'B', rawLatLng: [number, number]) => {
    const source =
      trimSourceSegments.length > 0 ? trimSourceSegments : form.geometriaSegments;
    const eixo = buildObraConcatenatedLine(source, form.inverterEstaqueamento);
    if (!eixo) return;

    const snapped = snapPointToTrace(eixo, rawLatLng[0], rawLatLng[1]);
    if (!snapped) return;

    const nextA = pin === 'A' ? snapped.latLng : trimPointA;
    const nextB = pin === 'B' ? snapped.latLng : trimPointB;

    if (pin === 'A') {
      setTrimPointA(snapped.latLng);
      if (!trimPointB) {
        setActiveTrimPin('B');
      }
    } else {
      setTrimPointB(snapped.latLng);
    }

    if (nextA && nextB) {
      applySliceWithPoints(source, nextA, nextB, form.inverterEstaqueamento);
    } else {
      setTrimError(null);
    }
  };

  const handlePlaceTrimAtCurrentEndpoints = () => {
    const source =
      trimSourceSegments.length > 0 ? trimSourceSegments : form.geometriaSegments;
    const eixo = buildObraConcatenatedLine(source, form.inverterEstaqueamento);
    if (!eixo || eixo.geometry.coordinates.length < 2) return;

    const coords = eixo.geometry.coordinates;
    const startCoord = coords[0];
    const endCoord = coords[coords.length - 1];
    const ptA: [number, number] = [startCoord[1], startCoord[0]];
    const ptB: [number, number] = [endCoord[1], endCoord[0]];
    applySliceWithPoints(source, ptA, ptB, form.inverterEstaqueamento);
  };

  const handleUndoTrim = () => {
    if (trimSourceSegments.length === 0) return;
    setForm((prev) => ({
      ...prev,
      geometriaSegments: trimSourceSegments,
      geometriaArquivoNome: trimSourceFileName,
      extensaoKm: trimSourceExtensao,
      kmInicialReferencia: trimSourceKmInicio,
      kmFimObra: trimSourceKmFim,
    }));
    setTrimPointA(null);
    setTrimPointB(null);
    setActiveTrimPin('A');
    setTrimError(null);
    setKmAutoNotice(null);
  };

  const handleDetectSegmentFromPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (networkSegments.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Nenhuma malha carregada no Mapa ainda. Carregue o arquivo (.geojson, .kml ou .kmz) na aba Mapa antes de detectar por foto.',
      });
      e.target.value = '';
      return;
    }

    setIsDetectingPhoto(true);
    setFeedback(null);
    setPhotoDetectHint(null);

    try {
      const exif = await readPhotoExif(file);
      if (!exif.hasGps || exif.latitude === null || exif.longitude === null) {
        setFeedback({
          type: 'error',
          text: 'A foto selecionada não possui coordenadas GPS (EXIF). Use "Vincular Trechos no Mapa" ou escolha outra foto com localização gravada.',
        });
        return;
      }

      const nearest = findNearestSegment(networkSegments, exif.latitude, exif.longitude);
      if (!nearest) {
        setFeedback({
          type: 'error',
          text: 'Não foi possível localizar um trecho próximo às coordenadas da foto na malha carregada.',
        });
        return;
      }

      const detectedSeg = nearest.segment;
      const already = form.geometriaSegments.some((s) => s.id === detectedSeg.id);
      const nextSegs = already
        ? form.geometriaSegments
        : [...form.geometriaSegments, detectedSeg];
      const kmRange = extractSegmentsKmRange(nextSegs);
      const formattedKmIni = kmRange.kmInicio.toFixed(3);
      const formattedKmFim = kmRange.kmFim.toFixed(3);
      const nextAutoMeta = buildSegmentAutoFillMeta(nextSegs);

      setForm((prev) => {
        const prevAutoMeta = buildSegmentAutoFillMeta(prev.geometriaSegments);
        const prevAutoSres = Array.from(
          new Set(prev.geometriaSegments.map((s) => s.sreCode))
        ).join(', ');
        const shouldSyncSre =
          !prev.sreReferencias.trim() ||
          prev.sreReferencias === prevAutoSres ||
          prev.sreReferencias === prevAutoMeta.sreReferencias ||
          prev.geometriaArquivoNome.startsWith('Vinculado do mapa');

        const shouldSyncTrecho =
          !prev.trecho.trim() ||
          (Boolean(prevAutoMeta.trecho) && prev.trecho === prevAutoMeta.trecho);

        return {
          ...prev,
          geometriaSegments: nextSegs,
          geometriaArquivoNome: 'Vinculado do mapa (foto EXIF)',
          sreReferencias: shouldSyncSre ? nextAutoMeta.sreReferencias : prev.sreReferencias,
          rodovia: prev.rodovia.trim() ? prev.rodovia : nextAutoMeta.rodovia,
          trecho: shouldSyncTrecho ? nextAutoMeta.trecho : prev.trecho,
          extensaoKm: prev.extensaoKm.trim()
            ? prev.extensaoKm
            : `${kmRange.lengthKm.toFixed(3).replace('.', ',')} km`,
          kmInicialReferencia: formattedKmIni,
          kmFimObra: formattedKmFim,
        };
      });
      setKmAutoNotice(
        formatKmAutoNotice(formattedKmIni, formattedKmFim, kmRange, 'do trecho detectado')
      );

      setPhotoDetectLatLng([exif.latitude, exif.longitude]);
      setFocusSegmentId(detectedSeg.id);
      setShowMapLinkPicker(true);
      setPhotoDetectHint(
        `Trecho detectado pela foto: SRE ${detectedSeg.sreCode} (${detectedSeg.rodovia}) · ${detectedSeg.localInicio} → ${detectedSeg.localFim} · Afastamento ${Math.round(
          nearest.distanceToLineMeters
        )} m`
      );
    } catch {
      setFeedback({
        type: 'error',
        text: 'Erro ao ler os metadados GPS da foto selecionada.',
      });
    } finally {
      setIsDetectingPhoto(false);
      e.target.value = '';
    }
  };

  const handleCalibrateFromPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsCalibratingPhoto(true);
    setCalibrationNotice(null);

    try {
      const exif = await readPhotoExif(file);
      if (!exif.hasGps || exif.latitude === null || exif.longitude === null) {
        setCalibrationSession(null);
        setCalibrationNotice({
          type: 'error',
          text: 'A foto escolhida não possui coordenadas GPS (EXIF). Selecione uma foto com localização gravada.',
        });
        return;
      }

      let targetSegs: RoadSegment[] = [];
      let useConcat = true;

      if (form.geometriaSegments.length > 0) {
        targetSegs = form.geometriaSegments;
        useConcat = true;
      } else if (form.sreReferencias.trim() && networkSegments.length > 0) {
        const refTokens = form.sreReferencias
          .split(/[,;\n\s]+/)
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean);
        targetSegs = networkSegments.filter((netSeg) => {
          const code = netSeg.sreCode.toLowerCase();
          return refTokens.some((tok) => code === tok || code.includes(tok));
        });
        useConcat = true;
      }

      if (targetSegs.length === 0 && networkSegments.length > 0) {
        targetSegs = networkSegments;
        useConcat = false;
      }

      if (targetSegs.length === 0) {
        setCalibrationSession(null);
        setCalibrationNotice({
          type: 'error',
          text: 'Vincule um trecho na Seção 3 (ou carregue a malha na aba Mapa) antes de calibrar pela foto.',
        });
        return;
      }

      // Measure raw position along the current trace WITHOUT existing kmOffsetAjuste (0)
      const kmRes = calculateKmAlongTrace(
        exif.latitude,
        exif.longitude,
        targetSegs,
        form.kmInicialReferencia,
        form.inverterEstaqueamento,
        useConcat,
        0,
        form.kmFimObra
      );

      if (!kmRes) {
        setCalibrationSession(null);
        setCalibrationNotice({
          type: 'error',
          text: 'Não foi possível projetar as coordenadas desta foto sobre o traçado da obra.',
        });
        return;
      }

      setCalibrationSession({
        traceKm: kmRes.totalKm,
        formattedTraceKm: kmRes.formattedKm,
        sreUsed: kmRes.trechoName,
        realKmInput: '',
      });
    } catch {
      setCalibrationSession(null);
      setCalibrationNotice({
        type: 'error',
        text: 'Erro ao ler os metadados GPS da foto selecionada.',
      });
    } finally {
      setIsCalibratingPhoto(false);
      e.target.value = '';
    }
  };

  const handleApplyCalibration = () => {
    if (!calibrationSession) return;
    const realKm = toKmDecimal(calibrationSession.realKmInput);
    if (realKm === null) {
      setCalibrationNotice({
        type: 'error',
        text: 'Digite o Km real da foto em formato válido (ex: Km 15+200 ou 15.200).',
      });
      return;
    }

    const diffKm = realKm - calibrationSession.traceKm;
    const formattedOffset = `${diffKm >= 0 ? '+' : ''}${diffKm.toFixed(3)}`;

    setForm((prev) => ({
      ...prev,
      kmOffsetAjuste: formattedOffset,
    }));
    setCalibrationNotice({
      type: 'success',
      text: `Calibração aplicada! Foto estava em ${calibrationSession.formattedTraceKm} no traçado e foi ajustada para ${realKm.toFixed(3).replace('.', ',')} km (Deslocamento: ${formattedOffset} km).`,
    });
    setCalibrationSession(null);
  };

  const handleAddLoteFaixa = () => {
    setForm((prev) => {
      const idx = prev.lotesFaixas.length + 1;
      const lastRow = prev.lotesFaixas[prev.lotesFaixas.length - 1];
      const defaultInicio = lastRow?.kmFim?.trim()
        ? lastRow.kmFim.trim()
        : prev.kmInicialReferencia.trim() || '0.000';
      return {
        ...prev,
        lotesFaixas: [
          ...prev.lotesFaixas,
          {
            id: `lote-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            nome: `Lote ${idx}`,
            kmInicio: defaultInicio,
            kmFim: '',
          },
        ],
      };
    });
  };

  const handleUpdateLoteFaixa = (
    rowId: string,
    field: 'nome' | 'kmInicio' | 'kmFim',
    value: string
  ) => {
    setForm((prev) => ({
      ...prev,
      lotesFaixas: prev.lotesFaixas.map((row) =>
        row.id === rowId ? { ...row, [field]: value } : row
      ),
    }));
  };

  const handleRemoveLoteFaixa = (rowId: string) => {
    setForm((prev) => ({
      ...prev,
      lotesFaixas: prev.lotesFaixas.filter((row) => row.id !== rowId),
    }));
  };

  const handleSaveForm = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.nome.trim()) {
      setFeedback({ type: 'error', text: 'Informe o Nome da Obra.' });
      return;
    }

    const parsedFaixas: ObraLoteFaixa[] = [];
    for (const row of form.lotesFaixas) {
      const hasAnyValue = row.nome.trim() || row.kmInicio.trim() || row.kmFim.trim();
      if (!hasAnyValue) continue;

      const kmIni = parseKmValueInput(row.kmInicio);
      const kmFim = parseKmValueInput(row.kmFim);
      if (!row.nome.trim() || kmIni === null || kmFim === null) {
        setFeedback({
          type: 'error',
          text: 'Preencha Nome, Km Início e Km Fim válidos em todas as faixas de Lote cadastradas.',
        });
        return;
      }
      parsedFaixas.push({
        id: row.id,
        nome: row.nome.trim(),
        kmInicio: kmIni,
        kmFim: kmFim,
      });
    }

    setIsSaving(true);
    setFeedback(null);

    try {
      const now = Date.now();
      const id =
        form.id ||
        (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `obra-${now}-${Math.random().toString(36).slice(2, 7)}`);

      const parsedOffsetAjuste = parseSignedKmOffset(form.kmOffsetAjuste);
      const parsedKmInicio = toKmDecimal(form.kmInicialReferencia);
      const parsedKmFim = toKmDecimal(form.kmFimObra);

      const record: ObraRecord = {
        id,
        nome: form.nome.trim(),
        rodovia: form.rodovia.trim(),
        trecho: form.trecho.trim() || undefined,
        lote: form.lote.trim(),
        lotesFaixas: parsedFaixas.length > 0 ? parsedFaixas : undefined,
        sreReferencias: form.sreReferencias.trim(),
        extensaoKm: form.extensaoKm.trim(),
        kmInicialReferencia: form.kmInicialReferencia.trim() || undefined,
        kmInicioObra: parsedKmInicio !== null ? parsedKmInicio : undefined,
        kmFimObra: parsedKmFim !== null ? parsedKmFim : undefined,
        kmOffsetAjuste: parsedOffsetAjuste !== 0 ? parsedOffsetAjuste : undefined,
        inverterEstaqueamento: form.inverterEstaqueamento,
        numeroContrato: form.numeroContrato.trim(),
        empresaExecutora: form.empresaExecutora.trim(),
        fiscalResponsavel: form.fiscalResponsavel.trim(),
        dataInicio: form.dataInicio,
        dataTerminoPrevisto: form.dataTerminoPrevisto,
        situacao: form.situacao,
        geometriaSegments:
          form.geometriaSegments.length > 0 ? form.geometriaSegments : undefined,
        geometriaArquivoNome: form.geometriaArquivoNome || undefined,
        createdAt: form.createdAt || now,
        updatedAt: now,
      };

      await onSaveObra(record);
      if (!activeObraId) {
        onSelectActiveObra(record.id);
      }

      setIsEditing(false);
      setFeedback({
        type: 'success',
        text: form.id
          ? 'Cadastro da obra atualizado offline.'
          : 'Nova obra cadastrada no banco local.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao salvar obra.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleExportBackup = async () => {
    setIsExportingBackup(true);
    setFeedback(null);
    try {
      const payload = await buildBackupPayload(activeObraId);
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const today = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.download = `backup-diario-obra-${today}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setFeedback({
        type: 'success',
        text: `Backup exportado: ${payload.obras.length} obras e ${payload.vistorias.length} vistorias.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao exportar backup.',
      });
    } finally {
      setIsExportingBackup(false);
    }
  };

  const handleImportBackup = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsImportingBackup(true);
    setFeedback(null);
    try {
      const text = await file.text();
      const result = await importBackupPayload(text);
      await onRefreshAfterImport(result.activeObraId);
      setFeedback({
        type: 'success',
        text: `Backup importado com sucesso: ${result.obrasCount} obras e ${result.vistoriasCount} vistorias restauradas.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Erro ao importar o arquivo de backup.',
      });
    } finally {
      setIsImportingBackup(false);
      e.target.value = '';
    }
  };

  // --- Form View ---
  if (isEditing) {
    return (
      <div className="h-full overflow-y-auto bg-slate-50 px-3 py-4 pb-24 sm:px-6 sm:py-6">
        <div className="mx-auto max-w-4xl">
          <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div>
              <h1 className="font-display text-xl font-bold text-slate-950 sm:text-2xl">
                {form.id ? 'Editar Obra' : 'Cadastrar Nova Obra'}
              </h1>
              <p className="mt-0.5 text-xs text-slate-600">
                Salvo localmente no aparelho (100% offline)
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span>Cancelar</span>
            </button>
          </div>

          {feedback && (
            <div
              role="alert"
              className={`mb-4 flex items-center gap-2 rounded-xl border p-3 text-sm font-semibold ${
                feedback.type === 'error'
                  ? 'border-red-300 bg-red-50 text-red-950'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-950'
              }`}
            >
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{feedback.text}</span>
            </div>
          )}

          <form onSubmit={handleSaveForm} className="space-y-5">
            {/* Identificação */}
            <section className="rounded-2xl border border-slate-300 bg-white p-4 shadow-sm sm:p-5">
              <h2 className="mb-3 text-sm font-bold text-slate-900">1. Identificação</h2>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-12">
                <div className="sm:col-span-12">
                  <label
                    htmlFor="obra-nome"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Nome da Obra *
                  </label>
                  <input
                    id="obra-nome"
                    type="text"
                    required
                    placeholder="Ex: Implantação e pavimentação da SC-350 trecho Abelardo Luz - Passos Maia"
                    value={form.nome}
                    onChange={(e) => setForm({ ...form, nome: e.target.value })}
                    className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label
                    htmlFor="obra-rodovia"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Rodovia
                  </label>
                  <input
                    id="obra-rodovia"
                    type="text"
                    placeholder="Ex: SC-350"
                    value={form.rodovia}
                    onChange={(e) => setForm({ ...form, rodovia: e.target.value })}
                    className="font-mono-tabular min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-bold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-8">
                  <label
                    htmlFor="obra-trecho"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Trecho
                  </label>
                  <input
                    id="obra-trecho"
                    type="text"
                    placeholder="Ex: Abelardo Luz / Passos Maia ou Entr. SC-466 - Seara"
                    value={form.trecho}
                    onChange={(e) => setForm({ ...form, trecho: e.target.value })}
                    className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-6">
                  <label
                    htmlFor="obra-lote"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Lote (padrão)
                  </label>
                  <input
                    id="obra-lote"
                    type="text"
                    list="lote-sugestoes"
                    placeholder="Ex: Lote 1, Lote 2, Único"
                    value={form.lote}
                    onChange={(e) => setForm({ ...form, lote: e.target.value })}
                    className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Usado apenas se não houver faixa correspondente na Seção 4.
                  </p>
                  <datalist id="lote-sugestoes">
                    <option value="Lote 1" />
                    <option value="Lote 2" />
                    <option value="Lote 3" />
                    <option value="Lote Único" />
                  </datalist>
                </div>

                <div className="sm:col-span-6">
                  <label
                    htmlFor="obra-extensao"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Extensão do Trecho (km)
                  </label>
                  <input
                    id="obra-extensao"
                    type="text"
                    inputMode="decimal"
                    placeholder="Ex: 24,5 km"
                    value={form.extensaoKm}
                    onChange={(e) => setForm({ ...form, extensaoKm: e.target.value })}
                    className="font-mono-tabular min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-bold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label
                    htmlFor="obra-sre"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Código(s) SRE de Referência
                  </label>
                  <input
                    id="obra-sre"
                    type="text"
                    placeholder="Ex: 350BSC0010, 350BSC0020"
                    value={form.sreReferencias}
                    onChange={(e) => setForm({ ...form, sreReferencias: e.target.value })}
                    className="font-mono-tabular min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label
                    htmlFor="obra-km-inicial"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Km Início da Obra
                  </label>
                  <input
                    id="obra-km-inicial"
                    type="text"
                    placeholder="Ex: 0.000 ou 48.550"
                    value={form.kmInicialReferencia}
                    onChange={(e) => {
                      setForm({ ...form, kmInicialReferencia: e.target.value });
                      setKmAutoNotice(null);
                    }}
                    className="font-mono-tabular min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Preenchido pela geometria/recorte (editável manualmente).
                  </p>
                </div>

                <div className="sm:col-span-4">
                  <label
                    htmlFor="obra-km-final"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Km Fim da Obra
                  </label>
                  <input
                    id="obra-km-final"
                    type="text"
                    placeholder="Ex: 76.480 ou 42+000"
                    value={form.kmFimObra}
                    onChange={(e) => {
                      setForm({ ...form, kmFimObra: e.target.value });
                      setKmAutoNotice(null);
                    }}
                    className="font-mono-tabular min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Usado na Interpolação Proporcional (editável manualmente).
                  </p>
                </div>

                {kmAutoNotice && (
                  <div className="sm:col-span-12 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-950">
                    {kmAutoNotice}
                  </div>
                )}

                {/* Deslocamento / Ajuste Fino + Calibrar por Foto */}
                <div className="sm:col-span-6">
                  <label
                    htmlFor="obra-km-offset"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Deslocamento / Ajuste Fino (km)
                  </label>
                  <input
                    id="obra-km-offset"
                    type="text"
                    inputMode="text"
                    placeholder="Ex: -6.000 ou +6.000"
                    value={form.kmOffsetAjuste}
                    onChange={(e) =>
                      setForm({ ...form, kmOffsetAjuste: e.target.value })
                    }
                    className="font-mono-tabular min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-bold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Positivo ou negativo; somado diretamente ao cálculo final do Km da obra.
                  </p>
                </div>

                <div className="sm:col-span-6 flex flex-col justify-start">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Calibração Automática por Foto
                  </span>
                  <input
                    ref={photoCalibrateInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleCalibrateFromPhoto}
                    className="hidden"
                    aria-label="Selecionar foto de referência para calibrar quilometragem"
                  />
                  <button
                    type="button"
                    onClick={() => photoCalibrateInputRef.current?.click()}
                    disabled={isCalibratingPhoto}
                    className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border-2 border-emerald-700 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-950 transition-colors hover:bg-emerald-100 disabled:opacity-60"
                  >
                    {isCalibratingPhoto ? (
                      <Loader2
                        className="h-4 w-4 animate-spin text-emerald-700"
                        aria-hidden="true"
                      />
                    ) : (
                      <Crosshair
                        className="h-4 w-4 text-emerald-700"
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {isCalibratingPhoto
                        ? 'Lendo GPS da foto...'
                        : 'Calibrar por uma Foto de Referência'}
                    </span>
                  </button>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Escolha uma foto de ponto conhecido e informe o Km real dela.
                  </p>
                </div>

                {(calibrationSession || calibrationNotice) && (
                  <div className="sm:col-span-12 space-y-2">
                    {calibrationNotice && (
                      <div
                        className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                          calibrationNotice.type === 'success'
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                            : 'border-red-300 bg-red-50 text-red-900'
                        }`}
                      >
                        {calibrationNotice.text}
                      </div>
                    )}

                    {calibrationSession && (
                      <div className="rounded-xl border-2 border-emerald-600 bg-emerald-50/70 p-3.5 text-xs text-slate-900">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-emerald-950">
                              Calibrar Quilometragem pela Foto de Referência
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-700">
                              No traçado atual ({calibrationSession.sreUsed}), a foto caiu em{' '}
                              <strong className="font-mono-tabular text-slate-950">
                                {calibrationSession.formattedTraceKm}
                              </strong>{' '}
                              ({calibrationSession.traceKm.toFixed(3).replace('.', ',')} km).
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setCalibrationSession(null)}
                            aria-label="Fechar painel de calibração"
                            className="rounded-lg border border-slate-300 bg-white p-1 text-slate-600 hover:bg-slate-100"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-end">
                          <div className="flex-1">
                            <label
                              htmlFor="obra-calibrate-real-km"
                              className="mb-1 block text-[11px] font-bold text-slate-800"
                            >
                              Digite o Km real deste ponto (ex: Km 15+200 ou 15.200)
                            </label>
                            <input
                              id="obra-calibrate-real-km"
                              type="text"
                              placeholder="Ex: Km 15+200"
                              value={calibrationSession.realKmInput}
                              onChange={(e) =>
                                setCalibrationSession((prev) =>
                                  prev ? { ...prev, realKmInput: e.target.value } : prev
                                )
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleApplyCalibration();
                                }
                              }}
                              className="font-mono-tabular min-h-[42px] w-full rounded-lg border-2 border-emerald-600 bg-white px-3 py-1.5 text-sm font-bold text-slate-950 focus:outline-none"
                            />
                          </div>

                          {(() => {
                            const realKmVal = toKmDecimal(calibrationSession.realKmInput);
                            const diff =
                              realKmVal !== null
                                ? realKmVal - calibrationSession.traceKm
                                : null;
                            return (
                              <div className="flex flex-wrap items-center gap-2">
                                {diff !== null && (
                                  <span className="font-mono-tabular rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-extrabold text-slate-950">
                                    Diferença: {diff >= 0 ? '+' : ''}
                                    {diff.toFixed(3)} km
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={handleApplyCalibration}
                                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800"
                                >
                                  <Check className="h-4 w-4" aria-hidden="true" />
                                  <span>Aplicar Ajuste</span>
                                </button>
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="sm:col-span-12">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={form.inverterEstaqueamento}
                    onClick={() => {
                      const nextInverted = !form.inverterEstaqueamento;
                      setForm((prev) => ({
                        ...prev,
                        inverterEstaqueamento: nextInverted,
                      }));
                      if (
                        trimMode &&
                        trimSourceSegments.length > 0 &&
                        trimPointA &&
                        trimPointB
                      ) {
                        applySliceWithPoints(
                          trimSourceSegments,
                          trimPointA,
                          trimPointB,
                          nextInverted
                        );
                      }
                    }}
                    className={`flex min-h-[54px] w-full items-center justify-between gap-3 rounded-xl border-2 px-3.5 py-2.5 text-left transition-colors ${
                      form.inverterEstaqueamento
                        ? 'border-amber-600 bg-amber-50 text-slate-950'
                        : 'border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <ArrowLeftRight
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          form.inverterEstaqueamento ? 'text-amber-700' : 'text-slate-600'
                        }`}
                        aria-hidden="true"
                      />
                      <div>
                        <div className="text-xs font-bold sm:text-sm">
                          Inverter sentido do estaqueamento (Km decrescente)
                        </div>
                        <p className="mt-0.5 text-[11px] font-medium text-slate-600">
                          {form.inverterEstaqueamento
                            ? 'Ativado nesta obra: inverte os pinos de Início/Fim no mapa e aplica kmFim - (kmFim - kmInicio) × proporção em todas as fotos.'
                            : 'Desativado: segue o sentido crescente do traçado (kmInicio + (kmFim - kmInicio) × proporção).'}
                        </p>
                      </div>
                    </div>

                    <span
                      aria-hidden="true"
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        form.inverterEstaqueamento ? 'bg-amber-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                          form.inverterEstaqueamento ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </span>
                  </button>
                </div>
              </div>
            </section>

            {/* Contrato e Prazos */}
            <section className="rounded-2xl border border-slate-300 bg-white p-4 shadow-sm sm:p-5">
              <h2 className="mb-3 text-sm font-bold text-slate-900">
                2. Contrato, Equipe e Prazos
              </h2>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="obra-contrato"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Número do Contrato / Edital
                  </label>
                  <input
                    id="obra-contrato"
                    type="text"
                    placeholder="Ex: CT-042/2026 · Edital 018/2025"
                    value={form.numeroContrato}
                    onChange={(e) => setForm({ ...form, numeroContrato: e.target.value })}
                    className="font-mono-tabular min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="obra-empresa"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Empresa Executora / Consórcio
                  </label>
                  <input
                    id="obra-empresa"
                    type="text"
                    placeholder="Ex: Consórcio Pavimentação Oeste"
                    value={form.empresaExecutora}
                    onChange={(e) => setForm({ ...form, empresaExecutora: e.target.value })}
                    className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="obra-fiscal"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Nome do Fiscal Responsável
                  </label>
                  <input
                    id="obra-fiscal"
                    type="text"
                    placeholder="Ex: Eng. João Silva"
                    value={form.fiscalResponsavel}
                    onChange={(e) => setForm({ ...form, fiscalResponsavel: e.target.value })}
                    className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="obra-inicio"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      Início (OS)
                    </label>
                    <input
                      id="obra-inicio"
                      type="date"
                      value={form.dataInicio}
                      onChange={(e) => setForm({ ...form, dataInicio: e.target.value })}
                      className="font-mono-tabular min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="obra-fim"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      Término Previsto
                    </label>
                    <input
                      id="obra-fim"
                      type="date"
                      value={form.dataTerminoPrevisto}
                      onChange={(e) =>
                        setForm({ ...form, dataTerminoPrevisto: e.target.value })
                      }
                      className="font-mono-tabular min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="mt-4">
                <span className="mb-2 block text-xs font-semibold text-slate-700">
                  Situação Atual
                </span>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {OBRA_SITUACOES.map((sit) => {
                    const active = form.situacao === sit;
                    return (
                      <button
                        key={sit}
                        type="button"
                        onClick={() => setForm({ ...form, situacao: sit })}
                        className={`flex min-h-[48px] items-center justify-between gap-2 rounded-xl border-2 px-3 py-2 text-xs font-bold transition-colors ${
                          active
                            ? 'border-slate-950 bg-slate-950 text-white'
                            : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
                        }`}
                      >
                        <span>{sit}</span>
                        {active && (
                          <Check className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Geometria da Obra (Opcional) */}
            <section className="rounded-2xl border border-slate-300 bg-white p-4 shadow-sm sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    3. Geometria da Obra (Opcional)
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Permite detecção automática por GPS (raio de 500m) ao abrir a vistoria ou tirar
                    foto.
                  </p>
                </div>

                {(form.geometriaSegments.length > 0 ||
                  uploadedFileSegments.length > 0 ||
                  uploadedFilterEmptyNotice ||
                  routeMode) && (
                  <button
                    type="button"
                    onClick={() => {
                      setForm({
                        ...form,
                        geometriaSegments: [],
                        geometriaArquivoNome: '',
                      });
                      setPhotoDetectHint(null);
                      setPhotoDetectLatLng(null);
                      setFocusSegmentId(null);
                      setKmAutoNotice(null);
                      clearUploadedFilePickerState();
                      resetTrimState();
                      resetRouteState();
                    }}
                    className="min-h-[38px] rounded-lg border border-red-300 bg-red-50 px-3 py-1 text-xs font-bold text-red-800 hover:bg-red-100"
                  >
                    Remover Geometria
                  </button>
                )}
              </div>

              <input
                ref={geomFileInputRef}
                type="file"
                accept=".geojson,.json,.kml,.kmz,application/geo+json,application/json,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz,application/zip,text/xml"
                onChange={handleUploadGeometry}
                className="hidden"
              />

              <input
                ref={photoDetectInputRef}
                type="file"
                accept="image/*"
                onChange={handleDetectSegmentFromPhoto}
                className="hidden"
                aria-label="Selecionar foto para detectar o trecho pelo GPS"
              />

              <div className="mt-3 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    if (routeMode) {
                      setRouteMode(false);
                      setRouteError(null);
                    }
                    if (trimMode) {
                      setTrimMode(false);
                      setTrimError(null);
                      setUseUploadedFileOnMap(false);
                      setShowMapLinkPicker(true);
                      return;
                    }
                    if (useUploadedFileOnMap && showMapLinkPicker && networkSegments.length > 0) {
                      setUseUploadedFileOnMap(false);
                      return;
                    }
                    setUseUploadedFileOnMap(false);
                    setShowMapLinkPicker((prev) => !prev);
                  }}
                  className={`inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl border-2 px-4 py-2 text-xs font-bold transition-colors sm:flex-initial ${
                    showMapLinkPicker && !trimMode && !routeMode && !useUploadedFileOnMap
                      ? 'border-amber-600 bg-amber-50 text-slate-950'
                      : 'border-slate-900 bg-white text-slate-950 hover:bg-slate-100'
                  }`}
                >
                  <Layers className="h-4 w-4 text-amber-600" aria-hidden="true" />
                  <span>
                    Vincular Trechos no Mapa ({networkSegments.length})
                  </span>
                </button>

                {form.geometriaSegments.length > 0 && (
                  <button
                    type="button"
                    onClick={handleToggleTrimMode}
                    className={`inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl border-2 px-4 py-2 text-xs font-bold transition-colors sm:flex-initial ${
                      trimMode
                        ? 'border-orange-600 bg-orange-600 text-white shadow-sm'
                        : 'border-orange-600 bg-orange-50 text-orange-950 hover:bg-orange-100'
                    }`}
                  >
                    <Scissors
                      className={`h-4 w-4 ${trimMode ? 'text-white' : 'text-orange-700'}`}
                      aria-hidden="true"
                    />
                    <span>
                      {trimMode ? 'Concluir Recorte A/B' : 'Ajustar Início/Fim no Mapa'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => photoDetectInputRef.current?.click()}
                  disabled={isDetectingPhoto}
                  className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl border-2 border-emerald-700 bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-950 transition-colors hover:bg-emerald-100 disabled:opacity-60 sm:flex-initial"
                >
                  {isDetectingPhoto ? (
                    <Loader2 className="h-4 w-4 animate-spin text-emerald-700" aria-hidden="true" />
                  ) : (
                    <Camera className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  )}
                  <span>
                    {isDetectingPhoto
                      ? 'Lendo GPS da foto...'
                      : 'Detectar Trecho por uma Foto'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => geomFileInputRef.current?.click()}
                  disabled={isLoadingGeom}
                  className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60 sm:flex-initial"
                >
                  {isLoadingGeom ? (
                    <Loader2 className="h-4 w-4 animate-spin text-amber-400" aria-hidden="true" />
                  ) : (
                    <FolderUp className="h-4 w-4 text-amber-400" aria-hidden="true" />
                  )}
                  <span>
                    {isLoadingGeom
                      ? 'Processando malha KML...'
                      : form.rodovia.trim() || form.trecho.trim()
                      ? `Enviar .kmz / .kml (filtrar ${[form.rodovia.trim(), form.trecho.trim()]
                          .filter(Boolean)
                          .join(' · ')})`
                      : 'Enviar .kmz / .kml / .geojson da Obra'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleRouteMode}
                  className={`inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl border-2 px-4 py-2 text-xs font-bold transition-colors sm:flex-initial ${
                    routeMode
                      ? 'border-blue-700 bg-blue-700 text-white shadow-sm'
                      : 'border-blue-700 bg-blue-50 text-blue-950 hover:bg-blue-100'
                  }`}
                >
                  <Navigation
                    className={`h-4 w-4 ${routeMode ? 'text-white' : 'text-blue-700'}`}
                    aria-hidden="true"
                  />
                  <span>{routeMode ? 'Concluir Traçado' : 'Traçar no Mapa'}</span>
                </button>
              </div>

              {/* Indicador de carregamento (Loading) para malhas KML/KMZ grandes */}
              {isLoadingGeom && (
                <div
                  role="status"
                  aria-live="polite"
                  className="mt-3 rounded-xl border-2 border-amber-500 bg-amber-50 px-3.5 py-3 text-xs text-slate-950 shadow-sm"
                >
                  <div className="flex items-center gap-2.5">
                    <Loader2
                      className="h-4 w-4 shrink-0 animate-spin text-amber-700"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                        <span>{geomLoadingProgress?.stage || 'Processando malha KML...'}</span>
                        {typeof geomLoadingProgress?.percent === 'number' && (
                          <span className="font-mono-tabular text-amber-900">
                            {geomLoadingProgress.percent}%
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-amber-200">
                        <div
                          className="h-full rounded-full bg-amber-600 transition-all duration-150"
                          style={{
                            width: `${
                              typeof geomLoadingProgress?.percent === 'number'
                                ? Math.max(6, geomLoadingProgress.percent)
                                : 35
                            }%`,
                          }}
                        />
                      </div>
                      {typeof geomLoadingProgress?.matchedCount === 'number' && (
                        <p className="mt-1 text-[11px] font-medium text-slate-700">
                          {geomLoadingProgress.matchedCount}{' '}
                          {geomLoadingProgress.matchedCount === 1
                            ? 'segmento de linha encontrado'
                            : 'segmentos de linha encontrados'}
                          {typeof geomLoadingProgress.scannedPlacemarks === 'number' &&
                          geomLoadingProgress.scannedPlacemarks > 0
                            ? ` · ${geomLoadingProgress.scannedPlacemarks.toLocaleString('pt-BR')} placemarks verificados (pontos/localidades descartados)`
                            : ''}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Aviso de fallback automático para arquivos de projeto (< 5 MB) sem metadados SRE-SC */}
              {uploadedProjectFallbackNotice && !isLoadingGeom && (
                <div className="mt-3 rounded-xl border-2 border-emerald-400 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-950">
                  {uploadedProjectFallbackNotice}
                </div>
              )}

              {/* Aviso quando o filtro automático de Rodovia / Trecho não encontrou correspondência */}
              {uploadedFilterEmptyNotice && !isLoadingGeom && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-amber-400 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                  <div>
                    Nenhum trecho encontrado para{' '}
                    <strong>
                      {[uploadedFilterEmptyNotice.rodovia, uploadedFilterEmptyNotice.trecho]
                        .filter(Boolean)
                        .join(' · ')}
                    </strong>{' '}
                    em <strong>{uploadedFileName}</strong> ({uploadedFilterEmptyNotice.totalInFile}{' '}
                    segmentos disponíveis no arquivo).
                  </div>
                  {lastUploadedFileRef.current && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {uploadedFilterEmptyNotice.rodovia && uploadedFilterEmptyNotice.trecho && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              if (lastUploadedFileRef.current) {
                                void processUploadedGeometryFile(
                                  lastUploadedFileRef.current,
                                  uploadedFilterEmptyNotice.rodovia,
                                  ''
                                );
                              }
                            }}
                            className="min-h-[34px] shrink-0 rounded-lg border border-amber-500 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-950 hover:bg-amber-100"
                          >
                            Filtrar só {uploadedFilterEmptyNotice.rodovia}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (lastUploadedFileRef.current) {
                                void processUploadedGeometryFile(
                                  lastUploadedFileRef.current,
                                  '',
                                  uploadedFilterEmptyNotice.trecho
                                );
                              }
                            }}
                            className="min-h-[34px] shrink-0 rounded-lg border border-amber-500 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-950 hover:bg-amber-100"
                          >
                            Filtrar só Trecho
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (lastUploadedFileRef.current) {
                            void processUploadedGeometryFile(lastUploadedFileRef.current, '', '');
                          }
                        }}
                        className="min-h-[34px] shrink-0 rounded-lg bg-slate-950 px-3 py-1 text-[11px] font-bold text-white hover:bg-slate-800"
                      >
                        Carregar todos sem filtro
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Resumo automático do XML lido (SRE-SC / KML / KMZ) */}
              {xmlReadoutSummary && (
                <div className="mt-3 rounded-xl border-2 border-slate-900 bg-slate-950 px-3.5 py-2.5 text-xs text-white shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono-tabular font-bold text-amber-300">
                      {xmlReadoutSummary.summaryLine}
                    </span>
                    {xmlReadoutSummary.sgpre && (
                      <span className="font-mono-tabular rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                        SGPRE: {xmlReadoutSummary.sgpre}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300">
                    {xmlReadoutSummary.isTrimmed &&
                      xmlReadoutSummary.baseKmInicioFormatted &&
                      xmlReadoutSummary.baseKmFimFormatted && (
                        <span className="font-mono-tabular text-orange-300">
                          Base original do segmento: Km {xmlReadoutSummary.baseKmInicioFormatted} ao{' '}
                          {xmlReadoutSummary.baseKmFimFormatted}
                        </span>
                      )}
                    {xmlReadoutSummary.milestonesRef && (
                      <span>Marcos lidos: {xmlReadoutSummary.milestonesRef}</span>
                    )}
                    <span>
                      Sentido:{' '}
                      <strong
                        className={
                          form.inverterEstaqueamento ? 'text-amber-300' : 'text-emerald-300'
                        }
                      >
                        {form.inverterEstaqueamento ? 'Decrescente (Invertido)' : 'Crescente (Padrão)'}
                      </strong>
                    </span>
                  </div>
                </div>
              )}

              {/* Seletor individual / lista leve de segmentos lidos do KML/KMZ */}
              {uploadedFileSegments.length > 0 && (
                <div className="mt-3 rounded-xl border-2 border-amber-500 bg-amber-50/60 p-3 text-xs text-slate-900">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-950">
                        Segmentos em {uploadedFileName} ({uploadedFileSegments.length}
                        {uploadedRodoviaFilterApplied || uploadedTrechoFilterApplied
                          ? ` filtrados de ${uploadedTotalInFile} · ${[
                              uploadedRodoviaFilterApplied,
                              uploadedTrechoFilterApplied,
                            ]
                              .filter(Boolean)
                              .join(' · ')}`
                          : ''}
                        )
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-700">
                        {uploadedFileSegments.length > 50
                          ? 'Modo leve ativo (+50 segmentos): escolha o segmento na lista abaixo sem sobrecarregar o mapa. A linha será desenhada após selecionar.'
                          : 'Escolha exatamente o segmento da obra na lista abaixo ou clique diretamente na linha desejada no mapa.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(uploadedRodoviaFilterApplied || uploadedTrechoFilterApplied) &&
                        lastUploadedFileRef.current && (
                          <button
                            type="button"
                            onClick={() => {
                              if (lastUploadedFileRef.current) {
                                void processUploadedGeometryFile(
                                  lastUploadedFileRef.current,
                                  '',
                                  ''
                                );
                              }
                            }}
                            className="min-h-[34px] rounded-lg border border-amber-500 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-950 hover:bg-amber-100"
                          >
                            Mostrar todos ({uploadedTotalInFile})
                          </button>
                        )}
                      {(uploadedFileSegments.length <= 50 ||
                        (filteredUploadedSegments.length > 0 &&
                          filteredUploadedSegments.length <= 50)) && (
                        <button
                          type="button"
                          onClick={() => {
                            setUseUploadedFileOnMap(true);
                            setShowMapLinkPicker(true);
                          }}
                          className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-900 hover:bg-slate-100"
                        >
                          Ver no mapa ({Math.min(filteredUploadedSegments.length, 50)})
                        </button>
                      )}
                      {uploadedFileSegments.length > 1 && uploadedFileSegments.length <= 50 && (
                        <button
                          type="button"
                          onClick={selectAllUploadedSegments}
                          className="min-h-[34px] rounded-lg bg-slate-950 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-slate-800"
                        >
                          Vincular todos ({uploadedFileSegments.length})
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Filtros leves: Dropdown de Rodovia + Dropdown rápido de Segmento + Busca sem acento/hífen */}
                  {uploadedFileSegments.length > 1 && (
                    <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-12">
                      {uploadedUniqueRodovias.length > 1 && (
                        <div className="sm:col-span-4">
                          <label
                            htmlFor="uploaded-rodovia-select"
                            className="mb-1 block text-[11px] font-bold text-slate-700"
                          >
                            Rodovia
                          </label>
                          <select
                            id="uploaded-rodovia-select"
                            value={uploadedRodoviaDropdown}
                            onChange={(e) => {
                              setUploadedRodoviaDropdown(e.target.value);
                              setUploadedVisibleLimit(100);
                            }}
                            className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-950 focus:border-slate-950 focus:outline-none"
                          >
                            <option value="">
                              Todas ({uploadedFileSegments.length} trechos)
                            </option>
                            {uploadedUniqueRodovias.map(([rod, count]) => (
                              <option key={rod} value={rod}>
                                {rod} ({count})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div
                        className={
                          uploadedUniqueRodovias.length > 1 ? 'sm:col-span-8' : 'sm:col-span-12'
                        }
                      >
                        <label
                          htmlFor="uploaded-segment-dropdown"
                          className="mb-1 block text-[11px] font-bold text-slate-700"
                        >
                          Seletor rápido de segmento ({filteredUploadedSegments.length} encontrados)
                        </label>
                        <select
                          id="uploaded-segment-dropdown"
                          value={
                            form.geometriaSegments.length === 1 ? form.geometriaSegments[0].id : ''
                          }
                          onChange={(e) => {
                            const chosen = filteredUploadedSegments.find(
                              (s) => s.id === e.target.value
                            );
                            if (chosen) selectSingleUploadedSegment(chosen);
                          }}
                          className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-950 focus:border-slate-950 focus:outline-none"
                        >
                          <option value="">
                            — Escolha: [Rodovia] | [Início - Fim] | Km [KmInicio] ao [KmFim] —
                          </option>
                          {filteredUploadedSegments.slice(0, 500).map((seg) => {
                            const isProj = isProjectGeometrySegment(seg);
                            const kmLabel =
                              typeof seg.kmInicio === 'number' && typeof seg.kmFim === 'number'
                                ? `Km ${seg.kmInicio.toFixed(3)} ao ${seg.kmFim.toFixed(3)}`
                                : seg.extensao || 'Extensão pelo traçado';
                            const projLabel =
                              seg.rawAttributes?._kml_name || seg.sreCode || seg.rodovia;
                            return (
                              <option key={seg.id} value={seg.id}>
                                {isProj
                                  ? `${projLabel} | ${kmLabel}`
                                  : `${seg.rodovia} | ${seg.localInicio} - ${seg.localFim} | ${kmLabel}`}
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      {uploadedFileSegments.length > 3 && (
                        <div className="relative sm:col-span-12">
                          <Search
                            className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                            aria-hidden="true"
                          />
                          <input
                            type="text"
                            value={uploadedSegmentSearch}
                            onChange={(e) => {
                              setUploadedSegmentSearch(e.target.value);
                              setUploadedVisibleLimit(100);
                            }}
                            placeholder="Filtrar por rodovia (SC-156, SC156), trecho/cidade (São Domingos), nome da linha ou Km..."
                            className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white pr-3 pl-8 text-xs font-medium text-slate-950 focus:border-slate-950 focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Barra de seleção múltipla e união de segmentos KML */}
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-white px-2.5 py-2">
                    <div className="text-[11px] font-semibold text-slate-800">
                      {checkedUploadedSummary ? (
                        <span>
                          <strong className="text-slate-950">
                            {checkedUploadedSummary.count}{' '}
                            {checkedUploadedSummary.count === 1
                              ? 'segmento marcado'
                              : 'segmentos marcados'}
                          </strong>
                          {checkedUploadedSummary.minKm !== null &&
                            checkedUploadedSummary.maxKm !== null && (
                              <span className="font-mono-tabular ml-1.5 font-bold text-emerald-800">
                                (Km {checkedUploadedSummary.minKm.toFixed(3)} ao{' '}
                                {checkedUploadedSummary.maxKm.toFixed(3)})
                              </span>
                            )}
                        </span>
                      ) : (
                        <span>
                          Marque uma ou mais linhas abaixo para carregar ou unir na ordem correta:
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {filteredUploadedSegments.length > 1 &&
                        filteredUploadedSegments.length <= 50 && (
                          <button
                            type="button"
                            onClick={() => {
                              const filteredIds = filteredUploadedSegments.map((s) => s.id);
                              const allChecked = filteredIds.every((id) =>
                                checkedUploadedIdSet.has(id)
                              );
                              if (allChecked) {
                                setCheckedUploadedIds((prev) =>
                                  prev.filter((id) => !filteredIds.includes(id))
                                );
                              } else {
                                setCheckedUploadedIds((prev) =>
                                  Array.from(new Set([...prev, ...filteredIds]))
                                );
                              }
                            }}
                            className="min-h-[32px] rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-800 hover:bg-slate-100"
                          >
                            {filteredUploadedSegments.every((s) =>
                              checkedUploadedIdSet.has(s.id)
                            )
                              ? 'Desmarcar filtrados'
                              : `Marcar filtrados (${filteredUploadedSegments.length})`}
                          </button>
                        )}
                      {checkedUploadedIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setCheckedUploadedIds([])}
                          className="min-h-[32px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                        >
                          Limpar
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleLoadCheckedUploadedSegments}
                        disabled={checkedUploadedIds.length === 0}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1 text-[11px] font-bold text-white shadow-sm transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          Carregar Segmentos Selecionados
                          {checkedUploadedIds.length > 0 ? ` (${checkedUploadedIds.length})` : ''}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="mt-2.5 max-h-64 space-y-1.5 overflow-y-auto pr-0.5">
                    {filteredUploadedSegments.slice(0, uploadedVisibleLimit).map((seg) => {
                      const isChecked = checkedUploadedIdSet.has(seg.id);
                      const isSelected = form.geometriaSegments.some((s) => s.id === seg.id);
                      const isProj = isProjectGeometrySegment(seg);
                      const hasKmBounds =
                        typeof seg.kmInicio === 'number' && typeof seg.kmFim === 'number';
                      const computedLenStr =
                        !hasKmBounds && !seg.extensao
                          ? `${getSegmentsTotalLengthKm([seg]).toFixed(3).replace('.', ',')} km`
                          : '';
                      const kmText = hasKmBounds
                        ? `Km ${seg.kmInicio!.toFixed(3)} ao ${seg.kmFim!.toFixed(3)}`
                        : seg.extensao || computedLenStr || 'Km pelo traçado';
                      const projName = seg.rawAttributes?._kml_name || seg.sreCode || seg.rodovia;
                      const showSreBadge =
                        !isProj &&
                        Boolean(seg.sreCode) &&
                        seg.sreCode !== seg.rodovia &&
                        !/^(?:Trecho|Linha) \d+$/i.test(seg.sreCode);

                      return (
                        <div
                          key={seg.id}
                          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-colors ${
                            isChecked
                              ? 'border-emerald-600 bg-emerald-50/90'
                              : isSelected
                              ? 'border-amber-500 bg-amber-50'
                              : 'border-slate-200 bg-white hover:border-slate-400'
                          }`}
                        >
                          <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleCheckedUploadedSegment(seg.id)}
                              className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-400 accent-emerald-700"
                              aria-label={
                                isProj
                                  ? `Selecionar linha ${projName}`
                                  : `Selecionar ${seg.rodovia} ${seg.localInicio} - ${seg.localFim}`
                              }
                            />
                            <div className="min-w-0 flex-1 text-left">
                              {isProj ? (
                                <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs leading-snug">
                                  <span className="font-bold text-slate-950">{projName}</span>
                                  <span className="text-slate-400" aria-hidden="true">
                                    |
                                  </span>
                                  <span className="font-mono-tabular font-bold text-emerald-800">
                                    {kmText}
                                  </span>
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs leading-snug">
                                  <span className="font-mono-tabular font-extrabold text-red-700">
                                    {seg.rodovia}
                                  </span>
                                  <span className="text-slate-400" aria-hidden="true">
                                    |
                                  </span>
                                  <span className="font-semibold text-slate-950">
                                    {seg.localInicio} - {seg.localFim}
                                  </span>
                                  <span className="text-slate-400" aria-hidden="true">
                                    |
                                  </span>
                                  <span className="font-mono-tabular font-bold text-emerald-800">
                                    {kmText}
                                  </span>
                                </div>
                              )}
                              {showSreBadge && (
                                <div className="mt-0.5 text-[10px] font-mono-tabular font-semibold text-slate-500">
                                  Código SRE: {seg.sreCode}
                                </div>
                              )}
                            </div>
                          </label>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => selectSingleUploadedSegment(seg)}
                              className={`min-h-[32px] rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                                isSelected && form.geometriaSegments.length === 1
                                  ? 'bg-emerald-700 text-white'
                                  : 'bg-slate-900 text-white hover:bg-slate-700'
                              }`}
                            >
                              {isSelected && form.geometriaSegments.length === 1
                                ? 'Carregado'
                                : 'Usar só este'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    {filteredUploadedSegments.length > uploadedVisibleLimit && (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setUploadedVisibleLimit((prev) => prev + 100)}
                          className="flex-1 rounded-lg border border-slate-300 bg-white py-2 text-center text-[11px] font-bold text-slate-800 hover:bg-slate-100"
                        >
                          Carregar mais +100 ({uploadedVisibleLimit} de{' '}
                          {filteredUploadedSegments.length} exibidos)
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setUploadedVisibleLimit(filteredUploadedSegments.length)
                          }
                          className="rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-center text-[11px] font-bold text-slate-900 hover:bg-slate-200"
                        >
                          Exibir todos ({filteredUploadedSegments.length})
                        </button>
                      </div>
                    )}
                    {filteredUploadedSegments.length === 0 && (
                      <div className="rounded-lg border border-slate-200 bg-white px-3 py-3 text-center text-[11px] text-slate-600">
                        Nenhum segmento encontrado para os filtros aplicados.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {photoDetectHint && (
                <div className="mt-3 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-950">
                  {photoDetectHint}
                </div>
              )}

              {trimMode && (
                <div className="mt-3 rounded-xl border-2 border-orange-300 bg-orange-50/70 p-3 text-xs text-slate-900">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-orange-950">
                        Modo de Corte Geométrico (Ponto A = Início · Ponto B = Fim)
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-700">
                        Base original preservada:{' '}
                        <strong className="font-mono-tabular text-slate-950">
                          Km {trimSourceKmInicio || '0.000'} ao {trimSourceKmFim || '—'}
                        </strong>
                        . Posicione ou arraste{' '}
                        <strong className="text-emerald-800">A (Início)</strong> e{' '}
                        <strong className="text-orange-800">B (Fim)</strong> para recalcular
                        proporcionalmente os novos limites de Km.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handlePlaceTrimAtCurrentEndpoints}
                        className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-800 hover:bg-slate-100"
                      >
                        Marcar pontas atuais
                      </button>
                      {trimPointA && trimPointB && (
                        <button
                          type="button"
                          onClick={handleUndoTrim}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-red-300 bg-white px-2.5 py-1 text-[11px] font-bold text-red-800 hover:bg-red-50"
                        >
                          <RotateCcw className="h-3 w-3" aria-hidden="true" />
                          <span>Desfazer Recorte</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setTrimMode(false)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Aplicar e Concluir</span>
                      </button>
                    </div>
                  </div>

                  {trimPointA && trimPointB && (
                    <div className="font-mono-tabular mt-2 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-emerald-950">
                      Novos limites aplicados: Km Início {form.kmInicialReferencia || '0.000'} → Km Fim{' '}
                      {form.kmFimObra || '—'}
                    </div>
                  )}

                  {trimError && (
                    <p className="mt-2 rounded-lg border border-red-300 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-800">
                      {trimError}
                    </p>
                  )}
                </div>
              )}

              {/* Painel de Desenhar / Traçar Rota no Mapa (OSRM ou Traçado Livre multiponto) */}
              {routeMode && (
                <div className="mt-3 rounded-xl border-2 border-blue-500 bg-blue-50/75 p-3 text-xs text-slate-900">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 font-bold text-blue-950">
                        <Navigation className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
                        <span>Desenhar / Traçar Rota no Mapa</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-700">
                        Clique em sequência no mapa:{' '}
                        <strong className="text-emerald-800">Ponto 1 = Início</strong>, pontos
                        intermediários = curvas/contornos e{' '}
                        <strong className="text-blue-800">último ponto = Fim</strong> (arraste
                        qualquer pino para ajustar).
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleUndoRouteWaypoint}
                        disabled={routeWaypoints.length === 0 || isFetchingRoute}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-900 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Desfazer último ponto</span>
                      </button>
                      {routeWaypoints.length >= 2 && (
                        <button
                          type="button"
                          onClick={handleReverseRouteWaypoints}
                          disabled={isFetchingRoute}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-blue-300 bg-white px-2.5 py-1 text-[11px] font-bold text-blue-950 hover:bg-blue-100 disabled:opacity-60"
                        >
                          <ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
                          <span>Inverter</span>
                        </button>
                      )}
                      {routeWaypoints.length > 0 && (
                        <button
                          type="button"
                          onClick={handleClearRoutePoints}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                        >
                          <RotateCcw className="h-3 w-3" aria-hidden="true" />
                          <span>Limpar</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setRouteMode(false);
                          setRouteError(null);
                        }}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-blue-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-blue-800"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Concluir Traçado</span>
                      </button>
                    </div>
                  </div>

                  {/* Opção Seguir vias do mapa (OSRM) vs Traçado livre */}
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2">
                    <label className="flex cursor-pointer items-center gap-2.5 text-xs font-bold text-slate-950">
                      <input
                        type="checkbox"
                        checked={routeFollowRoads}
                        onChange={(e) => handleToggleRouteFollowRoads(e.target.checked)}
                        className="h-4 w-4 cursor-pointer rounded border-slate-400 accent-blue-700"
                      />
                      <span>Seguir vias do mapa (OSRM)</span>
                    </label>
                    <span className="text-[11px] font-medium text-slate-600">
                      {routeFollowRoads
                        ? 'Ativado: conecta os cliques pelas curvas reais da rodovia.'
                        : 'Desmarcado: traçado livre direto entre os pontos (ideal para contornos novos ou uso offline).'}
                    </span>
                  </div>

                  {isFetchingRoute && (
                    <div className="mt-2 flex items-center gap-2 rounded-lg border border-blue-300 bg-white px-3 py-2 text-[11px] font-bold text-blue-950">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700" aria-hidden="true" />
                      <span>Consultando rota viária real (OSRM)...</span>
                    </div>
                  )}

                  {routeError && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[11px] font-semibold text-red-900">
                      <span>{routeError}</span>
                      {routeWaypoints.length >= 2 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              void computeAndApplyRouteWaypoints(routeWaypoints, routeFollowRoads)
                            }
                            className="rounded-md bg-red-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-800"
                          >
                            Tentar novamente
                          </button>
                          {routeFollowRoads && (
                            <button
                              type="button"
                              onClick={() => handleToggleRouteFollowRoads(false)}
                              className="rounded-md border border-orange-500 bg-orange-50 px-2.5 py-1 text-[11px] font-bold text-orange-950 hover:bg-orange-100"
                            >
                              Usar traçado livre
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {routeDistanceKm !== null && !isFetchingRoute && (
                    <div className="mt-2.5 grid grid-cols-1 gap-2 rounded-lg border border-blue-200 bg-white p-2.5 sm:grid-cols-12 sm:items-end">
                      <div className="sm:col-span-4">
                        <div className="text-[11px] font-semibold text-slate-600">
                          {routeFollowRoads ? 'Extensão (Rota OSRM)' : 'Extensão (Traçado Livre)'} ·{' '}
                          {routeWaypoints.length} pts
                        </div>
                        <div className="font-mono-tabular mt-0.5 text-sm font-extrabold text-blue-900">
                          {routeDistanceKm.toFixed(3).replace('.', ',')} km
                        </div>
                      </div>
                      <div className="sm:col-span-4">
                        <label
                          htmlFor="osrm-km-inicio"
                          className="mb-1 block text-[11px] font-bold text-slate-800"
                        >
                          Km Início Oficial
                        </label>
                        <input
                          id="osrm-km-inicio"
                          type="text"
                          inputMode="decimal"
                          placeholder="Ex: 33.620"
                          value={form.kmInicialReferencia}
                          onChange={(e) => handleUpdateOfficialRouteKm('inicio', e.target.value)}
                          className="font-mono-tabular min-h-[38px] w-full rounded-lg border border-blue-400 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-950 focus:border-blue-700 focus:bg-white focus:outline-none"
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <label
                          htmlFor="osrm-km-fim"
                          className="mb-1 block text-[11px] font-bold text-slate-800"
                        >
                          Km Fim Oficial
                        </label>
                        <input
                          id="osrm-km-fim"
                          type="text"
                          inputMode="decimal"
                          placeholder="Ex: 51.200"
                          value={form.kmFimObra}
                          onChange={(e) => handleUpdateOfficialRouteKm('fim', e.target.value)}
                          className="font-mono-tabular min-h-[38px] w-full rounded-lg border border-blue-400 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-950 focus:border-blue-700 focus:bg-white focus:outline-none"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {showMapLinkPicker && (
                <div className="mt-3 space-y-2.5">
                  {!routeMode &&
                  mapPickerSegments.length === 0 &&
                  form.geometriaSegments.length === 0 &&
                  trimSourceSegments.length === 0 ? (
                    <div className="rounded-xl border border-slate-300 bg-slate-50 p-3 text-xs text-slate-600">
                      Nenhuma malha carregada na aba Mapa ainda. Carregue uma malha no Mapa, envie
                      um arquivo específico ou clique em <strong>Traçar no Mapa</strong> acima.
                    </div>
                  ) : (
                    <ObraSegmentMiniMap
                      networkSegments={mapPickerSegments}
                      selectedSegments={form.geometriaSegments}
                      onToggleSegment={toggleLinkedSegment}
                      focusSegmentId={focusSegmentId}
                      photoLatLng={photoDetectLatLng}
                      trimMode={trimMode}
                      trimSourceSegments={trimSourceSegments}
                      trimPointA={trimPointA}
                      trimPointB={trimPointB}
                      activeTrimPin={activeTrimPin}
                      onSelectActiveTrimPin={setActiveTrimPin}
                      onSetTrimPoint={handleSetTrimPoint}
                      slicedLengthKm={
                        trimPointA && trimPointB ? linkedAxisTotalKm : null
                      }
                      routeMode={routeMode}
                      routeWaypoints={routeWaypoints}
                      routeFollowRoads={routeFollowRoads}
                      onAddRouteWaypoint={handleAddRouteWaypoint}
                      onMoveRouteWaypoint={handleMoveRouteWaypoint}
                      onUndoRouteWaypoint={handleUndoRouteWaypoint}
                      isFetchingRoute={isFetchingRoute}
                      routeLengthKm={routeDistanceKm}
                      inverterEstaqueamento={form.inverterEstaqueamento}
                      kmInicio={form.kmInicialReferencia}
                      kmFim={form.kmFimObra}
                      kmOffsetAjuste={form.kmOffsetAjuste}
                      sourceBadge={
                        useUploadedFileOnMap && uploadedFileSegments.length > 0
                          ? `Arquivo: ${uploadedFileName} (${uploadedFileSegments.length})`
                          : null
                      }
                    />
                  )}
                </div>
              )}

              {form.geometriaSegments.length > 0 && (
                <div className="mt-3 rounded-xl border border-slate-300 bg-slate-50 p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-900">
                    <span>
                      Trechos vinculados ({form.geometriaSegments.length})
                      {form.geometriaArquivoNome ? ` · ${form.geometriaArquivoNome}` : ''}
                    </span>
                    {linkedAxisTotalKm > 0 && (
                      <span className="font-mono-tabular text-emerald-800">
                        Extensão contínua: {linkedAxisTotalKm.toFixed(3).replace('.', ',')} km
                      </span>
                    )}
                  </div>
                  <div className="max-h-48 space-y-1.5 overflow-y-auto">
                    {form.geometriaSegments.map((seg) => {
                      const isProj = isProjectGeometrySegment(seg);
                      const projName = seg.rawAttributes?._kml_name || seg.sreCode || seg.rodovia;
                      return (
                        <div
                          key={seg.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            {isProj ? (
                              <div className="flex flex-wrap items-baseline gap-x-2">
                                <span className="font-bold text-slate-950">{projName}</span>
                                <span className="text-[11px] font-semibold text-emerald-800">
                                  (Projeto KML/KMZ)
                                </span>
                                {seg.extensao && (
                                  <span className="font-mono-tabular text-[11px] font-semibold text-slate-600">
                                    ({seg.extensao})
                                  </span>
                                )}
                              </div>
                            ) : (
                              <>
                                <div className="flex flex-wrap items-baseline gap-x-2">
                                  <span className="font-mono-tabular font-bold text-slate-950">
                                    SRE {seg.sreCode}
                                  </span>
                                  <span className="font-bold text-red-700">{seg.rodovia}</span>
                                  {seg.extensao && (
                                    <span className="font-mono-tabular text-[11px] font-semibold text-slate-600">
                                      ({seg.extensao})
                                    </span>
                                  )}
                                </div>
                                <div className="truncate text-[11px] font-medium text-slate-700">
                                  {seg.localInicio} → {seg.localFim}
                                </div>
                              </>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => toggleLinkedSegment(seg)}
                            aria-label={`Remover trecho ${seg.sreCode}`}
                            className="flex min-h-[34px] min-w-[34px] shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:border-red-300 hover:bg-red-50 hover:text-red-800"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* 4. Divisão de Lotes por Km (Opcional) */}
            <section className="rounded-2xl border border-slate-300 bg-white p-4 shadow-sm sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    4. Divisão de Lotes por Km (Opcional)
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Ignora o campo Lote da seção 1 e carimba automaticamente na foto e na vistoria o
                    lote correspondente ao Km calculado
                    {linkedAxisTotalKm > 0
                      ? ` (eixo total: ${linkedAxisTotalKm.toFixed(3).replace('.', ',')} km)`
                      : ''}
                    .
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleAddLoteFaixa}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border-2 border-slate-900 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-slate-100"
                >
                  <Plus className="h-4 w-4 text-amber-600" aria-hidden="true" />
                  <span>Adicionar Faixa de Lote</span>
                </button>
              </div>

              {form.lotesFaixas.length === 0 ? (
                <p className="mt-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                  Nenhuma faixa cadastrada. Se a obra tiver múltiplos lotes (ex: Lote 1: 0 a 22.5 |
                  Lote 2: 22.5 a 42), adicione as faixas aqui.
                </p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {form.lotesFaixas.map((row, index) => (
                    <div
                      key={row.id}
                      className="grid grid-cols-12 items-end gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5"
                    >
                      <div className="col-span-12 sm:col-span-4">
                        <label
                          htmlFor={`lote-nome-${row.id}`}
                          className="mb-1 block text-[11px] font-semibold text-slate-700"
                        >
                          Lote #{index + 1}
                        </label>
                        <input
                          id={`lote-nome-${row.id}`}
                          type="text"
                          placeholder="Ex: Lote 1"
                          value={row.nome}
                          onChange={(e) => handleUpdateLoteFaixa(row.id, 'nome', e.target.value)}
                          className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-950 focus:border-slate-950 focus:outline-none"
                        />
                      </div>

                      <div className="col-span-5 sm:col-span-3">
                        <label
                          htmlFor={`lote-inicio-${row.id}`}
                          className="mb-1 block text-[11px] font-semibold text-slate-700"
                        >
                          Km Início
                        </label>
                        <input
                          id={`lote-inicio-${row.id}`}
                          type="text"
                          inputMode="decimal"
                          placeholder="0.000"
                          value={row.kmInicio}
                          onChange={(e) => handleUpdateLoteFaixa(row.id, 'kmInicio', e.target.value)}
                          className="font-mono-tabular min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-950 focus:border-slate-950 focus:outline-none"
                        />
                      </div>

                      <div className="col-span-5 sm:col-span-3">
                        <label
                          htmlFor={`lote-fim-${row.id}`}
                          className="mb-1 block text-[11px] font-semibold text-slate-700"
                        >
                          Km Fim
                        </label>
                        <input
                          id={`lote-fim-${row.id}`}
                          type="text"
                          inputMode="decimal"
                          placeholder="22.500"
                          value={row.kmFim}
                          onChange={(e) => handleUpdateLoteFaixa(row.id, 'kmFim', e.target.value)}
                          className="font-mono-tabular min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-950 focus:border-slate-950 focus:outline-none"
                        />
                      </div>

                      <div className="col-span-2 flex justify-end">
                        <button
                          type="button"
                          onClick={() => handleRemoveLoteFaixa(row.id)}
                          aria-label={`Remover faixa ${row.nome || index + 1}`}
                          className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-lg border border-red-200 bg-white text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <button
              type="submit"
              disabled={isSaving}
              className="flex min-h-[58px] w-full items-center justify-center gap-2 rounded-2xl bg-slate-950 px-6 py-4 text-base font-bold text-white shadow-lg transition-colors hover:bg-slate-800 disabled:opacity-60"
            >
              {isSaving ? (
                <Loader2 className="h-5 w-5 animate-spin text-amber-400" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-5 w-5 text-amber-400" aria-hidden="true" />
              )}
              <span>{form.id ? 'Salvar Alterações da Obra' : 'Cadastrar Obra'}</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  // --- List & Backup View ---
  return (
    <div className="h-full overflow-y-auto bg-slate-50 px-3 py-4 pb-24 sm:px-6 sm:py-6">
      <div className="mx-auto max-w-6xl">
        {/* Top Action Bar */}
        <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">
              Banco de Dados de Obras
            </h1>
            <p className="mt-0.5 text-xs text-slate-600 sm:text-sm">
              {obras.length} {obras.length === 1 ? 'obra cadastrada' : 'obras cadastradas'} ·
              Armazenamento 100% offline
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={openNewForm}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-amber-700 active:scale-[0.98] sm:text-sm whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Nova Obra</span>
            </button>

            <button
              type="button"
              onClick={handleExportBackup}
              disabled={isExportingBackup}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-900 shadow-sm hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap"
            >
              {isExportingBackup ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4 text-slate-700" aria-hidden="true" />
              )}
              <span>Exportar Backup (.json)</span>
            </button>

            <input
              ref={backupFileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportBackup}
              className="hidden"
              aria-label="Importar arquivo de backup JSON"
            />
            <button
              type="button"
              onClick={() => backupFileInputRef.current?.click()}
              disabled={isImportingBackup}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-900 shadow-sm hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap"
            >
              {isImportingBackup ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Upload className="h-4 w-4 text-slate-700" aria-hidden="true" />
              )}
              <span>Importar Backup</span>
            </button>
          </div>
        </div>

        {feedback && (
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            className={`mt-4 flex items-center justify-between gap-3 rounded-xl border p-3.5 text-xs font-semibold sm:text-sm ${
              feedback.type === 'error'
                ? 'border-red-300 bg-red-50 text-red-950'
                : 'border-emerald-300 bg-emerald-50 text-emerald-950'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg hover:bg-black/5"
              aria-label="Fechar mensagem"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {obras.length > 0 && (
          <div className="mt-4">
            <div className="relative max-w-md">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar obra, rodovia, trecho, lote, SRE ou fiscal..."
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-950 placeholder:text-slate-400 focus:border-slate-950 focus:outline-none"
              />
            </div>
          </div>
        )}

        {obras.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-slate-300 bg-white p-8 text-center shadow-sm">
            <Building2 className="mx-auto h-10 w-10 text-slate-400" aria-hidden="true" />
            <p className="mt-3 text-base font-bold text-slate-950">
              Nenhuma obra cadastrada no aparelho
            </p>
            <p className="mx-auto mt-1.5 max-w-lg text-sm text-slate-600">
              Cadastre suas obras com contrato, empresa executora, fiscal responsável e traçado
              (.kmz/.kml/.geojson) para preenchimento automático nas vistorias, fotos e relatórios
              PDF.
            </p>
            <button
              type="button"
              onClick={openNewForm}
              className="mt-5 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-amber-700"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Cadastrar Primeira Obra</span>
            </button>
          </div>
        ) : filteredObras.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-slate-300 bg-white p-6 text-center text-sm text-slate-600">
            Nenhuma obra encontrada para &ldquo;{searchTerm}&rdquo;.
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
            {filteredObras.map((obra) => {
              const isActive = obra.id === activeObraId;
              const sitColor =
                obra.situacao === 'Em andamento'
                  ? 'text-emerald-800'
                  : obra.situacao === 'Paralisada'
                  ? 'text-red-800'
                  : obra.situacao === 'Concluída'
                  ? 'text-blue-800'
                  : 'text-amber-800';

              return (
                <article
                  key={obra.id}
                  className={`flex flex-col justify-between rounded-2xl border-2 bg-white p-4 shadow-sm sm:p-5 ${
                    isActive ? 'border-amber-600' : 'border-slate-300'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-bold">
                          <span className="font-mono-tabular text-amber-800">
                            {obra.rodovia || 'Sem rodovia'}
                          </span>
                          {obra.lote && (
                            <>
                              <span aria-hidden="true" className="text-slate-400">
                                ·
                              </span>
                              <span className="text-slate-800">{obra.lote}</span>
                            </>
                          )}
                          <span aria-hidden="true" className="text-slate-400">
                            ·
                          </span>
                          <span className={sitColor}>{obra.situacao}</span>
                        </div>
                        <h2 className="mt-1 text-base font-bold leading-snug text-slate-950">
                          {obra.nome}
                        </h2>
                        {obra.trecho && (
                          <p className="mt-0.5 text-xs font-semibold text-slate-600">
                            Trecho: {obra.trecho}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => onSelectActiveObra(isActive ? null : obra.id)}
                        className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                          isActive
                            ? 'border-amber-600 bg-amber-600 text-white'
                            : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <Star
                          className={`h-3.5 w-3.5 ${isActive ? 'fill-white' : ''}`}
                          aria-hidden="true"
                        />
                        <span>{isActive ? 'Obra Ativa' : 'Ativar'}</span>
                      </button>
                    </div>

                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-slate-100 pt-3 text-xs">
                      <div>
                        <dt className="font-semibold text-slate-500">Contrato / Edital</dt>
                        <dd className="font-mono-tabular font-bold text-slate-900">
                          {obra.numeroContrato || '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-slate-500">Extensão / SRE</dt>
                        <dd className="font-mono-tabular truncate font-bold text-slate-900">
                          {obra.extensaoKm || '—'}
                          {obra.sreReferencias ? ` · ${obra.sreReferencias}` : ''}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-slate-500">Empresa Executora</dt>
                        <dd className="truncate font-semibold text-slate-900">
                          {obra.empresaExecutora || '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-slate-500">Fiscal Responsável</dt>
                        <dd className="truncate font-semibold text-slate-900">
                          {obra.fiscalResponsavel || '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-slate-500">Início (OS) → Término</dt>
                        <dd className="font-mono-tabular font-semibold text-slate-800">
                          {formatDateBr(obra.dataInicio)} →{' '}
                          {formatDateBr(obra.dataTerminoPrevisto)}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-slate-500">Geometria / Estaqueamento</dt>
                        <dd className="flex items-center gap-1 font-semibold text-slate-800">
                          <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                          <span className="truncate">
                            {obra.geometriaSegments && obra.geometriaSegments.length > 0
                              ? `${obra.geometriaSegments.length} trecho(s)`
                              : 'Sem geometria'}
                            {toKmDecimal(obra.kmFimObra) !== null
                              ? ` · Km ${(toKmDecimal(obra.kmInicialReferencia) ?? toKmDecimal(obra.kmInicioObra) ?? 0).toFixed(3)}→${toKmDecimal(obra.kmFimObra)!.toFixed(3)}`
                              : ''}
                            {obra.kmOffsetAjuste
                              ? ` · Ajuste ${obra.kmOffsetAjuste > 0 ? '+' : ''}${obra.kmOffsetAjuste.toFixed(3)} km`
                              : ''}
                            {obra.inverterEstaqueamento ? ' · Sentido invertido' : ''}
                          </span>
                        </dd>
                      </div>
                      {obra.lotesFaixas && obra.lotesFaixas.length > 0 && (
                        <div className="col-span-2">
                          <dt className="font-semibold text-slate-500">Divisão de Lotes por Km</dt>
                          <dd className="font-mono-tabular font-semibold text-slate-800">
                            {obra.lotesFaixas
                              .map((f) => {
                                const ini = toKmDecimal(f.kmInicio);
                                const fim = toKmDecimal(f.kmFim);
                                return `${f.nome}: Km ${ini !== null ? ini.toFixed(3) : f.kmInicio}–${fim !== null ? fim.toFixed(3) : f.kmFim}`;
                              })
                              .join(' | ')}
                          </dd>
                        </div>
                      )}
                    </dl>
                  </div>

                  {/* Card Actions */}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => onStartInspectionForObra(obra.id)}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-slate-950 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
                      >
                        <ClipboardPlus className="h-4 w-4 text-amber-400" aria-hidden="true" />
                        <span>Vistoriar</span>
                      </button>

                      {onViewObraOnMap &&
                        ((obra.geometriaSegments && obra.geometriaSegments.length > 0) ||
                          obra.sreReferencias) && (
                          <button
                            type="button"
                            onClick={() => onViewObraOnMap(obra.id)}
                            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
                          >
                            <MapIcon className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                            <span>Ver no Mapa</span>
                          </button>
                        )}

                      <button
                        type="button"
                        onClick={() => openEditForm(obra)}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Editar</span>
                      </button>
                    </div>

                    {confirmDeleteId === obra.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteObra(obra.id);
                            setConfirmDeleteId(null);
                          }}
                          className="min-h-[38px] rounded-lg bg-red-700 px-2.5 py-1 text-xs font-bold text-white hover:bg-red-800"
                        >
                          Confirmar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(obra.id)}
                        className="inline-flex min-h-[42px] items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-600 hover:bg-red-50 hover:text-red-800"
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
        )}
      </div>
    </div>
  );
}
