import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ClipboardPlus,
  Crosshair,
  FolderUp,
  Layers,
  Loader2,
  MapPin,
  Maximize2,
  Navigation,
  Route,
  Search,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import type {
  GpsPosition,
  MatchedSegment,
  ObraRecord,
  RoadSegment,
  VistoriaRecord,
} from '../types';
import {
  formatDistanceFromMeters,
  formatKm,
  getObraKmFim,
  getObraKmInicio,
  getObraTraceEndpoints,
  getSampleGeoJsonString,
  parseNetworkFile,
  parseNetworkUploadedFile,
} from '../utils/geoParser';

interface MapTabProps {
  segments: RoadSegment[];
  obras: ObraRecord[];
  activeObraId?: string | null;
  focusObraTrigger?: number;
  networkFileName: string | null;
  gpsPosition: GpsPosition | null;
  matchedSegment: MatchedSegment | null;
  vistorias: VistoriaRecord[];
  onLoadNetwork: (fileName: string, segments: RoadSegment[]) => Promise<void>;
  onUpdatePosition: (pos: GpsPosition) => void;
  onSelectManualSegment: (segment: RoadSegment) => void;
  onSelectActiveObra?: (id: string | null) => void;
  onClearSelection?: () => void;
  onStartInspectionForSegment: () => void;
}

function resolveObraSegmentsForMap(
  obra: ObraRecord | null | undefined,
  networkSegments: RoadSegment[]
): RoadSegment[] {
  if (!obra) return [];
  if (obra.geometriaSegments && obra.geometriaSegments.length > 0) {
    return obra.geometriaSegments;
  }
  if (obra.sreReferencias && networkSegments.length > 0) {
    const tokens = obra.sreReferencias
      .split(/[,;\n\s]+/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    const matching = networkSegments.filter((seg) => {
      const code = seg.sreCode.toLowerCase();
      return tokens.some((tok) => code === tok || code.includes(tok));
    });
    if (matching.length > 0) return matching;
  }
  return [];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function MapTab({
  segments,
  obras,
  activeObraId,
  focusObraTrigger = 0,
  networkFileName,
  gpsPosition,
  matchedSegment,
  vistorias,
  onLoadNetwork,
  onUpdatePosition,
  onSelectManualSegment,
  onSelectActiveObra,
  onClearSelection,
  onStartInspectionForSegment,
}: MapTabProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const networkLayerRef = useRef<L.LayerGroup | null>(null);
  const obrasLayerRef = useRef<L.LayerGroup | null>(null);
  const obraEndpointsLayerRef = useRef<L.LayerGroup | null>(null);
  const userLayerRef = useRef<L.LayerGroup | null>(null);
  const vistoriasLayerRef = useRef<L.LayerGroup | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);

  const [isLocating, setIsLocating] = useState(false);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [mapPickMode, setMapPickMode] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [showAllAttributes, setShowAllAttributes] = useState(true);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [-26.32, -48.84],
      zoom: 12,
      zoomControl: false,
      attributionControl: true,
    });

    L.control.zoom({ position: 'bottomleft' }).addTo(map);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);

    networkLayerRef.current = L.layerGroup().addTo(map);
    obrasLayerRef.current = L.layerGroup().addTo(map);
    obraEndpointsLayerRef.current = L.layerGroup().addTo(map);
    vistoriasLayerRef.current = L.layerGroup().addTo(map);
    userLayerRef.current = L.layerGroup().addTo(map);

    mapRef.current = map;

    // Ensure proper tile sizing on mobile orientation changes
    const handleResize = () => {
      map.invalidateSize();
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Allow clicking on map to set reference point when mapPickMode is enabled
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const handleClick = (e: L.LeafletMouseEvent) => {
      if (!mapPickMode) return;
      onUpdatePosition({
        lat: e.latlng.lat,
        lng: e.latlng.lng,
        timestamp: Date.now(),
      });
      setMapPickMode(false);
      setErrorMessage(null);
    };

    map.on('click', handleClick);
    return () => {
      map.off('click', handleClick);
    };
  }, [mapPickMode, onUpdatePosition]);

  // Fit bounds helper for entire network
  const fitNetworkBounds = useCallback(() => {
    const map = mapRef.current;
    if (!map || segments.length === 0) return;

    const bounds = L.latLngBounds([]);
    for (const seg of segments) {
      if (seg.geometry.type === 'LineString') {
        for (const [lng, lat] of seg.geometry.coordinates) {
          bounds.extend([lat, lng]);
        }
      } else {
        for (const line of seg.geometry.coordinates) {
          for (const [lng, lat] of line) {
            bounds.extend([lat, lng]);
          }
        }
      }
    }

    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
    }
  }, [segments]);

  // Zoom directly onto a single road segment
  const zoomToSegment = useCallback((seg: RoadSegment) => {
    const map = mapRef.current;
    if (!map) return;

    const bounds = L.latLngBounds([]);
    if (seg.geometry.type === 'LineString') {
      for (const [lng, lat] of seg.geometry.coordinates) {
        bounds.extend([lat, lng]);
      }
    } else {
      for (const line of seg.geometry.coordinates) {
        for (const [lng, lat] of line) {
          bounds.extend([lat, lng]);
        }
      }
    }

    if (bounds.isValid()) {
      map.fitBounds(bounds, {
        paddingTopLeft: [24, 180],
        paddingBottomRight: [24, 84],
        maxZoom: 15,
        animate: true,
      });
    }
  }, []);

  // Close search dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setIsSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Accent-insensitive search across SRE code, highway name, municipalities, and raw attributes
  const searchResults = useMemo(() => {
    const normalize = (val: string) =>
      val
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();

    const q = normalize(searchQuery);
    if (!q) return segments.slice(0, 20);

    const qCompact = q.replace(/[\s\-_/]+/g, '');

    return segments
      .filter((seg) => {
        const haystackParts = [
          seg.sreCode,
          seg.rodovia,
          seg.localInicio,
          seg.localFim,
          seg.extensao || '',
          ...Object.values(seg.rawAttributes),
        ];
        const haystack = normalize(haystackParts.join(' '));
        const haystackCompact = haystack.replace(/[\s\-_/]+/g, '');
        return haystack.includes(q) || (qCompact.length >= 2 && haystackCompact.includes(qCompact));
      })
      .slice(0, 30);
  }, [segments, searchQuery]);

  const handleSelectSearchResult = (seg: RoadSegment) => {
    onSelectManualSegment(seg);
    setShowAllAttributes(true);
    setIsSearchOpen(false);
    setSearchQuery(`${seg.sreCode} · ${seg.rodovia}`);
    zoomToSegment(seg);
  };

  // Render GeoJSON road network onto Leaflet layer with red/yellow highlight on active segment
  useEffect(() => {
    const layerGroup = networkLayerRef.current;
    if (!layerGroup) return;
    layerGroup.clearLayers();

    const activeId = matchedSegment?.segment.id;
    const selectedLayers: L.GeoJSON[] = [];

    for (const seg of segments) {
      const isSelected = seg.id === activeId;
      const geoFeature: GeoJSON.Feature = {
        type: 'Feature',
        properties: { id: seg.id },
        geometry: seg.geometry,
      };

      const popupHtml = `
        <div style="min-width:190px">
          <div style="font-weight:700;font-size:14px;color:#0F172A;margin-bottom:4px;">SRE ${escapeHtml(seg.sreCode)}</div>
          <div style="font-size:12px;color:#334155;margin-bottom:2px;"><strong>Rodovia:</strong> ${escapeHtml(seg.rodovia)}</div>
          <div style="font-size:12px;color:#334155;margin-bottom:2px;"><strong>Início:</strong> ${escapeHtml(seg.localInicio)}</div>
          <div style="font-size:12px;color:#334155;"><strong>Fim:</strong> ${escapeHtml(seg.localFim)}</div>
          ${seg.extensao ? `<div style="font-size:12px;color:#475569;margin-top:4px;"><strong>Extensão:</strong> ${escapeHtml(seg.extensao)}</div>` : ''}
        </div>
      `;

      if (isSelected) {
        // Outer vivid red casing
        const redCasing = L.geoJSON(geoFeature, {
          style: () => ({
            color: '#DC2626',
            weight: 10,
            opacity: 0.95,
            lineCap: 'round',
            lineJoin: 'round',
          }),
        });
        redCasing.addTo(layerGroup);
        selectedLayers.push(redCasing);

        // Inner bright yellow core
        const yellowCore = L.geoJSON(geoFeature, {
          style: () => ({
            color: '#FACC15',
            weight: 4.5,
            opacity: 1,
            lineCap: 'round',
            lineJoin: 'round',
          }),
        });
        yellowCore.bindPopup(popupHtml);
        yellowCore.on('click', () => {
          onSelectManualSegment(seg);
        });
        yellowCore.addTo(layerGroup);
        selectedLayers.push(yellowCore);
      } else {
        const layer = L.geoJSON(geoFeature, {
          style: () => ({
            color: '#1E40AF',
            weight: 3.5,
            opacity: 0.78,
            lineCap: 'round',
            lineJoin: 'round',
          }),
        });

        layer.bindPopup(popupHtml);
        layer.on('click', () => {
          onSelectManualSegment(seg);
        });
        layer.addTo(layerGroup);
      }
    }

    // Keep highlighted red/yellow segment clearly on top of all other lines
    for (const selLayer of selectedLayers) {
      selLayer.bringToFront();
    }
  }, [segments, matchedSegment, onSelectManualSegment]);

  // Render registered Obras geometries on map
  useEffect(() => {
    const layerGroup = obrasLayerRef.current;
    if (!layerGroup) return;
    layerGroup.clearLayers();

    for (const obra of obras) {
      if (!obra.geometriaSegments || obra.geometriaSegments.length === 0) continue;
      const isActive = obra.id === activeObraId;

      for (const seg of obra.geometriaSegments) {
        const geoFeature: GeoJSON.Feature = {
          type: 'Feature',
          properties: { obraId: obra.id },
          geometry: seg.geometry,
        };

        const layer = L.geoJSON(geoFeature, {
          style: () => ({
            color: isActive ? '#047857' : '#059669',
            weight: isActive ? 6 : 4,
            opacity: isActive ? 0.95 : 0.72,
            dashArray: isActive ? undefined : '8, 6',
            lineCap: 'round',
          }),
        });

        layer.bindPopup(`
          <div style="min-width:190px">
            <div style="font-weight:700;font-size:13px;color:#065F46;margin-bottom:2px;">OBRA · ${escapeHtml(obra.situacao)}${obra.inverterEstaqueamento ? ' · INVERTIDA' : ''}</div>
            <div style="font-weight:700;font-size:13px;color:#0F172A;margin-bottom:4px;">${escapeHtml(obra.nome)}</div>
            ${obra.rodovia ? `<div style="font-size:12px;color:#334155;"><strong>Rodovia:</strong> ${escapeHtml(obra.rodovia)} ${obra.lote ? `(${escapeHtml(obra.lote)})` : ''}</div>` : ''}
            ${obra.trecho ? `<div style="font-size:12px;color:#334155;"><strong>Trecho:</strong> ${escapeHtml(obra.trecho)}</div>` : ''}
            ${obra.empresaExecutora ? `<div style="font-size:12px;color:#334155;"><strong>Empresa:</strong> ${escapeHtml(obra.empresaExecutora)}</div>` : ''}
            ${obra.fiscalResponsavel ? `<div style="font-size:12px;color:#334155;"><strong>Fiscal:</strong> ${escapeHtml(obra.fiscalResponsavel)}</div>` : ''}
          </div>
        `);

        layer.on('click', () => {
          onSelectActiveObra?.(obra.id);
        });

        layer.addTo(layerGroup);
      }
    }
  }, [obras, activeObraId, onSelectActiveObra]);

  // Render Km Inicial (with directional arrow) and Km Final markers for the selected/active Obra
  useEffect(() => {
    const layerGroup = obraEndpointsLayerRef.current;
    if (!layerGroup) return;
    layerGroup.clearLayers();

    const targetObra =
      (activeObraId ? obras.find((o) => o.id === activeObraId) : null) ||
      (obras.length === 1 ? obras[0] : null);

    if (!targetObra) return;

    const targetSegs = resolveObraSegmentsForMap(targetObra, segments);
    if (targetSegs.length === 0) return;

    const endpoints = getObraTraceEndpoints(
      targetSegs,
      getObraKmInicio(targetObra),
      Boolean(targetObra.inverterEstaqueamento),
      targetObra.kmOffsetAjuste ?? 0,
      getObraKmFim(targetObra)
    );
    if (!endpoints) return;

    const bearing = Math.round(endpoints.startBearingDeg);
    const invTag = targetObra.inverterEstaqueamento
      ? `<span style="color:#FCD34D;margin-left:4px;">(Decrescente)</span>`
      : '';

    const startIcon = L.divIcon({
      className: 'obra-km-endpoint-icon',
      iconSize: [0, 0],
      iconAnchor: [0, 0],
      html: `
        <div style="position:relative;">
          <div style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:26px;height:26px;border-radius:9999px;background:#065F46;border:2.5px solid #FFFFFF;box-shadow:0 2px 8px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="transform:rotate(${bearing}deg);">
              <path d="M12 19V5" />
              <path d="m5 12 7-7 7 7" />
            </svg>
          </div>
          <div style="position:absolute;left:0;bottom:17px;transform:translateX(-50%);white-space:nowrap;background:#0F172A;color:#FFFFFF;border:1.5px solid #34D399;border-radius:8px;padding:3px 8px;font-size:11px;font-weight:700;line-height:1.25;box-shadow:0 3px 10px rgba(0,0,0,0.35);">
            <span style="color:#6EE7B7;">Km Inicial</span> · ${escapeHtml(endpoints.startKmLabel)}${invTag}
          </div>
        </div>
      `,
    });

    const endIcon = L.divIcon({
      className: 'obra-km-endpoint-icon',
      iconSize: [0, 0],
      iconAnchor: [0, 0],
      html: `
        <div style="position:relative;">
          <div style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:18px;height:18px;border-radius:5px;background:#B91C1C;border:2.5px solid #FFFFFF;box-shadow:0 2px 8px rgba(0,0,0,0.45);"></div>
          <div style="position:absolute;left:0;top:14px;transform:translateX(-50%);white-space:nowrap;background:#0F172A;color:#FFFFFF;border:1.5px solid #FCA5A5;border-radius:8px;padding:3px 8px;font-size:11px;font-weight:700;line-height:1.25;box-shadow:0 3px 10px rgba(0,0,0,0.35);">
            <span style="color:#FCA5A5;">Km Final</span> · ${escapeHtml(endpoints.endKmLabel)}
          </div>
        </div>
      `,
    });

    L.marker(endpoints.startLatLng, { icon: startIcon, zIndexOffset: 650 })
      .bindPopup(
        `<div style="font-size:12px;"><strong>Km Inicial · ${escapeHtml(endpoints.startKmLabel)}</strong><br/>Obra: ${escapeHtml(targetObra.nome)}<br/>Sentido: ${targetObra.inverterEstaqueamento ? 'Invertido (Km decrescente)' : 'Crescente (padrão do traçado)'}</div>`
      )
      .addTo(layerGroup);

    L.marker(endpoints.endLatLng, { icon: endIcon, zIndexOffset: 640 })
      .bindPopup(
        `<div style="font-size:12px;"><strong>Km Final · ${escapeHtml(endpoints.endKmLabel)}</strong><br/>Extensão no traçado: ${endpoints.totalLengthKm.toFixed(2)} km</div>`
      )
      .addTo(layerGroup);
  }, [obras, activeObraId, segments]);

  // Zoom onto active Obra when user clicks "Ver no Mapa" from ObrasTab
  useEffect(() => {
    if (focusObraTrigger <= 0) return;
    const map = mapRef.current;
    const targetObra = activeObraId ? obras.find((o) => o.id === activeObraId) : null;
    if (!map || !targetObra) return;

    const targetSegs = resolveObraSegmentsForMap(targetObra, segments);
    if (targetSegs.length === 0) return;

    const timer = setTimeout(() => {
      map.invalidateSize();
      const bounds = L.latLngBounds([]);
      for (const seg of targetSegs) {
        if (seg.geometry.type === 'LineString') {
          for (const [lng, lat] of seg.geometry.coordinates) {
            bounds.extend([lat, lng]);
          }
        } else {
          for (const line of seg.geometry.coordinates) {
            for (const [lng, lat] of line) {
              bounds.extend([lat, lng]);
            }
          }
        }
      }
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [52, 52], maxZoom: 15, animate: true });
      }
    }, 80);

    return () => clearTimeout(timer);
  }, [focusObraTrigger, activeObraId, obras, segments]);

  // Auto-fit when a brand-new network is loaded and no GPS position is set yet
  const prevSegmentCountRef = useRef<number>(0);
  useEffect(() => {
    if (segments.length > 0 && segments.length !== prevSegmentCountRef.current && !gpsPosition) {
      fitNetworkBounds();
    }
    prevSegmentCountRef.current = segments.length;
  }, [segments.length, gpsPosition, fitNetworkBounds]);

  // Render user GPS marker + snapped connection line
  useEffect(() => {
    const layerGroup = userLayerRef.current;
    if (!layerGroup) return;
    layerGroup.clearLayers();

    if (!gpsPosition) return;

    if (gpsPosition.accuracy && gpsPosition.accuracy < 2000) {
      L.circle([gpsPosition.lat, gpsPosition.lng], {
        radius: gpsPosition.accuracy,
        color: '#2563EB',
        weight: 1,
        fillColor: '#3B82F6',
        fillOpacity: 0.12,
      }).addTo(layerGroup);
    }

    if (matchedSegment) {
      L.polyline(
        [
          [gpsPosition.lat, gpsPosition.lng],
          matchedSegment.snappedLatLng,
        ],
        {
          color: '#EA580C',
          weight: 2.5,
          dashArray: '6, 6',
          opacity: 0.9,
        }
      ).addTo(layerGroup);
    }

    const userIcon = L.divIcon({
      className: 'custom-gps-marker',
      html: `<div style="width:22px;height:22px;border-radius:9999px;background:#0F172A;border:3.5px solid #FFFFFF;box-shadow:0 2px 8px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;"><div style="width:8px;height:8px;border-radius:9999px;background:#F59E0B;"></div></div>`,
      iconSize: [22, 22],
      iconAnchor: [11, 11],
    });

    L.marker([gpsPosition.lat, gpsPosition.lng], { icon: userIcon })
      .bindPopup(
        `<div style="font-size:12px;"><strong>Minha Posição</strong><br/>Lat: ${gpsPosition.lat.toFixed(6)}<br/>Lng: ${gpsPosition.lng.toFixed(6)}</div>`
      )
      .addTo(layerGroup);
  }, [gpsPosition, matchedSegment]);

  // Render saved inspection pins on map
  useEffect(() => {
    const layerGroup = vistoriasLayerRef.current;
    if (!layerGroup) return;
    layerGroup.clearLayers();

    for (const v of vistorias) {
      if (v.latitude === null || v.longitude === null) continue;

      const fill =
        v.status === 'Conforme'
          ? '#059669'
          : v.status === 'Pendência'
          ? '#D97706'
          : '#DC2626';

      const marker = L.circleMarker([v.latitude, v.longitude], {
        radius: 8,
        color: '#FFFFFF',
        weight: 2.5,
        fillColor: fill,
        fillOpacity: 0.95,
      });

      marker.bindPopup(`
        <div style="min-width:170px">
          <div style="font-weight:700;color:#0F172A;">${escapeHtml(v.trechoSre || 'Sem SRE')}</div>
          <div style="font-size:12px;color:#334155;">${escapeHtml(v.categoria)} · <strong>${escapeHtml(v.status)}</strong></div>
          ${v.estacaKm ? `<div style="font-size:12px;color:#475569;">Local: ${escapeHtml(v.estacaKm)}</div>` : ''}
          <div style="font-size:11px;color:#64748B;margin-top:2px;">${escapeHtml(v.data)} ${escapeHtml(v.hora)}</div>
        </div>
      `);

      marker.addTo(layerGroup);
    }
  }, [vistorias]);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsLoadingFile(true);
    setErrorMessage(null);

    try {
      const parsedSegments = await parseNetworkUploadedFile(file);
      await onLoadNetwork(file.name, parsedSegments);

      // Fit bounds after state updates
      setTimeout(() => {
        const map = mapRef.current;
        if (!map) return;
        const bounds = L.latLngBounds([]);
        for (const seg of parsedSegments) {
          if (seg.geometry.type === 'LineString') {
            for (const [lng, lat] of seg.geometry.coordinates) {
              bounds.extend([lat, lng]);
            }
          } else {
            for (const line of seg.geometry.coordinates) {
              for (const [lng, lat] of line) {
                bounds.extend([lat, lng]);
              }
            }
          }
        }
        if (bounds.isValid()) {
          map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
        }
      }, 60);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'O arquivo está incompleto ou inválido. Verifique o formato (.geojson, .kml ou .kmz) e tente novamente.'
      );
    } finally {
      setIsLoadingFile(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleLoadSample = async () => {
    setIsLoadingFile(true);
    setErrorMessage(null);
    try {
      const parsed = parseNetworkFile(getSampleGeoJsonString(), 'malha-rodoviaria-exemplo.geojson');
      await onLoadNetwork('malha-rodoviaria-exemplo.geojson', parsed);
      setTimeout(() => {
        const map = mapRef.current;
        if (!map) return;
        // Focus on SC BR-101 / BR-280 sample area
        map.setView([-26.33, -48.83], 11);
      }, 60);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Erro ao carregar exemplo.');
    } finally {
      setIsLoadingFile(false);
    }
  };

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      setErrorMessage('GPS não disponível neste navegador. Use "Marcar no mapa" abaixo.');
      return;
    }

    setIsLocating(true);
    setErrorMessage(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const pos: GpsPosition = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
          timestamp: Date.now(),
        };
        onUpdatePosition(pos);
        setIsLocating(false);

        const map = mapRef.current;
        if (map) {
          map.setView([pos.lat, pos.lng], 15, { animate: true });
        }
      },
      (err) => {
        setIsLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setErrorMessage(
            'Permissão de localização negada. Ative o GPS do aparelho ou toque em "Marcar ponto no mapa".'
          );
        } else {
          setErrorMessage(
            'Não foi possível obter sinal GPS agora. Tente em área aberta ou marque o ponto no mapa.'
          );
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 0,
      }
    );
  };

  return (
    <div className="relative flex h-full w-full flex-col bg-slate-100">
      {/* Top Toolbar */}
      <div className="z-20 flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 bg-white px-3 py-2.5 shadow-sm sm:px-5">
        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".geojson,.json,.kml,.kmz,application/geo+json,application/json,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz,application/zip,text/xml"
            onChange={handleFileChange}
            className="hidden"
            aria-label="Selecionar arquivo GeoJSON, KML ou KMZ da malha rodoviária"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isLoadingFile}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-950 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-slate-800 active:scale-[0.98] disabled:opacity-60 sm:px-4 sm:text-sm whitespace-nowrap shrink-0"
          >
            {isLoadingFile ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <FolderUp className="h-4 w-4 text-amber-400" aria-hidden="true" />
            )}
            <span>Carregar Malha (.geojson / .kml / .kmz)</span>
          </button>

          {segments.length === 0 && (
            <button
              type="button"
              onClick={handleLoadSample}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              <Layers className="h-4 w-4 text-slate-600" aria-hidden="true" />
              <span>Testar Exemplo</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {segments.length > 0 && (
            <>
              <div className="hidden text-xs text-slate-600 sm:block">
                <span className="font-semibold text-slate-900">{segments.length}</span>{' '}
                {segments.length === 1 ? 'trecho' : 'trechos'}
                {networkFileName ? ` · ${networkFileName}` : ''}
              </div>
              <button
                type="button"
                onClick={fitNetworkBounds}
                title="Enquadrar toda a malha no mapa"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                <Maximize2 className="h-4 w-4" aria-hidden="true" />
                <span>Enquadrar Malha</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setMapPickMode((prev) => !prev)}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              mapPickMode
                ? 'border-amber-600 bg-amber-50 text-amber-900'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
            }`}
          >
            <MapPin className="h-4 w-4" aria-hidden="true" />
            <span>{mapPickMode ? 'Toque no mapa...' : 'Marcar Ponto'}</span>
          </button>
        </div>
      </div>

      {/* Search Bar for SRE, Highway (SC-156, SC-110), or Municipality */}
      <div
        ref={searchContainerRef}
        className="relative z-30 border-b border-slate-300 bg-slate-50 px-3 py-2 sm:px-5"
      >
        <div className="relative mx-auto max-w-3xl">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-600"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            disabled={segments.length === 0}
            onFocus={() => {
              if (segments.length > 0) setIsSearchOpen(true);
            }}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setIsSearchOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setIsSearchOpen(false);
              } else if (e.key === 'Enter' && searchResults.length > 0) {
                e.preventDefault();
                handleSelectSearchResult(searchResults[0]);
              }
            }}
            placeholder={
              segments.length > 0
                ? 'Buscar por código SRE, rodovia (ex: SC-156, SC-110) ou município...'
                : 'Carregue uma malha (.geojson, .kml ou .kmz) para pesquisar trechos...'
            }
            aria-label="Pesquisar trecho por código SRE, rodovia ou município"
            className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white py-2 pr-10 pl-10 text-sm font-medium text-slate-950 placeholder:text-slate-500 focus:border-slate-950 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setIsSearchOpen(true);
              }}
              aria-label="Limpar busca"
              className="absolute top-1/2 right-1.5 flex min-h-[36px] min-w-[36px] -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
          )}

          {/* Search Results Dropdown */}
          {isSearchOpen && segments.length > 0 && (
            <div className="absolute right-0 left-0 z-40 mt-1.5 max-h-72 overflow-y-auto rounded-2xl border-2 border-slate-900 bg-white shadow-2xl">
              {searchResults.length === 0 ? (
                <div className="px-4 py-3.5 text-sm font-medium text-slate-600">
                  Nenhum trecho encontrado para &ldquo;{searchQuery}&rdquo;.
                </div>
              ) : (
                <ul className="divide-y divide-slate-200" role="listbox">
                  {searchResults.map((seg) => (
                    <li key={seg.id}>
                      <button
                        type="button"
                        onClick={() => handleSelectSearchResult(seg)}
                        className="flex min-h-[54px] w-full flex-col items-start justify-center px-4 py-2.5 text-left transition-colors hover:bg-amber-50 active:bg-amber-100"
                      >
                        <div className="flex w-full flex-wrap items-baseline justify-between gap-2">
                          <span className="font-mono-tabular text-sm font-bold text-slate-950">
                            SRE {seg.sreCode}
                          </span>
                          <span className="text-xs font-bold text-amber-700">{seg.rodovia}</span>
                        </div>
                        <div className="mt-0.5 flex w-full flex-wrap items-center gap-x-2 text-xs text-slate-700">
                          <span className="truncate">
                            {seg.localInicio} → {seg.localFim}
                          </span>
                          {seg.extensao && (
                            <>
                              <span aria-hidden="true" className="text-slate-400">
                                ·
                              </span>
                              <span className="font-mono-tabular shrink-0 font-semibold text-slate-600">
                                {seg.extensao}
                              </span>
                            </>
                          )}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Error / Pick Mode Banner */}
      {(errorMessage || mapPickMode) && (
        <div
          role={errorMessage ? 'alert' : 'status'}
          className={`z-20 flex items-center justify-between gap-3 border-b px-4 py-2.5 text-xs font-semibold sm:text-sm ${
            errorMessage
              ? 'border-red-300 bg-red-50 text-red-950'
              : 'border-amber-300 bg-amber-50 text-amber-950'
          }`}
        >
          <div className="flex items-center gap-2">
            {errorMessage && (
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
            )}
            <span>
              {errorMessage
                ? errorMessage
                : 'Modo de marcação manual ativo: toque em qualquer ponto do mapa para simular sua posição e identificar o trecho SRE mais próximo.'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setErrorMessage(null);
              setMapPickMode(false);
            }}
            className={`flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg ${
              errorMessage
                ? 'text-red-900 hover:bg-red-200/60'
                : 'text-amber-900 hover:bg-amber-200/60'
            }`}
            aria-label="Fechar aviso"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Map Canvas Wrapper */}
      <div className="relative flex-1 overflow-hidden">
        <div
          ref={mapContainerRef}
          className={`h-full w-full ${mapPickMode ? 'cursor-crosshair' : ''}`}
        />

        {/* Fixed Top Card: Nearest / Selected SRE Segment with Complete Data */}
        {matchedSegment && (
          <div className="pointer-events-none absolute top-3 left-3 right-3 z-[400] flex justify-center sm:justify-start">
            <div className="pointer-events-auto w-full max-w-xl rounded-2xl border-2 border-red-600 bg-white/95 p-3.5 shadow-xl backdrop-blur-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                    <span className="font-mono-tabular text-base font-bold tracking-tight text-slate-950 sm:text-lg">
                      SRE {matchedSegment.segment.sreCode}
                    </span>
                    <span className="text-sm font-bold text-red-700">
                      {matchedSegment.segment.rodovia}
                    </span>
                  </div>

                  <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-slate-800 sm:text-sm">
                    <Route className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                    <span>
                      {matchedSegment.segment.localInicio} → {matchedSegment.segment.localFim}
                    </span>
                  </p>

                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700 font-mono-tabular">
                    {Number.isFinite(matchedSegment.distanceToStartKm) && (
                      <span>
                        Dist. ao início:{' '}
                        <strong className="text-slate-950">
                          {formatKm(matchedSegment.distanceToStartKm)}
                        </strong>
                      </span>
                    )}
                    {Number.isFinite(matchedSegment.distanceToLineMeters) && (
                      <>
                        <span aria-hidden="true" className="text-slate-400">
                          ·
                        </span>
                        <span>
                          Eixo:{' '}
                          <strong className="text-slate-950">
                            {formatDistanceFromMeters(matchedSegment.distanceToLineMeters)}
                          </strong>
                        </span>
                      </>
                    )}
                    {matchedSegment.segment.extensao && (
                      <>
                        {Number.isFinite(matchedSegment.distanceToStartKm) && (
                          <span aria-hidden="true" className="text-slate-400">
                            ·
                          </span>
                        )}
                        <span>
                          Ext:{' '}
                          <strong className="text-slate-950">
                            {matchedSegment.segment.extensao}
                          </strong>
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={onStartInspectionForSegment}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-amber-700 active:scale-[0.98] whitespace-nowrap"
                  >
                    <ClipboardPlus className="h-4 w-4" aria-hidden="true" />
                    <span>Vistoriar</span>
                  </button>
                  {onClearSelection && (
                    <button
                      type="button"
                      onClick={onClearSelection}
                      aria-label="Fechar detalhes do trecho"
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Complete parsed attributes from HTML table / KML / GeoJSON */}
              {Object.keys(matchedSegment.segment.rawAttributes).length > 0 && (
                <div className="mt-2.5 border-t border-slate-200 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAllAttributes((prev) => !prev)}
                    className="inline-flex min-h-[36px] items-center gap-1 text-xs font-bold text-slate-800 hover:text-slate-950"
                  >
                    <span>
                      {showAllAttributes
                        ? 'Ocultar dados completos'
                        : `Ver dados completos (${Object.keys(matchedSegment.segment.rawAttributes).length})`}
                    </span>
                    {showAllAttributes ? (
                      <ChevronUp className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>

                  {showAllAttributes && (
                    <dl className="mt-2 grid max-h-36 grid-cols-2 gap-x-4 gap-y-1.5 overflow-y-auto rounded-xl bg-slate-50 p-2.5 text-xs sm:grid-cols-3">
                      {Object.entries(matchedSegment.segment.rawAttributes).map(([key, val]) => (
                        <div key={key} className="min-w-0">
                          <dt className="truncate font-semibold text-slate-500">{key}</dt>
                          <dd className="truncate font-bold text-slate-950" title={val}>
                            {val || '—'}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Helpful prompt when no GeoJSON is loaded */}
        {segments.length === 0 && (
          <div className="pointer-events-none absolute top-4 left-4 right-4 z-[390] flex justify-center">
            <div className="pointer-events-auto max-w-md rounded-2xl border border-slate-300 bg-white/95 p-4 text-center shadow-lg backdrop-blur-sm">
              <p className="text-sm font-bold text-slate-950">
                Nenhuma malha rodoviária carregada
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Suba seu arquivo <strong>.geojson</strong>, <strong>.kml</strong> ou{' '}
                <strong>.kmz</strong> com os trechos de rodovia no botão acima ou toque em{' '}
                <strong>Testar Exemplo</strong> para validar a leitura de tabela HTML e GPS em
                campo.
              </p>
            </div>
          </div>
        )}

        {/* Floating GPS Button in thumb-friendly bottom-right zone */}
        <div className="absolute right-3 bottom-4 z-[400] sm:right-5 sm:bottom-5">
          <button
            type="button"
            onClick={handleLocateMe}
            disabled={isLocating}
            className="inline-flex min-h-[54px] items-center gap-2.5 rounded-2xl border-2 border-white bg-slate-950 px-4 py-3 text-sm font-bold text-white shadow-xl transition-transform hover:bg-slate-800 active:scale-[0.97] disabled:opacity-75 whitespace-nowrap"
          >
            {isLocating ? (
              <Loader2 className="h-5 w-5 animate-spin text-amber-400" aria-hidden="true" />
            ) : gpsPosition ? (
              <Navigation className="h-5 w-5 text-amber-400" aria-hidden="true" />
            ) : (
              <Crosshair className="h-5 w-5 text-amber-400" aria-hidden="true" />
            )}
            <span>{isLocating ? 'Buscando GPS...' : 'Minha Localização (GPS)'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
