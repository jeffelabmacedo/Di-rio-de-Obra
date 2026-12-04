import type { LineString, MultiLineString } from 'geojson';

export type TabId = 'inicio' | 'vistoria' | 'diario' | 'obras' | 'malhas' | 'offline';

export const VISTORIA_CATEGORIAS = [
  'Pavimento',
  'Terraplenagem',
  'Drenagem',
  'OAE',
  'Sinalização Horizontal',
  'Sinalização Vertical',
  'Contorno/Interseção',
] as const;

export type VistoriaCategoria = (typeof VISTORIA_CATEGORIAS)[number];

export const VISTORIA_STATUSES = [
  'Conforme',
  'Pendência',
  'Paralisado',
] as const;

export type VistoriaStatus = (typeof VISTORIA_STATUSES)[number];

export const OBRA_SITUACOES = [
  'Em andamento',
  'Paralisada',
  'Concluída',
  'Em Licitação',
] as const;

export type ObraSituacao = (typeof OBRA_SITUACOES)[number];

export interface RoadSegment {
  id: string;
  sreCode: string;
  rodovia: string;
  localInicio: string;
  localFim: string;
  extensao?: string;
  kmInicio?: number;
  kmFim?: number;
  rawAttributes: Record<string, string>;
  geometry: LineString | MultiLineString;
}

export interface StoredNetwork {
  key: string;
  fileName: string;
  loadedAt: number;
  segments: RoadSegment[];
}

export interface ObraLoteFaixa {
  id: string;
  nome: string;
  kmInicio: number;
  kmFim: number;
}

export interface ObraRecord {
  id: string;
  nome: string;
  rodovia: string;
  trecho?: string;
  lote: string;
  lotesFaixas?: ObraLoteFaixa[];
  sreReferencias: string;
  extensaoKm: string;
  kmInicialReferencia?: string;
  kmOffsetAjuste?: number;
  kmInicioObra?: number;
  kmFimObra?: number;
  inverterEstaqueamento?: boolean;
  numeroContrato: string;
  empresaExecutora: string;
  fiscalResponsavel: string;
  dataInicio: string;
  dataTerminoPrevisto: string;
  situacao: ObraSituacao;
  geometriaSegments?: RoadSegment[];
  geometriaArquivoNome?: string;
  createdAt: number;
  updatedAt: number;
}

export interface MatchedSegment {
  segment: RoadSegment;
  distanceToLineMeters: number;
  distanceToStartKm: number;
  alongTrackKm: number;
  snappedLatLng: [number, number];
}

export interface MatchedObra {
  obra: ObraRecord;
  source: 'gps' | 'ativa' | 'km-range';
  distanceMeters?: number;
  calculatedKm?: number;
}

export interface GpsPosition {
  lat: number;
  lng: number;
  accuracy?: number;
  timestamp: number;
}

/**
 * Individual photo / inspection occurrence inside a consolidated VistoriaReport.
 */
export interface VistoriaPonto {
  id: string;
  data: string;
  hora: string;
  latitude: number | null;
  longitude: number | null;
  lote?: string;
  trechoSre: string;
  estacaKm: string;
  categoria: VistoriaCategoria;
  status: VistoriaStatus;
  observacoes: string;
  fotoDataUrl?: string;
  fotoTamanhoKb?: number;
  fotoArquivoNome?: string;
  gpsOrigem?: string;
  createdAt: number;
}

/**
 * Consolidated field inspection report containing multiple photos/occurrences
 * for a single Obra and inspection date/title.
 */
export interface VistoriaReport {
  id: string;
  titulo: string;
  data: string;
  obraId?: string;
  nomeObra?: string;
  rodovia?: string;
  trecho?: string;
  lote?: string;
  trechoSre: string;
  fiscalResponsavel?: string;
  itens: VistoriaPonto[];
  createdAt: number;
  updatedAt: number;
}

/**
 * Flattened single-point view used by map markers, PDF rows, Excel/KML/ZIP/GeoJSON exports,
 * and backwards-compatible migration of legacy v1 backups.
 */
export interface VistoriaRecord {
  id: string;
  vistoriaId?: string;
  tituloVistoria?: string;
  data: string;
  hora: string;
  latitude: number | null;
  longitude: number | null;
  obraId?: string;
  nomeObra?: string;
  lote?: string;
  fiscalResponsavel?: string;
  trechoSre: string;
  rodovia?: string;
  trecho?: string;
  estacaKm: string;
  categoria: VistoriaCategoria;
  status: VistoriaStatus;
  observacoes: string;
  fotoDataUrl?: string;
  fotoTamanhoKb?: number;
  fotoArquivoNome?: string;
  createdAt: number;
}

export interface BackupPayload {
  app: 'diario-obra-vistoria';
  version: number;
  exportedAt: string;
  activeObraId: string | null;
  obras: ObraRecord[];
  vistorias: Array<VistoriaReport | VistoriaRecord>;
}
