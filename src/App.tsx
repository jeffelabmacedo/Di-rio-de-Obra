import * as turf from '@turf/turf';
import { Building2, ClipboardList, Map as MapIcon, PlusCircle, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { InspectionFormTab } from './components/InspectionFormTab';
import { MapTab } from './components/MapTab';
import { ObrasTab } from './components/ObrasTab';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RecordsTab } from './components/RecordsTab';
import type {
  GpsPosition,
  MatchedSegment,
  ObraRecord,
  RoadSegment,
  TabId,
  VistoriaReport,
} from './types';
import { findNearestSegment } from './utils/geoParser';
import {
  deleteObra,
  deleteVistoria,
  flattenVistoriaReports,
  getAllObras,
  getAllVistorias,
  getStoredNetwork,
  loadActiveObraId,
  requestPersistentOfflineStorage,
  saveActiveObraId,
  saveObra,
  saveStoredNetwork,
  saveVistoria,
} from './utils/storage';

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('mapa');
  const [segments, setSegments] = useState<RoadSegment[]>([]);
  const [networkFileName, setNetworkFileName] = useState<string | null>(null);
  const [gpsPosition, setGpsPosition] = useState<GpsPosition | null>(null);
  const [matchedSegment, setMatchedSegment] = useState<MatchedSegment | null>(null);
  const [vistorias, setVistorias] = useState<VistoriaReport[]>([]);
  const [obras, setObras] = useState<ObraRecord[]>([]);
  const [activeObraId, setActiveObraId] = useState<string | null>(() => loadActiveObraId());
  const [focusObraTrigger, setFocusObraTrigger] = useState(0);
  const [editingVistoriaId, setEditingVistoriaId] = useState<string | null>(null);
  const [initialSelectedReportId, setInitialSelectedReportId] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Flattened inspection points for map markers
  const flattenedMapVistorias = useMemo(() => flattenVistoriaReports(vistorias), [vistorias]);

  // Hydrate offline IndexedDB data on startup
  const hydrateAll = useCallback(async (overrideActiveObraId?: string | null) => {
    const [savedVistorias, savedNetwork, savedObras] = await Promise.all([
      getAllVistorias(),
      getStoredNetwork(),
      getAllObras(),
    ]);
    setVistorias(savedVistorias);
    setObras(savedObras);
    if (savedNetwork && savedNetwork.segments.length > 0) {
      setSegments(savedNetwork.segments);
      setNetworkFileName(savedNetwork.fileName);
    }

    if (overrideActiveObraId !== undefined) {
      setActiveObraId(overrideActiveObraId);
      saveActiveObraId(overrideActiveObraId);
    } else {
      setActiveObraId((current) => {
        if (current && savedObras.some((o) => o.id === current)) return current;
        const firstId = savedObras[0]?.id ?? null;
        saveActiveObraId(firstId);
        return firstId;
      });
    }
  }, []);

  useEffect(() => {
    requestPersistentOfflineStorage();
    hydrateAll();
  }, [hydrateAll]);

  // Track real browser connectivity for field awareness
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const handleLoadNetwork = useCallback(
    async (fileName: string, parsedSegments: RoadSegment[]) => {
      setSegments(parsedSegments);
      setNetworkFileName(fileName);

      await saveStoredNetwork({
        key: 'active-network',
        fileName,
        loadedAt: Date.now(),
        segments: parsedSegments,
      });

      if (gpsPosition) {
        const nearest = findNearestSegment(parsedSegments, gpsPosition.lat, gpsPosition.lng);
        setMatchedSegment(nearest);
      } else {
        setMatchedSegment(null);
      }
    },
    [gpsPosition]
  );

  const handleUpdatePosition = useCallback(
    (pos: GpsPosition) => {
      setGpsPosition(pos);
      if (segments.length > 0) {
        const nearest = findNearestSegment(segments, pos.lat, pos.lng);
        setMatchedSegment(nearest);
      }
    },
    [segments]
  );

  const handleSelectManualSegment = useCallback(
    (segment: RoadSegment) => {
      if (gpsPosition) {
        const match = findNearestSegment([segment], gpsPosition.lat, gpsPosition.lng);
        if (match) {
          setMatchedSegment(match);
          return;
        }
      }

      const firstLine =
        segment.geometry.type === 'LineString'
          ? segment.geometry.coordinates
          : segment.geometry.coordinates[0] || [];
      const firstCoord = firstLine[0] || [0, 0];

      let midLat = firstCoord[1];
      let midLng = firstCoord[0];
      if (firstLine.length >= 2) {
        const line = turf.lineString(firstLine);
        const len = turf.length(line, { units: 'kilometers' });
        const midPt = turf.along(line, len / 2, { units: 'kilometers' });
        midLng = midPt.geometry.coordinates[0];
        midLat = midPt.geometry.coordinates[1];
      }

      setMatchedSegment({
        segment,
        distanceToLineMeters: Number.NaN,
        distanceToStartKm: Number.NaN,
        alongTrackKm: 0,
        snappedLatLng: [midLat, midLng],
      });
    },
    [gpsPosition]
  );

  const handleSaveVistoria = useCallback(async (report: VistoriaReport) => {
    await saveVistoria(report);
    setVistorias((prev) => {
      const updated = [report, ...prev.filter((item) => item.id !== report.id)];
      updated.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
      return updated;
    });
  }, []);

  const handleDeleteVistoria = useCallback(async (id: string) => {
    await deleteVistoria(id);
    setVistorias((prev) => prev.filter((item) => item.id !== id));
    setEditingVistoriaId((current) => (current === id ? null : current));
  }, []);

  const handleSaveObra = useCallback(async (obra: ObraRecord) => {
    await saveObra(obra);
    setObras((prev) => [obra, ...prev.filter((item) => item.id !== obra.id)]);
  }, []);

  const handleDeleteObra = useCallback(
    async (id: string) => {
      await deleteObra(id);
      setObras((prev) => prev.filter((item) => item.id !== id));
      if (activeObraId === id) {
        setActiveObraId(null);
        saveActiveObraId(null);
      }
    },
    [activeObraId]
  );

  const handleSelectActiveObra = useCallback((id: string | null) => {
    setActiveObraId(id);
    saveActiveObraId(id);
  }, []);

  const handleContinueVistoria = useCallback((reportId: string) => {
    setEditingVistoriaId(reportId);
    setActiveTab('vistoria');
  }, []);

  const handleSavedNavigateToRecords = useCallback((openReportId?: string) => {
    if (openReportId) {
      setInitialSelectedReportId(openReportId);
    }
    setActiveTab('registros');
  }, []);

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-slate-50 text-slate-950">
      {/* Compact High-Contrast Top Header */}
      <header className="no-print z-30 flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-slate-300 bg-white px-3 sm:px-6">
        <span className="font-display truncate text-sm font-extrabold tracking-tight text-slate-950 sm:text-lg whitespace-nowrap">
          Diário de Obra &amp; Vistoria
        </span>

        <div className="flex items-center gap-2.5 shrink-0">
          {obras.length > 0 && (
            <select
              value={activeObraId || ''}
              onChange={(e) => handleSelectActiveObra(e.target.value || null)}
              aria-label="Obra Ativa selecionada"
              className="max-w-[165px] sm:max-w-[260px] truncate rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-950 focus:border-slate-950 focus:outline-none"
            >
              <option value="">Obra Ativa: Nenhuma</option>
              {obras.map((o) => (
                <option key={o.id} value={o.id}>
                  Obra Ativa: {o.rodovia ? `${o.rodovia} · ` : ''}
                  {o.nome}
                </option>
              ))}
            </select>
          )}

          {!isOnline && (
            <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-800 whitespace-nowrap">
              <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Offline</span>
            </span>
          )}

          <PWAInstallButton />
        </div>
      </header>

      {/* Main Content Area */}
      <main className="relative flex-1 overflow-hidden">
        {/* Keep MapTab mounted so Leaflet tiles, zoom & position persist seamlessly */}
        <div className={activeTab === 'mapa' ? 'h-full w-full' : 'hidden h-full w-full'}>
          <MapTab
            segments={segments}
            obras={obras}
            activeObraId={activeObraId}
            focusObraTrigger={focusObraTrigger}
            networkFileName={networkFileName}
            gpsPosition={gpsPosition}
            matchedSegment={matchedSegment}
            vistorias={flattenedMapVistorias}
            onLoadNetwork={handleLoadNetwork}
            onUpdatePosition={handleUpdatePosition}
            onSelectManualSegment={handleSelectManualSegment}
            onSelectActiveObra={handleSelectActiveObra}
            onClearSelection={() => setMatchedSegment(null)}
            onStartInspectionForSegment={() => setActiveTab('vistoria')}
          />
        </div>

        {activeTab === 'obras' && (
          <ObrasTab
            obras={obras}
            activeObraId={activeObraId}
            networkSegments={segments}
            onSaveObra={handleSaveObra}
            onDeleteObra={handleDeleteObra}
            onSelectActiveObra={handleSelectActiveObra}
            onStartInspectionForObra={(id) => {
              handleSelectActiveObra(id);
              setEditingVistoriaId(null);
              setActiveTab('vistoria');
            }}
            onViewObraOnMap={(id) => {
              handleSelectActiveObra(id);
              setFocusObraTrigger((c) => c + 1);
              setActiveTab('mapa');
            }}
            onRefreshAfterImport={(importedActiveId) =>
              hydrateAll(importedActiveId ?? undefined)
            }
          />
        )}

        {activeTab === 'vistoria' && (
          <InspectionFormTab
            gpsPosition={gpsPosition}
            matchedSegment={matchedSegment}
            segments={segments}
            obras={obras}
            activeObraId={activeObraId}
            vistorias={vistorias}
            editingVistoriaId={editingVistoriaId}
            onSaveVistoria={handleSaveVistoria}
            onUpdatePosition={handleUpdatePosition}
            onSavedNavigateToRecords={handleSavedNavigateToRecords}
            onClearEditingVistoria={() => setEditingVistoriaId(null)}
          />
        )}

        {activeTab === 'registros' && (
          <RecordsTab
            vistorias={vistorias}
            obras={obras}
            activeObraId={activeObraId}
            networkFileName={networkFileName}
            initialSelectedReportId={initialSelectedReportId}
            onClearInitialSelectedReport={() => setInitialSelectedReportId(null)}
            onSaveVistoria={handleSaveVistoria}
            onDeleteVistoria={handleDeleteVistoria}
            onContinueVistoria={handleContinueVistoria}
            onGoToNewInspection={() => {
              setEditingVistoriaId(null);
              setActiveTab('vistoria');
            }}
          />
        )}
      </main>

      {/* Bottom 4-Tab Thumb Navigation Bar */}
      <nav
        aria-label="Navegação principal"
        className="no-print pb-safe z-40 shrink-0 border-t-2 border-slate-300 bg-white shadow-[0_-4px_16px_rgba(15,23,42,0.06)]"
      >
        <div className="mx-auto grid h-[68px] max-w-4xl grid-cols-4">
          <button
            type="button"
            onClick={() => setActiveTab('mapa')}
            aria-current={activeTab === 'mapa' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center gap-1 transition-colors active:bg-slate-100 ${
              activeTab === 'mapa'
                ? 'bg-slate-950 text-white'
                : 'text-slate-700 hover:bg-slate-50 hover:text-slate-950'
            }`}
          >
            <MapIcon
              className={`h-5 w-5 sm:h-6 sm:w-6 ${
                activeTab === 'mapa' ? 'text-amber-400' : 'text-slate-600'
              }`}
              aria-hidden="true"
            />
            <span className="text-[11px] font-bold tracking-tight sm:text-xs whitespace-nowrap">
              Mapa
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('obras')}
            aria-current={activeTab === 'obras' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center gap-1 border-l border-slate-200 transition-colors active:bg-slate-100 ${
              activeTab === 'obras'
                ? 'bg-slate-950 text-white'
                : 'text-slate-700 hover:bg-slate-50 hover:text-slate-950'
            }`}
          >
            <Building2
              className={`h-5 w-5 sm:h-6 sm:w-6 ${
                activeTab === 'obras' ? 'text-amber-400' : 'text-slate-600'
              }`}
              aria-hidden="true"
            />
            <span className="font-mono-tabular text-[11px] font-bold tracking-tight sm:text-xs whitespace-nowrap">
              Obras{obras.length > 0 ? ` (${obras.length})` : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('vistoria')}
            aria-current={activeTab === 'vistoria' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center gap-1 border-x border-slate-200 transition-colors active:bg-slate-100 ${
              activeTab === 'vistoria'
                ? 'bg-amber-600 text-white'
                : 'text-slate-900 hover:bg-amber-50'
            }`}
          >
            <PlusCircle
              className={`h-5 w-5 sm:h-6 sm:w-6 ${
                activeTab === 'vistoria' ? 'text-white' : 'text-amber-600'
              }`}
              aria-hidden="true"
            />
            <span className="text-[11px] font-bold tracking-tight sm:text-xs whitespace-nowrap">
              Vistoria (+)
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('registros')}
            aria-current={activeTab === 'registros' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center gap-1 transition-colors active:bg-slate-100 ${
              activeTab === 'registros'
                ? 'bg-slate-950 text-white'
                : 'text-slate-700 hover:bg-slate-50 hover:text-slate-950'
            }`}
          >
            <ClipboardList
              className={`h-5 w-5 sm:h-6 sm:w-6 ${
                activeTab === 'registros' ? 'text-amber-400' : 'text-slate-600'
              }`}
              aria-hidden="true"
            />
            <span className="font-mono-tabular text-[11px] font-bold tracking-tight sm:text-xs whitespace-nowrap">
              Registros{vistorias.length > 0 ? ` (${vistorias.length})` : ''}
            </span>
          </button>
        </div>
      </nav>
    </div>
  );
}
