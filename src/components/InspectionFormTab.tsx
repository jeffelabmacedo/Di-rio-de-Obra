import {
  AlertTriangle,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  Crosshair,
  ImagePlus,
  Loader2,
  OctagonAlert,
  RefreshCw,
  Route,
  Save,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  VISTORIA_CATEGORIAS,
  VISTORIA_STATUSES,
  type GpsPosition,
  type MatchedSegment,
  type ObraRecord,
  type RoadSegment,
  type VistoriaCategoria,
  type VistoriaRecord,
  type VistoriaStatus,
} from '../types';
import { readPhotoExif } from '../utils/exifReader';
import {
  calculateObraProportionalKm,
  findMatchingObra,
  parseKmValueInput,
  resolveLoteByKm,
  resolveObraLinkedSegments,
  type CalculatedKmResult,
} from '../utils/geoParser';
import { applyTechnicalFooterToDataUrl, compressImageFile } from '../utils/imageCompress';
import { loadDraftMeta, saveDraftMeta } from '../utils/storage';

interface InspectionFormTabProps {
  gpsPosition: GpsPosition | null;
  matchedSegment: MatchedSegment | null;
  segments: RoadSegment[];
  obras: ObraRecord[];
  activeObraId: string | null;
  onSaveVistoria: (record: VistoriaRecord) => Promise<void>;
  onUpdatePosition: (pos: GpsPosition) => void;
  onSavedNavigateToRecords: () => void;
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

function resolveTargetSegmentsForObra(
  obra: ObraRecord | null,
  networkSegments: RoadSegment[]
): { segments: RoadSegment[]; missingObraGeom: boolean } {
  if (obra) {
    const linked = resolveObraLinkedSegments(obra, networkSegments);
    if (linked.length > 0) {
      return { segments: linked, missingObraGeom: false };
    }
    return { segments: [], missingObraGeom: true };
  }
  return { segments: networkSegments, missingObraGeom: false };
}

function getCurrentPositionPromise(timeoutMs = 7000): Promise<GpsPosition | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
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

export function InspectionFormTab({
  gpsPosition,
  matchedSegment,
  segments,
  obras,
  activeObraId,
  onSaveVistoria,
  onUpdatePosition,
  onSavedNavigateToRecords,
}: InspectionFormTabProps) {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const isProcessingPhotoRef = useRef<boolean>(false);

  const initialDraft = loadDraftMeta();

  const [data, setData] = useState<string>(getTodayDateString);
  const [hora, setHora] = useState<string>(getCurrentTimeString);
  const [latitude, setLatitude] = useState<string>(
    gpsPosition ? gpsPosition.lat.toFixed(6) : ''
  );
  const [longitude, setLongitude] = useState<string>(
    gpsPosition ? gpsPosition.lng.toFixed(6) : ''
  );

  // Linked Obra fields
  const [obraId, setObraId] = useState<string>('');
  const [nomeObra, setNomeObra] = useState<string>('');
  const [lote, setLote] = useState<string>('');
  const [fiscalResponsavel, setFiscalResponsavel] = useState<string>('');
  const [obraMatchHint, setObraMatchHint] = useState<string | null>(null);
  const [manualObraOverride, setManualObraOverride] = useState<boolean>(false);

  const [trechoSre, setTrechoSre] = useState<string>(
    matchedSegment?.segment.sreCode || initialDraft.trechoSre || ''
  );
  const [rodovia, setRodovia] = useState<string>(
    matchedSegment?.segment.rodovia && matchedSegment.segment.rodovia !== 'Rodovia não informada'
      ? matchedSegment.segment.rodovia
      : ''
  );
  const [trecho, setTrecho] = useState<string>('');
  const [estacaKm, setEstacaKm] = useState<string>(initialDraft.estacaKm || '');
  const [manualKmOverride, setManualKmOverride] = useState<boolean>(false);
  const [manualLoteOverride, setManualLoteOverride] = useState<boolean>(false);
  const [kmDiagnostics, setKmDiagnostics] = useState<CalculatedKmResult | null>(null);
  const [kmDiagWarning, setKmDiagWarning] = useState<string | null>(null);
  const [autoLoteMatch, setAutoLoteMatch] = useState<string | null>(null);
  const [photoSourceHint, setPhotoSourceHint] = useState<string | null>(null);

  const [categoria, setCategoria] = useState<VistoriaCategoria>('Pavimento');
  const [status, setStatus] = useState<VistoriaStatus>('Conforme');
  const [observacoes, setObservacoes] = useState<string>('');

  const [rawFotoDataUrl, setRawFotoDataUrl] = useState<string | undefined>(undefined);
  const [fotoDataUrl, setFotoDataUrl] = useState<string | undefined>(undefined);
  const [fotoTamanhoKb, setFotoTamanhoKb] = useState<number | undefined>(undefined);

  const [isCompressingPhoto, setIsCompressingPhoto] = useState(false);
  const [isUpdatingGps, setIsUpdatingGps] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const resolveEffectiveLoteForObra = (
    targetObra: ObraRecord | null | undefined,
    kmValue: number | null,
    fallbackLote: string,
    allowAutoOverride = true
  ): { effectiveLote: string; matchedRangeLote: string | null } => {
    const matchedRangeLote =
      targetObra && kmValue !== null && Number.isFinite(kmValue)
        ? resolveLoteByKm(targetObra, kmValue)
        : null;

    if (allowAutoOverride && matchedRangeLote) {
      return { effectiveLote: matchedRangeLote, matchedRangeLote };
    }

    return {
      effectiveLote: fallbackLote,
      matchedRangeLote,
    };
  };

  const restampExistingPhoto = async (overrides: {
    nomeObra?: string;
    lote?: string;
    rodovia?: string;
    trecho?: string;
    estacaKm?: string;
    latitude?: string;
    longitude?: string;
    data?: string;
    hora?: string;
  }) => {
    if (!rawFotoDataUrl) return;
    try {
      const stamped = await applyTechnicalFooterToDataUrl(rawFotoDataUrl, {
        nomeObra: overrides.nomeObra ?? nomeObra,
        lote: overrides.lote ?? lote,
        rodovia: overrides.rodovia ?? rodovia,
        trecho: overrides.trecho ?? trecho,
        estacaKm: overrides.estacaKm ?? estacaKm,
        latitude: overrides.latitude ?? latitude,
        longitude: overrides.longitude ?? longitude,
        data: overrides.data ?? data,
        hora: overrides.hora ?? hora,
      });
      setFotoDataUrl(stamped.dataUrl);
      setFotoTamanhoKb(stamped.sizeKb);
    } catch {
      // Keep existing photo if re-stamping fails
    }
  };

  const applyObraFields = (
    obra: ObraRecord | null,
    hint: string | null,
    currentKmNum: number | null = null
  ) => {
    if (!obra) {
      setObraId('');
      setNomeObra('');
      setLote('');
      setAutoLoteMatch(null);
      setFiscalResponsavel('');
      setTrecho('');
      setObraMatchHint(null);
      return;
    }
    const matchedByKm =
      currentKmNum !== null && Number.isFinite(currentKmNum)
        ? resolveLoteByKm(obra, currentKmNum)
        : null;
    setObraId(obra.id);
    setNomeObra(obra.nome);
    setLote(matchedByKm || obra.lote);
    setAutoLoteMatch(matchedByKm);
    setFiscalResponsavel(obra.fiscalResponsavel);
    setTrecho(obra.trecho || '');
    if (obra.rodovia) setRodovia(obra.rodovia);
    if (obra.sreReferencias && !trechoSre) {
      const firstSre = obra.sreReferencias.split(/[,;\n]+/)[0]?.trim();
      if (firstSre) setTrechoSre(firstSre);
    }
    setObraMatchHint(hint);
  };

  const runKmCalculationForObra = (
    targetObra: ObraRecord | null,
    latNum: number,
    lngNum: number
  ): { kmRes: CalculatedKmResult; resolvedLote: string; matchedRangeLote: string | null } | null => {
    const { segments: targetSegs, missingObraGeom } = resolveTargetSegmentsForObra(
      targetObra,
      segments
    );

    if (missingObraGeom && targetObra) {
      setKmDiagnostics(null);
      setKmDiagWarning(
        `A Obra "${targetObra.nome}" não possui arquivo (.kmz/.geojson) ou código SRE vinculado. Vincule o traçado no cadastro da Obra para calcular o Km.`
      );
      return null;
    }

    if (targetSegs.length === 0) {
      setKmDiagnostics(null);
      setKmDiagWarning(
        'Nenhuma geometria disponível. Carregue uma malha no Mapa ou vincule um arquivo na Obra.'
      );
      return null;
    }

    const kmRes = calculateObraProportionalKm(targetObra, latNum, lngNum, targetSegs);

    if (!kmRes) {
      setKmDiagnostics(null);
      setAutoLoteMatch(null);
      setKmDiagWarning('Não foi possível projetar as coordenadas sobre o traçado da Obra.');
      return null;
    }

    const matchedLote = resolveLoteByKm(targetObra, kmRes.totalKm);
    const resolvedLote = matchedLote || targetObra?.lote || '';
    if (matchedLote) {
      setLote(matchedLote);
      setAutoLoteMatch(matchedLote);
    } else {
      setAutoLoteMatch(null);
      if (targetObra) {
        setLote(targetObra.lote);
      }
    }

    setKmDiagWarning(null);
    setKmDiagnostics(kmRes);
    setEstacaKm(kmRes.formattedKm);
    if (kmRes.sreCode) setTrechoSre(kmRes.sreCode);
    if (kmRes.rodovia && kmRes.rodovia !== 'Rodovia não informada' && !targetObra?.rodovia) {
      setRodovia(kmRes.rodovia);
    }
    return { kmRes, resolvedLote, matchedRangeLote: matchedLote };
  };

  // Sync GPS coordinates from Map when updated
  useEffect(() => {
    if (gpsPosition) {
      setLatitude(gpsPosition.lat.toFixed(6));
      setLongitude(gpsPosition.lng.toFixed(6));
    }
  }, [gpsPosition]);

  // Sync SRE segment from Map without overriding Obra's configured rodovia
  useEffect(() => {
    if (matchedSegment) {
      setTrechoSre(matchedSegment.segment.sreCode);
      const currentObra =
        (obraId ? obras.find((o) => o.id === obraId) : null) ||
        (activeObraId ? obras.find((o) => o.id === activeObraId) : null);
      if (
        !currentObra?.rodovia &&
        matchedSegment.segment.rodovia !== 'Rodovia não informada'
      ) {
        setRodovia(matchedSegment.segment.rodovia);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchedSegment]);

  const prevActiveObraIdRef = useRef<string | null>(activeObraId);

  // Priority: Active Obra in top bar (or GPS-detected Obra when no Active Obra is selected),
  // and immediately recalculate Km & Lote when coordinates are available
  useEffect(() => {
    const activeObraChanged = prevActiveObraIdRef.current !== activeObraId;
    if (activeObraChanged) {
      prevActiveObraIdRef.current = activeObraId;
      setManualObraOverride(false);
      setManualKmOverride(false);
      setManualLoteOverride(false);
    }

    if (isProcessingPhotoRef.current) return;
    if (obras.length === 0) return;

    const latNum = latitude.trim() !== '' ? Number(latitude.replace(',', '.')) : null;
    const lngNum = longitude.trim() !== '' ? Number(longitude.replace(',', '.')) : null;
    const validLat = latNum !== null && Number.isFinite(latNum) ? latNum : null;
    const validLng = lngNum !== null && Number.isFinite(lngNum) ? lngNum : null;
    const currentKmNum = parseKmValueInput(estacaKm);

    let resolvedObra: ObraRecord | null = null;
    if (!activeObraChanged && manualObraOverride) {
      resolvedObra = obraId ? obras.find((o) => o.id === obraId) || null : null;
    } else {
      const match = findMatchingObra(obras, activeObraId, validLat, validLng, segments, 500);
      if (match) {
        resolvedObra = match.obra;
        const hint =
          match.source === 'gps' && typeof match.distanceMeters === 'number'
            ? `Obra detectada pelo GPS (${Math.round(match.distanceMeters)} m do traçado)`
            : typeof match.distanceMeters === 'number'
            ? `Obra Ativa (${Math.round(match.distanceMeters)} m do traçado)`
            : 'Preenchida pela Obra Ativa selecionada';
        applyObraFields(match.obra, hint, currentKmNum);
      } else if (!activeObraChanged && obraId && obras.some((o) => o.id === obraId)) {
        resolvedObra = obras.find((o) => o.id === obraId) || null;
      } else {
        applyObraFields(null, null);
      }
    }

    if ((activeObraChanged || !manualKmOverride) && validLat !== null && validLng !== null) {
      runKmCalculationForObra(resolvedObra, validLat, validLng);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [obras, activeObraId, gpsPosition, segments, manualObraOverride]);

  // Reactive guarantee: whenever Obra, calculated/manual Km, or override flags change,
  // Lote Identificado always evaluates Divisão de Lotes por Km first (overriding Obra static Lote)
  useEffect(() => {
    if (manualLoteOverride) return;
    const activeOrSelectedObra =
      (obraId ? obras.find((o) => o.id === obraId) : null) ||
      (activeObraId ? obras.find((o) => o.id === activeObraId) : null);
    if (!activeOrSelectedObra) {
      setAutoLoteMatch(null);
      return;
    }

    const currentKmNum = manualKmOverride
      ? parseKmValueInput(estacaKm)
      : (kmDiagnostics?.totalKm ?? parseKmValueInput(estacaKm));

    if (currentKmNum !== null && Number.isFinite(currentKmNum)) {
      const matched = resolveLoteByKm(activeOrSelectedObra, currentKmNum);
      if (matched) {
        setLote(matched);
        setAutoLoteMatch(matched);
        return;
      }
    }

    setAutoLoteMatch(null);
    setLote(activeOrSelectedObra.lote);
  }, [obras, obraId, activeObraId, estacaKm, kmDiagnostics, manualKmOverride, manualLoteOverride]);

  // Re-stamp technical footer whenever user edits metadata after taking/selecting a photo
  useEffect(() => {
    if (!rawFotoDataUrl || isProcessingPhotoRef.current) return;
    let cancelled = false;

    async function stamp() {
      if (!rawFotoDataUrl) return;
      const activeOrSelectedObra =
        (obraId ? obras.find((o) => o.id === obraId) : null) ||
        (activeObraId ? obras.find((o) => o.id === activeObraId) : null);
      const kmDecimal = manualKmOverride
        ? parseKmValueInput(estacaKm)
        : (kmDiagnostics?.totalKm ?? parseKmValueInput(estacaKm));
      const { effectiveLote: loteFinal } = resolveEffectiveLoteForObra(
        activeOrSelectedObra,
        kmDecimal,
        lote,
        !manualLoteOverride
      );

      try {
        const stamped = await applyTechnicalFooterToDataUrl(rawFotoDataUrl, {
          nomeObra,
          lote: loteFinal,
          rodovia,
          trecho,
          estacaKm,
          latitude,
          longitude,
          data,
          hora,
        });
        if (!cancelled) {
          setFotoDataUrl(stamped.dataUrl);
          setFotoTamanhoKb(stamped.sizeKb);
        }
      } catch {
        // Keep previous stamped photo if canvas fails
      }
    }

    const timer = setTimeout(stamp, 140);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    rawFotoDataUrl,
    nomeObra,
    lote,
    rodovia,
    trecho,
    estacaKm,
    latitude,
    longitude,
    data,
    hora,
    obraId,
    activeObraId,
    obras,
    kmDiagnostics,
    manualKmOverride,
    manualLoteOverride,
  ]);

  // Persist quick draft SRE/Estaca in localStorage
  useEffect(() => {
    saveDraftMeta({ trechoSre, estacaKm });
  }, [trechoSre, estacaKm]);

  const handleSelectObraDropdown = (selectedId: string) => {
    setManualObraOverride(true);
    setManualKmOverride(false);
    setManualLoteOverride(false);
    const latNum = latitude.trim() !== '' ? Number(latitude.replace(',', '.')) : null;
    const lngNum = longitude.trim() !== '' ? Number(longitude.replace(',', '.')) : null;
    const hasValidCoords =
      latNum !== null && lngNum !== null && Number.isFinite(latNum) && Number.isFinite(lngNum);

    if (!selectedId) {
      applyObraFields(null, null);
      if (hasValidCoords) {
        const calc = runKmCalculationForObra(null, latNum as number, lngNum as number);
        if (calc && rawFotoDataUrl) {
          void restampExistingPhoto({
            nomeObra: '',
            lote: '',
            trecho: '',
            estacaKm: calc.kmRes.formattedKm,
            rodovia:
              calc.kmRes.rodovia && calc.kmRes.rodovia !== 'Rodovia não informada'
                ? calc.kmRes.rodovia
                : rodovia,
          });
        }
      } else {
        setKmDiagnostics(null);
        setKmDiagWarning(null);
      }
      return;
    }

    const found = obras.find((o) => o.id === selectedId) || null;
    const currentKmNum = parseKmValueInput(estacaKm);
    applyObraFields(found, found ? 'Selecionada manualmente' : null, currentKmNum);

    // Recalculate Km & Lote immediately using ONLY this Obra's geometry, Km Inicial de Referência & direction
    if (found && hasValidCoords) {
      const calc = runKmCalculationForObra(found, latNum as number, lngNum as number);
      if (calc && rawFotoDataUrl) {
        void restampExistingPhoto({
          nomeObra: found.nome,
          lote: calc.resolvedLote,
          rodovia: found.rodovia || calc.kmRes.rodovia || rodovia,
          trecho: found.trecho || '',
          estacaKm: calc.kmRes.formattedKm,
        });
      }
    }
  };

  const handleRecalculateKmFromCoords = () => {
    setManualKmOverride(false);
    setManualLoteOverride(false);
    const latNum = latitude.trim() !== '' ? Number(latitude.replace(',', '.')) : null;
    const lngNum = longitude.trim() !== '' ? Number(longitude.replace(',', '.')) : null;
    if (latNum === null || lngNum === null || !Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
      setFeedback({
        type: 'error',
        text: 'Informe Latitude e Longitude válidas (ou anexe uma foto com GPS) para recalcular o Km.',
      });
      return;
    }

    // Priority: manually chosen Obra in form -> Active Obra from top bar -> current Obra -> GPS detected Obra
    let targetObra: ObraRecord | null = null;
    if (manualObraOverride) {
      targetObra = obraId ? obras.find((o) => o.id === obraId) || null : null;
    } else if (activeObraId) {
      targetObra = obras.find((o) => o.id === activeObraId) || null;
    } else if (obraId) {
      targetObra = obras.find((o) => o.id === obraId) || null;
    } else {
      targetObra =
        findMatchingObra(obras, null, latNum, lngNum, segments, 500)?.obra || null;
    }

    const res = runKmCalculationForObra(targetObra, latNum, lngNum);
    if (!res) {
      if (targetObra && targetObra.id !== obraId) {
        applyObraFields(
          targetObra,
          targetObra.id === activeObraId ? 'Preenchida pela Obra Ativa selecionada' : 'Obra vinculada',
          parseKmValueInput(estacaKm)
        );
      }
      setFeedback({
        type: 'error',
        text: targetObra
          ? `A Obra "${targetObra.nome}" não possui traçado (.kmz/.geojson) ou SRE vinculado para calcular o Km.`
          : 'Carregue uma malha (.kmz/.kml/.geojson) no Mapa ou na Obra para calcular o Km.',
      });
      return;
    }

    if (targetObra && targetObra.id !== obraId) {
      applyObraFields(
        targetObra,
        targetObra.id === activeObraId ? 'Preenchida pela Obra Ativa selecionada' : 'Obra vinculada',
        res.kmRes.totalKm
      );
    }

    // Immediately re-stamp photo footer with the recalculated Km and resolved Lote (e.g. Lote 2)
    if (rawFotoDataUrl) {
      const nextNomeObra = targetObra ? targetObra.nome : nomeObra;
      const nextRodovia =
        targetObra?.rodovia ||
        (res.kmRes.rodovia && res.kmRes.rodovia !== 'Rodovia não informada'
          ? res.kmRes.rodovia
          : rodovia);
      void restampExistingPhoto({
        nomeObra: nextNomeObra,
        lote: res.resolvedLote,
        rodovia: nextRodovia,
        trecho: targetObra ? targetObra.trecho || '' : trecho,
        estacaKm: res.kmRes.formattedKm,
      });
    }

    setFeedback(null);
  };

  const handleRefreshGps = () => {
    if (!navigator.geolocation) {
      setFeedback({
        type: 'error',
        text: 'GPS indisponível neste dispositivo. Digite as coordenadas manualmente.',
      });
      return;
    }

    setIsUpdatingGps(true);
    setFeedback(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextPos: GpsPosition = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: Date.now(),
        };
        const nextLatStr = nextPos.lat.toFixed(6);
        const nextLngStr = nextPos.lng.toFixed(6);
        const nextData = getTodayDateString();
        const nextHora = getCurrentTimeString();

        onUpdatePosition(nextPos);
        setLatitude(nextLatStr);
        setLongitude(nextLngStr);
        setData(nextData);
        setHora(nextHora);
        setManualObraOverride(false);
        setManualKmOverride(false);
        setManualLoteOverride(false);

        const match = findMatchingObra(
          obras,
          activeObraId,
          nextPos.lat,
          nextPos.lng,
          segments,
          500
        );
        const resolvedObra = match?.obra || null;
        const calc = runKmCalculationForObra(resolvedObra, nextPos.lat, nextPos.lng);

        if (match) {
          applyObraFields(
            match.obra,
            match.source === 'gps' && typeof match.distanceMeters === 'number'
              ? `Obra detectada pelo GPS (${Math.round(match.distanceMeters)} m do traçado)`
              : typeof match.distanceMeters === 'number'
              ? `Obra Ativa (${Math.round(match.distanceMeters)} m do traçado)`
              : 'Preenchida pela Obra Ativa selecionada',
            calc?.kmRes.totalKm ?? null
          );
        }

        if (rawFotoDataUrl) {
          void restampExistingPhoto({
            nomeObra: resolvedObra?.nome || nomeObra,
            lote: calc ? calc.resolvedLote : resolvedObra?.lote || lote,
            rodovia:
              resolvedObra?.rodovia ||
              (calc?.kmRes.rodovia && calc.kmRes.rodovia !== 'Rodovia não informada'
                ? calc.kmRes.rodovia
                : rodovia),
            trecho: resolvedObra ? resolvedObra.trecho || '' : trecho,
            estacaKm: calc ? calc.kmRes.formattedKm : estacaKm,
            latitude: nextLatStr,
            longitude: nextLngStr,
            data: nextData,
            hora: nextHora,
          });
        }

        setIsUpdatingGps(false);
      },
      () => {
        setIsUpdatingGps(false);
        setFeedback({
          type: 'error',
          text: 'Não foi possível capturar o GPS agora. Verifique as permissões ou edite manualmente.',
        });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  /**
   * Photo pipeline (camera or gallery):
   * 1. Extract EXIF GPS & original date/time via exifr
   * 2. Fall back to device GPS if photo lacks EXIF GPS
   * 3. Identify Obra within 500m (or Active Obra)
   * 4. Project coordinates onto .kmz/.kml/.geojson trace via Turf (nearestPointOnLine + lineSlice) to compute Km XX+XXX and automatic Lote
   * 5. Compress image and stamp technical footer ONLY AFTER all values are filled
   */
  const handlePhotoChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    isProcessingPhotoRef.current = true;
    setIsCompressingPhoto(true);
    setFeedback(null);

    try {
      // 1. Read EXIF metadata from photo file
      const exif = await readPhotoExif(file);

      // 2. Resolve coordinates (EXIF first -> existing/device GPS fallback)
      let resolvedLat: number | null = exif.latitude;
      let resolvedLng: number | null = exif.longitude;
      let gpsOriginLabel = '';

      if (exif.hasGps && resolvedLat !== null && resolvedLng !== null) {
        gpsOriginLabel = 'GPS extraído dos metadados EXIF da foto';
      } else {
        const existingLat = latitude.trim() !== '' ? Number(latitude.replace(',', '.')) : null;
        const existingLng = longitude.trim() !== '' ? Number(longitude.replace(',', '.')) : null;

        if (
          existingLat !== null &&
          existingLng !== null &&
          Number.isFinite(existingLat) &&
          Number.isFinite(existingLng)
        ) {
          resolvedLat = existingLat;
          resolvedLng = existingLng;
          gpsOriginLabel = 'Foto sem EXIF · usado GPS atual do aparelho';
        } else if (gpsPosition) {
          resolvedLat = gpsPosition.lat;
          resolvedLng = gpsPosition.lng;
          gpsOriginLabel = 'Foto sem EXIF · usado último GPS do mapa';
        } else {
          const freshPos = await getCurrentPositionPromise(6000);
          if (freshPos) {
            resolvedLat = freshPos.lat;
            resolvedLng = freshPos.lng;
            onUpdatePosition(freshPos);
            gpsOriginLabel = 'Foto sem EXIF · capturado GPS atual do aparelho';
          } else {
            gpsOriginLabel = 'Foto sem EXIF e sinal GPS indisponível';
          }
        }
      }

      // 3. Resolve Date & Time (EXIF capture date/time first -> current form/device fallback)
      const nextData = exif.hasDate && exif.data ? exif.data : data || getTodayDateString();
      const nextHora = exif.hasDate && exif.hora ? exif.hora : hora || getCurrentTimeString();
      const nextLatStr = resolvedLat !== null ? resolvedLat.toFixed(6) : '';
      const nextLngStr = resolvedLng !== null ? resolvedLng.toFixed(6) : '';

      // 4. Resolve Obra with strict Active Obra priority (manual form override > Active Obra > GPS 500m)
      let resolvedObra: ObraRecord | null = null;
      let nextObraId = obraId;
      let nextNomeObra = nomeObra;
      let nextLote = lote;
      let nextFiscal = fiscalResponsavel;
      let nextRodovia = rodovia;
      let nextTrecho = trecho;
      let nextTrechoSre = trechoSre;

      if (manualObraOverride) {
        resolvedObra = obraId ? obras.find((o) => o.id === obraId) || null : null;
      } else if (obras.length > 0) {
        const match = findMatchingObra(
          obras,
          activeObraId,
          resolvedLat,
          resolvedLng,
          segments,
          500
        );
        if (match) {
          resolvedObra = match.obra;
          nextObraId = match.obra.id;
          nextNomeObra = match.obra.nome;
          nextLote = match.obra.lote;
          nextFiscal = match.obra.fiscalResponsavel;
          nextTrecho = match.obra.trecho || '';
          if (match.obra.rodovia) nextRodovia = match.obra.rodovia;
          if (match.obra.sreReferencias && !nextTrechoSre) {
            nextTrechoSre = match.obra.sreReferencias.split(/[,;\n]+/)[0]?.trim() || nextTrechoSre;
          }
          setObraMatchHint(
            match.source === 'gps' && typeof match.distanceMeters === 'number'
              ? `Obra detectada pelo GPS (${Math.round(match.distanceMeters)} m do traçado)`
              : typeof match.distanceMeters === 'number'
              ? `Obra Ativa (${Math.round(match.distanceMeters)} m do traçado)`
              : 'Preenchida pela Obra Ativa selecionada'
          );
        } else if (obraId) {
          resolvedObra = obras.find((o) => o.id === obraId) || null;
        }
      }

      // 5. Calculate Km exclusively on the resolved Obra's geometry, honoring inverterEstaqueamento & kmInicialReferencia
      let nextEstacaKm = estacaKm;
      let nextKmDiagnostics: CalculatedKmResult | null = null;
      let nextKmWarning: string | null = null;
      let nextAutoLoteMatch: string | null = null;

      if (resolvedLat !== null && resolvedLng !== null) {
        const { segments: targetSegs, missingObraGeom } = resolveTargetSegmentsForObra(
          resolvedObra,
          segments
        );
        if (missingObraGeom && resolvedObra) {
          nextKmWarning = `A Obra "${resolvedObra.nome}" não possui arquivo (.kmz/.geojson) ou código SRE vinculado. Vincule o traçado no cadastro da Obra para calcular o Km.`;
        } else if (targetSegs.length > 0) {
          const kmRes = calculateObraProportionalKm(
            resolvedObra,
            resolvedLat,
            resolvedLng,
            targetSegs
          );
          if (kmRes) {
            nextEstacaKm = kmRes.formattedKm;
            nextKmDiagnostics = kmRes;
            if (kmRes.sreCode) nextTrechoSre = kmRes.sreCode;
            if (!nextRodovia && kmRes.rodovia && kmRes.rodovia !== 'Rodovia não informada') {
              nextRodovia = kmRes.rodovia;
            }
            const matchedLote = resolveLoteByKm(resolvedObra, kmRes.totalKm);
            if (matchedLote) {
              nextLote = matchedLote;
              nextAutoLoteMatch = matchedLote;
            }
          }
        }
      }

      // Fallback check: ensure kmDecimal (from kmDiagnostics or formatted Km) resolves loteFinal BEFORE drawing canvas
      const kmDecimal = nextKmDiagnostics?.totalKm ?? parseKmValueInput(nextEstacaKm);
      const { effectiveLote: loteFinal, matchedRangeLote: finalAutoLote } =
        resolveEffectiveLoteForObra(resolvedObra, kmDecimal, nextLote, true);
      nextLote = loteFinal;
      nextAutoLoteMatch = finalAutoLote;

      // 6. Compress photo & draw canvas footer ONLY AFTER kmFormatado (nextEstacaKm) and loteFinal (nextLote) are computed
      const compressed = await compressImageFile(file, 1280, 0.8);
      const stamped = await applyTechnicalFooterToDataUrl(compressed.dataUrl, {
        nomeObra: nextNomeObra,
        lote: loteFinal,
        rodovia: nextRodovia,
        trecho: nextTrecho,
        estacaKm: nextEstacaKm,
        latitude: nextLatStr,
        longitude: nextLngStr,
        data: nextData,
        hora: nextHora,
      });

      // 7. Commit all resolved fields and stamped image atomically
      setManualKmOverride(false);
      setManualLoteOverride(false);
      setData(nextData);
      setHora(nextHora);
      setLatitude(nextLatStr);
      setLongitude(nextLngStr);
      setObraId(nextObraId);
      setNomeObra(nextNomeObra);
      setLote(loteFinal);
      setAutoLoteMatch(nextAutoLoteMatch);
      setFiscalResponsavel(nextFiscal);
      setRodovia(nextRodovia);
      setTrecho(nextTrecho);
      setTrechoSre(nextTrechoSre);
      setEstacaKm(nextEstacaKm);
      setKmDiagnostics(nextKmDiagnostics);
      setKmDiagWarning(nextKmWarning);
      setPhotoSourceHint(
        exif.hasDate
          ? `${gpsOriginLabel} · Data/hora original da foto`
          : gpsOriginLabel
      );
      setRawFotoDataUrl(compressed.dataUrl);
      setFotoDataUrl(stamped.dataUrl);
      setFotoTamanhoKb(stamped.sizeKb);

      isProcessingPhotoRef.current = false;
      if (resolvedLat !== null && resolvedLng !== null && exif.hasGps) {
        onUpdatePosition({
          lat: resolvedLat,
          lng: resolvedLng,
          timestamp: Date.now(),
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao processar a foto.',
      });
    } finally {
      isProcessingPhotoRef.current = false;
      setIsCompressingPhoto(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const parsedLat = latitude.trim() !== '' ? Number(latitude.replace(',', '.')) : null;
    const parsedLng = longitude.trim() !== '' ? Number(longitude.replace(',', '.')) : null;

    if (
      (parsedLat !== null && Number.isNaN(parsedLat)) ||
      (parsedLng !== null && Number.isNaN(parsedLng))
    ) {
      setFeedback({
        type: 'error',
        text: 'Latitude ou Longitude inválida. Use formato decimal (ex: -26.310500).',
      });
      return;
    }

    setIsSaving(true);
    try {
      const currentObra =
        (obraId ? obras.find((o) => o.id === obraId) : null) ||
        (activeObraId ? obras.find((o) => o.id === activeObraId) : null);
      const effectiveKmNum = manualKmOverride
        ? parseKmValueInput(estacaKm)
        : (kmDiagnostics?.totalKm ?? parseKmValueInput(estacaKm));
      const { effectiveLote } = resolveEffectiveLoteForObra(
        currentObra,
        effectiveKmNum,
        lote.trim(),
        !manualLoteOverride
      );

      let finalPhotoUrl = fotoDataUrl;
      let finalPhotoKb = fotoTamanhoKb;
      if (rawFotoDataUrl) {
        const stamped = await applyTechnicalFooterToDataUrl(rawFotoDataUrl, {
          nomeObra,
          lote: effectiveLote,
          rodovia,
          trecho,
          estacaKm,
          latitude,
          longitude,
          data,
          hora,
        });
        finalPhotoUrl = stamped.dataUrl;
        finalPhotoKb = stamped.sizeKb;
      }

      const record: VistoriaRecord = {
        id:
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        data: data || getTodayDateString(),
        hora: hora || getCurrentTimeString(),
        latitude: parsedLat,
        longitude: parsedLng,
        obraId: obraId || undefined,
        nomeObra: nomeObra.trim() || undefined,
        lote: effectiveLote.trim() || undefined,
        fiscalResponsavel: fiscalResponsavel.trim() || undefined,
        trechoSre: trechoSre.trim() || 'Não informado',
        rodovia: rodovia.trim() || undefined,
        trecho: trecho.trim() || undefined,
        estacaKm: estacaKm.trim(),
        categoria,
        status,
        observacoes: observacoes.trim(),
        fotoDataUrl: finalPhotoUrl,
        fotoTamanhoKb: finalPhotoKb,
        createdAt: Date.now(),
      };

      await onSaveVistoria(record);

      // Reset transient fields for rapid next field point capture
      setEstacaKm('');
      setManualKmOverride(false);
      setManualLoteOverride(false);
      setKmDiagnostics(null);
      setKmDiagWarning(null);
      setAutoLoteMatch(null);
      setPhotoSourceHint(null);
      setObservacoes('');
      setRawFotoDataUrl(undefined);
      setFotoDataUrl(undefined);
      setFotoTamanhoKb(undefined);
      setData(getTodayDateString());
      setHora(getCurrentTimeString());

      setFeedback({
        type: 'success',
        text: 'Vistoria salva offline com sucesso no aparelho.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao salvar vistoria localmente.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50 px-3 py-4 pb-24 sm:px-6 sm:py-6">
      <div className="mx-auto max-w-5xl">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">
              Nova Vistoria em Campo
            </h1>
            <p className="mt-0.5 text-xs text-slate-600 sm:text-sm">
              Leitura automática de GPS (EXIF da foto ou aparelho) + Km no traçado
            </p>
          </div>

          <button
            type="button"
            onClick={handleRefreshGps}
            disabled={isUpdatingGps}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-900 shadow-sm transition-colors hover:bg-slate-100 active:scale-[0.98] whitespace-nowrap"
          >
            {isUpdatingGps ? (
              <Loader2 className="h-4 w-4 animate-spin text-amber-600" aria-hidden="true" />
            ) : (
              <Crosshair className="h-4 w-4 text-amber-600" aria-hidden="true" />
            )}
            <span>{isUpdatingGps ? 'Atualizando...' : 'Atualizar GPS & Hora'}</span>
          </button>
        </div>

        {feedback && (
          <div
            role="status"
            className={`mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 text-sm font-semibold ${
              feedback.type === 'success'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                : 'border-red-300 bg-red-50 text-red-950'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'success' ? (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
              ) : (
                <OctagonAlert className="h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
              )}
              <span>{feedback.text}</span>
            </div>
            {feedback.type === 'success' && (
              <button
                type="button"
                onClick={onSavedNavigateToRecords}
                className="min-h-[38px] rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-900 whitespace-nowrap"
              >
                Ver Registros
              </button>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left Column: Obra, Localização, Categoria & Status */}
          <div className="space-y-5 lg:col-span-7">
            {/* Section 1: Obra Vinculada */}
            <section className="rounded-2xl border border-slate-300 bg-white p-4 shadow-sm sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <Building2 className="h-4 w-4 text-amber-600" aria-hidden="true" />
                  <span>1. Obra e Identificação</span>
                </h2>
                {obraMatchHint && (
                  <span className="text-[11px] font-bold text-emerald-800">
                    {obraMatchHint}
                  </span>
                )}
              </div>

              {obras.length > 0 && (
                <div className="mb-3">
                  <label
                    htmlFor="vistoria-obra-select"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Selecionar Obra Cadastrada
                  </label>
                  <select
                    id="vistoria-obra-select"
                    value={obraId}
                    onChange={(e) => handleSelectObraDropdown(e.target.value)}
                    className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                  >
                    <option value="">Sem obra vinculada (preenchimento avulso)</option>
                    {obras.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.rodovia ? `${o.rodovia} · ` : ''}
                        {o.nome}
                        {o.lote ? ` (${o.lote})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                <div className="sm:col-span-12">
                  <label
                    htmlFor="vistoria-nome-obra"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Nome da Obra
                  </label>
                  <input
                    id="vistoria-nome-obra"
                    type="text"
                    placeholder="Ex: Implantação e pavimentação da SC-350"
                    value={nomeObra}
                    onChange={(e) => setNomeObra(e.target.value)}
                    className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label
                    htmlFor="vistoria-rodovia"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Rodovia
                  </label>
                  <input
                    id="vistoria-rodovia"
                    type="text"
                    placeholder="Ex: SC-350"
                    value={rodovia}
                    onChange={(e) => setRodovia(e.target.value)}
                    className="font-mono-tabular min-h-[46px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-8">
                  <label
                    htmlFor="vistoria-trecho"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Trecho
                  </label>
                  <input
                    id="vistoria-trecho"
                    type="text"
                    placeholder="Ex: Abelardo Luz / Passos Maia ou Entr. SC-466 - Seara"
                    value={trecho}
                    onChange={(e) => setTrecho(e.target.value)}
                    className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-12">
                  <label
                    htmlFor="vistoria-fiscal"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Fiscal
                  </label>
                  <input
                    id="vistoria-fiscal"
                    type="text"
                    placeholder="Nome do fiscal"
                    value={fiscalResponsavel}
                    onChange={(e) => setFiscalResponsavel(e.target.value)}
                    className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            </section>

            {/* Section 2: Date, Time & Coordinates */}
            <section className="rounded-2xl border border-slate-300 bg-white p-4 shadow-sm sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  2. Localização, SRE e Estaca
                </h2>
                <button
                  type="button"
                  onClick={handleRecalculateKmFromCoords}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-800 hover:bg-slate-100"
                >
                  <Route className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                  <span>Calcular Km no Traçado</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="vistoria-data"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Data
                  </label>
                  <input
                    id="vistoria-data"
                    type="date"
                    value={data}
                    onChange={(e) => setData(e.target.value)}
                    className="font-mono-tabular min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label
                    htmlFor="vistoria-hora"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Hora
                  </label>
                  <input
                    id="vistoria-hora"
                    type="time"
                    value={hora}
                    onChange={(e) => setHora(e.target.value)}
                    className="font-mono-tabular min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label
                    htmlFor="vistoria-lat"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Latitude
                  </label>
                  <input
                    id="vistoria-lat"
                    type="text"
                    inputMode="decimal"
                    placeholder="-26.310500"
                    value={latitude}
                    onChange={(e) => setLatitude(e.target.value)}
                    className="font-mono-tabular min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="vistoria-lng"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Longitude
                  </label>
                  <input
                    id="vistoria-lng"
                    type="text"
                    inputMode="decimal"
                    placeholder="-48.861500"
                    value={longitude}
                    onChange={(e) => setLongitude(e.target.value)}
                    className="font-mono-tabular min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="vistoria-sre"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Trecho SRE
                  </label>
                  <input
                    id="vistoria-sre"
                    type="text"
                    list="sre-sugestoes"
                    placeholder="Ex: 101BSC0150"
                    value={trechoSre}
                    onChange={(e) => setTrechoSre(e.target.value)}
                    className="font-mono-tabular min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-950 focus:border-slate-950 focus:bg-white focus:outline-none"
                  />
                  {segments.length > 0 && (
                    <datalist id="sre-sugestoes">
                      {segments.map((seg) => (
                        <option key={seg.id} value={seg.sreCode}>
                          {seg.rodovia} ({seg.localInicio} → {seg.localFim})
                        </option>
                      ))}
                    </datalist>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="vistoria-km"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    Km / Estaca (automático ou manual)
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="vistoria-km"
                      type="text"
                      placeholder="Ex: Km 12+450"
                      value={estacaKm}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEstacaKm(val);
                        setManualKmOverride(true);
                        setManualLoteOverride(false);
                        setKmDiagnostics(null);
                        const activeOrSelected =
                          (obraId ? obras.find((o) => o.id === obraId) : null) ||
                          (activeObraId ? obras.find((o) => o.id === activeObraId) : null);
                        const parsedManualKm = parseKmValueInput(val);
                        if (activeOrSelected && parsedManualKm !== null) {
                          const matched = resolveLoteByKm(activeOrSelected, parsedManualKm);
                          if (matched) {
                            setLote(matched);
                            setAutoLoteMatch(matched);
                          } else {
                            setAutoLoteMatch(null);
                            setLote(activeOrSelected.lote);
                          }
                        } else {
                          setAutoLoteMatch(null);
                        }
                      }}
                      className="font-mono-tabular min-h-[48px] min-w-0 flex-1 rounded-xl border-2 border-slate-400 bg-white px-3 py-2 text-base font-bold text-slate-950 placeholder:font-normal placeholder:text-slate-400 focus:border-amber-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleRecalculateKmFromCoords}
                      title="Recalcular Km usando a Obra selecionada e as coordenadas atuais"
                      className="inline-flex min-h-[48px] shrink-0 items-center gap-1.5 rounded-xl bg-slate-950 px-3 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-slate-800 active:scale-[0.98]"
                    >
                      <RefreshCw className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                      <span>Recalcular</span>
                    </button>
                  </div>
                </div>

                {/* Lote Identificado diretamente abaixo do Km/Estaca */}
                <div className="sm:col-span-2">
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="vistoria-lote"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Lote Identificado{' '}
                      {autoLoteMatch ? (
                        <span className="font-bold text-emerald-800">
                          (identificado pela faixa de Km)
                        </span>
                      ) : manualLoteOverride ? (
                        <span className="font-semibold text-amber-800">
                          (ajustado manualmente)
                        </span>
                      ) : (
                        <span className="font-normal text-slate-500">
                          (automático ou manual)
                        </span>
                      )}
                    </label>
                    {manualLoteOverride && (
                      <button
                        type="button"
                        onClick={() => {
                          setManualLoteOverride(false);
                          const currentObra =
                            (obraId ? obras.find((o) => o.id === obraId) : null) ||
                            (activeObraId ? obras.find((o) => o.id === activeObraId) : null);
                          const kmNum = manualKmOverride
                            ? parseKmValueInput(estacaKm)
                            : (kmDiagnostics?.totalKm ?? parseKmValueInput(estacaKm));
                          const matched =
                            currentObra && kmNum !== null
                              ? resolveLoteByKm(currentObra, kmNum)
                              : null;
                          const nextVal = matched || currentObra?.lote || '';
                          setLote(nextVal);
                          setAutoLoteMatch(matched);
                          if (rawFotoDataUrl) {
                            void restampExistingPhoto({ lote: nextVal });
                          }
                        }}
                        className="text-[11px] font-bold text-amber-800 underline hover:text-amber-950"
                      >
                        Usar automático
                      </button>
                    )}
                  </div>
                  <input
                    id="vistoria-lote"
                    type="text"
                    placeholder="Ex: Lote 1, Lote 2"
                    value={lote}
                    onChange={(e) => {
                      setLote(e.target.value);
                      setManualLoteOverride(true);
                      setAutoLoteMatch(null);
                    }}
                    className={`min-h-[48px] w-full rounded-xl border-2 px-3 py-2 text-sm font-bold text-slate-950 focus:outline-none ${
                      autoLoteMatch
                        ? 'border-emerald-600 bg-emerald-50/40 focus:border-emerald-800 focus:bg-white'
                        : 'border-slate-300 bg-slate-50 focus:border-slate-950 focus:bg-white'
                    }`}
                  />
                  {(() => {
                    const currentObra =
                      (obraId ? obras.find((o) => o.id === obraId) : null) ||
                      (activeObraId ? obras.find((o) => o.id === activeObraId) : null);
                    if (!currentObra) return null;
                    const kmNum = manualKmOverride
                      ? parseKmValueInput(estacaKm)
                      : (kmDiagnostics?.totalKm ?? parseKmValueInput(estacaKm));
                    const faixas = currentObra.lotesFaixas || [];
                    if (faixas.length === 0) {
                      return (
                        <p className="mt-1 text-[11px] text-slate-600">
                          Obra sem faixas de Lote por Km cadastradas — usando lote padrão:{' '}
                          <strong className="text-slate-900">{currentObra.lote || '—'}</strong>
                        </p>
                      );
                    }
                    const matchedRange =
                      kmNum !== null && !manualLoteOverride && autoLoteMatch
                        ? faixas.find(
                            (f) =>
                              f.nome.trim() === autoLoteMatch &&
                              kmNum >= Math.min(f.kmInicio, f.kmFim) - 0.0005 &&
                              kmNum <= Math.max(f.kmInicio, f.kmFim) + 0.0005
                          ) || faixas.find((f) => f.nome.trim() === autoLoteMatch)
                        : null;
                    if (autoLoteMatch && matchedRange) {
                      return (
                        <p className="mt-1 text-[11px] font-semibold text-emerald-800">
                          Lote detectado automaticamente:{' '}
                          <strong className="text-emerald-950">{autoLoteMatch}</strong> (Km{' '}
                          {parseFloat(String(matchedRange.kmInicio).replace(',', '.')).toFixed(3)} até Km{' '}
                          {parseFloat(String(matchedRange.kmFim).replace(',', '.')).toFixed(3)})
                          {currentObra.lote && currentObra.lote !== autoLoteMatch
                            ? ` · substituiu "${currentObra.lote}"`
                            : ''}
                        </p>
                      );
                    }
                    if (kmNum !== null && !manualLoteOverride) {
                      return (
                        <p className="mt-1 text-[11px] font-semibold text-amber-800">
                          Km {kmNum.toFixed(3)} fora das faixas cadastradas (
                          {faixas
                            .map(
                              (f) =>
                                `${f.nome}: ${parseFloat(String(f.kmInicio).replace(',', '.')).toFixed(3)}–${parseFloat(String(f.kmFim).replace(',', '.')).toFixed(3)}`
                            )
                            .join(' | ')}
                          )
                        </p>
                      );
                    }
                    return null;
                  })()}
                </div>

                {/* Painel de Conferência Transparente do Cálculo do Km */}
                {kmDiagnostics && (
                  <div className="sm:col-span-2 space-y-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-[11px] font-semibold leading-relaxed text-slate-800">
                    <div className="font-mono-tabular text-slate-950">
                      <span className="font-sans font-bold text-slate-700">
                        {kmDiagnostics.inverted ? 'Fórmula (decrescente): ' : 'Fórmula: '}
                      </span>
                      {kmDiagnostics.inverted ? (
                        <>
                          {kmDiagnostics.kmFinalUsed.toFixed(3)} - (
                          {kmDiagnostics.kmFinalUsed.toFixed(3)} -{' '}
                          {kmDiagnostics.kmInicialUsed.toFixed(3)}) ×{' '}
                          {kmDiagnostics.rawProportion.toFixed(4)}
                        </>
                      ) : (
                        <>
                          {kmDiagnostics.kmInicialUsed.toFixed(3)} + (
                          {kmDiagnostics.kmFinalUsed.toFixed(3)} -{' '}
                          {kmDiagnostics.kmInicialUsed.toFixed(3)}) ×{' '}
                          {kmDiagnostics.rawProportion.toFixed(4)}
                        </>
                      )}{' '}
                      +{' '}
                      {kmDiagnostics.offsetAjusteKm >= 0
                        ? kmDiagnostics.offsetAjusteKm.toFixed(3)
                        : `(${kmDiagnostics.offsetAjusteKm.toFixed(3)})`}{' '}
                      ={' '}
                      <strong className="text-emerald-900">
                        {kmDiagnostics.totalKm.toFixed(3)} km ({kmDiagnostics.formattedKm})
                      </strong>
                      {!kmDiagnostics.usedProportionalRange && (
                        <span className="ml-1.5 font-sans text-[10px] font-semibold text-amber-800">
                          (Km Fim da Obra em branco → usando Km Início + L)
                        </span>
                      )}
                    </div>
                    <div>
                      Trecho usado:{' '}
                      <strong className="text-slate-950">{kmDiagnostics.trechoName}</strong> | L:{' '}
                      <strong className="font-mono-tabular text-slate-950">
                        {kmDiagnostics.lineLengthKm.toFixed(3)} km
                      </strong>{' '}
                      | d:{' '}
                      <strong className="font-mono-tabular text-slate-950">
                        {kmDiagnostics.distanceFromStartKm.toFixed(3)} km
                      </strong>{' '}
                      | P:{' '}
                      <strong className="font-mono-tabular text-slate-950">
                        {(kmDiagnostics.rawProportion * 100).toFixed(2)}%
                      </strong>{' '}
                      | Sentido:{' '}
                      <strong
                        className={
                          kmDiagnostics.inverted ? 'text-amber-800' : 'text-emerald-800'
                        }
                      >
                        {kmDiagnostics.inverted ? 'Invertido (Km decrescente)' : 'Normal'}
                      </strong>
                      {autoLoteMatch && (
                        <>
                          {' '}
                          | Lote:{' '}
                          <strong className="text-slate-950">{autoLoteMatch}</strong>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {!kmDiagnostics && kmDiagWarning && (
                  <div className="sm:col-span-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-950">
                    {kmDiagWarning}
                  </div>
                )}
              </div>
            </section>

            {/* Section 3: Quick Category Selection */}
            <section className="rounded-2xl border border-slate-300 bg-white p-4 shadow-sm sm:p-5">
              <h2 className="mb-3 text-sm font-bold text-slate-900">
                3. Categoria da Vistoria
              </h2>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {VISTORIA_CATEGORIAS.map((item) => {
                  const active = categoria === item;
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setCategoria(item)}
                      aria-pressed={active}
                      className={`flex min-h-[54px] items-center justify-between gap-2 rounded-xl border-2 px-3 py-2.5 text-left text-xs font-bold transition-all active:scale-[0.98] sm:text-sm ${
                        active
                          ? 'border-slate-950 bg-slate-950 text-white shadow-sm'
                          : 'border-slate-300 bg-slate-50 text-slate-900 hover:border-slate-400 hover:bg-slate-100'
                      }`}
                    >
                      <span className="leading-tight">{item}</span>
                      {active && (
                        <Check className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Section 4: Status Selection */}
            <section className="rounded-2xl border border-slate-300 bg-white p-4 shadow-sm sm:p-5">
              <h2 className="mb-3 text-sm font-bold text-slate-900">
                4. Status da Frente de Serviço
              </h2>
              <div className="grid grid-cols-3 gap-2.5">
                {VISTORIA_STATUSES.map((st) => {
                  const active = status === st;
                  let styleClass =
                    'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100';
                  let Icon = CheckCircle2;

                  if (st === 'Conforme') {
                    Icon = CheckCircle2;
                    if (active) {
                      styleClass =
                        'border-emerald-700 bg-emerald-700 text-white shadow-sm';
                    } else {
                      styleClass =
                        'border-emerald-300 bg-emerald-50 text-emerald-950 hover:bg-emerald-100';
                    }
                  } else if (st === 'Pendência') {
                    Icon = AlertTriangle;
                    if (active) {
                      styleClass =
                        'border-amber-600 bg-amber-600 text-white shadow-sm';
                    } else {
                      styleClass =
                        'border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100';
                    }
                  } else {
                    Icon = OctagonAlert;
                    if (active) {
                      styleClass = 'border-red-700 bg-red-700 text-white shadow-sm';
                    } else {
                      styleClass =
                        'border-red-300 bg-red-50 text-red-950 hover:bg-red-100';
                    }
                  }

                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatus(st)}
                      aria-pressed={active}
                      className={`flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-xl border-2 px-2 py-2.5 text-center text-xs font-bold transition-all active:scale-[0.98] sm:text-sm ${styleClass}`}
                    >
                      <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                      <span className="whitespace-nowrap">{st}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Right Column: Photo Capture (EXIF + Km calc + technical footer), Notes & Save CTA */}
          <div className="space-y-5 lg:col-span-5">
            {/* Section 5: Camera / Photo */}
            <section className="rounded-2xl border border-slate-300 bg-white p-4 shadow-sm sm:p-5">
              <div className="mb-1 flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  5. Registro Fotográfico
                </h2>
                {fotoTamanhoKb && (
                  <span className="font-mono-tabular text-xs font-semibold text-slate-600">
                    Comprimida · {fotoTamanhoKb} KB
                  </span>
                )}
              </div>
              <p className="mb-3 text-xs text-slate-600">
                Lê GPS/data EXIF da foto (câmera ou galeria), calcula o Km no traçado e grava a
                tarja técnica no rodapé.
              </p>

              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePhotoChange}
                className="hidden"
                aria-label="Tirar foto com a câmera do aparelho"
              />

              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoChange}
                className="hidden"
                aria-label="Selecionar foto da galeria"
              />

              {!fotoDataUrl ? (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    disabled={isCompressingPhoto}
                    className="flex min-h-[72px] w-full items-center justify-center gap-3 rounded-xl border-2 border-dashed border-slate-900 bg-amber-50 px-4 py-4 text-base font-bold text-slate-950 transition-colors hover:bg-amber-100 active:scale-[0.99] disabled:opacity-60"
                  >
                    {isCompressingPhoto ? (
                      <Loader2 className="h-6 w-6 animate-spin text-amber-700" aria-hidden="true" />
                    ) : (
                      <Camera className="h-6 w-6 text-amber-700" aria-hidden="true" />
                    )}
                    <span>
                      {isCompressingPhoto ? 'Lendo EXIF e calculando Km...' : 'Tirar Foto'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    disabled={isCompressingPhoto}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100"
                  >
                    <ImagePlus className="h-4 w-4" aria-hidden="true" />
                    <span>Escolher foto da galeria</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="relative overflow-hidden rounded-xl border border-slate-300 bg-slate-100">
                    <img
                      src={fotoDataUrl}
                      alt="Pré-visualização da vistoria com tarja técnica"
                      className="max-h-72 w-full object-contain"
                    />
                  </div>
                  {photoSourceHint && (
                    <p className="text-[11px] font-semibold text-slate-700">
                      {photoSourceHint}
                    </p>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 hover:bg-slate-100"
                    >
                      <Camera className="h-4 w-4" aria-hidden="true" />
                      <span>Câmera</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 hover:bg-slate-100"
                    >
                      <ImagePlus className="h-4 w-4" aria-hidden="true" />
                      <span>Galeria</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRawFotoDataUrl(undefined);
                        setFotoDataUrl(undefined);
                        setFotoTamanhoKb(undefined);
                        setPhotoSourceHint(null);
                      }}
                      className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-bold text-red-800 hover:bg-red-100"
                      aria-label="Remover foto"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* Section 6: Technical Notes */}
            <section className="rounded-2xl border border-slate-300 bg-white p-4 shadow-sm sm:p-5">
              <label
                htmlFor="vistoria-obs"
                className="mb-2 block text-sm font-bold text-slate-900"
              >
                6. Observações Técnicas
              </label>
              <textarea
                id="vistoria-obs"
                rows={4}
                placeholder="Descreva patologias, serviços executados, interferências, equipe ou orientações técnicas..."
                value={observacoes}
                onChange={(e) => setObservacoes(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-3 text-sm leading-relaxed text-slate-950 placeholder:text-slate-400 focus:border-slate-950 focus:bg-white focus:outline-none"
              />
            </section>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isSaving || isCompressingPhoto}
              className="flex min-h-[60px] w-full items-center justify-center gap-2.5 rounded-2xl bg-slate-950 px-6 py-4 text-base font-bold text-white shadow-lg transition-all hover:bg-slate-800 active:scale-[0.98] disabled:opacity-60"
            >
              {isSaving ? (
                <Loader2 className="h-5 w-5 animate-spin text-amber-400" aria-hidden="true" />
              ) : (
                <Save className="h-5 w-5 text-amber-400" aria-hidden="true" />
              )}
              <span>{isSaving ? 'Salvando...' : 'Salvar Vistoria'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
