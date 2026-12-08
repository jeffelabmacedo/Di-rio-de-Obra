import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard,
  FileText,
  HardHat,
  Map as MapIcon,
  Menu,
  X,
  Compass,
  MapPin,
  Camera,
  Download,
  Plus,
  Trash2,
  Upload,
  Image as ImageIcon,
  Layers,
  CheckCircle2,
  AlertCircle,
  LocateFixed,
  ExternalLink,
  ArrowLeftRight,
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
  contratada: string;
  fiscal: string;
  kmInicial: number;
  kmFinal: number;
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

type RotaApp = 'inicio' | 'vistoria' | 'historico' | 'obras' | 'base-geosie';

const DISTANCIA_MAXIMA_EIXO_KM = 0.8;
const DB_NAME = 'fiscaliza_rodovias_sc_final_db';
const STORE_MALHA = 'base_geosie';
const CHAVE_MALHA = 'camada_rodovias_estaduais';
const STORAGE_OBRAS = 'fiscaliza_sc_obras_final_v1';
const STORAGE_OCORRENCIAS = 'fiscaliza_sc_ocorrencias_final_v1';
const STORAGE_INVERTIDOS = 'fiscaliza_sc_segmentos_invertidos_v1';

const OBRAS_INICIAIS: ObraRodoviaria[] = [
  {
    id: 'obra-sc156-sao-domingos',
    nomeObra: 'SC-156 — São Domingos / Contorno e Trecho',
    rodovia: 'SC-156',
    trecho: 'DIVISA SC/PR - DISTRITO VILA MILANI',
    contrato: 'CT-042/2024-SIE',
    contratada: 'Planaterra / CIDIRIOS',
    fiscal: 'Eng. Jefferson Macedo',
    kmInicial: 0,
    kmFinal: 23.5,
  },
  {
    id: 'obra-sc350-abelardo-passos',
    nomeObra: 'SC-350 — Abelardo Luz / Passos Maia',
    rodovia: 'SC-350',
    trecho: 'Abelardo Luz – Passos Maia',
    contrato: 'CT-118/2023-SIE',
    contratada: 'Consórcio Oeste Infra',
    fiscal: 'Eng. Jefferson Macedo',
    kmInicial: 12.4,
    kmFinal: 59.4,
  },
];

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
      detalheTecnico: 'Carregue o KMZ / KML / GeoJSON na aba Base Local (KMZ/KML).',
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
  const [rota, setRota] = useState<RotaApp>('inicio');
  const [drawerAberto, setDrawerAberto] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [processandoLote, setProcessandoLote] = useState(false);
  const [buscandoGps, setBuscandoGps] = useState(false);
  const inputRodoviaRef = useRef<HTMLInputElement | null>(null);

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
    () => obras[0]?.id || 'obra-sc156-sao-domingos'
  );
  const [dataVistoria, setDataVistoria] = useState<string>(() => hojeIso());

  const obraAtiva = useMemo(
    () => obras.find((o) => o.id === obraAtivaId) || obras[0],
    [obras, obraAtivaId]
  );

  const [formRodovia, setFormRodovia] = useState('');
  const [formTrecho, setFormTrecho] = useState('');
  const [formContrato, setFormContrato] = useState('');
  const [formContratada, setFormContratada] = useState('');
  const [formKmIni, setFormKmIni] = useState('0');
  const [formKmFim, setFormKmFim] = useState('23.5');

  const [coordTesteInput, setCoordTesteInput] = useState('-26.475681, -52.526986');
  const [avisoSimulador, setAvisoSimulador] = useState('');
  const [fichaGeoSieAtual, setFichaGeoSieAtual] = useState<ResultadoLocalizadorKM | null>(null);

  const registrosDoDia = useMemo(
    () =>
      ocorrencias
        .filter((r) => r.obraId === obraAtiva?.id && r.dataVistoria === dataVistoria)
        .sort((a, b) => a.kmNumerico - b.kmNumerico),
    [ocorrencias, obraAtiva?.id, dataVistoria]
  );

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
    setFormRodovia('');
    setFormTrecho('');
    setFormContrato('');
    setFormContratada('');
    setFormKmIni('0');
    setFormKmFim('23.5');
    setRota('obras');
    setDrawerAberto(false);
    setTimeout(() => inputRodoviaRef.current?.focus(), 60);
  };

  const handleCriarObra = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formRodovia.trim() || !formTrecho.trim()) return;
    const nova: ObraRodoviaria = {
      id: `obra-${Date.now()}`,
      nomeObra: `${formRodovia.trim().toUpperCase()} — ${formTrecho.trim()}`,
      rodovia: formRodovia.trim().toUpperCase(),
      trecho: formTrecho.trim(),
      contrato: formContrato.trim() || 'Sem contrato',
      contratada: formContratada.trim() || 'Não informada',
      fiscal: 'Eng. Jefferson Macedo',
      kmInicial: parseFloat(formKmIni.replace(',', '.')) || 0,
      kmFinal: parseFloat(formKmFim.replace(',', '.')) || 0,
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
            foraDoEixo: false,
          };
        }
        return oc;
      })
    );
  };

  const alternarSentidoTrecho = (codigoTrecho: string) => {
    if (!codigoTrecho || codigoTrecho === '-') return;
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
        texto: r.observacao || 'Registro fotográfico de acompanhamento da obra.',
      }));

      await exportarDocxRelatorio({
        rodovia: obraAtiva.rodovia,
        trecho: obraAtiva.trecho,
        contrato: obraAtiva.contrato,
        contratada: obraAtiva.contratada,
        fiscal: obraAtiva.fiscal,
        dataRelatorio: formatarDataBr(dataVistoria),
        textosCorridos: corridos,
        fotos: registrosDoDia.map((r) => ({
          ...r,
          observacao: r.observacao || 'Registro fotográfico de acompanhamento da obra.',
        })),
      });
    } finally {
      setExportando(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-800 flex flex-col lg:flex-row">
      <header className="lg:hidden sticky top-0 z-30 h-16 px-4 bg-white border-b border-slate-200 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setDrawerAberto(true)}
            className="p-2 rounded-xl bg-slate-100 border border-slate-200 text-slate-800"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div>
            <p className="text-[10px] font-mono font-bold uppercase tracking-widest text-amber-700">
              Rodovias SC
            </p>
            <h1 className="text-sm font-bold text-slate-900">Diário & Vistoria</h1>
          </div>
        </div>
        <button
          type="button"
          onClick={abrirCadastroObra}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs"
        >
          <Plus className="w-3.5 h-3.5" /> Nova Obra
        </button>
      </header>

      {drawerAberto && (
        <div
          onClick={() => setDrawerAberto(false)}
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
        />
      )}

      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-72 shrink-0 bg-white border-r border-slate-200 flex flex-col justify-between transition-transform ${
          drawerAberto ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div>
          <div className="h-20 px-5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center">
                <Compass className="w-5 h-5" />
              </div>
              <div>
                <p className="text-[10px] font-mono font-bold uppercase tracking-widest text-amber-700">
                  Rodovias SC
                </p>
                <span className="font-bold text-sm text-slate-900">Diário & Vistoria</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDrawerAberto(false)}
              className="lg:hidden p-1.5 rounded-lg text-slate-500"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-4 border-b border-slate-200 bg-slate-50/70 space-y-2.5">
            <label
              htmlFor="select-obra-ativa"
              className="block text-[11px] font-mono font-semibold uppercase text-slate-500"
            >
              Obra (Vistoria de Hoje)
            </label>
            <select
              id="select-obra-ativa"
              value={obraAtiva?.id || ''}
              onChange={(e) => selecionarObraEIniciarVistoria(e.target.value)}
              className="w-full rounded-xl bg-white border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-900"
            >
              {obras.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.rodovia} — {o.trecho}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={abrirCadastroObra}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Cadastrar Nova Obra
            </button>
          </div>

          <nav className="p-3 space-y-1">
            {[
              { id: 'inicio' as const, label: 'Início', icon: <LayoutDashboard className="w-4 h-4" /> },
              {
                id: 'vistoria' as const,
                label: 'Vistoria do Dia',
                icon: <FileText className="w-4 h-4" />,
                badge: registrosDoDia.length,
              },
              {
                id: 'historico' as const,
                label: 'Registros Salvos',
                icon: <Layers className="w-4 h-4" />,
                badge: ocorrencias.length,
              },
              {
                id: 'obras' as const,
                label: 'Obras',
                icon: <HardHat className="w-4 h-4" />,
                badge: obras.length,
              },
              {
                id: 'base-geosie' as const,
                label: 'Base Local (KMZ/KML)',
                icon: <MapIcon className="w-4 h-4" />,
                badge: baseGeoSIE?.segmentos.length ?? 0,
              },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setRota(item.id);
                  setDrawerAberto(false);
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm cursor-pointer ${
                  rota === item.id
                    ? 'bg-slate-900 text-white font-semibold'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <span className="flex items-center gap-3">
                  {item.icon}
                  {item.label}
                </span>
                {item.badge !== undefined && (
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 font-bold">
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>

        <div className="p-4 border-t border-slate-200 bg-slate-50 text-[11px] font-mono text-slate-500">
          KM individual por coordenada
        </div>
      </aside>

      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto w-full space-y-6">
        {rota === 'inicio' && obraAtiva && (
          <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4 shadow-2xs">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono font-semibold bg-amber-50 text-amber-800 border border-amber-200">
              <MapPin className="w-3.5 h-3.5" /> Localizador de KM por Foto • Base KMZ
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
              Escolha uma obra para iniciar a vistoria de hoje ({formatarDataBr(hojeIso())})
            </h2>
            <select
              value=""
              onChange={(e) => selecionarObraEIniciarVistoria(e.target.value)}
              className="w-full rounded-xl bg-slate-50 border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-900 cursor-pointer"
            >
              <option value="" disabled>
                Selecione uma obra cadastrada...
              </option>
              {obras.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.rodovia} — {o.trecho}
                </option>
              ))}
            </select>
          </section>
        )}

        {rota === 'obras' && (
          <form
            onSubmit={handleCriarObra}
            className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4 shadow-2xs"
          >
            <h2 className="text-lg font-bold text-slate-900">Cadastrar Nova Obra</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <input
                ref={inputRodoviaRef}
                type="text"
                required
                value={formRodovia}
                onChange={(e) => setFormRodovia(e.target.value)}
                placeholder="Rodovia (ex.: SC-156)"
                className="rounded-xl bg-slate-50 border border-slate-300 px-3 py-2 text-xs font-mono"
              />
              <input
                type="text"
                required
                value={formTrecho}
                onChange={(e) => setFormTrecho(e.target.value)}
                placeholder="Trecho"
                className="sm:col-span-2 rounded-xl bg-slate-50 border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={formContrato}
                onChange={(e) => setFormContrato(e.target.value)}
                placeholder="Contrato"
                className="rounded-xl bg-slate-50 border border-slate-300 px-3 py-2 text-xs font-mono"
              />
              <input
                type="text"
                value={formContratada}
                onChange={(e) => setFormContratada(e.target.value)}
                placeholder="Contratada"
                className="rounded-xl bg-slate-50 border border-slate-300 px-3 py-2 text-xs"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={formKmIni}
                  onChange={(e) => setFormKmIni(e.target.value)}
                  placeholder="KM Inicial"
                  className="w-1/2 rounded-xl bg-slate-50 border border-slate-300 px-3 py-2 text-xs font-mono"
                />
                <input
                  type="text"
                  value={formKmFim}
                  onChange={(e) => setFormKmFim(e.target.value)}
                  placeholder="KM Final"
                  className="w-1/2 rounded-xl bg-slate-50 border border-slate-300 px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs cursor-pointer"
              >
                Salvar e Iniciar Vistoria
              </button>
            </div>
          </form>
        )}

        {rota === 'base-geosie' && (
          <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Base Local (KMZ / KML / GeoJSON)
                </h2>
                <p className="text-xs text-slate-500">
                  Carregue o seu KMZ para calcular a estaca individual de cada fotografia.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs cursor-pointer">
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
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs font-medium text-emerald-800 flex items-center gap-2">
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
                  className="w-full rounded-xl bg-slate-50 border border-slate-300 px-3.5 py-2 text-xs"
                />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-96 overflow-y-auto">
                  {segmentosFiltrados.map((s) => (
                    <div
                      key={s.id}
                      className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1"
                    >
                      <div className="flex justify-between font-mono font-bold">
                        <span className="text-amber-800">{s.rodovia}</span>
                        <span className="text-slate-600">
                          KM {s.kmInicial?.toFixed(3) ?? '-'} → {s.kmFinal?.toFixed(3) ?? '-'}
                        </span>
                      </div>
                      <p className="font-semibold text-slate-900">{s.trecho}</p>
                      <p className="font-mono text-[11px] text-slate-500">
                        Cód: {s.codigoTrecho} • Situação: {s.situacao}
                      </p>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        )}

        {rota === 'historico' && (
          <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4 shadow-2xs">
            <h2 className="text-lg font-bold text-slate-900">
              Registros Salvos ({ocorrencias.length})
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
                        className="w-14 h-14 rounded-lg object-cover border border-slate-200 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="font-mono font-bold text-amber-800">
                          {oc.rodovia} • {oc.kmEstaca} ({formatarDataBr(oc.dataVistoria)})
                        </p>
                        <p className="text-slate-700 truncate">{oc.trechoGeoSie}</p>
                        <p className="text-slate-500 truncate">{oc.observacao || 'Sem legenda'}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setOcorrencias((prev) => prev.filter((item) => item.id !== oc.id))
                      }
                      className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {rota === 'vistoria' && obraAtiva && (
          <div className="space-y-6">
            <section className="rounded-2xl bg-white border border-slate-300 overflow-hidden shadow-2xs">
              <div className="bg-slate-900 text-white px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-widest text-amber-400">
                    Governo de Santa Catarina • SIE/SC
                  </p>
                  <p className="text-xs text-slate-300">
                    Vistoria do Dia: {formatarDataBr(dataVistoria)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={exportando || registrosDoDia.length === 0}
                  onClick={handleExportarWord}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  {exportando ? 'Gerando .docx...' : 'Exportar Word (.docx)'}
                </button>
              </div>
              <div className="p-5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <span className="text-slate-500 font-mono block">RODOVIA / TRECHO</span>
                  <strong className="text-slate-900">
                    {obraAtiva.rodovia} — {obraAtiva.trecho}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 font-mono block">CONTRATO / CONTRATADA</span>
                  <strong className="text-slate-900">
                    {obraAtiva.contrato} • {obraAtiva.contratada}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 font-mono block">FISCALIZAÇÃO</span>
                  <strong className="text-slate-900">{obraAtiva.fiscal}</strong>
                </div>
              </div>
            </section>

            <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div>
                  <h3 className="text-sm font-mono font-bold uppercase text-slate-900">
                    Localizador de Coordenadas e Fotos
                  </h3>
                  <p className="text-xs text-slate-500">
                    Calcula o KM individual de cada foto a partir do GPS EXIF e da base KMZ.
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-500">
                  {baseGeoSIE ? `${baseGeoSIE.segmentos.length} trechos na base` : 'Sem base local'}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                <div className="md:col-span-6 rounded-xl bg-slate-50 border-2 border-dashed border-slate-300 p-5 flex flex-col items-center justify-center text-center gap-2.5">
                  <ImageIcon className="w-7 h-7 text-amber-600" />
                  <p className="text-xs font-semibold text-slate-800">
                    {processandoLote
                      ? 'Lendo GPS EXIF e localizando no KMZ...'
                      : 'Selecione uma ou várias fotos da vistoria'}
                  </p>
                  <label className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold cursor-pointer">
                    <Camera className="w-4 h-4" /> Selecionar Fotos
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleProcessarFotosEmLote}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="md:col-span-6 rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-[11px] font-mono font-bold uppercase text-slate-600">
                      Coordenada (LAT, LON ou GMS)
                    </label>
                    <button
                      type="button"
                      disabled={buscandoGps}
                      onClick={handleUsarGpsAtual}
                      className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-amber-800 hover:underline cursor-pointer"
                    >
                      <LocateFixed className="w-3.5 h-3.5" />
                      {buscandoGps ? 'Buscando GPS...' : 'Usar GPS atual'}
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={coordTesteInput}
                      onChange={(e) => setCoordTesteInput(e.target.value)}
                      placeholder="-26.475681, -52.526986"
                      className="flex-1 rounded-xl bg-white border border-slate-300 px-3 py-2 text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={handleSimularCoordenadaGeoSIE}
                      className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
                    >
                      Localizar
                    </button>
                  </div>
                  {avisoSimulador ? (
                    <p className="text-[11px] text-rose-600 font-medium flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {avisoSimulador}
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-500 font-mono">
                      Rodovia ativa: {obraAtiva.rodovia} • Raio do eixo: até 800 m
                    </p>
                  )}
                </div>
              </div>

              {fichaGeoSieAtual && (
                <div
                  className={`rounded-xl border overflow-hidden ${
                    fichaGeoSieAtual.foraDoEixo
                      ? 'border-rose-300 bg-rose-50/40'
                      : 'border-slate-300 bg-white'
                  }`}
                >
                  <div className="bg-slate-100 px-4 py-2 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">
                      Localização • {fichaGeoSieAtual.fonte}
                    </span>
                    <div className="flex items-center gap-3">
                      {fichaGeoSieAtual.codigoTrecho !== '-' && (
                        <button
                          type="button"
                          onClick={() => alternarSentidoTrecho(fichaGeoSieAtual.codigoTrecho)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-slate-300 text-[11px] font-mono font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <ArrowLeftRight className="w-3 h-3" /> Inverter sentido
                        </button>
                      )}
                      {fichaGeoSieAtual.lat !== undefined &&
                        fichaGeoSieAtual.lon !== undefined && (
                          <a
                            href={`https://www.google.com/maps?q=${fichaGeoSieAtual.lat},${fichaGeoSieAtual.lon}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-slate-700 hover:text-slate-950"
                          >
                            Ver no mapa <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      {fichaGeoSieAtual.foraDoEixo ? (
                        <span className="font-mono text-xs font-bold text-rose-700">
                          Conferir KM
                        </span>
                      ) : (
                        <span className="font-mono text-xs font-bold text-amber-800">
                          KM {fichaGeoSieAtual.kmCalculado?.toFixed(3)} ({fichaGeoSieAtual.estaca})
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <span className="text-slate-500 font-mono block">RODOVIA</span>
                      <strong>{fichaGeoSieAtual.rodovia}</strong>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="text-slate-500 font-mono block">TRECHO NO KMZ</span>
                      <strong>{fichaGeoSieAtual.trecho}</strong>
                    </div>
                    <div className="sm:col-span-3">
                      <span className="text-slate-500 font-mono block">DETALHE</span>
                      <span className="font-mono text-[11px] text-slate-700">
                        {fichaGeoSieAtual.detalheTecnico}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </section>

            <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4 shadow-2xs">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <h3 className="text-sm font-mono font-bold uppercase text-slate-900">
                  Ocorrências da Vistoria • 2 Colunas (5,5 × 7,5 cm no .docx)
                </h3>
                <span className="text-xs font-mono text-slate-500">
                  {registrosDoDia.length} foto(s)
                </span>
              </div>

              {registrosDoDia.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  Nenhuma foto adicionada nesta vistoria ainda.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {registrosDoDia.map((foto) => (
                    <article
                      key={foto.id}
                      className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2.5 py-1 rounded-lg font-mono text-xs font-bold ${
                              foto.foraDoEixo
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {foto.kmEstaca}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">
                            {foto.rodovia} {foto.fonteKM ? `• ${foto.fonteKM}` : ''}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setOcorrencias((prev) => prev.filter((item) => item.id !== foto.id))
                          }
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex justify-center bg-white rounded-lg p-2 border border-slate-200">
                        <img
                          src={foto.src}
                          alt={foto.kmEstaca}
                          className="max-h-56 w-auto object-contain rounded-md"
                        />
                      </div>

                      <div className="text-[11px] font-mono text-center text-slate-500 space-y-0.5">
                        <div>{foto.coordenadas}</div>
                        <div className="truncate">{foto.trechoGeoSie}</div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-mono text-slate-500">
                            KM Decimal
                          </label>
                          <input
                            type="text"
                            value={foto.kmNumerico.toFixed(3)}
                            onChange={(e) => {
                              const v = parseFloat(e.target.value.replace(',', '.'));
                              if (!Number.isNaN(v)) {
                                atualizarOcorrencia(foto.id, {
                                  kmNumerico: v,
                                  kmEstaca: formatarEstacaRodoviaria(v),
                                  foraDoEixo: false,
                                });
                              }
                            }}
                            className="w-full rounded-lg bg-white border border-slate-300 px-2.5 py-1.5 text-xs font-mono font-bold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-mono text-slate-500">
                            Estaca
                          </label>
                          <input
                            type="text"
                            value={foto.kmEstaca}
                            onChange={(e) =>
                              atualizarOcorrencia(foto.id, {
                                kmEstaca: e.target.value,
                                foraDoEixo: false,
                              })
                            }
                            className="w-full rounded-lg bg-white border border-slate-300 px-2.5 py-1.5 text-xs font-mono font-bold"
                          />
                        </div>
                      </div>

                      <textarea
                        rows={2}
                        value={foto.observacao}
                        onChange={(e) =>
                          atualizarOcorrencia(foto.id, { observacao: e.target.value })
                        }
                        placeholder="Digite a legenda desta fotografia..."
                        className="w-full rounded-lg bg-white border border-slate-300 p-2 text-xs text-slate-800"
                      />
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3 shadow-2xs">
              <h3 className="text-sm font-mono font-bold uppercase text-slate-900 border-b border-slate-200 pb-2">
                Relatório Técnico Corrido ({registrosDoDia.length})
              </h3>
              {registrosDoDia.map((r) => (
                <p
                  key={r.id}
                  className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs sm:text-sm"
                >
                  <strong className="font-mono text-amber-800">{r.kmEstaca}:</strong>{' '}
                  {r.observacao || 'Registro fotográfico de acompanhamento da obra.'}
                </p>
              ))}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}