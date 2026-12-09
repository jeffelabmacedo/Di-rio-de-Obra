import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileText,
  HardHat,
  Map as MapIcon,
  Menu,
  X,
  Compass,
  Camera,
  Download,
  Plus,
  Trash2,
  Upload,
  Layers,
  CheckCircle2,
  AlertCircle,
  LocateFixed,
  ExternalLink,
  ArrowLeftRight,
  Pencil,
  Check,
  Undo2,
  Eraser,
  Eye,
  Play,
} from 'lucide-react';
import { exportarDocxRelatorio, FotoRegistroDocx, TextoCorridoDocx } from './exportarRelatorioDocx';

interface SegmentoGeoSIE {
  id: string;
  rodovia: string;
  trecho: string;
  codigoTrecho: string;
  inicioTrecho: string;
  fimTrecho: string;
  kmInicial: number | null;
  kmFinal: number | null;
  extensao: number | null;
  situacao: string;
  tipoPavimento: string;
  coordenadas: [number, number][];
  comprimentoGeometricoKm: number;
}

interface BaseGeoSIESalva {
  nomeArquivo: string;
  dataImportacao: string;
  segmentos: SegmentoGeoSIE[];
}

interface ObraRodoviaria {
  id: string;
  nomeObra: string;
  rodovia: string;
  trecho: string;
  contrato: string;
  bemPublico: string;
  contratante: string;
  contratada: string;
  orgaoFiscalizador: string;
  valorContrato: string;
  periodoContrato: string;
  dataFinalGarantia: string;
  fiscal: string;
  kmInicial: number;
  kmFinal: number;
  desenhoAtivo?: boolean;
  coordenadasDesenho?: [number, number][]; // [lon, lat]
}

interface OcorrenciaVistoria extends FotoRegistroDocx {
  obraId: string;
  dataVistoria: string;
  rodovia: string;
  trechoGeoSie: string;
  codigoTrecho: string;
  situacaoTrecho: string;
  distanciaEixoMetros: number | null;
  foraDoEixo?: boolean;
  fonteKM?: string;
  lat?: number;
  lon?: number;
}

interface ResultadoLocalizadorKM {
  rodovia: string;
  trecho: string;
  codigoTrecho: string;
  kmInicial: number | null;
  kmFinal: number | null;
  extensao: number | null;
  situacao: string;
  kmCalculado: number | null;
  estaca: string;
  distanciaMetros: number | null;
  foraDoEixo: boolean;
  fonte: string;
  detalheTecnico: string;
  lat?: number;
  lon?: number;
}

type RotaApp = 'vistoria' | 'obras' | 'historico' | 'base-geosie';

const DISTANCIA_MAXIMA_EIXO_KM = 0.8;
const DB_NAME = 'fiscaliza_rodovias_sc_final_db';
const STORE_MALHA = 'base_geosie';
const CHAVE_MALHA = 'camada_rodovias_estaduais';
const STORAGE_OBRAS = 'fiscaliza_sc_obras_final_v3';
const STORAGE_OCORRENCIAS = 'fiscaliza_sc_ocorrencias_final_v1';
const STORAGE_INVERTIDOS = 'fiscaliza_sc_segmentos_invertidos_v1';

const OBRAS_INICIAIS: ObraRodoviaria[] = [
  {
    id: 'obra-sc350-lote1',
    nomeObra: 'SC-350 — Abelardo Luz / Passos Maia Lote 1',
    rodovia: 'SC-350',
    trecho: 'ABELARDO LUZ - PASSOS MAIA LOTE 1',
    contrato: 'CT-00224/2022',
    bemPublico: 'IMPLANTAÇÃO E PAVIMENTAÇÃO DA RODOVIA SC-350, TRECHO: ABELARDO LUZ - PASSOS MAIA LOTE 1',
    contratante: 'SIE - Secretaria de Infraestrutura e Mobilidade',
    contratada: '82.743.832/0001-62 - PLANATERRA TERRAPLENAGEM E PAVIMENTAÇÃO LTDA',
    orgaoFiscalizador: 'SIE - Secretaria de Infraestrutura e Mobilidade',
    valorContrato: '133.723.806,59',
    periodoContrato: '03/10/2022 a 22/10/2026',
    dataFinalGarantia: '',
    fiscal: 'Eng. Jefferson Macedo',
    kmInicial: 0,
    kmFinal: 23.5,
  },
  {
    id: 'obra-sc156-sao-domingos',
    nomeObra: 'SC-156 — São Domingos / Contorno e Trecho',
    rodovia: 'SC-156',
    trecho: 'DIVISA SC/PR - DISTRITO VILA MILANI',
    contrato: 'CT-042/2024-SIE',
    bemPublico: 'IMPLANTAÇÃO E PAVIMENTAÇÃO DA RODOVIA SC-156, TRECHO: DIVISA SC/PR - DISTRITO VILA MILANI',
    contratante: 'SIE - Secretaria de Infraestrutura e Mobilidade',
    contratada: 'Planaterra / CIDIRIOS',
    orgaoFiscalizador: 'SIE - Secretaria de Infraestrutura e Mobilidade',
    valorContrato: '',
    periodoContrato: '',
    dataFinalGarantia: '',
    fiscal: 'Eng. Jefferson Macedo',
    kmInicial: 0,
    kmFinal: 23.5,
  },
];

const BANNER_RODOVIA_SVG = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1200 180'%3E%3Cdefs%3E%3ClinearGradient id='sky' x1='0' y1='0' x2='0' y2='1'%3E%3Cstop offset='0%25' stop-color='%2393c5fd'/%3E%3Cstop offset='65%25' stop-color='%23dbeafe'/%3E%3Cstop offset='100%25' stop-color='%23bbf7d0'/%3E%3C/linearGradient%3E%3ClinearGradient id='road' x1='0' y1='0' x2='0' y2='1'%3E%3Cstop offset='0%25' stop-color='%23475569'/%3E%3Cstop offset='100%25' stop-color='%231e293b'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='1200' height='180' fill='url(%23sky)'/%3E%3Cpolygon points='0,120 420,92 780,92 1200,125 1200,180 0,180' fill='%234d7c0f' opacity='0.55'/%3E%3Cpolygon points='460,92 740,92 1080,180 120,180' fill='url(%23road)'/%3E%3Cline x1='600' y1='94' x2='600' y2='180' stroke='%23facc15' stroke-width='4' stroke-dasharray='14,12'/%3E%3Cline x1='475' y1='93' x2='175' y2='180' stroke='%23ffffff' stroke-width='3' opacity='0.8'/%3E%3Cline x1='725' y1='93' x2='1025' y2='180' stroke='%23ffffff' stroke-width='3' opacity='0.8'/%3E%3C/svg%3E")`;

function extrairRodoviaDoBemPublico(bemPublico: string, fallback: string): string {
  const m = bemPublico.toUpperCase().match(/\b(SC-\d{3}|BR-\d{3})\b/);
  return m ? m[1] : fallback.trim().toUpperCase() || 'SC-000';
}

function extrairTrechoDoBemPublico(bemPublico: string, fallback: string): string {
  const idx = bemPublico.toUpperCase().indexOf('TRECHO:');
  if (idx !== -1) {
    const trecho = bemPublico.slice(idx + 'TRECHO:'.length).trim();
    if (trecho) return trecho;
  }
  return fallback.trim() || bemPublico.trim();
}

function hojeIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function formatarDataBr(iso: string): string {
  if (!iso || !iso.includes('-')) return iso;
  const [ano, mes, dia] = iso.split('-');
  return `${dia}/${mes}/${ano}`;
}

function formatarEstacaRodoviaria(km: number): string {
  const negativo = km < 0;
  const absKm = Math.abs(km);
  const inteiro = Math.floor(absKm);
  const metros = Math.round((absKm - inteiro) * 1000);
  const mAjustado = metros === 1000 ? 0 : metros;
  const kAjustado = metros === 1000 ? inteiro + 1 : inteiro;
  return `${negativo ? '-' : ''}${kAjustado}+${String(mAjustado).padStart(3, '0')}`;
}

function limparTexto(valor: unknown): string {
  if (valor === null || valor === undefined) return '';
  return String(valor)
    .replace(/\\\//g, '/')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizarTexto(txt: string): string {
  return limparTexto(txt)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

function parseNumeroFlex(valor: unknown): number | null {
  if (valor === null || valor === undefined || valor === '') return null;
  const num =
    typeof valor === 'number'
      ? valor
      : parseFloat(String(valor).replace(',', '.').trim());
  return Number.isNaN(num) ? null : num;
}

function haversineKm(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function calcularComprimentoKm(coords: [number, number][]): number {
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += haversineKm(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]);
  }
  return total;
}

function parsearCoordenadaUnica(parte: string): number | null {
  const limpa = parte.trim().toUpperCase();
  if (!limpa) return null;

  const dms = limpa.match(
    /^([+-]?)\s*([NSEW]?)\s*(\d+(?:[.,]\d+)?)\s*[°º]\s*(\d+(?:[.,]\d+)?)\s*['′]\s*(\d+(?:[.,]\d+)?)\s*(?:["″])?\s*([NSEW]?)$/
  );
  if (dms) {
    const sinal = dms[1] === '-' ? -1 : 1;
    const hemi = dms[2] || dms[6] || '';
    const graus = parseFloat(dms[3].replace(',', '.'));
    const min = parseFloat(dms[4].replace(',', '.'));
    const seg = parseFloat(dms[5].replace(',', '.'));
    let val = graus + min / 60 + seg / 3600;
    if (hemi === 'S' || hemi === 'W' || hemi === 'O') val = -Math.abs(val);
    else val *= sinal;
    return val;
  }

  const num = parseFloat(limpa.replace(',', '.'));
  return Number.isNaN(num) ? null : num;
}

function parsearParCoordenadas(texto: string): { lat: number; lon: number } | null {
  const partes = texto.split(',');
  if (partes.length < 2) return null;
  const lat = parsearCoordenadaUnica(partes[0]);
  const lon = parsearCoordenadaUnica(partes[1]);
  if (lat === null || lon === null) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

function extrairCelulaHtml(html: string, rotulos: string[]): string | null {
  for (const rotulo of rotulos) {
    const re = new RegExp(`<td>\\s*${rotulo}\\s*<\\/td>[\\s\\S]*?<td>(.*?)<\\/td>`, 'i');
    const m = html.match(re);
    if (m) {
      const limpo = limparTexto(m[1].replace(/<[^>]+>/g, ''));
      if (limpo) return limpo;
    }
  }
  return null;
}

function lerPropObjeto(props: Record<string, any>, chaves: string[]): string | null {
  if (!props) return null;
  const mapa: Record<string, any> = {};
  Object.keys(props).forEach((k) => {
    mapa[normalizarTexto(k)] = props[k];
  });
  for (const chave of chaves) {
    const val = mapa[normalizarTexto(chave)];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return limparTexto(val);
    }
  }
  return null;
}

async function abrirDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_MALHA)) {
        db.createObjectStore(STORE_MALHA);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function salvarBaseGeoSIE(base: BaseGeoSIESalva): Promise<void> {
  const db = await abrirDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_MALHA, 'readwrite');
    tx.objectStore(STORE_MALHA).put(base, CHAVE_MALHA);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function carregarBaseGeoSIE(): Promise<BaseGeoSIESalva | null> {
  try {
    const db = await abrirDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_MALHA, 'readonly');
      const req = tx.objectStore(STORE_MALHA).get(CHAVE_MALHA);
      req.onsuccess = () => resolve((req.result as BaseGeoSIESalva) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function extrairKmlDeKmz(buffer: ArrayBuffer): Promise<string> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let offset = 0;

  while (offset + 30 < bytes.length) {
    if (view.getUint32(offset, true) !== 0x04034b50) break;
    const compression = view.getUint16(offset + 8, true);
    const compressedSize = view.getUint32(offset + 18, true);
    const fileNameLength = view.getUint16(offset + 26, true);
    const extraFieldLength = view.getUint16(offset + 28, true);
    const fileName = new TextDecoder().decode(bytes.slice(offset + 30, offset + 30 + fileNameLength));
    const dataStart = offset + 30 + fileNameLength + extraFieldLength;
    const dataEnd = dataStart + compressedSize;
    const fileData = bytes.slice(dataStart, dataEnd);

    if (fileName.toLowerCase().endsWith('.kml')) {
      if (compression === 0) return new TextDecoder('utf-8').decode(fileData);
      if (compression === 8 && 'DecompressionStream' in window) {
        const ds = new DecompressionStream('deflate-raw');
        const writer = ds.writable.getWriter();
        writer.write(fileData);
        writer.close();
        const out = await new Response(ds.readable).arrayBuffer();
        return new TextDecoder('utf-8').decode(out);
      }
    }
    offset = dataEnd;
  }
  throw new Error('Arquivo KML não encontrado dentro do KMZ.');
}

function extrairAtributosGeoSIE(props: Record<string, any>, htmlDesc: string, fallbackNome: string) {
  const rodovia =
    lerPropObjeto(props, ['Rodovia', 'Rodovia/ Acesso', 'NMRODOVIA', 'SGRODOVIA', 'sigla', 'name']) ||
    extrairCelulaHtml(htmlDesc, ['Rodovia', 'Rodovia/ Acesso']) ||
    fallbackNome;

  const inicioTrecho =
    lerPropObjeto(props, ['Início do Trecho', 'Inicio do Trecho', 'inicio']) ||
    extrairCelulaHtml(htmlDesc, ['Início do Trecho', 'Inicio do Trecho']) ||
    '';

  const fimTrecho =
    lerPropObjeto(props, ['Final do Trecho', 'Fim do Trecho', 'fim']) ||
    extrairCelulaHtml(htmlDesc, ['Final do Trecho', 'Fim do Trecho']) ||
    '';

  const trechoDireto =
    lerPropObjeto(props, ['Trecho', 'NMTRECHO', 'Descricao', 'Descrição']) ||
    extrairCelulaHtml(htmlDesc, ['Trecho']);

  const trecho =
    trechoDireto ||
    (inicioTrecho && fimTrecho ? `${inicioTrecho} - ${fimTrecho}` : inicioTrecho || fallbackNome);

  const codigoTrecho =
    lerPropObjeto(props, ['Código do Trecho', 'Codigo do Trecho', 'codigo']) ||
    extrairCelulaHtml(htmlDesc, ['Código do Trecho', 'Codigo do Trecho']) ||
    '-';

  const kmInicial = parseNumeroFlex(
    lerPropObjeto(props, ['KM Inicial', 'Km Inicial', 'km_inicial', 'kmIni']) ||
      extrairCelulaHtml(htmlDesc, ['KM Inicial', 'Km Inicial'])
  );

  const kmFinal = parseNumeroFlex(
    lerPropObjeto(props, ['KM Final', 'Km Final', 'km_final', 'kmFim']) ||
      extrairCelulaHtml(htmlDesc, ['KM Final', 'Km Final'])
  );

  const extensao = parseNumeroFlex(
    lerPropObjeto(props, ['Extensão', 'Extensao', 'extensao']) ||
      extrairCelulaHtml(htmlDesc, ['Extensão', 'Extensao'])
  );

  const situacao =
    lerPropObjeto(props, ['Situação', 'Situacao', 'Situação Física', 'Situacao Fisica']) ||
    extrairCelulaHtml(htmlDesc, ['Situação', 'Situacao', 'Situação Física', 'Situacao Fisica']) ||
    '-';

  const tipoPavimento =
    lerPropObjeto(props, ['Tipo de Pavimento', 'Pavimento']) ||
    extrairCelulaHtml(htmlDesc, ['Tipo de Pavimento']) ||
    '-';

  return {
    rodovia: limparTexto(rodovia).toUpperCase(),
    trecho: limparTexto(trecho),
    codigoTrecho,
    inicioTrecho: inicioTrecho || '-',
    fimTrecho: fimTrecho || '-',
    kmInicial,
    kmFinal,
    extensao,
    situacao,
    tipoPavimento,
  };
}

function parsearGeoJsonGeoSIE(texto: string): SegmentoGeoSIE[] {
  const json = JSON.parse(texto);
  const features = Array.isArray(json?.features) ? json.features : [];
  const lista: SegmentoGeoSIE[] = [];

  features.forEach((feat: any, idx: number) => {
    const geom = feat?.geometry;
    if (!geom) return;

    const linhas: [number, number][][] =
      geom.type === 'LineString'
        ? [geom.coordinates]
        : geom.type === 'MultiLineString'
        ? geom.coordinates
        : [];

    const props = feat?.properties || {};
    const htmlDesc =
      typeof props.description === 'string'
        ? props.description
        : props.description?.value || '';

    const attrs = extrairAtributosGeoSIE(props, htmlDesc, props.name || `Trecho ${idx + 1}`);

    linhas.forEach((rawCoords, lIdx) => {
      const coords: [number, number][] = (rawCoords || [])
        .map((c: any) => [parseFloat(c[0]), parseFloat(c[1])] as [number, number])
        .filter(([lon, lat]) => !Number.isNaN(lon) && !Number.isNaN(lat));

      if (coords.length < 2) return;

      lista.push({
        id: `geosie-gj-${idx}-${lIdx}-${Date.now()}`,
        ...attrs,
        coordenadas: coords,
        comprimentoGeometricoKm: calcularComprimentoKm(coords),
      });
    });
  });

  return lista;
}

async function processarArquivoGeoSIE(file: File): Promise<BaseGeoSIESalva> {
  const lower = file.name.toLowerCase();
  let segmentos: SegmentoGeoSIE[] = [];

  if (lower.endsWith('.geojson') || lower.endsWith('.json')) {
    segmentos = parsearGeoJsonGeoSIE(await file.text());
  } else {
    const kmlTexto = lower.endsWith('.kmz')
      ? await extrairKmlDeKmz(await file.arrayBuffer())
      : await file.text();

    const xml = new DOMParser().parseFromString(kmlTexto, 'text/xml');
    const placemarks = Array.from(xml.getElementsByTagName('Placemark'));

    placemarks.forEach((pm, idx) => {
      const nome = pm.getElementsByTagName('name')[0]?.textContent?.trim() || `Trecho ${idx + 1}`;
      const desc = pm.getElementsByTagName('description')[0]?.textContent || '';

      const propsExtra: Record<string, string> = { name: nome };
      Array.from(pm.getElementsByTagName('SimpleData')).forEach((sd) => {
        const key = sd.getAttribute('name');
        if (key && sd.textContent) propsExtra[key] = sd.textContent.trim();
      });
      Array.from(pm.getElementsByTagName('Data')).forEach((d) => {
        const key = d.getAttribute('name');
        const val = d.getElementsByTagName('value')[0]?.textContent;
        if (key && val) propsExtra[key] = val.trim();
      });

      const attrs = extrairAtributosGeoSIE(propsExtra, desc, nome);
      const lineStrings = Array.from(pm.getElementsByTagName('LineString'));

      lineStrings.forEach((ls, lIdx) => {
        const raw = ls.getElementsByTagName('coordinates')[0]?.textContent?.trim() || '';
        const coords: [number, number][] = raw
          .split(/\s+/)
          .map((par) => {
            const [lonS, latS] = par.split(',');
            const lon = parseFloat(lonS);
            const lat = parseFloat(latS);
            if (Number.isNaN(lon) || Number.isNaN(lat)) return null;
            return [lon, lat] as [number, number];
          })
          .filter((p): p is [number, number] => p !== null);

        if (coords.length < 2) return;

        segmentos.push({
          id: `geosie-kml-${idx}-${lIdx}-${Date.now()}`,
          ...attrs,
          coordenadas: coords,
          comprimentoGeometricoKm: calcularComprimentoKm(coords),
        });
      });
    });
  }

  if (segmentos.length === 0) {
    throw new Error('Nenhum eixo rodoviário encontrado no arquivo.');
  }

  const base: BaseGeoSIESalva = {
    nomeArquivo: file.name,
    dataImportacao: new Date().toLocaleString('pt-BR'),
    segmentos,
  };
  await salvarBaseGeoSIE(base);
  return base;
}

function buscarMaisProximoNaLista(
  lat: number,
  lon: number,
  lista: SegmentoGeoSIE[]
): { seg: SegmentoGeoSIE; distKm: number; percorridoKm: number } | null {
  let melhor: { seg: SegmentoGeoSIE; distKm: number; percorridoKm: number } | null = null;

  for (const seg of lista) {
    let acumulado = 0;
    for (let i = 1; i < seg.coordenadas.length; i++) {
      const [ax, ay] = seg.coordenadas[i - 1];
      const [bx, by] = seg.coordenadas[i];
      const dx = bx - ax;
      const dy = by - ay;
      const lenSq = dx * dx + dy * dy;
      let t = lenSq > 0 ? ((lon - ax) * dx + (lat - ay) * dy) / lenSq : 0;
      t = Math.max(0, Math.min(1, t));

      const projLon = ax + t * dx;
      const projLat = ay + t * dy;
      const distPontoKm = haversineKm(lon, lat, projLon, projLat);
      const distTrechoKm = haversineKm(ax, ay, bx, by);
      const percorrido = acumulado + distTrechoKm * t;

      if (!melhor || distPontoKm < melhor.distKm) {
        melhor = { seg, distKm: distPontoKm, percorridoKm: percorrido };
      }
      acumulado += distTrechoKm;
    }
  }

  return melhor;
}

function segmentoEstaInvertido(seg: SegmentoGeoSIE, mapaManual: Record<string, boolean>): boolean {
  if (seg.codigoTrecho && mapaManual[seg.codigoTrecho] !== undefined) {
    return mapaManual[seg.codigoTrecho];
  }
  if (seg.coordenadas.length < 2) return false;
  const [, latInicio] = seg.coordenadas[0];
  const [, latFim] = seg.coordenadas[seg.coordenadas.length - 1];
  const desc = normalizarTexto(`${seg.rodovia} ${seg.trecho} ${seg.inicioTrecho} ${seg.fimTrecho}`);
  if (desc.includes('DIVISA') || desc.includes('SC-156')) {
    if (latInicio < latFim) return true;
  }
  return false;
}

function localizarNaBaseLocal(
  lat: number,
  lon: number,
  base: BaseGeoSIESalva | null,
  obra: ObraRodoviaria,
  mapaInvertidos: Record<string, boolean>
): ResultadoLocalizadorKM {
  if (obra.desenhoAtivo && obra.coordenadasDesenho && obra.coordenadasDesenho.length >= 2) {
    const segDesenho: SegmentoGeoSIE = {
      id: `desenho-${obra.id}`,
      rodovia: obra.rodovia,
      trecho: `${obra.trecho} (Traçado no mapa)`,
      codigoTrecho: 'MAPA',
      inicioTrecho: `KM ${obra.kmInicial}`,
      fimTrecho: `KM ${obra.kmFinal}`,
      kmInicial: obra.kmInicial,
      kmFinal: obra.kmFinal,
      extensao: null,
      situacao: 'Traçado manual',
      tipoPavimento: '-',
      coordenadas: obra.coordenadasDesenho,
      comprimentoGeometricoKm: calcularComprimentoKm(obra.coordenadasDesenho),
    };

    const melhorDesenho = buscarMaisProximoNaLista(lat, lon, [segDesenho]);
    if (melhorDesenho && melhorDesenho.distKm <= DISTANCIA_MAXIMA_EIXO_KM) {
      const distanciaMetros = Math.round(melhorDesenho.distKm * 1000);
      const prop =
        segDesenho.comprimentoGeometricoKm > 0
          ? melhorDesenho.percorridoKm / segDesenho.comprimentoGeometricoKm
          : 0;
      const kmCalculado = Number(
        (obra.kmInicial + (obra.kmFinal - obra.kmInicial) * prop).toFixed(3)
      );

      return {
        rodovia: obra.rodovia,
        trecho: segDesenho.trecho,
        codigoTrecho: 'MAPA',
        kmInicial: obra.kmInicial,
        kmFinal: obra.kmFinal,
        extensao: null,
        situacao: 'Traçado manual',
        kmCalculado,
        estaca: formatarEstacaRodoviaria(kmCalculado),
        distanciaMetros,
        foraDoEixo: false,
        fonte: 'Desenho no mapa',
        detalheTecnico: `Distância ${distanciaMetros} m • Faixa KM ${obra.kmInicial}→${obra.kmFinal} (${(prop * 100).toFixed(1)}% do traçado).`,
        lat,
        lon,
      };
    }
  }

  if (!base || !base.segmentos.length) {
    return {
      rodovia: obra.rodovia,
      trecho: obra.trecho,
      codigoTrecho: '-',
      kmInicial: obra.kmInicial,
      kmFinal: obra.kmFinal,
      extensao: null,
      situacao: '-',
      kmCalculado: null,
      estaca: 'Conferir KM',
      distanciaMetros: null,
      foraDoEixo: true,
      fonte: 'Base local vazia',
      detalheTecnico: 'Fora do traçado desenhado e sem base KMZ carregada.',
      lat,
      lon,
    };
  }

  const rodoviaAlvo = normalizarTexto(obra.rodovia);
  const porRodovia = base.segmentos.filter((s) =>
    normalizarTexto(s.rodovia).includes(rodoviaAlvo)
  );
  const melhor =
    buscarMaisProximoNaLista(lat, lon, porRodovia.length > 0 ? porRodovia : base.segmentos) ||
    buscarMaisProximoNaLista(lat, lon, base.segmentos);

  if (!melhor) {
    return {
      rodovia: obra.rodovia,
      trecho: obra.trecho,
      codigoTrecho: '-',
      kmInicial: obra.kmInicial,
      kmFinal: obra.kmFinal,
      extensao: null,
      situacao: '-',
      kmCalculado: null,
      estaca: 'Conferir KM',
      distanciaMetros: null,
      foraDoEixo: true,
      fonte: 'Base KMZ',
      detalheTecnico: 'Nenhum trecho encontrado próximo a essa coordenada no KMZ.',
      lat,
      lon,
    };
  }

  const distanciaMetros = Math.round(melhor.distKm * 1000);
  if (melhor.distKm > DISTANCIA_MAXIMA_EIXO_KM) {
    return {
      rodovia: melhor.seg.rodovia,
      trecho: melhor.seg.trecho,
      codigoTrecho: melhor.seg.codigoTrecho,
      kmInicial: melhor.seg.kmInicial,
      kmFinal: melhor.seg.kmFinal,
      extensao: melhor.seg.extensao,
      situacao: melhor.seg.situacao,
      kmCalculado: null,
      estaca: 'Conferir KM',
      distanciaMetros,
      foraDoEixo: true,
      fonte: 'Base KMZ',
      detalheTecnico: `Distância ${distanciaMetros} m do eixo (> 800 m). Ajuste no cartão.`,
      lat,
      lon,
    };
  }

  const invertido = segmentoEstaInvertido(melhor.seg, mapaInvertidos);
  const propBruta =
    melhor.seg.comprimentoGeometricoKm > 0
      ? melhor.percorridoKm / melhor.seg.comprimentoGeometricoKm
      : 0;
  const prop = invertido ? Math.max(0, Math.min(1, 1 - propBruta)) : propBruta;

  let kmIni: number;
  let kmFim: number;

  if (melhor.seg.kmInicial !== null && melhor.seg.kmFinal !== null) {
    kmIni = melhor.seg.kmInicial;
    kmFim = melhor.seg.kmFinal;
  } else if (melhor.seg.kmInicial !== null) {
    kmIni = melhor.seg.kmInicial;
    kmFim = Number((kmIni + melhor.seg.comprimentoGeometricoKm).toFixed(3));
  } else {
    kmIni = obra.kmInicial;
    kmFim = obra.kmFinal;
  }

  const kmCalculado = Number((kmIni + (kmFim - kmIni) * prop).toFixed(3));

  return {
    rodovia: melhor.seg.rodovia,
    trecho: melhor.seg.trecho,
    codigoTrecho: melhor.seg.codigoTrecho,
    kmInicial: kmIni,
    kmFinal: kmFim,
    extensao: melhor.seg.extensao,
    situacao: melhor.seg.situacao,
    kmCalculado,
    estaca: formatarEstacaRodoviaria(kmCalculado),
    distanciaMetros,
    foraDoEixo: false,
    fonte: 'Base KMZ',
    detalheTecnico: `Distância ${distanciaMetros} m • Trecho ${melhor.seg.codigoTrecho} • Base KM ${kmIni.toFixed(3)}→${kmFim.toFixed(3)} (${(prop * 100).toFixed(1)}%${invertido ? ' • sentido ajustado' : ''}).`,
    lat,
    lon,
  };
}

let leafletPromise: Promise<any> | null = null;

function carregarLeaflet(): Promise<any> {
  if ((window as any).L) return Promise.resolve((window as any).L);
  if (leafletPromise) return leafletPromise;

  leafletPromise = new Promise((resolve, reject) => {
    if (!document.getElementById('leaflet-css-cdn')) {
      const link = document.createElement('link');
      link.id = 'leaflet-css-cdn';
      link.rel = 'stylesheet';
      link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(link);
    }

    const script = document.createElement('script');
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.async = true;
    script.onload = () => resolve((window as any).L);
    script.onerror = () => reject(new Error('Falha ao carregar o mapa interativo.'));
    document.body.appendChild(script);
  });

  return leafletPromise;
}

function extrairContornoEntrePontos(
  segmentos: SegmentoGeoSIE[],
  inicioLonLat: [number, number],
  fimLonLat: [number, number]
): [number, number][] | null {
  if (!segmentos.length) return null;

  let melhorSeg: SegmentoGeoSIE | null = null;
  let melhorIdxIni = -1;
  let melhorIdxFim = -1;
  let menorSomaDist = Infinity;

  for (const seg of segmentos) {
    if (seg.coordenadas.length < 2) continue;

    let bestIni = 0;
    let distIni = Infinity;
    let bestFim = 0;
    let distFim = Infinity;

    seg.coordenadas.forEach(([lon, lat], idx) => {
      const d1 = haversineKm(inicioLonLat[0], inicioLonLat[1], lon, lat);
      const d2 = haversineKm(fimLonLat[0], fimLonLat[1], lon, lat);
      if (d1 < distIni) {
        distIni = d1;
        bestIni = idx;
      }
      if (d2 < distFim) {
        distFim = d2;
        bestFim = idx;
      }
    });

    const soma = distIni + distFim;
    if (soma < menorSomaDist && bestIni !== bestFim) {
      menorSomaDist = soma;
      melhorSeg = seg;
      melhorIdxIni = bestIni;
      melhorIdxFim = bestFim;
    }
  }

  if (!melhorSeg || menorSomaDist > 2.5) return null;

  const passo = melhorIdxIni <= melhorIdxFim ? 1 : -1;
  const recorte: [number, number][] = [inicioLonLat];
  for (let i = melhorIdxIni; i !== melhorIdxFim + passo; i += passo) {
    recorte.push(melhorSeg.coordenadas[i]);
  }
  recorte.push(fimLonLat);
  return recorte;
}

interface EditorMapaTrechoProps {
  coords: [number, number][]; // [lon, lat]
  onChangeCoords: (novas: [number, number][]) => void;
  kmInicial: string;
  kmFinal: string;
  segmentosReferencia: SegmentoGeoSIE[];
  rodoviaAlvo: string;
}

function EditorMapaTrecho({
  coords,
  onChangeCoords,
  kmInicial,
  kmFinal,
  segmentosReferencia,
  rodoviaAlvo,
}: EditorMapaTrechoProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const layerGroupRef = useRef<any>(null);
  const coordsRef = useRef<[number, number][]>(coords);
  const onChangeRef = useRef(onChangeCoords);
  const modoArrastoRef = useRef<boolean>(true);
  const desenhandoRef = useRef<boolean>(false);

  const [modoArrasto, setModoArrasto] = useState(true);
  const [erroMapa, setErroMapa] = useState('');
  const [avisoContorno, setAvisoContorno] = useState('');
  const [segmentoSelecionadoId, setSegmentoSelecionadoId] = useState<string>('');

  useEffect(() => {
    coordsRef.current = coords;
  }, [coords]);

  useEffect(() => {
    onChangeRef.current = onChangeCoords;
  }, [onChangeCoords]);

  useEffect(() => {
    modoArrastoRef.current = modoArrasto;
  }, [modoArrasto]);

  const segmentosDaRodovia = useMemo(() => {
    if (!segmentosReferencia.length) return [];
    const alvo = normalizarTexto(rodoviaAlvo);
    if (!alvo) return segmentosReferencia.slice(0, 30);
    const filtrados = segmentosReferencia.filter((s) =>
      normalizarTexto(s.rodovia).includes(alvo)
    );
    return filtrados.length > 0 ? filtrados : segmentosReferencia.slice(0, 30);
  }, [segmentosReferencia, rodoviaAlvo]);

  const aplicarContornoAutomatico = () => {
    setAvisoContorno('');
    if (coords.length < 2) {
      setAvisoContorno('Marque pelo menos 2 pontos (início e fim) no mapa para encaixar o contorno.');
      return;
    }
    const inicio = coords[0];
    const fim = coords[coords.length - 1];
    const recorte = extrairContornoEntrePontos(segmentosDaRodovia, inicio, fim);
    if (!recorte || recorte.length < 2) {
      setAvisoContorno('Não foi encontrado contorno próximo na base KMZ. Continue contornando à mão.');
      return;
    }
    onChangeCoords(recorte);
    setAvisoContorno(`Contorno encaixado com ${recorte.length} pontos ao longo da malha KMZ.`);
  };

  useEffect(() => {
    let ativo = true;

    carregarLeaflet()
      .then((L) => {
        if (!ativo || !containerRef.current || mapRef.current) return;

        const pontoInicial: [number, number] =
          coordsRef.current.length > 0
            ? [coordsRef.current[0][1], coordsRef.current[0][0]]
            : segmentosDaRodovia[0]?.coordenadas.length
            ? [
                segmentosDaRodovia[0].coordenadas[0][1],
                segmentosDaRodovia[0].coordenadas[0][0],
              ]
            : [-26.475, -52.528];

        const map = L.map(containerRef.current, {
          center: pontoInicial,
          zoom: 14,
        });

        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap',
          maxZoom: 19,
        }).addTo(map);

        const group = L.layerGroup().addTo(map);
        mapRef.current = map;
        layerGroupRef.current = group;

        if (coordsRef.current.length >= 2) {
          map.fitBounds(
            L.latLngBounds(coordsRef.current.map(([lon, lat]: [number, number]) => [lat, lon])),
            { padding: [30, 30] }
          );
        } else if (segmentosDaRodovia.length > 0) {
          const todosPontos = segmentosDaRodovia.flatMap((s) =>
            s.coordenadas.map(([lon, lat]) => [lat, lon])
          );
          if (todosPontos.length >= 2) {
            map.fitBounds(L.latLngBounds(todosPontos), { padding: [30, 30] });
          }
        }

        const adicionarPonto = (latlng: { lat: number; lng: number }, minDistanciaMetros = 0) => {
          const novoPonto: [number, number] = [
            Number(latlng.lng.toFixed(6)),
            Number(latlng.lat.toFixed(6)),
          ];
          const atual = coordsRef.current;
          if (atual.length > 0 && minDistanciaMetros > 0) {
            const ultimo = atual[atual.length - 1];
            const distM = haversineKm(ultimo[0], ultimo[1], novoPonto[0], novoPonto[1]) * 1000;
            if (distM < minDistanciaMetros) return;
          }
          onChangeRef.current([...atual, novoPonto]);
        };

        map.on('click', (e: any) => {
          setAvisoContorno('');
          adicionarPonto(e.latlng, 0);
        });

        map.on('mousedown', (e: any) => {
          if (!modoArrastoRef.current) return;
          desenhandoRef.current = true;
          map.dragging.disable();
          adicionarPonto(e.latlng, 0);
        });

        map.on('mousemove', (e: any) => {
          if (!modoArrastoRef.current || !desenhandoRef.current) return;
          adicionarPonto(e.latlng, 18);
        });

        const finalizarArrasto = () => {
          if (!desenhandoRef.current) return;
          desenhandoRef.current = false;
          map.dragging.enable();
        };

        map.on('mouseup', finalizarArrasto);
        map.on('mouseout', finalizarArrasto);

        setTimeout(() => map.invalidateSize(), 120);
      })
      .catch((err) => {
        if (ativo) setErroMapa(err?.message || 'Não foi possível carregar o mapa.');
      });

    return () => {
      ativo = false;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        layerGroupRef.current = null;
      }
    };
  }, []);

  const focarSegmento = (seg: SegmentoGeoSIE) => {
    const L = (window as any).L;
    if (!L || !mapRef.current || seg.coordenadas.length < 2) return;
    const bounds = L.latLngBounds(seg.coordenadas.map(([lon, lat]) => [lat, lon]));
    mapRef.current.fitBounds(bounds, { padding: [30, 30] });
  };

  useEffect(() => {
    if (!mapRef.current || coords.length > 0 || segmentosDaRodovia.length === 0) return;
    const L = (window as any).L;
    if (!L) return;
    const todosPontos = segmentosDaRodovia.flatMap((s) =>
      s.coordenadas.map(([lon, lat]) => [lat, lon])
    );
    if (todosPontos.length >= 2) {
      mapRef.current.fitBounds(L.latLngBounds(todosPontos), { padding: [30, 30] });
    }
  }, [rodoviaAlvo]);

  useEffect(() => {
    const L = (window as any).L;
    const group = layerGroupRef.current;
    if (!L || !group) return;

    group.clearLayers();

    segmentosDaRodovia.forEach((seg) => {
      if (seg.coordenadas.length >= 2) {
        L.polyline(
          seg.coordenadas.map(([lon, lat]) => [lat, lon]),
          {
            color: '#475569',
            weight: 3,
            dashArray: '6, 6',
            opacity: 0.65,
          }
        )
          .bindTooltip(`${seg.rodovia} — ${seg.trecho}`)
          .addTo(group);
      }
    });

    if (coords.length >= 2) {
      L.polyline(
        coords.map(([lon, lat]) => [lat, lon]),
        {
          color: '#15803D',
          weight: 5,
        }
      ).addTo(group);
    }

    coords.forEach(([lon, lat], idx) => {
      const ehInicio = idx === 0;
      const ehFim = idx === coords.length - 1 && coords.length > 1;
      const cor = ehInicio ? '#15803D' : ehFim ? '#D97706' : '#0F172A';

      const marker = L.circleMarker([lat, lon], {
        radius: ehInicio || ehFim ? 8 : 4,
        color: '#FFFFFF',
        weight: 2,
        fillColor: cor,
        fillOpacity: 1,
      }).addTo(group);

      if (ehInicio) {
        marker.bindTooltip(`KM ${kmInicial || '0'} (Início)`, {
          permanent: true,
          direction: 'top',
          offset: [0, -6],
        });
      } else if (ehFim) {
        marker.bindTooltip(`KM ${kmFinal || 'Fim'} (Final)`, {
          permanent: true,
          direction: 'top',
          offset: [0, -6],
        });
      }
    });
  }, [coords, kmInicial, kmFinal, segmentosDaRodovia]);

  return (
    <div className="rounded-xl bg-slate-50 border border-slate-300 p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold text-slate-900">
            Mapa do Trecho ({coords.length} ponto(s))
          </p>
          <p className="text-[11px] text-slate-600">
            {modoArrasto
              ? 'Arraste segurando o clique para contornar as curvas ou clique em pontos do início ao fim.'
              : 'Clique nos pontos ao longo do contorno do início ao fim.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setModoArrasto((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
              modoArrasto
                ? 'bg-emerald-700 text-white border-emerald-700'
                : 'bg-white text-slate-800 border-slate-300'
            }`}
          >
            {modoArrasto ? 'Modo: Arrastar contorno' : 'Modo: Clique por ponto'}
          </button>

          <button
            type="button"
            onClick={aplicarContornoAutomatico}
            className="px-2.5 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 border border-amber-300 text-[11px] font-bold text-amber-950 cursor-pointer"
          >
            Encaixar no contorno do KMZ
          </button>

          {segmentosDaRodovia.length > 0 && (
            <select
              value={segmentoSelecionadoId}
              onChange={(e) => {
                const id = e.target.value;
                setSegmentoSelecionadoId(id);
                const seg = segmentosDaRodovia.find((s) => s.id === id);
                if (seg) focarSegmento(seg);
              }}
              className="rounded-lg bg-white border border-slate-300 px-2 py-1.5 text-[11px] font-medium text-slate-800 max-w-48"
            >
              <option value="">Ir para trecho do KMZ...</option>
              {segmentosDaRodovia.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.rodovia} — {s.trecho}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            disabled={coords.length === 0}
            onClick={() => onChangeCoords(coords.slice(0, -1))}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 disabled:opacity-40 text-[11px] font-semibold text-slate-800 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" /> Desfazer
          </button>

          <button
            type="button"
            disabled={coords.length === 0}
            onClick={() => onChangeCoords([])}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 disabled:opacity-40 text-[11px] font-semibold text-red-700 cursor-pointer"
          >
            <Eraser className="w-3.5 h-3.5" /> Limpar
          </button>
        </div>
      </div>

      {avisoContorno && (
        <p className="text-[11px] font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-1.5">
          {avisoContorno}
        </p>
      )}

      {erroMapa ? (
        <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-700">
          {erroMapa}
        </div>
      ) : (
        <div
          ref={containerRef}
          className="w-full h-80 rounded-lg border border-slate-300 overflow-hidden z-0"
        />
      )}
    </div>
  );
}

interface MiniMapaLocalizacaoProps {
  lat?: number;
  lon?: number;
  coordsDesenho?: [number, number][];
}

function MiniMapaLocalizacao({ lat, lon, coordsDesenho }: MiniMapaLocalizacaoProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const layerRef = useRef<any>(null);

  useEffect(() => {
    let ativo = true;
    carregarLeaflet().then((L) => {
      if (!ativo || !containerRef.current || mapRef.current) return;
      const centro: [number, number] =
        lat !== undefined && lon !== undefined
          ? [lat, lon]
          : coordsDesenho?.[0]
          ? [coordsDesenho[0][1], coordsDesenho[0][0]]
          : [-26.475, -52.528];

      const map = L.map(containerRef.current, {
        center: centro,
        zoom: 13,
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap',
        maxZoom: 19,
      }).addTo(map);

      const group = L.layerGroup().addTo(map);
      mapRef.current = map;
      layerRef.current = group;
      setTimeout(() => map.invalidateSize(), 120);
    });

    return () => {
      ativo = false;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        layerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const L = (window as any).L;
    const map = mapRef.current;
    const group = layerRef.current;
    if (!L || !map || !group) return;

    group.clearLayers();

    if (coordsDesenho && coordsDesenho.length >= 2) {
      L.polyline(
        coordsDesenho.map(([cLon, cLat]) => [cLat, cLon]),
        { color: '#15803D', weight: 4 }
      ).addTo(group);
    }

    if (lat !== undefined && lon !== undefined) {
      L.circleMarker([lat, lon], {
        radius: 7,
        color: '#FFFFFF',
        weight: 2,
        fillColor: '#DC2626',
        fillOpacity: 1,
      }).addTo(group);
      map.setView([lat, lon], 14);
    } else if (coordsDesenho && coordsDesenho.length >= 2) {
      map.fitBounds(
        L.latLngBounds(coordsDesenho.map(([cLon, cLat]) => [cLat, cLon])),
        { padding: [20, 20] }
      );
    }
  }, [lat, lon, coordsDesenho]);

  return (
    <div
      ref={containerRef}
      className="w-full h-44 rounded-xl border border-slate-200 overflow-hidden z-0"
    />
  );
}

async function extrairGpsExif(file: File): Promise<{ lat: number; lon: number } | null> {
  const buffer = await file.slice(0, 131072).arrayBuffer();
  const view = new DataView(buffer);
  if (view.byteLength < 4 || view.getUint16(0, false) !== 0xffd8) return null;

  let offset = 2;
  while (offset + 4 < view.byteLength) {
    const marker = view.getUint16(offset, false);
    offset += 2;

    if (marker === 0xffe1) {
      const header = new TextDecoder().decode(new Uint8Array(buffer, offset + 2, 4));
      if (header !== 'Exif') return null;

      const tiffStart = offset + 8;
      const little = view.getUint16(tiffStart, false) === 0x4949;
      const firstIfd = view.getUint32(tiffStart + 4, little);
      const ifd0 = tiffStart + firstIfd;
      const entries = view.getUint16(ifd0, little);

      let gpsOffset: number | null = null;
      for (let i = 0; i < entries; i++) {
        const entry = ifd0 + 2 + i * 12;
        if (view.getUint16(entry, little) === 0x8825) {
          gpsOffset = tiffStart + view.getUint32(entry + 8, little);
          break;
        }
      }
      if (!gpsOffset) return null;

      const lerRacionais = (valOffset: number): [number, number, number] => {
        const arr: number[] = [];
        for (let k = 0; k < 3; k++) {
          const num = view.getUint32(valOffset + k * 8, little);
          const den = view.getUint32(valOffset + k * 8 + 4, little);
          arr.push(den ? num / den : 0);
        }
        return [arr[0], arr[1], arr[2]];
      };

      const gpsEntries = view.getUint16(gpsOffset, little);
      let latRef = 'S';
      let lonRef = 'W';
      let latDms: [number, number, number] | null = null;
      let lonDms: [number, number, number] | null = null;

      for (let i = 0; i < gpsEntries; i++) {
        const entry = gpsOffset + 2 + i * 12;
        const tag = view.getUint16(entry, little);
        const valOff = tiffStart + view.getUint32(entry + 8, little);
        if (tag === 1) latRef = String.fromCharCode(view.getUint8(entry + 8));
        if (tag === 2) latDms = lerRacionais(valOff);
        if (tag === 3) lonRef = String.fromCharCode(view.getUint8(entry + 8));
        if (tag === 4) lonDms = lerRacionais(valOff);
      }

      if (!latDms || !lonDms) return null;
      let lat = latDms[0] + latDms[1] / 60 + latDms[2] / 3600;
      let lon = lonDms[0] + lonDms[1] / 60 + lonDms[2] / 3600;
      if (latRef === 'S') lat *= -1;
      if (lonRef === 'W') lon *= -1;
      return { lat, lon };
    }

    if ((marker & 0xff00) !== 0xff00) break;
    offset += view.getUint16(offset, false);
  }
  return null;
}

function lerArquivoComoDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Falha ao ler imagem'));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export default function App() {
  const [rota, setRota] = useState<RotaApp>('vistoria');
  const [drawerAberto, setDrawerAberto] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [processandoLote, setProcessandoLote] = useState(false);
  const [buscandoGps, setBuscandoGps] = useState(false);
  const [fotoModal, setFotoModal] = useState<OcorrenciaVistoria | null>(null);
  const inputContratoRef = useRef<HTMLInputElement | null>(null);

  const [andamentoObraTexto, setAndamentoObraTexto] = useState('');
  const [diarioManualTexto, setDiarioManualTexto] = useState('');

  const [baseGeoSIE, setBaseGeoSIE] = useState<BaseGeoSIESalva | null>(null);
  const [statusBase, setStatusBase] = useState('');
  const [filtroBase, setFiltroBase] = useState('');

  const [mapaInvertidos, setMapaInvertidos] = useState<Record<string, boolean>>(() => {
    try {
      const s = localStorage.getItem(STORAGE_INVERTIDOS);
      if (s) return JSON.parse(s);
    } catch {
      // ignora
    }
    return {};
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_INVERTIDOS, JSON.stringify(mapaInvertidos));
    } catch {
      // ignora
    }
  }, [mapaInvertidos]);

  useEffect(() => {
    carregarBaseGeoSIE().then((b) => {
      if (b) setBaseGeoSIE(b);
    });
  }, []);

  const [obras, setObras] = useState<ObraRodoviaria[]>(() => {
    try {
      const s = localStorage.getItem(STORAGE_OBRAS);
      if (s) return JSON.parse(s);
    } catch {
      // ignora
    }
    return OBRAS_INICIAIS;
  });

  const [ocorrencias, setOcorrencias] = useState<OcorrenciaVistoria[]>(() => {
    try {
      const s = localStorage.getItem(STORAGE_OCORRENCIAS);
      if (s) return JSON.parse(s);
    } catch {
      // ignora
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_OBRAS, JSON.stringify(obras));
    } catch {
      // ignora
    }
  }, [obras]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_OCORRENCIAS, JSON.stringify(ocorrencias));
    } catch {
      // ignora
    }
  }, [ocorrencias]);

  const [obraAtivaId, setObraAtivaId] = useState<string>(
    () => obras[0]?.id || 'obra-sc350-lote1'
  );
  const [dataVistoria, setDataVistoria] = useState<string>(() => hojeIso());

  const obraAtiva = useMemo(
    () => obras.find((o) => o.id === obraAtivaId) || obras[0],
    [obras, obraAtivaId]
  );

  // Campos livres para preencher no cadastro de nova obra
  const [formContrato, setFormContrato] = useState('');
  const [formBemPublico, setFormBemPublico] = useState('');
  const [formContratante, setFormContratante] = useState('');
  const [formContratado, setFormContratado] = useState('');
  const [formOrgaoFiscalizador, setFormOrgaoFiscalizador] = useState('');
  const [formValorContrato, setFormValorContrato] = useState('');
  const [formPeriodoContrato, setFormPeriodoContrato] = useState('');
  const [formDataFinalGarantia, setFormDataFinalGarantia] = useState('');
  const [formKmIni, setFormKmIni] = useState('');
  const [formKmFim, setFormKmFim] = useState('');
  const [formDesenhoAtivo, setFormDesenhoAtivo] = useState(false);
  const [formCoordsDesenho, setFormCoordsDesenho] = useState<[number, number][]>([]);

  // Campos livres para preencher na edição de obra cadastrada
  const [editandoObraId, setEditandoObraId] = useState<string | null>(null);
  const [editContrato, setEditContrato] = useState('');
  const [editBemPublico, setEditBemPublico] = useState('');
  const [editContratante, setEditContratante] = useState('');
  const [editContratado, setEditContratado] = useState('');
  const [editOrgaoFiscalizador, setEditOrgaoFiscalizador] = useState('');
  const [editValorContrato, setEditValorContrato] = useState('');
  const [editPeriodoContrato, setEditPeriodoContrato] = useState('');
  const [editDataFinalGarantia, setEditDataFinalGarantia] = useState('');
  const [editKmIni, setEditKmIni] = useState('');
  const [editKmFim, setEditKmFim] = useState('');
  const [editDesenhoAtivo, setEditDesenhoAtivo] = useState(false);
  const [editCoordsDesenho, setEditCoordsDesenho] = useState<[number, number][]>([]);

  const [coordTesteInput, setCoordTesteInput] = useState('');
  const [avisoSimulador, setAvisoSimulador] = useState('');
  const [fichaGeoSieAtual, setFichaGeoSieAtual] = useState<ResultadoLocalizadorKM | null>(null);

  const registrosDoDia = useMemo(
    () =>
      ocorrencias
        .filter((r) => r.obraId === obraAtiva?.id && r.dataVistoria === dataVistoria)
        .sort((a, b) => a.kmNumerico - b.kmNumerico),
    [ocorrencias, obraAtiva?.id, dataVistoria]
  );

  const diarioGeradoDasFotos = useMemo(() => {
    const obsFotos = registrosDoDia
      .map((r) => (r.observacao || '').trim())
      .filter((t) => t.length > 0)
      .map((t) => (/[.!?]$/.test(t) ? t : `${t}.`))
      .join(' ');
    const extra = diarioManualTexto.trim();
    if (obsFotos && extra) return `${obsFotos} ${extra}`;
    return obsFotos || extra || '';
  }, [registrosDoDia, diarioManualTexto]);

  const segmentosFiltrados = useMemo(() => {
    if (!baseGeoSIE) return [];
    const termo = normalizarTexto(filtroBase);
    if (!termo) return baseGeoSIE.segmentos.slice(0, 60);
    return baseGeoSIE.segmentos
      .filter((s) =>
        normalizarTexto(`${s.rodovia} ${s.trecho} ${s.codigoTrecho} ${s.situacao}`).includes(termo)
      )
      .slice(0, 60);
  }, [baseGeoSIE, filtroBase]);

  const selecionarObraEIniciarVistoria = (idObra: string) => {
    if (!idObra) return;
    setObraAtivaId(idObra);
    setDataVistoria(hojeIso());
    setFichaGeoSieAtual(null);
    setAvisoSimulador('');
    setRota('vistoria');
    setDrawerAberto(false);
  };

  const abrirCadastroObra = () => {
    setFormContrato('');
    setFormBemPublico('');
    setFormContratante('');
    setFormContratado('');
    setFormOrgaoFiscalizador('');
    setFormValorContrato('');
    setFormPeriodoContrato('');
    setFormDataFinalGarantia('');
    setFormKmIni('');
    setFormKmFim('');
    setFormDesenhoAtivo(false);
    setFormCoordsDesenho([]);
    setEditandoObraId(null);
    setRota('obras');
    setDrawerAberto(false);
    setTimeout(() => inputContratoRef.current?.focus(), 60);
  };

  const iniciarEdicaoObra = (obra: ObraRodoviaria) => {
    setEditandoObraId(obra.id);
    setEditContrato(obra.contrato || '');
    setEditBemPublico(obra.bemPublico || '');
    setEditContratante(obra.contratante || '');
    setEditContratado(obra.contratada || '');
    setEditOrgaoFiscalizador(obra.orgaoFiscalizador || '');
    setEditValorContrato(obra.valorContrato || '');
    setEditPeriodoContrato(obra.periodoContrato || '');
    setEditDataFinalGarantia(obra.dataFinalGarantia || '');
    setEditKmIni(obra.kmInicial ? String(obra.kmInicial) : '');
    setEditKmFim(obra.kmFinal ? String(obra.kmFinal) : '');
    setEditDesenhoAtivo(Boolean(obra.desenhoAtivo));
    setEditCoordsDesenho(obra.coordenadasDesenho || []);
  };

  const salvarEdicaoObra = (idObra: string) => {
    const novoIni = parseFloat(editKmIni.replace(',', '.'));
    const novoFim = parseFloat(editKmFim.replace(',', '.'));
    const bemPublicoLimpo = editBemPublico.trim();

    setObras((prev) =>
      prev.map((o) => {
        if (o.id !== idObra) return o;
        const bp = bemPublicoLimpo || o.bemPublico;
        const rod = extrairRodoviaDoBemPublico(bp, o.rodovia);
        const trc = extrairTrechoDoBemPublico(bp, o.trecho);
        const usarDesenho = editDesenhoAtivo && editCoordsDesenho.length >= 2;
        return {
          ...o,
          rodovia: rod,
          trecho: trc,
          nomeObra: `${rod} — ${trc}`,
          contrato: editContrato.trim(),
          bemPublico: bp,
          contratante: editContratante.trim(),
          contratada: editContratado.trim(),
          orgaoFiscalizador: editOrgaoFiscalizador.trim(),
          valorContrato: editValorContrato.trim(),
          periodoContrato: editPeriodoContrato.trim(),
          dataFinalGarantia: editDataFinalGarantia.trim(),
          kmInicial: Number.isNaN(novoIni) ? o.kmInicial : novoIni,
          kmFinal: Number.isNaN(novoFim) ? o.kmFinal : novoFim,
          desenhoAtivo: usarDesenho,
          coordenadasDesenho: usarDesenho ? editCoordsDesenho : undefined,
        };
      })
    );
    setEditandoObraId(null);
  };

  const handleCriarObra = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formBemPublico.trim()) return;
    const bp = formBemPublico.trim();
    const rod = extrairRodoviaDoBemPublico(bp, 'SC-000');
    const trc = extrairTrechoDoBemPublico(bp, bp);
    const usarDesenho = formDesenhoAtivo && formCoordsDesenho.length >= 2;

    const nova: ObraRodoviaria = {
      id: `obra-${Date.now()}`,
      nomeObra: `${rod} — ${trc}`,
      rodovia: rod,
      trecho: trc,
      contrato: formContrato.trim(),
      bemPublico: bp,
      contratante: formContratante.trim(),
      contratada: formContratado.trim(),
      orgaoFiscalizador: formOrgaoFiscalizador.trim(),
      valorContrato: formValorContrato.trim(),
      periodoContrato: formPeriodoContrato.trim(),
      dataFinalGarantia: formDataFinalGarantia.trim(),
      fiscal: '',
      kmInicial: parseFloat(formKmIni.replace(',', '.')) || 0,
      kmFinal: parseFloat(formKmFim.replace(',', '.')) || 0,
      desenhoAtivo: usarDesenho,
      coordenadasDesenho: usarDesenho ? formCoordsDesenho : undefined,
    };

    setObras((prev) => [...prev, nova]);
    selecionarObraEIniciarVistoria(nova.id);
  };

  const handleUploadBaseGeoSIE = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatusBase('');
    try {
      const salva = await processarArquivoGeoSIE(file);
      setBaseGeoSIE(salva);
      setStatusBase(
        `Base KMZ salva: "${salva.nomeArquivo}" (${salva.segmentos.length} trechos).`
      );
    } catch (err: any) {
      setStatusBase(err?.message || 'Erro ao processar arquivo.');
    } finally {
      e.target.value = '';
    }
  };

  const recalcularFotosDoDia = (novoMapa: Record<string, boolean>) => {
    if (!obraAtiva) return;
    setOcorrencias((prev) =>
      prev.map((oc) => {
        if (oc.obraId !== obraAtiva.id || oc.dataVistoria !== dataVistoria) return oc;
        if (oc.lat === undefined || oc.lon === undefined) return oc;
        const res = localizarNaBaseLocal(oc.lat, oc.lon, baseGeoSIE, obraAtiva, novoMapa);
        if (!res.foraDoEixo && res.kmCalculado !== null) {
          return {
            ...oc,
            kmNumerico: res.kmCalculado,
            kmEstaca: res.estaca,
            trechoGeoSie: res.trecho,
            codigoTrecho: res.codigoTrecho,
            fonteKM: res.fonte,
            foraDoEixo: false,
          };
        }
        return oc;
      })
    );
  };

  const alternarSentidoTrecho = (codigoTrecho: string) => {
    if (!codigoTrecho || codigoTrecho === '-' || codigoTrecho === 'MAPA') return;
    const seg = baseGeoSIE?.segmentos.find((s) => s.codigoTrecho === codigoTrecho);
    const atual = seg ? segmentoEstaInvertido(seg, mapaInvertidos) : !!mapaInvertidos[codigoTrecho];
    const novoMapa = { ...mapaInvertidos, [codigoTrecho]: !atual };
    setMapaInvertidos(novoMapa);
    recalcularFotosDoDia(novoMapa);
    if (
      fichaGeoSieAtual &&
      fichaGeoSieAtual.lat !== undefined &&
      fichaGeoSieAtual.lon !== undefined &&
      obraAtiva
    ) {
      setFichaGeoSieAtual(
        localizarNaBaseLocal(
          fichaGeoSieAtual.lat,
          fichaGeoSieAtual.lon,
          baseGeoSIE,
          obraAtiva,
          novoMapa
        )
      );
    }
  };

  const handleProcessarFotosEmLote = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length || !obraAtiva) return;

    setProcessandoLote(true);
    try {
      const novasOcorrencias: OcorrenciaVistoria[] = [];

      for (const file of files) {
        const [dataUrl, gps] = await Promise.all([
          lerArquivoComoDataUrl(file),
          extrairGpsExif(file),
        ]);

        let kmNum = 0;
        let estaca = 'Conferir KM';
        let coordStr = 'Sem GPS EXIF';
        let rodoviaSeg = obraAtiva.rodovia;
        let trechoSeg = obraAtiva.trecho;
        let codTrecho = '-';
        let situacaoSeg = '-';
        let distEixo: number | null = null;
        let foraDoEixo = true;
        let fonteKM = 'Sem GPS EXIF';

        if (gps) {
          coordStr = `${gps.lat.toFixed(6)}, ${gps.lon.toFixed(6)}`;
          const res = localizarNaBaseLocal(gps.lat, gps.lon, baseGeoSIE, obraAtiva, mapaInvertidos);

          rodoviaSeg = res.rodovia;
          trechoSeg = res.trecho;
          codTrecho = res.codigoTrecho;
          situacaoSeg = res.situacao;
          distEixo = res.distanciaMetros;
          foraDoEixo = res.foraDoEixo;
          fonteKM = res.fonte;

          if (!res.foraDoEixo && res.kmCalculado !== null) {
            kmNum = res.kmCalculado;
            estaca = res.estaca;
          } else {
            estaca = 'Conferir KM';
          }

          setFichaGeoSieAtual(res);
        }

        novasOcorrencias.push({
          id: `oc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          obraId: obraAtiva.id,
          dataVistoria,
          src: dataUrl,
          kmNumerico: kmNum,
          kmEstaca: estaca,
          status: 'Em Execução',
          coordenadas: coordStr,
          observacao: '',
          rodovia: rodoviaSeg,
          trechoGeoSie: trechoSeg,
          codigoTrecho: codTrecho,
          situacaoTrecho: situacaoSeg,
          distanciaEixoMetros: distEixo,
          foraDoEixo,
          fonteKM,
          lat: gps?.lat,
          lon: gps?.lon,
        });
      }

      setOcorrencias((prev) => [...prev, ...novasOcorrencias]);
    } finally {
      setProcessandoLote(false);
      e.target.value = '';
    }
  };

  const handleSimularCoordenadaGeoSIE = () => {
    setAvisoSimulador('');
    if (!obraAtiva) return;

    const par = parsearParCoordenadas(coordTesteInput);
    if (!par) {
      setAvisoSimulador('Formato inválido. Use decimal (-26.475681, -52.526986) ou GMS.');
      return;
    }

    const res = localizarNaBaseLocal(par.lat, par.lon, baseGeoSIE, obraAtiva, mapaInvertidos);
    setFichaGeoSieAtual(res);
  };

  const handleUsarGpsAtual = () => {
    setAvisoSimulador('');
    if (!obraAtiva || !navigator.geolocation) {
      setAvisoSimulador('Geolocalização não disponível neste navegador.');
      return;
    }

    setBuscandoGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lon = Number(pos.coords.longitude.toFixed(6));
        setCoordTesteInput(`${lat}, ${lon}`);
        const res = localizarNaBaseLocal(lat, lon, baseGeoSIE, obraAtiva, mapaInvertidos);
        setFichaGeoSieAtual(res);
        setBuscandoGps(false);
      },
      () => {
        setAvisoSimulador('Não foi possível obter a localização atual do aparelho.');
        setBuscandoGps(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const atualizarOcorrencia = (id: string, patch: Partial<OcorrenciaVistoria>) => {
    setOcorrencias((prev) => prev.map((o) => (o.id === id ? { ...o, ...patch } : o)));
  };

  const handleExportarWord = async () => {
    if (!obraAtiva || registrosDoDia.length === 0) return;
    setExportando(true);
    try {
      const corridos: TextoCorridoDocx[] = registrosDoDia.map((r) => ({
        kmNumerico: r.kmNumerico,
        kmEstaca: r.kmEstaca,
        texto: r.observacao || '',
      }));

      await exportarDocxRelatorio({
        rodovia: obraAtiva.rodovia,
        trecho: obraAtiva.trecho,
        contrato: obraAtiva.contrato,
        contratada: obraAtiva.contratada,
        fiscal: obraAtiva.orgaoFiscalizador || obraAtiva.fiscal || '',
        dataRelatorio: formatarDataBr(dataVistoria),
        andamentoObra: andamentoObraTexto,
        textosCorridos: corridos,
        fotos: registrosDoDia.map((r) => ({
          ...r,
          observacao: r.observacao || '',
        })),
      });
    } finally {
      setExportando(false);
    }
  };

  const pontoMapaAtual = useMemo(() => {
    if (fichaGeoSieAtual?.lat !== undefined && fichaGeoSieAtual?.lon !== undefined) {
      return { lat: fichaGeoSieAtual.lat, lon: fichaGeoSieAtual.lon };
    }
    const ultimaComGps = [...registrosDoDia]
      .reverse()
      .find((r) => r.lat !== undefined && r.lon !== undefined);
    if (ultimaComGps) {
      return { lat: ultimaComGps.lat, lon: ultimaComGps.lon };
    }
    return { lat: undefined, lon: undefined };
  }, [fichaGeoSieAtual, registrosDoDia]);

  return (
    <div className="min-h-screen bg-[#EEF2F6] text-slate-800 flex flex-col lg:flex-row">
      {/* Topo mobile */}
      <header className="lg:hidden sticky top-0 z-30 h-16 px-4 bg-[#0F2342] text-white flex items-center justify-between shadow-2xs">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setDrawerAberto(true)}
            className="p-2 rounded-lg bg-white/10 text-white"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div>
            <span className="font-bold text-sm block leading-tight">Inspeção Rodoviária</span>
            <span className="text-[11px] text-slate-300">Santa Catarina • SIE/SC</span>
          </div>
        </div>
        <button
          type="button"
          disabled={exportando || registrosDoDia.length === 0}
          onClick={handleExportarWord}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2563EB] disabled:opacity-50 text-white font-semibold text-xs"
        >
          <Download className="w-3.5 h-3.5" /> .docx
        </button>
      </header>

      {drawerAberto && (
        <div
          onClick={() => setDrawerAberto(false)}
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
        />
      )}

      {/* Barra lateral escura */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-64 shrink-0 bg-[#0F2342] text-slate-200 flex flex-col justify-between transition-transform ${
          drawerAberto ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div>
          <div className="h-16 px-5 border-b border-white/10 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-amber-400 text-slate-950 flex items-center justify-center font-bold">
                <Compass className="w-4 h-4" />
              </div>
              <span className="font-bold text-base tracking-tight text-white">VistoriaSC</span>
            </div>
            <button
              type="button"
              onClick={() => setDrawerAberto(false)}
              className="lg:hidden p-1 text-slate-300"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav className="p-3 space-y-1">
            {[
              { id: 'vistoria' as const, label: 'Fiscalização', icon: <FileText className="w-4 h-4" /> },
              { id: 'obras' as const, label: 'Obras', icon: <HardHat className="w-4 h-4" /> },
              { id: 'historico' as const, label: 'Histórico', icon: <Layers className="w-4 h-4" /> },
              { id: 'base-geosie' as const, label: 'Base KMZ / KML', icon: <MapIcon className="w-4 h-4" /> },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setRota(item.id);
                  setDrawerAberto(false);
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-sm cursor-pointer transition-colors ${
                  rota === item.id
                    ? 'bg-white/15 text-white font-semibold'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3">
                  {item.icon}
                  {item.label}
                </span>
              </button>
            ))}
          </nav>
        </div>

        <div className="p-4 border-t border-white/10 text-xs text-slate-400">
          {obraAtiva ? `${obraAtiva.contrato || obraAtiva.rodovia} • ${registrosDoDia.length} foto(s)` : 'Pronto'}
        </div>
      </aside>

      {/* Área principal */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Banner superior com fundo de rodovia */}
        <div
          className="relative overflow-hidden border-b border-slate-200 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 bg-cover bg-center"
          style={{ backgroundImage: BANNER_RODOVIA_SVG }}
        >
          <div className="absolute inset-0 bg-gradient-to-r from-[#EEF4FB]/85 via-[#E4EEF9]/75 to-[#DCE8F5]/85 pointer-events-none" />

          <div className="relative z-10 flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-400 text-slate-950 flex items-center justify-center shadow-2xs">
              <Compass className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 leading-tight">
                Inspeção Rodoviária
              </h1>
              <p className="text-xs text-slate-700 font-medium">
                Sistema Inteligente de Inspeção de Obras Rodoviárias
              </p>
            </div>
          </div>

          <div className="relative z-10 flex flex-wrap items-center gap-2.5">
            {obraAtiva && (
              <div className="bg-white/95 rounded-lg px-3.5 py-1.5 border border-slate-200 text-right shadow-2xs">
                <span className="text-[10px] uppercase tracking-wider text-slate-500 block">
                  Obra Atual
                </span>
                <strong className="text-xs font-bold text-slate-900">
                  {obraAtiva.contrato ? `${obraAtiva.contrato} • ` : ''}
                  {obraAtiva.rodovia}
                </strong>
              </div>
            )}
            <div className="bg-white/95 rounded-lg px-3.5 py-1.5 border border-slate-200 text-right shadow-2xs">
              <span className="text-[10px] uppercase tracking-wider text-slate-500 block">
                Data
              </span>
              <input
                type="date"
                value={dataVistoria}
                onChange={(e) => setDataVistoria(e.target.value)}
                className="text-xs font-bold text-slate-900 bg-transparent focus:outline-none"
              />
            </div>
            {rota === 'vistoria' && obraAtiva && (
              <button
                type="button"
                disabled={exportando || registrosDoDia.length === 0}
                onClick={handleExportarWord}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shadow-2xs"
              >
                <Download className="w-4 h-4" />
                {exportando ? 'Gerando...' : 'Exportar .docx'}
              </button>
            )}
          </div>
        </div>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {rota === 'vistoria' && obraAtiva && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Coluna esquerda */}
              <div className="lg:col-span-4 space-y-5">
                <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5 shadow-2xs">
                  <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
                    <HardHat className="w-4 h-4 text-amber-500" />
                    <span>Obra</span>
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs text-slate-500">Selecionar Obra</label>
                    <select
                      value={obraAtiva.id}
                      onChange={(e) => selecionarObraEIniciarVistoria(e.target.value)}
                      className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-900"
                    >
                      {obras.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.contrato ? `${o.contrato} — ` : ''}
                          {o.rodovia}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setRota('obras')}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" /> Gerenciar / Desenhar
                    </button>
                    <button
                      type="button"
                      onClick={abrirCadastroObra}
                      className="inline-flex items-center justify-center px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer"
                      title="Nova obra"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </section>

                <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2 shadow-2xs">
                  <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
                    <FileText className="w-4 h-4 text-[#2563EB]" />
                    <span>Inspeção Atual</span>
                  </div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                    <span>Em andamento</span>
                  </div>
                  <p className="text-xs text-slate-500">
                    Data de referência: {formatarDataBr(dataVistoria)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {obraAtiva.desenhoAtivo && (obraAtiva.coordenadasDesenho?.length ?? 0) >= 2
                      ? 'Mapa desenhado + fallback KMZ ativo'
                      : baseGeoSIE
                      ? `Base KMZ ativa (${baseGeoSIE.segmentos.length} trechos)`
                      : 'Sem base KMZ carregada'}
                  </p>
                </section>

                <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
                      <Layers className="w-4 h-4 text-[#0F2342]" />
                      <span>Dados da Obra</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        iniciarEdicaoObra(obraAtiva);
                        setRota('obras');
                      }}
                      className="text-[11px] font-semibold text-[#2563EB] hover:underline cursor-pointer"
                    >
                      Editar
                    </button>
                  </div>
                  <dl className="divide-y divide-slate-100 text-xs">
                    {obraAtiva.contrato && (
                      <div className="py-1.5 flex justify-between gap-2">
                        <dt className="text-slate-500 shrink-0">Contrato</dt>
                        <dd className="font-semibold text-slate-900 text-right">{obraAtiva.contrato}</dd>
                      </div>
                    )}
                    {obraAtiva.bemPublico && (
                      <div className="py-1.5 flex justify-between gap-2">
                        <dt className="text-slate-500 shrink-0">Bem Público</dt>
                        <dd className="font-semibold text-slate-900 text-right">{obraAtiva.bemPublico}</dd>
                      </div>
                    )}
                    {obraAtiva.contratante && (
                      <div className="py-1.5 flex justify-between gap-2">
                        <dt className="text-slate-500 shrink-0">Contratante</dt>
                        <dd className="font-semibold text-slate-900 text-right">{obraAtiva.contratante}</dd>
                      </div>
                    )}
                    {obraAtiva.contratada && (
                      <div className="py-1.5 flex justify-between gap-2">
                        <dt className="text-slate-500 shrink-0">Contratado</dt>
                        <dd className="font-semibold text-slate-900 text-right">{obraAtiva.contratada}</dd>
                      </div>
                    )}
                    {obraAtiva.orgaoFiscalizador && (
                      <div className="py-1.5 flex justify-between gap-2">
                        <dt className="text-slate-500 shrink-0">Órgão Fiscalizador</dt>
                        <dd className="font-semibold text-slate-900 text-right">
                          {obraAtiva.orgaoFiscalizador}
                        </dd>
                      </div>
                    )}
                    {obraAtiva.valorContrato && (
                      <div className="py-1.5 flex justify-between gap-2">
                        <dt className="text-slate-500 shrink-0">Valor do Contrato (R$)</dt>
                        <dd className="font-semibold text-slate-900 text-right">
                          {obraAtiva.valorContrato}
                        </dd>
                      </div>
                    )}
                    {obraAtiva.periodoContrato && (
                      <div className="py-1.5 flex justify-between gap-2">
                        <dt className="text-slate-500 shrink-0">Período do Contrato</dt>
                        <dd className="font-semibold text-slate-900 text-right">
                          {obraAtiva.periodoContrato}
                        </dd>
                      </div>
                    )}
                    {obraAtiva.dataFinalGarantia && (
                      <div className="py-1.5 flex justify-between gap-2">
                        <dt className="text-slate-500 shrink-0">Data Final da Garantia</dt>
                        <dd className="font-semibold text-slate-900 text-right">
                          {obraAtiva.dataFinalGarantia}
                        </dd>
                      </div>
                    )}
                  </dl>
                </section>
              </div>

              {/* Coluna direita */}
              <div className="lg:col-span-8 space-y-5">
                <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2.5 shadow-2xs">
                  <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <span className="text-[#2563EB]">Andamento da Obra</span>
                  </h2>
                  <textarea
                    rows={2}
                    value={andamentoObraTexto}
                    onChange={(e) => setAndamentoObraTexto(e.target.value)}
                    placeholder="Escreva aqui o andamento da obra..."
                    className="w-full rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-800 focus:outline-none focus:border-[#2563EB]"
                  />
                </section>

                <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2.5 shadow-2xs">
                  <h2 className="text-sm font-bold text-slate-900">Diário de Visita</h2>
                  <textarea
                    rows={3}
                    value={diarioGeradoDasFotos}
                    readOnly
                    placeholder="Gerado automaticamente a partir das observações preenchidas em cada foto..."
                    className="w-full rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-800 leading-relaxed"
                  />
                  <input
                    type="text"
                    value={diarioManualTexto}
                    onChange={(e) => setDiarioManualTexto(e.target.value)}
                    placeholder="Complemento opcional para o Diário de Visita..."
                    className="w-full rounded-xl bg-white border border-slate-200 px-3 py-2 text-xs text-slate-800"
                  />
                </section>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
                  <section className="md:col-span-8 bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-2xs flex flex-col justify-between">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                        <Camera className="w-4 h-4 text-emerald-600" />
                        <span>Registro Fotográfico</span>
                      </h2>
                      <span className="text-xs text-slate-500">
                        {processandoLote ? 'Calculando KMs...' : `${registrosDoDia.length} foto(s)`}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 items-center">
                      {registrosDoDia.slice(0, 3).map((foto) => (
                        <div
                          key={foto.id}
                          onClick={() => setFotoModal(foto)}
                          className="cursor-pointer group space-y-1 text-center"
                        >
                          <img
                            src={foto.src}
                            alt={foto.kmEstaca}
                            className="w-full h-20 object-cover rounded-lg border border-slate-200 group-hover:opacity-90"
                          />
                          <span className="block text-[11px] font-bold text-slate-800">
                            {foto.kmEstaca}
                          </span>
                        </div>
                      ))}

                      <label className="h-24 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 flex flex-col items-center justify-center gap-1 text-center p-2 cursor-pointer">
                        <Camera className="w-5 h-5 text-[#2563EB]" />
                        <span className="text-[11px] font-semibold text-slate-700">
                          Adicionar Fotos
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          onChange={handleProcessarFotosEmLote}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </section>

                  <section className="md:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 space-y-2.5 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-bold text-slate-900">Localização</h2>
                      <button
                        type="button"
                        disabled={buscandoGps}
                        onClick={handleUsarGpsAtual}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] cursor-pointer"
                      >
                        <LocateFixed className="w-3.5 h-3.5" /> GPS
                      </button>
                    </div>

                    <MiniMapaLocalizacao
                      lat={pontoMapaAtual.lat}
                      lon={pontoMapaAtual.lon}
                      coordsDesenho={obraAtiva.desenhoAtivo ? obraAtiva.coordenadasDesenho : undefined}
                    />

                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={coordTesteInput}
                        onChange={(e) => setCoordTesteInput(e.target.value)}
                        placeholder="LAT, LON ou GMS"
                        className="flex-1 min-w-0 rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 text-[11px]"
                      />
                      <button
                        type="button"
                        onClick={handleSimularCoordenadaGeoSIE}
                        className="px-2.5 py-1.5 rounded-lg bg-[#0F2342] text-white text-[11px] font-semibold cursor-pointer"
                      >
                        Ir
                      </button>
                    </div>
                    {avisoSimulador && (
                      <p className="text-[11px] text-red-600 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {avisoSimulador}
                      </p>
                    )}
                    {fichaGeoSieAtual && (
                      <div className="text-[11px] text-slate-700 bg-slate-50 rounded-lg p-2 border border-slate-200 flex items-center justify-between gap-2">
                        <span className="font-semibold text-emerald-700 truncate">
                          {fichaGeoSieAtual.foraDoEixo
                            ? 'Conferir KM'
                            : `${fichaGeoSieAtual.estaca} • ${fichaGeoSieAtual.fonte}`}
                        </span>
                        {fichaGeoSieAtual.codigoTrecho !== '-' &&
                          fichaGeoSieAtual.codigoTrecho !== 'MAPA' && (
                            <button
                              type="button"
                              onClick={() => alternarSentidoTrecho(fichaGeoSieAtual.codigoTrecho)}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-slate-300 text-[10px] font-semibold cursor-pointer"
                            >
                              <ArrowLeftRight className="w-3 h-3" /> Inverter
                            </button>
                          )}
                      </div>
                    )}
                  </section>
                </div>

                {/* Tabela de Ocorrências */}
                <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-500" />
                      <span>Ocorrências ({registrosDoDia.length})</span>
                    </h2>
                  </div>

                  {registrosDoDia.length === 0 ? (
                    <p className="text-xs text-slate-500 py-6 text-center">
                      Nenhuma foto adicionada nesta vistoria ainda. Clique em <strong>Adicionar Fotos</strong>.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500">
                            <th className="py-2.5 pr-3 font-semibold">Foto</th>
                            <th className="py-2.5 px-3 font-semibold">KM</th>
                            <th className="py-2.5 px-3 font-semibold">Observação</th>
                            <th className="py-2.5 px-3 font-semibold text-right">Visualizar</th>
                            <th className="py-2.5 pl-3 font-semibold text-right">Excluir</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {registrosDoDia.map((foto) => (
                            <tr key={foto.id} className="align-middle">
                              <td className="py-2.5 pr-3">
                                <img
                                  src={foto.src}
                                  alt={foto.kmEstaca}
                                  className="w-14 h-10 object-cover rounded-md border border-slate-200"
                                />
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={foto.kmEstaca}
                                    onChange={(e) =>
                                      atualizarOcorrencia(foto.id, {
                                        kmEstaca: e.target.value,
                                        foraDoEixo: false,
                                      })
                                    }
                                    className={`w-24 rounded-lg border px-2 py-1 text-xs font-bold ${
                                      foto.foraDoEixo
                                        ? 'bg-red-50 border-red-200 text-red-700'
                                        : 'bg-slate-50 border-slate-200 text-slate-900'
                                    }`}
                                  />
                                  {foto.codigoTrecho &&
                                    foto.codigoTrecho !== '-' &&
                                    foto.codigoTrecho !== 'MAPA' && (
                                      <button
                                        type="button"
                                        onClick={() => alternarSentidoTrecho(foto.codigoTrecho)}
                                        className="p-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                                        title="Inverter sentido"
                                      >
                                        <ArrowLeftRight className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                </div>
                                <span className="text-[10px] text-slate-400 block mt-0.5">
                                  {foto.fonteKM || ''}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 min-w-52">
                                <input
                                  type="text"
                                  value={foto.observacao}
                                  onChange={(e) =>
                                    atualizarOcorrencia(foto.id, { observacao: e.target.value })
                                  }
                                  placeholder="Escreva a observação desta foto..."
                                  className="w-full rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800"
                                />
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => setFotoModal(foto)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" /> Visualizar
                                </button>
                              </td>
                              <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOcorrencias((prev) =>
                                      prev.filter((item) => item.id !== foto.id)
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#DC2626] hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" /> Excluir
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}

          {rota === 'obras' && (
            <div className="space-y-5">
              {/* Cadastro de Nova Obra com campos livres */}
              <form
                onSubmit={handleCriarObra}
                className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-2xs"
              >
                <h2 className="text-sm font-bold text-slate-900">Cadastrar Nova Obra</h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 text-xs">
                  <div className="lg:col-span-4 space-y-1">
                    <label className="block font-semibold text-slate-600">Contrato</label>
                    <input
                      ref={inputContratoRef}
                      type="text"
                      value={formContrato}
                      onChange={(e) => setFormContrato(e.target.value)}
                      placeholder="Digite o número do contrato"
                      className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3 py-2"
                    />
                  </div>

                  <div className="lg:col-span-8 space-y-1">
                    <label className="block font-semibold text-slate-600">Bem Público *</label>
                    <input
                      type="text"
                      required
                      value={formBemPublico}
                      onChange={(e) => setFormBemPublico(e.target.value)}
                      placeholder="Descreva o bem público / rodovia / trecho"
                      className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3 py-2"
                    />
                  </div>

                  <div className="lg:col-span-6 space-y-1">
                    <label className="block font-semibold text-slate-600">Contratante</label>
                    <input
                      type="text"
                      value={formContratante}
                      onChange={(e) => setFormContratante(e.target.value)}
                      placeholder="Informe o contratante"
                      className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3 py-2"
                    />
                  </div>

                  <div className="lg:col-span-6 space-y-1">
                    <label className="block font-semibold text-slate-600">Contratado</label>
                    <input
                      type="text"
                      value={formContratado}
                      onChange={(e) => setFormContratado(e.target.value)}
                      placeholder="Informe o contratado"
                      className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3 py-2"
                    />
                  </div>

                  <div className="lg:col-span-6 space-y-1">
                    <label className="block font-semibold text-slate-600">Órgão Fiscalizador</label>
                    <input
                      type="text"
                      value={formOrgaoFiscalizador}
                      onChange={(e) => setFormOrgaoFiscalizador(e.target.value)}
                      placeholder="Informe o órgão fiscalizador"
                      className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3 py-2"
                    />
                  </div>

                  <div className="lg:col-span-6 space-y-1">
                    <label className="block font-semibold text-slate-600">Valor do Contrato (R$)</label>
                    <input
                      type="text"
                      value={formValorContrato}
                      onChange={(e) => setFormValorContrato(e.target.value)}
                      placeholder="0,00"
                      className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3 py-2"
                    />
                  </div>

                  <div className="lg:col-span-6 space-y-1">
                    <label className="block font-semibold text-slate-600">Período do Contrato</label>
                    <input
                      type="text"
                      value={formPeriodoContrato}
                      onChange={(e) => setFormPeriodoContrato(e.target.value)}
                      placeholder="Ex.: DD/MM/AAAA a DD/MM/AAAA"
                      className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3 py-2"
                    />
                  </div>

                  <div className="lg:col-span-6 space-y-1">
                    <label className="block font-semibold text-slate-600">Data Final da Garantia</label>
                    <input
                      type="text"
                      value={formDataFinalGarantia}
                      onChange={(e) => setFormDataFinalGarantia(e.target.value)}
                      placeholder="DD/MM/AAAA"
                      className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3 py-2"
                    />
                  </div>

                  <div className="lg:col-span-6 space-y-1">
                    <label className="block font-semibold text-slate-600">
                      KM Inicial / KM Final (Desenho no Mapa)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={formKmIni}
                        onChange={(e) => setFormKmIni(e.target.value)}
                        placeholder="KM Inicial"
                        className="w-1/2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2"
                      />
                      <input
                        type="text"
                        value={formKmFim}
                        onChange={(e) => setFormKmFim(e.target.value)}
                        placeholder="KM Final"
                        className="w-1/2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2"
                      />
                    </div>
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={formDesenhoAtivo}
                    onChange={(e) => setFormDesenhoAtivo(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Desenhar trecho no mapa real (com fallback automático na base KMZ)
                </label>

                {formDesenhoAtivo && (
                  <EditorMapaTrecho
                    coords={formCoordsDesenho}
                    onChangeCoords={setFormCoordsDesenho}
                    kmInicial={formKmIni}
                    kmFinal={formKmFim}
                    segmentosReferencia={baseGeoSIE?.segmentos || []}
                    rodoviaAlvo={extrairRodoviaDoBemPublico(formBemPublico, '')}
                  />
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white font-semibold text-xs cursor-pointer"
                  >
                    Salvar e Abrir Fiscalização
                  </button>
                </div>
              </form>

              {/* Lista e edição de obras cadastradas */}
              <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-2xs">
                <h3 className="text-sm font-bold text-slate-900">
                  Obras Cadastradas ({obras.length})
                </h3>
                <div className="space-y-3">
                  {obras.map((o) => {
                    const emEdicao = editandoObraId === o.id;
                    return (
                      <div
                        key={o.id}
                        className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3"
                      >
                        {emEdicao ? (
                          <div className="space-y-3 text-xs">
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
                              <div className="lg:col-span-4 space-y-1">
                                <label className="block font-semibold text-slate-600">Contrato</label>
                                <input
                                  type="text"
                                  value={editContrato}
                                  onChange={(e) => setEditContrato(e.target.value)}
                                  placeholder="Contrato"
                                  className="w-full rounded-lg bg-white border border-slate-300 px-3 py-1.5 font-bold"
                                />
                              </div>

                              <div className="lg:col-span-8 space-y-1">
                                <label className="block font-semibold text-slate-600">
                                  Bem Público
                                </label>
                                <input
                                  type="text"
                                  value={editBemPublico}
                                  onChange={(e) => setEditBemPublico(e.target.value)}
                                  placeholder="Bem Público"
                                  className="w-full rounded-lg bg-white border border-slate-300 px-3 py-1.5"
                                />
                              </div>

                              <div className="lg:col-span-6 space-y-1">
                                <label className="block font-semibold text-slate-600">
                                  Contratante
                                </label>
                                <input
                                  type="text"
                                  value={editContratante}
                                  onChange={(e) => setEditContratante(e.target.value)}
                                  placeholder="Contratante"
                                  className="w-full rounded-lg bg-white border border-slate-300 px-3 py-1.5"
                                />
                              </div>

                              <div className="lg:col-span-6 space-y-1">
                                <label className="block font-semibold text-slate-600">
                                  Contratado
                                </label>
                                <input
                                  type="text"
                                  value={editContratado}
                                  onChange={(e) => setEditContratado(e.target.value)}
                                  placeholder="Contratado"
                                  className="w-full rounded-lg bg-white border border-slate-300 px-3 py-1.5"
                                />
                              </div>

                              <div className="lg:col-span-6 space-y-1">
                                <label className="block font-semibold text-slate-600">
                                  Órgão Fiscalizador
                                </label>
                                <input
                                  type="text"
                                  value={editOrgaoFiscalizador}
                                  onChange={(e) => setEditOrgaoFiscalizador(e.target.value)}
                                  placeholder="Órgão Fiscalizador"
                                  className="w-full rounded-lg bg-white border border-slate-300 px-3 py-1.5"
                                />
                              </div>

                              <div className="lg:col-span-6 space-y-1">
                                <label className="block font-semibold text-slate-600">
                                  Valor do Contrato (R$)
                                </label>
                                <input
                                  type="text"
                                  value={editValorContrato}
                                  onChange={(e) => setEditValorContrato(e.target.value)}
                                  placeholder="Valor do Contrato (R$)"
                                  className="w-full rounded-lg bg-white border border-slate-300 px-3 py-1.5"
                                />
                              </div>

                              <div className="lg:col-span-6 space-y-1">
                                <label className="block font-semibold text-slate-600">
                                  Período do Contrato
                                </label>
                                <input
                                  type="text"
                                  value={editPeriodoContrato}
                                  onChange={(e) => setEditPeriodoContrato(e.target.value)}
                                  placeholder="Período do Contrato"
                                  className="w-full rounded-lg bg-white border border-slate-300 px-3 py-1.5"
                                />
                              </div>

                              <div className="lg:col-span-6 space-y-1">
                                <label className="block font-semibold text-slate-600">
                                  Data Final da Garantia
                                </label>
                                <input
                                  type="text"
                                  value={editDataFinalGarantia}
                                  onChange={(e) => setEditDataFinalGarantia(e.target.value)}
                                  placeholder="Data Final da Garantia"
                                  className="w-full rounded-lg bg-white border border-slate-300 px-3 py-1.5"
                                />
                              </div>

                              <div className="lg:col-span-6 space-y-1">
                                <label className="block font-semibold text-slate-600">
                                  KM Inicial / KM Final (Desenho)
                                </label>
                                <div className="flex gap-2">
                                  <input
                                    type="text"
                                    value={editKmIni}
                                    onChange={(e) => setEditKmIni(e.target.value)}
                                    placeholder="KM Inicial"
                                    className="w-1/2 rounded-lg bg-white border border-slate-300 px-3 py-1.5 font-bold"
                                  />
                                  <input
                                    type="text"
                                    value={editKmFim}
                                    onChange={(e) => setEditKmFim(e.target.value)}
                                    placeholder="KM Final"
                                    className="w-1/2 rounded-lg bg-white border border-slate-300 px-3 py-1.5 font-bold"
                                  />
                                </div>
                              </div>
                            </div>

                            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={editDesenhoAtivo}
                                onChange={(e) => setEditDesenhoAtivo(e.target.checked)}
                                className="rounded border-slate-300"
                              />
                              Usar traçado desenhado no mapa real (com fallback automático na base KMZ)
                            </label>

                            {editDesenhoAtivo && (
                              <EditorMapaTrecho
                                coords={editCoordsDesenho}
                                onChangeCoords={setEditCoordsDesenho}
                                kmInicial={editKmIni}
                                kmFinal={editKmFim}
                                segmentosReferencia={baseGeoSIE?.segmentos || []}
                                rodoviaAlvo={extrairRodoviaDoBemPublico(editBemPublico, o.rodovia)}
                              />
                            )}

                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditandoObraId(null)}
                                className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                onClick={() => salvarEdicaoObra(o.id)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2563EB] text-white text-xs font-semibold cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" /> Salvar alterações
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1 text-xs">
                              <div className="flex flex-wrap items-center gap-2">
                                {o.contrato && (
                                  <span className="font-bold text-[#2563EB]">{o.contrato}</span>
                                )}
                                <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-900 font-semibold">
                                  KM {o.kmInicial} a {o.kmFinal}
                                </span>
                                {o.desenhoAtivo && (o.coordenadasDesenho?.length ?? 0) >= 2 && (
                                  <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">
                                    Mapa + KMZ
                                  </span>
                                )}
                              </div>
                              <p className="font-bold text-slate-900">
                                {o.bemPublico || `${o.rodovia} — ${o.trecho}`}
                              </p>
                              {(o.contratada || o.orgaoFiscalizador) && (
                                <p className="text-slate-600 text-[11px]">
                                  {o.contratada ? `Contratado: ${o.contratada}` : ''}
                                  {o.contratada && o.orgaoFiscalizador ? ' • ' : ''}
                                  {o.orgaoFiscalizador
                                    ? `Órgão Fiscalizador: ${o.orgaoFiscalizador}`
                                    : ''}
                                </p>
                              )}
                              {(o.valorContrato || o.periodoContrato || o.dataFinalGarantia) && (
                                <p className="text-slate-500 text-[11px]">
                                  {o.valorContrato ? `Valor: ${o.valorContrato}` : ''}
                                  {o.periodoContrato ? ` • Período: ${o.periodoContrato}` : ''}
                                  {o.dataFinalGarantia ? ` • Garantia: ${o.dataFinalGarantia}` : ''}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => iniciarEdicaoObra(o)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" /> Editar
                              </button>
                              <button
                                type="button"
                                onClick={() => selecionarObraEIniciarVistoria(o.id)}
                                className="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                              >
                                Abrir
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {rota === 'historico' && (
            <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-2xs">
              <h2 className="text-sm font-bold text-slate-900">
                Histórico de Registros ({ocorrencias.length})
              </h2>
              {ocorrencias.length === 0 ? (
                <p className="text-xs text-slate-500">Nenhuma ocorrência salva ainda.</p>
              ) : (
                <div className="space-y-2.5">
                  {ocorrencias.map((oc) => (
                    <div
                      key={oc.id}
                      className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={oc.src}
                          alt={oc.kmEstaca}
                          className="w-12 h-12 rounded-lg object-cover border border-slate-200 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900">
                            {oc.rodovia} • {oc.kmEstaca} ({formatarDataBr(oc.dataVistoria)})
                          </p>
                          <p className="text-slate-600 truncate">{oc.trechoGeoSie}</p>
                          <p className="text-slate-500 truncate">{oc.observacao || 'Sem observação'}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setOcorrencias((prev) => prev.filter((item) => item.id !== oc.id))
                        }
                        className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {rota === 'base-geosie' && (
            <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Base Local (KMZ / KML / GeoJSON)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Base carregada para identificação automática de KM nas vistorias.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white font-semibold text-xs cursor-pointer">
                  <Upload className="w-4 h-4" /> Carregar Camada
                  <input
                    type="file"
                    accept=".geojson,.json,.kmz,.kml"
                    onChange={handleUploadBaseGeoSIE}
                    className="hidden"
                  />
                </label>
              </div>

              {statusBase && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {statusBase}
                </div>
              )}

              {baseGeoSIE && (
                <>
                  <input
                    type="text"
                    value={filtroBase}
                    onChange={(e) => setFiltroBase(e.target.value)}
                    placeholder="Filtrar por rodovia ou trecho..."
                    className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2 text-xs"
                  />
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-96 overflow-y-auto">
                    {segmentosFiltrados.map((s) => (
                      <div
                        key={s.id}
                        className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1"
                      >
                        <div className="flex justify-between font-bold">
                          <span className="text-[#2563EB]">{s.rodovia}</span>
                          <span className="text-slate-600">
                            KM {s.kmInicial?.toFixed(3) ?? '-'} → {s.kmFinal?.toFixed(3) ?? '-'}
                          </span>
                        </div>
                        <p className="font-semibold text-slate-900">{s.trecho}</p>
                        <p className="text-[11px] text-slate-500">
                          Cód: {s.codigoTrecho} • Situação: {s.situacao}
                        </p>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>
          )}
        </main>
      </div>

      {/* Modal Visualizar foto */}
      {fotoModal && (
        <div
          onClick={() => setFotoModal(null)}
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-3 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <strong className="text-sm font-bold text-slate-900">
                {fotoModal.rodovia} • {fotoModal.kmEstaca}
              </strong>
              <button
                type="button"
                onClick={() => setFotoModal(null)}
                className="p-1 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={fotoModal.src}
              alt={fotoModal.kmEstaca}
              className="w-full max-h-80 object-contain rounded-xl bg-slate-100 border border-slate-200"
            />
            <p className="text-xs text-slate-700">{fotoModal.observacao || 'Sem observação.'}</p>
            {fotoModal.lat !== undefined && fotoModal.lon !== undefined && (
              <a
                href={`https://www.google.com/maps?q=${fotoModal.lat},${fotoModal.lon}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline"
              >
                Abrir no Google Maps <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}