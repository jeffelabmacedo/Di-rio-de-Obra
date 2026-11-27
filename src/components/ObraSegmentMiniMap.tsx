import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Loader2, Maximize2, Navigation, Scissors, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { RoadSegment } from '../types';
import { getObraTraceEndpoints, isProjectGeometrySegment } from '../utils/geoParser';

interface ObraSegmentMiniMapProps {
  networkSegments: RoadSegment[];
  selectedSegments: RoadSegment[];
  onToggleSegment: (segment: RoadSegment) => void;
  focusSegmentId?: string | null;
  photoLatLng?: [number, number] | null;
  trimMode?: boolean;
  trimSourceSegments?: RoadSegment[];
  trimPointA?: [number, number] | null;
  trimPointB?: [number, number] | null;
  activeTrimPin?: 'A' | 'B';
  onSelectActiveTrimPin?: (pin: 'A' | 'B') => void;
  onSetTrimPoint?: (pin: 'A' | 'B', latLng: [number, number]) => void;
  slicedLengthKm?: number | null;
  routeMode?: boolean;
  routeWaypoints?: Array<[number, number]>;
  routeFollowRoads?: boolean;
  onAddRouteWaypoint?: (latLng: [number, number]) => void;
  onMoveRouteWaypoint?: (index: number, latLng: [number, number]) => void;
  onUndoRouteWaypoint?: () => void;
  isFetchingRoute?: boolean;
  routeLengthKm?: number | null;
  inverterEstaqueamento?: boolean;
  kmInicio?: string | number | null;
  kmFim?: string | number | null;
  kmOffsetAjuste?: string | number | null;
  sourceBadge?: string | null;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function extendBoundsWithSegment(bounds: L.LatLngBounds, seg: RoadSegment): void {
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

export function ObraSegmentMiniMap({
  networkSegments,
  selectedSegments,
  onToggleSegment,
  focusSegmentId,
  photoLatLng,
  trimMode = false,
  trimSourceSegments = [],
  trimPointA = null,
  trimPointB = null,
  activeTrimPin = 'A',
  onSelectActiveTrimPin,
  onSetTrimPoint,
  slicedLengthKm = null,
  routeMode = false,
  routeWaypoints = [],
  routeFollowRoads = true,
  onAddRouteWaypoint,
  onMoveRouteWaypoint,
  onUndoRouteWaypoint,
  isFetchingRoute = false,
  routeLengthKm = null,
  inverterEstaqueamento = false,
  kmInicio = null,
  kmFim = null,
  kmOffsetAjuste = 0,
  sourceBadge = null,
}: ObraSegmentMiniMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const linesLayerRef = useRef<L.LayerGroup | null>(null);
  const markerLayerRef = useRef<L.LayerGroup | null>(null);
  const trimMarkersLayerRef = useRef<L.LayerGroup | null>(null);
  const routeMarkersLayerRef = useRef<L.LayerGroup | null>(null);
  const endpointsLayerRef = useRef<L.LayerGroup | null>(null);
  const hasInitialFitRef = useRef(false);

  const onToggleRef = useRef(onToggleSegment);
  onToggleRef.current = onToggleSegment;

  const trimModeRef = useRef(trimMode);
  trimModeRef.current = trimMode;

  const activeTrimPinRef = useRef(activeTrimPin);
  activeTrimPinRef.current = activeTrimPin;

  const onSetTrimPointRef = useRef(onSetTrimPoint);
  onSetTrimPointRef.current = onSetTrimPoint;

  const routeModeRef = useRef(routeMode);
  routeModeRef.current = routeMode;

  const onAddRouteWaypointRef = useRef(onAddRouteWaypoint);
  onAddRouteWaypointRef.current = onAddRouteWaypoint;

  const onMoveRouteWaypointRef = useRef(onMoveRouteWaypoint);
  onMoveRouteWaypointRef.current = onMoveRouteWaypoint;

  const networkIds = useMemo(
    () => new Set(networkSegments.map((s) => s.id)),
    [networkSegments]
  );

  const selectedIds = useMemo(
    () => new Set(selectedSegments.map((s) => s.id)),
    [selectedSegments]
  );

  const fitTargetSegments = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;

    const bounds = L.latLngBounds([]);
    if (routeMode) {
      for (const wp of routeWaypoints) {
        bounds.extend(wp);
      }
      for (const seg of selectedSegments) {
        extendBoundsWithSegment(bounds, seg);
      }
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
        return;
      }
    }

    const targets =
      trimMode && trimSourceSegments.length > 0
        ? trimSourceSegments
        : trimMode && selectedSegments.length > 0
        ? selectedSegments
        : selectedSegments.length > 0 && networkSegments.length === 0
        ? selectedSegments
        : networkSegments.length > 0
        ? networkSegments
        : selectedSegments;
    if (targets.length === 0) return;

    for (const seg of targets) {
      extendBoundsWithSegment(bounds, seg);
    }
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [28, 28], maxZoom: 15 });
    }
  }, [
    networkSegments,
    selectedSegments,
    trimMode,
    trimSourceSegments,
    routeMode,
    routeWaypoints,
  ]);

  // Initialize Leaflet mini-map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [-27.2, -50.5],
      zoom: 8,
      zoomControl: false,
      attributionControl: false,
    });

    L.control.zoom({ position: 'bottomleft' }).addTo(map);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    }).addTo(map);

    linesLayerRef.current = L.layerGroup().addTo(map);
    markerLayerRef.current = L.layerGroup().addTo(map);
    endpointsLayerRef.current = L.layerGroup().addTo(map);
    trimMarkersLayerRef.current = L.layerGroup().addTo(map);
    routeMarkersLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (routeModeRef.current && onAddRouteWaypointRef.current) {
        onAddRouteWaypointRef.current([e.latlng.lat, e.latlng.lng]);
        return;
      }
      if (!trimModeRef.current || !onSetTrimPointRef.current) return;
      onSetTrimPointRef.current(activeTrimPinRef.current, [e.latlng.lat, e.latlng.lng]);
    });

    const timer = setTimeout(() => {
      map.invalidateSize();
      if (!hasInitialFitRef.current) {
        const bounds = L.latLngBounds([]);
        const initialTargets =
          selectedSegments.length > 0 ? selectedSegments : networkSegments;
        for (const seg of initialTargets) {
          extendBoundsWithSegment(bounds, seg);
        }
        if (bounds.isValid()) {
          map.fitBounds(bounds, { padding: [28, 28], maxZoom: 14 });
          hasInitialFitRef.current = true;
        }
      }
    }, 80);

    return () => {
      clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      hasInitialFitRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update cursor style when entering/exiting cut or route mode
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    container.style.cursor = trimMode || routeMode ? 'crosshair' : '';
  }, [trimMode, routeMode]);

  // Zoom smoothly onto the selected Obra line when entering trimMode
  const prevTrimModeRef = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (trimMode && !prevTrimModeRef.current) {
      const targets =
        trimSourceSegments.length > 0 ? trimSourceSegments : selectedSegments;
      if (targets.length > 0) {
        const timer = setTimeout(() => {
          map.invalidateSize();
          const bounds = L.latLngBounds([]);
          for (const seg of targets) {
            extendBoundsWithSegment(bounds, seg);
          }
          if (bounds.isValid()) {
            map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15, animate: true });
          }
        }, 70);
        prevTrimModeRef.current = true;
        return () => clearTimeout(timer);
      }
    }
    prevTrimModeRef.current = trimMode;
  }, [trimMode, trimSourceSegments, selectedSegments]);

  // Render network segments, selected highlights, trim source dashed reference, and sliced orange/green track
  useEffect(() => {
    const layerGroup = linesLayerRef.current;
    if (!layerGroup) return;
    layerGroup.clearLayers();

    const highlightedLayers: L.GeoJSON[] = [];

    if (routeMode) {
      // Background KML network lines (non-interactive so clicks place OSRM Start/End pins)
      for (const seg of networkSegments) {
        const geoFeature: GeoJSON.Feature = {
          type: 'Feature',
          properties: { id: seg.id },
          geometry: seg.geometry,
        };
        L.geoJSON(geoFeature, {
          interactive: false,
          style: () => ({
            color: '#64748B',
            weight: 2.5,
            opacity: 0.4,
            lineCap: 'round',
          }),
        }).addTo(layerGroup);
      }

      // Highlight the active generated OSRM or Freehand route cleanly
      const casingColor = routeFollowRoads ? '#1D4ED8' : '#C2410C';
      const coreColor = routeFollowRoads ? '#38BDF8' : '#FACC15';
      for (const seg of selectedSegments) {
        const geoFeature: GeoJSON.Feature = {
          type: 'Feature',
          properties: { id: seg.id },
          geometry: seg.geometry,
        };
        const routeCasing = L.geoJSON(geoFeature, {
          interactive: false,
          style: () => ({
            color: casingColor,
            weight: 10,
            opacity: 0.92,
            lineCap: 'round',
            lineJoin: 'round',
          }),
        });
        routeCasing.addTo(layerGroup);
        highlightedLayers.push(routeCasing);

        const routeCore = L.geoJSON(geoFeature, {
          interactive: false,
          style: () => ({
            color: coreColor,
            weight: 4.5,
            opacity: 1,
            dashArray: routeFollowRoads ? undefined : '10, 7',
            lineCap: 'round',
            lineJoin: 'round',
          }),
        });
        routeCore.addTo(layerGroup);
        highlightedLayers.push(routeCore);
      }
    } else if (trimMode) {
      // 1. Subtle background network lines
      for (const seg of networkSegments) {
        const geoFeature: GeoJSON.Feature = {
          type: 'Feature',
          properties: { id: seg.id },
          geometry: seg.geometry,
        };
        L.geoJSON(geoFeature, {
          interactive: false,
          style: () => ({
            color: '#64748B',
            weight: 2.5,
            opacity: 0.4,
            lineCap: 'round',
          }),
        }).addTo(layerGroup);
      }

      // 2. Full source segments before slicing (dashed slate/red so user sees discarded leftovers)
      const sourceToRender =
        trimSourceSegments.length > 0 ? trimSourceSegments : selectedSegments;
      for (const seg of sourceToRender) {
        const geoFeature: GeoJSON.Feature = {
          type: 'Feature',
          properties: { id: seg.id },
          geometry: seg.geometry,
        };
        L.geoJSON(geoFeature, {
          interactive: false,
          style: () => ({
            color: '#94A3B8',
            weight: 6,
            opacity: 0.75,
            dashArray: '8, 7',
            lineCap: 'round',
          }),
        }).addTo(layerGroup);
      }

      // 3. Real active/sliced Obra segment highlighted in Orange + Green
      const activeToHighlight =
        selectedSegments.length > 0 ? selectedSegments : sourceToRender;
      for (const seg of activeToHighlight) {
        const geoFeature: GeoJSON.Feature = {
          type: 'Feature',
          properties: { id: seg.id },
          geometry: seg.geometry,
        };
        const orangeCasing = L.geoJSON(geoFeature, {
          interactive: false,
          style: () => ({
            color: '#EA580C',
            weight: 10,
            opacity: 0.95,
            lineCap: 'round',
            lineJoin: 'round',
          }),
        });
        orangeCasing.addTo(layerGroup);
        highlightedLayers.push(orangeCasing);

        const greenCore = L.geoJSON(geoFeature, {
          interactive: false,
          style: () => ({
            color: '#16A34A',
            weight: 4.5,
            opacity: 1,
            lineCap: 'round',
            lineJoin: 'round',
          }),
        });
        greenCore.addTo(layerGroup);
        highlightedLayers.push(greenCore);
      }
    } else {
      // Standard segment selection mode
      for (const seg of networkSegments) {
        const isSelected = selectedIds.has(seg.id);
        const geoFeature: GeoJSON.Feature = {
          type: 'Feature',
          properties: { id: seg.id },
          geometry: seg.geometry,
        };

        const kmBadge =
          typeof seg.kmInicio === 'number' && typeof seg.kmFim === 'number'
            ? ` · Km ${seg.kmInicio.toFixed(3)} ao ${seg.kmFim.toFixed(3)}`
            : seg.extensao
            ? ` · ${seg.extensao}`
            : '';
        const tooltipText = isProjectGeometrySegment(seg)
          ? `${seg.rawAttributes?._kml_name || seg.sreCode}${kmBadge}`
          : `SRE ${seg.sreCode} · ${seg.rodovia} (${seg.localInicio} / ${seg.localFim})${kmBadge}`;

        if (isSelected) {
          const redCasing = L.geoJSON(geoFeature, {
            style: () => ({
              color: '#DC2626',
              weight: 10,
              opacity: 0.95,
              lineCap: 'round',
              lineJoin: 'round',
            }),
          });
          redCasing.on('click', () => onToggleRef.current(seg));
          redCasing.addTo(layerGroup);
          highlightedLayers.push(redCasing);

          const yellowCore = L.geoJSON(geoFeature, {
            style: () => ({
              color: '#FACC15',
              weight: 4.5,
              opacity: 1,
              lineCap: 'round',
              lineJoin: 'round',
            }),
          });
          yellowCore.bindTooltip(tooltipText, { sticky: true });
          yellowCore.on('click', () => onToggleRef.current(seg));
          yellowCore.addTo(layerGroup);
          highlightedLayers.push(yellowCore);
        } else {
          const hitLine = L.geoJSON(geoFeature, {
            style: () => ({
              color: '#1E40AF',
              weight: 14,
              opacity: 0.01,
              lineCap: 'round',
            }),
          });
          hitLine.bindTooltip(tooltipText, { sticky: true });
          hitLine.on('click', () => onToggleRef.current(seg));
          hitLine.addTo(layerGroup);

          const visibleBlue = L.geoJSON(geoFeature, {
            style: () => ({
              color: '#1E40AF',
              weight: 4,
              opacity: 0.82,
              lineCap: 'round',
              lineJoin: 'round',
            }),
          });
          visibleBlue.on('click', () => onToggleRef.current(seg));
          visibleBlue.addTo(layerGroup);
        }
      }

      // Render custom/trimmed/merged/OSRM selectedSegments whose IDs are not part of networkSegments
      for (const seg of selectedSegments) {
        if (networkIds.has(seg.id)) continue;
        const geoFeature: GeoJSON.Feature = {
          type: 'Feature',
          properties: { id: seg.id },
          geometry: seg.geometry,
        };
        const tooltipText = `Trecho da Obra: ${seg.rodovia} · ${seg.localInicio} → ${seg.localFim}`;

        const orangeCasing = L.geoJSON(geoFeature, {
          style: () => ({
            color: '#EA580C',
            weight: 10,
            opacity: 0.95,
            lineCap: 'round',
            lineJoin: 'round',
          }),
        });
        orangeCasing.addTo(layerGroup);
        highlightedLayers.push(orangeCasing);

        const greenCore = L.geoJSON(geoFeature, {
          style: () => ({
            color: '#16A34A',
            weight: 4.5,
            opacity: 1,
            lineCap: 'round',
            lineJoin: 'round',
          }),
        });
        greenCore.bindTooltip(tooltipText, { sticky: true });
        greenCore.addTo(layerGroup);
        highlightedLayers.push(greenCore);
      }
    }

    for (const hl of highlightedLayers) {
      hl.bringToFront();
    }
  }, [
    networkSegments,
    networkIds,
    selectedSegments,
    selectedIds,
    trimMode,
    trimSourceSegments,
    routeMode,
    routeFollowRoads,
  ]);

  // Render draggable Ponto A (Início) and Ponto B (Fim) markers in Cut Mode
  useEffect(() => {
    const trimLayer = trimMarkersLayerRef.current;
    if (!trimLayer) return;
    trimLayer.clearLayers();

    if (!trimMode) return;

    if (trimPointA) {
      const iconA = L.divIcon({
        className: 'obra-trim-pin-a',
        iconSize: [0, 0],
        iconAnchor: [0, 0],
        html: `
          <div style="position:relative;cursor:grab;">
            <div style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:30px;height:30px;border-radius:9999px;background:#16A34A;border:3px solid #FFFFFF;box-shadow:0 3px 10px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;color:#FFFFFF;font-weight:800;font-size:13px;">A</div>
            <div style="position:absolute;left:0;bottom:20px;transform:translateX(-50%);white-space:nowrap;background:#0F172A;color:#FFFFFF;border:1.5px solid #4ADE80;border-radius:7px;padding:2px 7px;font-size:10px;font-weight:700;box-shadow:0 2px 8px rgba(0,0,0,0.35);">Ponto A · Início</div>
          </div>
        `,
      });
      const markerA = L.marker(trimPointA, {
        icon: iconA,
        draggable: true,
        zIndexOffset: 900,
      });
      markerA.on('dragend', () => {
        const pos = markerA.getLatLng();
        onSetTrimPointRef.current?.('A', [pos.lat, pos.lng]);
      });
      markerA.addTo(trimLayer);
    }

    if (trimPointB) {
      const iconB = L.divIcon({
        className: 'obra-trim-pin-b',
        iconSize: [0, 0],
        iconAnchor: [0, 0],
        html: `
          <div style="position:relative;cursor:grab;">
            <div style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:30px;height:30px;border-radius:9999px;background:#EA580C;border:3px solid #FFFFFF;box-shadow:0 3px 10px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;color:#FFFFFF;font-weight:800;font-size:13px;">B</div>
            <div style="position:absolute;left:0;top:20px;transform:translateX(-50%);white-space:nowrap;background:#0F172A;color:#FFFFFF;border:1.5px solid #FB923C;border-radius:7px;padding:2px 7px;font-size:10px;font-weight:700;box-shadow:0 2px 8px rgba(0,0,0,0.35);">Ponto B · Fim</div>
          </div>
        `,
      });
      const markerB = L.marker(trimPointB, {
        icon: iconB,
        draggable: true,
        zIndexOffset: 900,
      });
      markerB.on('dragend', () => {
        const pos = markerB.getLatLng();
        onSetTrimPointRef.current?.('B', [pos.lat, pos.lng]);
      });
      markerB.addTo(trimLayer);
    }
  }, [trimMode, trimPointA, trimPointB]);

  // Render draggable numbered waypoint markers (1 = Início, intermediários = curvas/contornos, último = Fim)
  useEffect(() => {
    const routeLayer = routeMarkersLayerRef.current;
    if (!routeLayer) return;
    routeLayer.clearLayers();

    if (!routeMode || routeWaypoints.length === 0) return;

    const total = routeWaypoints.length;

    routeWaypoints.forEach((pt, idx) => {
      const isFirst = idx === 0;
      const isLast = idx === total - 1 && total > 1;
      const numLabel = String(idx + 1);

      let html: string;
      let zOffset = 910;

      if (isFirst) {
        zOffset = 930;
        html = `
          <div style="position:relative;cursor:grab;">
            <div style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:30px;height:30px;border-radius:9999px;background:#059669;border:3px solid #FFFFFF;box-shadow:0 3px 10px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;color:#FFFFFF;font-weight:800;font-size:12px;">1</div>
            <div style="position:absolute;left:0;bottom:20px;transform:translateX(-50%);white-space:nowrap;background:#0F172A;color:#FFFFFF;border:1.5px solid #34D399;border-radius:7px;padding:2px 7px;font-size:10px;font-weight:700;box-shadow:0 2px 8px rgba(0,0,0,0.35);">Ponto 1 · Início</div>
          </div>
        `;
      } else if (isLast) {
        zOffset = 930;
        const badgeBg = routeFollowRoads ? '#2563EB' : '#EA580C';
        const badgeBorder = routeFollowRoads ? '#60A5FA' : '#FDBA74';
        html = `
          <div style="position:relative;cursor:grab;">
            <div style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:30px;height:30px;border-radius:9999px;background:${badgeBg};border:3px solid #FFFFFF;box-shadow:0 3px 10px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;color:#FFFFFF;font-weight:800;font-size:12px;">${numLabel}</div>
            <div style="position:absolute;left:0;top:20px;transform:translateX(-50%);white-space:nowrap;background:#0F172A;color:#FFFFFF;border:1.5px solid ${badgeBorder};border-radius:7px;padding:2px 7px;font-size:10px;font-weight:700;box-shadow:0 2px 8px rgba(0,0,0,0.35);">Ponto ${numLabel} · Fim</div>
          </div>
        `;
      } else {
        html = `
          <div style="position:relative;cursor:grab;">
            <div style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:24px;height:24px;border-radius:9999px;background:#D97706;border:2.5px solid #FFFFFF;box-shadow:0 2px 8px rgba(0,0,0,0.4);display:flex;align-items:center;justify-content:center;color:#FFFFFF;font-weight:800;font-size:11px;">${numLabel}</div>
          </div>
        `;
      }

      const icon = L.divIcon({
        className: `obra-route-wp-${idx}`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
        html,
      });

      const marker = L.marker(pt, {
        icon,
        draggable: true,
        zIndexOffset: zOffset,
      });

      if (!isFirst && !isLast) {
        marker.bindTooltip(`Ponto ${numLabel} (arraste para ajustar curva/contorno)`, {
          direction: 'top',
        });
      }

      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        onMoveRouteWaypointRef.current?.(idx, [pos.lat, pos.lng]);
      });

      marker.addTo(routeLayer);
    });
  }, [routeMode, routeWaypoints, routeFollowRoads]);

  // Render Km Inicial / Km Final directional pins on selected Obra segments (flips immediately when inverterEstaqueamento is toggled)
  useEffect(() => {
    const epLayer = endpointsLayerRef.current;
    if (!epLayer) return;
    epLayer.clearLayers();

    if (trimMode || routeMode || selectedSegments.length === 0) return;

    const endpoints = getObraTraceEndpoints(
      selectedSegments,
      kmInicio ?? 0,
      inverterEstaqueamento,
      kmOffsetAjuste ?? 0,
      kmFim
    );
    if (!endpoints) return;

    const bearing = Math.round(endpoints.startBearingDeg);
    const invTag = inverterEstaqueamento
      ? `<span style="color:#FCD34D;margin-left:4px;">(Decrescente)</span>`
      : '';

    const startIcon = L.divIcon({
      className: 'obra-mini-km-start',
      iconSize: [0, 0],
      iconAnchor: [0, 0],
      html: `
        <div style="position:relative;pointer-events:none;">
          <div style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:24px;height:24px;border-radius:9999px;background:#065F46;border:2.5px solid #FFFFFF;box-shadow:0 2px 8px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="transform:rotate(${bearing}deg);">
              <path d="M12 19V5" />
              <path d="m5 12 7-7 7 7" />
            </svg>
          </div>
          <div style="position:absolute;left:0;bottom:16px;transform:translateX(-50%);white-space:nowrap;background:#0F172A;color:#FFFFFF;border:1.5px solid #34D399;border-radius:7px;padding:2px 7px;font-size:10px;font-weight:700;box-shadow:0 2px 8px rgba(0,0,0,0.35);">
            <span style="color:#6EE7B7;">Início</span> · ${escapeHtml(endpoints.startKmLabel)}${invTag}
          </div>
        </div>
      `,
    });

    const endIcon = L.divIcon({
      className: 'obra-mini-km-end',
      iconSize: [0, 0],
      iconAnchor: [0, 0],
      html: `
        <div style="position:relative;pointer-events:none;">
          <div style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:16px;height:16px;border-radius:4px;background:#B91C1C;border:2.5px solid #FFFFFF;box-shadow:0 2px 8px rgba(0,0,0,0.45);"></div>
          <div style="position:absolute;left:0;top:13px;transform:translateX(-50%);white-space:nowrap;background:#0F172A;color:#FFFFFF;border:1.5px solid #FCA5A5;border-radius:7px;padding:2px 7px;font-size:10px;font-weight:700;box-shadow:0 2px 8px rgba(0,0,0,0.35);">
            <span style="color:#FCA5A5;">Fim</span> · ${escapeHtml(endpoints.endKmLabel)}
          </div>
        </div>
      `,
    });

    L.marker(endpoints.startLatLng, { icon: startIcon, interactive: false, zIndexOffset: 750 }).addTo(
      epLayer
    );
    L.marker(endpoints.endLatLng, { icon: endIcon, interactive: false, zIndexOffset: 740 }).addTo(
      epLayer
    );
  }, [trimMode, routeMode, selectedSegments, inverterEstaqueamento, kmInicio, kmFim, kmOffsetAjuste]);

  // Refit map smoothly when the available segment dataset changes (e.g. new multi-segment KML/KMZ uploaded)
  const prevSourceKeyRef = useRef<string>('');
  useEffect(() => {
    const map = mapRef.current;
    if (!map || networkSegments.length === 0) return;
    const sourceKey = `${networkSegments.length}:${networkSegments[0]?.id || ''}:${
      networkSegments[networkSegments.length - 1]?.id || ''
    }`;
    if (prevSourceKeyRef.current && prevSourceKeyRef.current !== sourceKey) {
      const bounds = L.latLngBounds([]);
      for (const seg of networkSegments) {
        extendBoundsWithSegment(bounds, seg);
      }
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [28, 28], maxZoom: 14, animate: true });
      }
    }
    prevSourceKeyRef.current = sourceKey;
  }, [networkSegments]);

  // Render optional photo EXIF reference marker
  useEffect(() => {
    const markerLayer = markerLayerRef.current;
    if (!markerLayer) return;
    markerLayer.clearLayers();

    if (!photoLatLng) return;

    const pinIcon = L.divIcon({
      className: 'obra-photo-ref-pin',
      iconSize: [22, 22],
      iconAnchor: [11, 11],
      html: `<div style="width:22px;height:22px;border-radius:9999px;background:#0F172A;border:3px solid #FFFFFF;box-shadow:0 2px 8px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;"><div style="width:8px;height:8px;border-radius:9999px;background:#FACC15;"></div></div>`,
    });

    L.marker(photoLatLng, { icon: pinIcon })
      .bindTooltip('Local da foto de referência', { permanent: false, direction: 'top' })
      .addTo(markerLayer);
  }, [photoLatLng]);

  // Auto-zoom onto focused segment (searches both networkSegments and selectedSegments for merged/OSRM traces)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusSegmentId) return;

    const target =
      networkSegments.find((s) => s.id === focusSegmentId) ||
      selectedSegments.find((s) => s.id === focusSegmentId);
    if (!target) return;

    const timer = setTimeout(() => {
      map.invalidateSize();
      const bounds = L.latLngBounds([]);
      extendBoundsWithSegment(bounds, target);
      if (photoLatLng) {
        bounds.extend(photoLatLng);
      }
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14, animate: true });
      }
    }, 90);

    return () => clearTimeout(timer);
  }, [focusSegmentId, photoLatLng, networkSegments, selectedSegments]);

  return (
    <div className="relative overflow-hidden rounded-xl border-2 border-slate-300 bg-slate-100">
      <div
        ref={containerRef}
        className="h-[320px] w-full sm:h-[380px]"
        aria-label="Mini-mapa interativo para vincular e recortar trechos da obra"
      />

      {/* Top instruction / Cut / OSRM Route controls overlay */}
      <div className="pointer-events-none absolute top-2.5 right-2.5 left-2.5 z-[400] flex flex-wrap items-start justify-between gap-2">
        {routeMode ? (
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-lg border-2 border-blue-600 bg-white/95 px-2.5 py-1.5 text-[11px] font-bold text-slate-900 shadow-md backdrop-blur-sm">
            {isFetchingRoute ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-blue-700" aria-hidden="true" />
            ) : (
              <Navigation
                className={`h-3.5 w-3.5 shrink-0 ${
                  routeFollowRoads ? 'text-blue-700' : 'text-orange-600'
                }`}
                aria-hidden="true"
              />
            )}
            <span className="mr-1">
              {isFetchingRoute
                ? 'Calculando rota viária (OSRM)...'
                : routeWaypoints.length === 0
                ? 'Clique no mapa para marcar o Ponto 1 (Início)'
                : routeWaypoints.length === 1
                ? 'Clique nos pontos seguintes (curvas/contornos) até o Fim'
                : `${routeWaypoints.length} pontos · clique para continuar ou arraste os pinos`}
            </span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                routeFollowRoads
                  ? 'bg-blue-100 text-blue-950'
                  : 'bg-orange-100 text-orange-950'
              }`}
            >
              {routeFollowRoads ? 'OSRM' : 'Livre'}
            </span>
            {routeWaypoints.length >= 2 && routeLengthKm !== null && !isFetchingRoute && (
              <span className="font-mono-tabular rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-extrabold text-emerald-950">
                {routeLengthKm.toFixed(3).replace('.', ',')} km
              </span>
            )}
            {routeWaypoints.length > 0 && onUndoRouteWaypoint && (
              <button
                type="button"
                onClick={onUndoRouteWaypoint}
                disabled={isFetchingRoute}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-900 hover:bg-slate-200 disabled:opacity-50"
              >
                <Undo2 className="h-3 w-3" aria-hidden="true" />
                <span>Desfazer</span>
              </button>
            )}
          </div>
        ) : trimMode ? (
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-lg border-2 border-amber-500 bg-white/95 px-2.5 py-1.5 text-[11px] font-bold text-slate-900 shadow-md backdrop-blur-sm">
            <Scissors className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
            <span className="mr-1">
              {!trimPointA
                ? 'Toque na linha para definir Ponto A (Início)'
                : !trimPointB
                ? 'Agora toque na linha para definir Ponto B (Fim)'
                : 'Arraste A/B ou selecione um pino para ajustar'}
            </span>
            {onSelectActiveTrimPin && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onSelectActiveTrimPin('A')}
                  className={`rounded px-2 py-0.5 text-[11px] font-bold transition-colors ${
                    activeTrimPin === 'A'
                      ? 'bg-emerald-600 text-white'
                      : 'border border-emerald-300 bg-emerald-50 text-emerald-900'
                  }`}
                >
                  A (Início)
                </button>
                <button
                  type="button"
                  onClick={() => onSelectActiveTrimPin('B')}
                  className={`rounded px-2 py-0.5 text-[11px] font-bold transition-colors ${
                    activeTrimPin === 'B'
                      ? 'bg-orange-600 text-white'
                      : 'border border-orange-300 bg-orange-50 text-orange-900'
                  }`}
                >
                  B (Fim)
                </button>
              </div>
            )}
            {trimPointA && trimPointB && slicedLengthKm !== null && (
              <span className="font-mono-tabular rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-extrabold text-emerald-950">
                Trecho real: {slicedLengthKm.toFixed(3).replace('.', ',')} km
              </span>
            )}
          </div>
        ) : (
          <div className="pointer-events-auto rounded-lg border border-slate-300 bg-white/95 px-2.5 py-1.5 text-[11px] font-bold text-slate-900 shadow-sm backdrop-blur-sm">
            {sourceBadge ? `${sourceBadge} · ` : ''}
            Clique na linha desejada para carregar os metadados do segmento
          </div>
        )}

        <button
          type="button"
          onClick={fitTargetSegments}
          className="pointer-events-auto inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white/95 px-2.5 py-1 text-[11px] font-bold text-slate-900 shadow-sm hover:bg-slate-100"
        >
          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Enquadrar</span>
        </button>
      </div>
    </div>
  );
}
