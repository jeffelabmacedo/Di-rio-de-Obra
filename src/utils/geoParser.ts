import { kml } from '@tmcw/togeojson';
import * as turf from '@turf/turf';
import type { Feature, FeatureCollection, Geometry, LineString, MultiLineString } from 'geojson';
import JSZip from 'jszip';
import type {
  MatchedObra,
  MatchedSegment,
  ObraRecord,
  RoadSegment,
  VistoriaRecord,
} from '../types';

function normalizeKey(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

const HTML_NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  aacute: 'á',
  agrave: 'à',
  acirc: 'â',
  atilde: 'ã',
  auml: 'ä',
  ccedil: 'ç',
  eacute: 'é',
  egrave: 'è',
  ecirc: 'ê',
  euml: 'ë',
  iacute: 'í',
  igrave: 'ì',
  icirc: 'î',
  iuml: 'ï',
  ntilde: 'ñ',
  oacute: 'ó',
  ograve: 'ò',
  ocirc: 'ô',
  otilde: 'õ',
  ouml: 'ö',
  uacute: 'ú',
  ugrave: 'ù',
  ucirc: 'û',
  uuml: 'ü',
  Aacute: 'Á',
  Agrave: 'À',
  Acirc: 'Â',
  Atilde: 'Ã',
  Auml: 'Ä',
  Ccedil: 'Ç',
  Eacute: 'É',
  Egrave: 'È',
  Ecirc: 'Ê',
  Euml: 'Ë',
  Iacute: 'Í',
  Igrave: 'Ì',
  Icirc: 'Î',
  Iuml: 'Ï',
  Ntilde: 'Ñ',
  Oacute: 'Ó',
  Ograve: 'Ò',
  Ocirc: 'Ô',
  Otilde: 'Õ',
  Ouml: 'Ö',
  Uacute: 'Ú',
  Ugrave: 'Ù',
  Ucirc: 'Û',
  Uuml: 'Ü',
  ordm: 'º',
  ordf: 'ª',
  deg: '°',
  ndash: '-',
  mdash: '-',
  lsquo: "'",
  rsquo: "'",
  ldquo: '"',
  rdquo: '"',
};

function decodeHtmlNamedEntities(text: string): string {
  if (!text || !text.includes('&')) return text;
  return text
    .replace(/&([a-zA-Z]+);/g, (full, name: string) => {
      if (name === 'lt') return '<';
      if (name === 'gt') return '>';
      if (name === 'quot') return '"';
      if (name === 'apos') return "'";
      if (name === 'amp') return '&';
      return HTML_NAMED_ENTITIES[name] ?? full;
    })
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

/**
 * Normalizes text for accent-, hyphen-, and whitespace-insensitive matching.
 * E.g. "São Domingos / Coronel Martins" -> "SAO DOMINGOS CORONEL MARTINS"
 */
export function normalizeSearchText(raw?: string): string {
  if (!raw) return '';
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strips accents, spaces, hyphens, and punctuation for compact matching.
 * E.g. "SC-156", "SC 156", "SC156" -> "SC156"; "São Domingos" -> "SAODOMINGOS"
 */
export function normalizeCompactToken(raw?: string): string {
  if (!raw) return '';
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '');
}

/**
 * Extracts key-value attribute pairs from an HTML `description` string
 * (commonly exported from QGIS / ArcGIS / Google Earth KML / SRE-SC / DNIT SNV files).
 */
export function parseDescriptionHtml(html: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  if (!html || typeof html !== 'string') return attrs;

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');

    // Parse <tr> rows (handles <th>/<td> or <td>/<td> pairs, skipping outer wrapper rows with nested tables)
    const rows = Array.from(doc.querySelectorAll('tr'));
    for (const row of rows) {
      const directCells = Array.from(row.children).filter(
        (el) => el.tagName === 'TD' || el.tagName === 'TH'
      );
      if (directCells.length >= 2) {
        const hasNestedTable =
          directCells[0].querySelector('table') !== null ||
          directCells[1].querySelector('table') !== null;
        if (hasNestedTable) continue;

        if (directCells.length >= 4 && directCells.length % 2 === 0) {
          for (let i = 0; i < directCells.length; i += 2) {
            const keyText = (directCells[i].textContent || '')
              .replace(/\u00a0/g, ' ')
              .replace(/\s+/g, ' ')
              .trim();
            const valText = (directCells[i + 1].textContent || '')
              .replace(/\u00a0/g, ' ')
              .replace(/\s+/g, ' ')
              .trim();
            if (keyText && valText && keyText.length <= 100 && !(keyText in attrs)) {
              attrs[keyText] = valText;
            }
          }
        } else {
          const keyText = (directCells[0].textContent || '')
            .replace(/\u00a0/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          const valText = (directCells[1].textContent || '')
            .replace(/\u00a0/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          if (keyText && valText && keyText.length <= 100 && !(keyText in attrs)) {
            attrs[keyText] = valText;
          }
        }
      }
    }

    // Also parse plain-text key:value / key=value lines (e.g. separated by <br>, <p>, <div>, or newlines)
    const normalizedHtml = html
      .replace(/<\s*br\s*\/?>/gi, '\n')
      .replace(/<\/\s*(?:p|div|li|tr|h[1-6])\s*>/gi, '\n');
    const textDoc = parser.parseFromString(normalizedHtml, 'text/html');
    const text = (textDoc.body.textContent || '').replace(/\u00a0/g, ' ');
    const lines = text.split(/\r?\n/);
    for (const line of lines) {
      const sepMatch = line.match(/^([^:=]{1,60})[:=](.+)$/);
      if (sepMatch) {
        const key = sepMatch[1].replace(/\s+/g, ' ').trim();
        const val = sepMatch[2].replace(/\s+/g, ' ').trim();
        if (key && val && !(key in attrs)) {
          attrs[key] = val;
        }
      }
    }
  } catch {
    // Fallback to regex HTML table parser if DOMParser fails
    Object.assign(attrs, parseDescriptionHtmlFast(html));
  }

  return attrs;
}

function pickAttribute(
  combined: Record<string, string>,
  candidateKeys: string[],
  excludePartialSubstrings?: string[]
): string | undefined {
  const normalizedMap = new Map<string, string>();
  for (const [k, v] of Object.entries(combined)) {
    if (k.startsWith('_')) continue;
    const nk = normalizeKey(k);
    if (v !== '' && nk && !normalizedMap.has(nk)) {
      normalizedMap.set(nk, v);
    }
  }

  // Exact normalized match first
  for (const cand of candidateKeys) {
    const val = normalizedMap.get(cand);
    if (val) return val;
  }

  // Partial substring match second
  for (const cand of candidateKeys) {
    for (const [nk, val] of normalizedMap.entries()) {
      if (
        nk.includes(cand) &&
        val &&
        (!excludePartialSubstrings ||
          !excludePartialSubstrings.some((ex) => nk.includes(ex)))
      ) {
        return val;
      }
    }
  }

  return undefined;
}

const RODOVIA_KEYS = [
  'sgrodovia',
  'rodovia',
  'rodovia_acesso',
  'rodovia_e_acesso',
  'rodovia_acessos',
  'sg_rodovia',
  'nm_rodovia',
  'sigla_rodovia',
  'br',
  'estrada',
  'via',
  'sigla',
];
const RODOVIA_EXCLUDE_PARTIAL = [
  'ext',
  'km',
  'tipo',
  'jurisd',
  'sit',
  'pav',
  'superf',
  'larg',
  'faixa',
  'obra',
  'obs',
  'data',
  'codigo',
  'cod',
];

const LOCAL_INICIO_KEYS = [
  'nmtrechoin',
  'inicio_do_trecho',
  'inicio_trecho',
  'nm_trecho_in',
  'local_de_inicio',
  'local_inicio',
  'municipio_inicio',
  'mun_inicio',
  'ds_local_i',
  'origem',
  'ponto_inicio',
  'de_trecho',
  'inicio',
  'de',
];
const LOCAL_FIM_KEYS = [
  'nmtrechofi',
  'final_do_trecho',
  'fim_do_trecho',
  'final_trecho',
  'fim_trecho',
  'nm_trecho_fi',
  'local_de_fim',
  'local_de_termino',
  'local_fim',
  'municipio_fim',
  'mun_fim',
  'ds_local_f',
  'destino',
  'ponto_fim',
  'termino',
  'fim',
  'final',
  'para',
];
const LOCAL_EXCLUDE_PARTIAL = [
  'km',
  'estaca',
  'data',
  'ano',
  'hora',
  'lat',
  'lon',
  'coord',
  'ext',
  'cod',
  'vl_',
  'nu_',
];

const SRE_CODE_KEYS = [
  'sgpre',
  'codigo_sre',
  'cod_sre',
  'codigo_do_trecho',
  'codigo_trecho',
  'cod_trecho',
  'sre',
  'vl_codigo',
  'snv',
  'codigo',
  'identificador',
  'id_trecho',
  'trecho',
  'name',
];
const SRE_CODE_EXCLUDE_PARTIAL = [
  'inicio',
  'final',
  'fim',
  'km',
  'ext',
  'local',
  'mun',
  'data',
];

function extractRoadSegmentMeta(
  combined: Record<string, string>,
  index: number,
  descPlainText?: string,
  extendedDataAttrs?: Record<string, string>
): {
  sreCode: string;
  rodovia: string;
  localInicio: string;
  localFim: string;
  extensao?: string;
  kmInicio: number | null;
  kmFim: number | null;
} {
  const kmlNameFallback = (combined._kml_name || combined.name || combined.Name || '').trim();

  const explicitSreCode = pickAttribute(combined, SRE_CODE_KEYS, SRE_CODE_EXCLUDE_PARTIAL);
  const explicitRodovia = pickAttribute(combined, RODOVIA_KEYS, RODOVIA_EXCLUDE_PARTIAL);
  const explicitLocalInicio = pickAttribute(combined, LOCAL_INICIO_KEYS, LOCAL_EXCLUDE_PARTIAL);
  const explicitLocalFim = pickAttribute(combined, LOCAL_FIM_KEYS, LOCAL_EXCLUDE_PARTIAL);

  const hasExplicitSreOrRoadMeta = Boolean(
    explicitRodovia ||
      explicitLocalInicio ||
      explicitLocalFim ||
      (explicitSreCode && explicitSreCode !== kmlNameFallback)
  );

  if (!hasExplicitSreOrRoadMeta) {
    combined._is_project_geometry = 'true';
  }

  const sreCode = explicitSreCode || kmlNameFallback || `Linha ${index + 1}`;
  const rodovia = explicitRodovia || kmlNameFallback || 'Rodovia não informada';
  const localInicio = explicitLocalInicio || 'Início não informado';
  const localFim = explicitLocalFim || 'Fim não informado';

  const extensao = pickAttribute(combined, [
    'nuextensao',
    'vl_extensa',
    'extensao',
    'extensao_km',
    'extensao_do_trecho',
    'comprimento',
    'ext_km',
    'km_ext',
  ]);

  const { kmInicio, kmFim } = extractKmBoundsFromMeta(
    combined,
    localInicio,
    localFim,
    descPlainText,
    extendedDataAttrs
  );

  return {
    sreCode,
    rodovia,
    localInicio,
    localFim,
    extensao,
    kmInicio,
    kmFim,
  };
}

function extractPlainTextFromHtml(html: string): string {
  if (!html || typeof html !== 'string') return '';
  try {
    const parser = new DOMParser();
    const normalized = html
      .replace(/<\s*br\s*\/?>/gi, ' ')
      .replace(/<\/\s*(?:p|div|li|tr|td|th)\s*>/gi, ' ');
    const doc = parser.parseFromString(normalized, 'text/html');
    return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  } catch {
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
}

function extractKmMatchesFromText(text: string): number[] {
  if (!text) return [];
  const results: number[] = [];
  // Matches "Km 134+000", "KM 134.000", "Km 134,000", "Km: 134+000", "Km 134"
  const regex = /\bkm\s*[:=]?\s*(\d+(?:\s*\+\s*\d+(?:[.,]\d+)?|[.,]\d+)?)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const val = toKmDecimal(match[1]);
    if (val !== null) {
      results.push(val);
    }
  }
  return results;
}

/**
 * Extracts a [minKm, maxKm] range from free text such as:
 * - "Km 134+000 a Km 156+000" / "Km 134+000 - Km 156+000" / "Km 134,000 até 156,000"
 * - "134+000 - 156+000" / "134+000 a 156+000"
 * - "134.000 - 156.000" / "134,000 a 156,000"
 */
function extractKmRangeFromText(
  text: string
): { kmInicio: number; kmFim: number } | null {
  if (!text) return null;

  // 1. Explicit "Km X a/ao/até/- Km Y" pattern
  const explicitKmRangeRegex =
    /\bkm\s*[:=]?\s*(\d+(?:\s*\+\s*\d+(?:[.,]\d+)?|[.,]\d+)?)\s*(?:a|ao|at[eé]|-|–|—|\/|->|→)\s*(?:km\s*[:=]?\s*)?(\d+(?:\s*\+\s*\d+(?:[.,]\d+)?|[.,]\d+)?)\b/gi;
  const explicitMatch = explicitKmRangeRegex.exec(text);
  if (explicitMatch) {
    const a = toKmDecimal(explicitMatch[1]);
    const b = toKmDecimal(explicitMatch[2]);
    if (a !== null && b !== null) {
      return { kmInicio: Math.min(a, b), kmFim: Math.max(a, b) };
    }
  }

  // 2. Two or more "Km ..." mentions anywhere in the text
  const kmMentions = extractKmMatchesFromText(text);
  if (kmMentions.length >= 2) {
    return {
      kmInicio: Math.min(...kmMentions),
      kmFim: Math.max(...kmMentions),
    };
  }

  // 3. Bare station notation range: "134+000 - 156+000" or "134+000 a 156+000"
  const plusRangeRegex =
    /(?:^|[\s(:;,\[])(\d{1,4}\s*\+\s*\d{1,3})\s*(?:a|ao|at[eé]|-|–|—|\/|->|→)\s*(\d{1,4}\s*\+\s*\d{1,3})(?=$|[\s).,;\]])/gi;
  const plusMatch = plusRangeRegex.exec(text);
  if (plusMatch) {
    const a = toKmDecimal(plusMatch[1]);
    const b = toKmDecimal(plusMatch[2]);
    if (a !== null && b !== null) {
      return { kmInicio: Math.min(a, b), kmFim: Math.max(a, b) };
    }
  }

  // 4. Bare decimal range (1 to 3 decimals, avoiding GPS coords & dates): "134.000 - 156.000" or "134,000 a 156,000"
  const decimalRangeRegex =
    /(?:^|[\s(:;,\[])(\d{1,4}[.,]\d{1,3})\s*(?:km\s*)?(?:a|ao|at[eé]|-|–|—|->|→)\s*(\d{1,4}[.,]\d{1,3})(?:\s*km)?(?=$|[\s).,;\]])/gi;
  const decMatch = decimalRangeRegex.exec(text);
  if (decMatch) {
    const a = toKmDecimal(decMatch[1]);
    const b = toKmDecimal(decMatch[2]);
    if (a !== null && b !== null && a !== b) {
      return { kmInicio: Math.min(a, b), kmFim: Math.max(a, b) };
    }
  }

  return null;
}

function pickKmAttributeValue(
  combined: Record<string, string>,
  exactKeys: string[],
  partialKeys: string[]
): number | null {
  const entries: Array<[string, string]> = [];
  for (const [k, v] of Object.entries(combined)) {
    if (k.startsWith('_')) continue;
    const nk = normalizeKey(k);
    if (v !== '' && nk) {
      entries.push([nk, v]);
    }
  }

  for (const cand of exactKeys) {
    for (const [nk, v] of entries) {
      if (nk === cand) {
        const parsed = toKmDecimal(v);
        if (parsed !== null) return parsed;
      }
    }
  }

  for (const cand of partialKeys) {
    for (const [nk, v] of entries) {
      if (
        nk.includes(cand) &&
        !nk.includes('ext') &&
        !nk.includes('comp') &&
        !nk.includes('total') &&
        !nk.includes('offset') &&
        !nk.includes('ajuste') &&
        !nk.includes('local') &&
        !nk.includes('mun') &&
        !nk.includes('nome') &&
        !nk.includes('desc') &&
        !nk.includes('data')
      ) {
        const parsed = toKmDecimal(v);
        if (parsed !== null) return parsed;
      }
    }
  }

  return null;
}

const KM_INI_EXACT_KEYS = [
  'nukmtrecho',
  'nu_km_trecho',
  'km_inicial',
  'kminicial',
  'km_inicio',
  'kminicio',
  'km_ini',
  'kmini',
  'km_inicial_do_trecho',
  'km_inicio_do_trecho',
  'quilometro_inicial',
  'km_i',
  'kmi',
  'vl_km_inic',
  'vl_km_ini',
  'vl_km_inicial',
  'vl_km_inicio',
  'nu_km_inic',
  'nr_km_ini',
  'estaca_ini',
  'estaca_inicial',
  'estaca_inicio',
  'estacaini',
  'estacainicial',
  'inicio_km',
  'inicial_km',
  'km_de',
  'km_origem',
  'km_start',
  'km_inicial_obra',
  'km_inicio_obra',
  'inicio',
  'inicial',
];

const KM_INI_PARTIAL_KEYS = [
  'nukmtrecho',
  'km_inic',
  'km_ini',
  'kminic',
  'kmini',
  'estaca_ini',
  'km_start',
  'km_origem',
];

const KM_FIM_EXACT_KEYS = [
  'nukmtrec_1',
  'nukmtrec1',
  'nukmtrechofim',
  'nu_km_trec_1',
  'km_final',
  'kmfinal',
  'km_fim',
  'kmfim',
  'km_final_do_trecho',
  'km_fim_do_trecho',
  'quilometro_final',
  'km_f',
  'kmf',
  'vl_km_fina',
  'vl_km_fim',
  'vl_km_final',
  'nu_km_fina',
  'nr_km_fim',
  'estaca_fim',
  'estaca_final',
  'estacafim',
  'estacafinal',
  'fim_km',
  'final_km',
  'km_ate',
  'km_destino',
  'km_end',
  'km_final_obra',
  'km_fim_obra',
  'fim',
  'final',
];

const KM_FIM_PARTIAL_KEYS = [
  'nukmtrec_1',
  'nukmtrec1',
  'km_fina',
  'km_fim',
  'kmfina',
  'kmfim',
  'estaca_fim',
  'estaca_fin',
  'km_end',
  'km_destino',
];

function extractKmBoundsFromMeta(
  combined: Record<string, string>,
  localInicio?: string,
  localFim?: string,
  descPlainText?: string,
  extendedDataAttrs?: Record<string, string>
): { kmInicio: number | null; kmFim: number | null } {
  let kmInicio = extendedDataAttrs
    ? pickKmAttributeValue(extendedDataAttrs, KM_INI_EXACT_KEYS, KM_INI_PARTIAL_KEYS)
    : null;
  let kmFim = extendedDataAttrs
    ? pickKmAttributeValue(extendedDataAttrs, KM_FIM_EXACT_KEYS, KM_FIM_PARTIAL_KEYS)
    : null;

  if (kmInicio === null) {
    kmInicio = pickKmAttributeValue(combined, KM_INI_EXACT_KEYS, KM_INI_PARTIAL_KEYS);
  }
  if (kmFim === null) {
    kmFim = pickKmAttributeValue(combined, KM_FIM_EXACT_KEYS, KM_FIM_PARTIAL_KEYS);
  }

  // Check localInicio / localFim text for "Km XX+XXX" if still missing
  if (kmInicio === null && localInicio) {
    const iniMatches = extractKmMatchesFromText(localInicio);
    if (iniMatches.length > 0) kmInicio = iniMatches[0];
  }
  if (kmFim === null && localFim) {
    const fimMatches = extractKmMatchesFromText(localFim);
    if (fimMatches.length > 0) kmFim = fimMatches[fimMatches.length - 1];
  }

  // Fallback: scan <description>, <name>, and raw attribute values for range patterns
  // like "Km 134+000 a Km 156+000" or "134.000 - 156.000"
  if (kmInicio === null || kmFim === null) {
    const priorityTexts: string[] = [];
    if (descPlainText) priorityTexts.push(descPlainText);
    if (combined._descricao_texto && combined._descricao_texto !== descPlainText) {
      priorityTexts.push(combined._descricao_texto);
    }
    if (combined._kml_name) priorityTexts.push(combined._kml_name);
    if (combined.name) priorityTexts.push(combined.name);
    if (combined.Name) priorityTexts.push(combined.Name);

    for (const txt of priorityTexts) {
      const range = extractKmRangeFromText(txt);
      if (range) {
        if (kmInicio === null) kmInicio = range.kmInicio;
        if (kmFim === null) kmFim = range.kmFim;
        break;
      }
    }

    // Secondary scan across all remaining attribute values if still missing
    if (kmInicio === null || kmFim === null) {
      const extraTexts: string[] = [];
      for (const [k, v] of Object.entries(combined)) {
        if (
          k === '_descricao_texto' ||
          k === '_kml_name' ||
          k === 'name' ||
          k === 'Name'
        ) {
          continue;
        }
        if (v) extraTexts.push(v);
      }

      for (const txt of extraTexts) {
        const range = extractKmRangeFromText(txt);
        if (range) {
          if (kmInicio === null) kmInicio = range.kmInicio;
          if (kmFim === null) kmFim = range.kmFim;
          break;
        }
      }
    }

    // Last text fallback: collect any standalone "Km XX+XXX" mentions across description/name
    if (kmInicio === null || kmFim === null) {
      const allFound: number[] = [];
      for (const txt of priorityTexts) {
        allFound.push(...extractKmMatchesFromText(txt));
      }
      if (allFound.length >= 2) {
        if (kmInicio === null) kmInicio = Math.min(...allFound);
        if (kmFim === null) kmFim = Math.max(...allFound);
      } else if (allFound.length === 1 && kmInicio === null) {
        kmInicio = allFound[0];
      }
    }
  }

  return { kmInicio, kmFim };
}

function isValidCoordPair(coord: unknown): coord is number[] {
  return (
    Array.isArray(coord) &&
    coord.length >= 2 &&
    typeof coord[0] === 'number' &&
    typeof coord[1] === 'number' &&
    Number.isFinite(coord[0]) &&
    Number.isFinite(coord[1]) &&
    coord[0] >= -180 &&
    coord[0] <= 180 &&
    coord[1] >= -90 &&
    coord[1] <= 90
  );
}

function flattenLineGeometries(geometry: Geometry): Array<LineString | MultiLineString> {
  if (!geometry || typeof geometry !== 'object') return [];

  if (geometry.type === 'LineString') {
    if (!Array.isArray(geometry.coordinates)) return [];
    const validCoords = geometry.coordinates.filter(isValidCoordPair);
    if (validCoords.length < 2) return [];
    return [{ type: 'LineString', coordinates: validCoords }];
  }

  if (geometry.type === 'MultiLineString') {
    if (!Array.isArray(geometry.coordinates)) return [];
    const validLines = geometry.coordinates
      .filter(Array.isArray)
      .map((line) => line.filter(isValidCoordPair))
      .filter((line) => line.length >= 2);
    if (validLines.length === 0) return [];
    return [{ type: 'MultiLineString', coordinates: validLines }];
  }

  if (geometry.type === 'GeometryCollection' && Array.isArray(geometry.geometries)) {
    return geometry.geometries.flatMap((g) => flattenLineGeometries(g));
  }

  return [];
}

function flattenPointGeometries(geometry: Geometry): Array<[number, number]> {
  if (!geometry || typeof geometry !== 'object') return [];

  if (geometry.type === 'Point') {
    if (isValidCoordPair(geometry.coordinates)) {
      return [[geometry.coordinates[0], geometry.coordinates[1]]];
    }
    return [];
  }

  if (geometry.type === 'MultiPoint') {
    if (!Array.isArray(geometry.coordinates)) return [];
    return geometry.coordinates
      .filter(isValidCoordPair)
      .map((c) => [c[0], c[1]] as [number, number]);
  }

  if (geometry.type === 'GeometryCollection' && Array.isArray(geometry.geometries)) {
    return geometry.geometries.flatMap((g) => flattenPointGeometries(g));
  }

  return [];
}

interface KmMilestonePoint {
  lng: number;
  lat: number;
  km: number;
  schemaUrl?: string;
  rodovia?: string;
  sgpre?: string;
}

const MILESTONE_KM_EXACT_KEYS = ['km', 'km1', 'nu_km', 'nukm', 'marco_km', 'km_marco'];

function normalizeRoadToken(raw?: string): string {
  if (!raw) return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function applyMilestonesToSegments(
  segments: RoadSegment[],
  milestones: KmMilestonePoint[]
): void {
  if (segments.length === 0 || milestones.length === 0) return;

  for (const seg of segments) {
    const line = buildObraConcatenatedLine([seg], false);
    if (!line) continue;

    const lineLenKm = turf.length(line, { units: 'kilometers' });
    const nearby: Array<{ milestone: KmMilestonePoint; distMeters: number; locKm: number }> = [];

    for (const m of milestones) {
      const pt = turf.point([m.lng, m.lat]);
      const distMeters = turf.pointToLineDistance(pt, line, { units: 'meters' });
      if (distMeters <= 500) {
        const snapped = turf.nearestPointOnLine(line, pt, { units: 'kilometers' });
        const locKm = measureDistanceAlongLineKm(line, snapped, lineLenKm);
        nearby.push({ milestone: m, distMeters, locKm });
      }
    }

    if (nearby.length === 0) continue;

    // Prefer milestones matching the segment's rodovia when available
    const segRoadToken =
      seg.rodovia && seg.rodovia !== 'Rodovia não informada'
        ? normalizeRoadToken(seg.rodovia)
        : '';
    const sameRoad = segRoadToken
      ? nearby.filter(
          (item) =>
            item.milestone.rodovia &&
            normalizeRoadToken(item.milestone.rodovia) === segRoadToken
        )
      : [];
    const matched = (sameRoad.length > 0 ? sameRoad : nearby).sort(
      (a, b) => a.locKm - b.locKm
    );

    const kmValues = matched.map((item) => item.milestone.km);
    const minKmVal = Math.min(...kmValues);
    const maxKmVal = Math.max(...kmValues);

    seg.rawAttributes._marcos_km_count = String(matched.length);
    seg.rawAttributes._marcos_km_min = minKmVal.toFixed(3);
    seg.rawAttributes._marcos_km_max = maxKmVal.toFixed(3);
    seg.rawAttributes._marcos_km_ref = `Km ${minKmVal.toFixed(3)} a Km ${maxKmVal.toFixed(
      3
    )} (${matched.length} ${matched.length === 1 ? 'marco' : 'marcos'})`;

    if (seg.kmInicio === undefined || seg.kmFim === undefined) {
      let estIni: number;
      let estFim: number;

      if (matched.length >= 2) {
        const first = matched[0];
        const last = matched[matched.length - 1];
        const deltaLoc = last.locKm - first.locKm;

        if (deltaLoc > 0.05) {
          const slope = (last.milestone.km - first.milestone.km) / deltaLoc;
          if (Math.abs(slope) >= 0.4 && Math.abs(slope) <= 2.5) {
            const startEst =
              first.locKm <= 0.08
                ? first.milestone.km
                : first.milestone.km - slope * first.locKm;
            const endEst =
              lineLenKm - last.locKm <= 0.08
                ? last.milestone.km
                : last.milestone.km + slope * (lineLenKm - last.locKm);
            estIni = Math.max(0, Math.min(startEst, endEst));
            estFim = Math.max(0, Math.max(startEst, endEst));
          } else {
            estIni = minKmVal;
            estFim = maxKmVal > minKmVal ? maxKmVal : minKmVal + lineLenKm;
          }
        } else {
          estIni = minKmVal;
          estFim = maxKmVal > minKmVal ? maxKmVal : minKmVal + lineLenKm;
        }
      } else {
        const only = matched[0];
        estIni = Math.max(0, only.milestone.km - only.locKm);
        estFim = estIni + lineLenKm;
      }

      if (seg.kmInicio === undefined) seg.kmInicio = estIni;
      if (seg.kmFim === undefined) seg.kmFim = estFim;
      seg.rawAttributes._km_source = 'milestones';
    }
  }
}

function extractSegmentsAndMilestonesFromGeoJsonObject(parsed: unknown): {
  segments: RoadSegment[];
  milestones: KmMilestonePoint[];
} {
  const obj = parsed as Record<string, unknown> | null;
  let features: Feature[] = [];

  if (obj && obj.type === 'FeatureCollection' && Array.isArray(obj.features)) {
    features = obj.features as Feature[];
  } else if (obj && obj.type === 'Feature') {
    features = [obj as unknown as Feature];
  } else if (Array.isArray(parsed)) {
    features = parsed as Feature[];
  } else {
    throw new Error(
      'O arquivo está incompleto ou não segue o padrão GeoJSON válido (FeatureCollection ou Feature).'
    );
  }

  const segments: RoadSegment[] = [];
  const milestones: KmMilestonePoint[] = [];

  features.forEach((feature, index) => {
    if (!feature || !feature.geometry) return;
    const lineGeoms = flattenLineGeometries(feature.geometry);
    const pointCoords = lineGeoms.length === 0 ? flattenPointGeometries(feature.geometry) : [];
    if (lineGeoms.length === 0 && pointCoords.length === 0) return;

    const props = (feature.properties || {}) as Record<string, unknown>;
    const combined: Record<string, string> = {};

    // Extract description HTML table attributes (handles both string and KML object value formats)
    const rawDesc = props.description;
    const descHtml =
      typeof rawDesc === 'string'
        ? rawDesc
        : rawDesc &&
          typeof rawDesc === 'object' &&
          'value' in rawDesc &&
          typeof (rawDesc as { value?: unknown }).value === 'string'
        ? (rawDesc as { value: string }).value
        : '';

    if (descHtml) {
      Object.assign(combined, parseDescriptionHtml(descHtml));
    }

    const descPlainText =
      (typeof props._kml_description_text === 'string' && props._kml_description_text.trim()) ||
      (descHtml ? extractPlainTextFromHtml(descHtml) : '');
    if (descPlainText) {
      combined._descricao_texto = descPlainText;
    }

    // Include flat scalar properties and KML XML ExtendedData (ignoring NaN from typed converters)
    for (const [k, v] of Object.entries(props)) {
      if (
        k === 'description' ||
        k === '_kml_description_text' ||
        k === '_kml_extended_data' ||
        k === '_kml_schema_urls'
      ) {
        continue;
      }
      if (v === null || v === undefined) continue;
      if (typeof v === 'number' && !Number.isFinite(v)) continue;

      if (typeof v === 'object') {
        if ('value' in v) {
          const inner = (v as { value?: unknown }).value;
          if (
            inner !== null &&
            inner !== undefined &&
            typeof inner !== 'object' &&
            !(typeof inner === 'number' && !Number.isFinite(inner))
          ) {
            const strVal = String(inner).trim();
            if (strVal && !(k in combined)) {
              combined[k] = strVal;
            }
          }
        }
        continue;
      }

      const strVal = String(v).trim();
      if (strVal && !(k in combined)) {
        combined[k] = strVal;
      }
    }

    const kmlExtendedData =
      props._kml_extended_data && typeof props._kml_extended_data === 'object'
        ? (props._kml_extended_data as Record<string, string>)
        : undefined;

    const schemaUrls = Array.isArray(props._kml_schema_urls)
      ? (props._kml_schema_urls as string[])
      : [];

    if (lineGeoms.length === 0 && pointCoords.length > 0) {
      const isKmPreSchema = schemaUrls.some((url) =>
        /s_kmpre_antigo_iii|kmpre/i.test(url)
      );
      let milestoneKm = kmlExtendedData
        ? pickKmAttributeValue(kmlExtendedData, MILESTONE_KM_EXACT_KEYS, [])
        : null;
      if (milestoneKm === null) {
        milestoneKm = pickKmAttributeValue(combined, MILESTONE_KM_EXACT_KEYS, []);
      }
      if (milestoneKm === null && isKmPreSchema) {
        const label =
          combined._kml_name || combined.name || combined.Name || descPlainText || '';
        const matches = extractKmMatchesFromText(label);
        milestoneKm = matches.length > 0 ? matches[0] : toKmDecimal(label);
      }

      if (milestoneKm !== null) {
        const mRodovia = pickAttribute(combined, [
          'sgrodovia',
          'rodovia',
          'sg_rodovia',
          'nm_rodovia',
        ]);
        const mSgpre = pickAttribute(combined, ['sgpre', 'codigo_sre', 'cod_sre', 'sre']);
        for (const [lng, lat] of pointCoords) {
          milestones.push({
            lng,
            lat,
            km: milestoneKm,
            schemaUrl: schemaUrls[0],
            rodovia: mRodovia,
            sgpre: mSgpre,
          });
        }
      }
      return;
    }

    const { sreCode, rodovia, localInicio, localFim, extensao, kmInicio, kmFim } =
      extractRoadSegmentMeta(combined, index, descPlainText, kmlExtendedData);

    lineGeoms.forEach((geom, subIndex) => {
      segments.push({
        id: `${sreCode}-${index}-${subIndex}`,
        sreCode,
        rodovia,
        localInicio,
        localFim,
        extensao,
        kmInicio: kmInicio !== null ? kmInicio : undefined,
        kmFim: kmFim !== null ? kmFim : undefined,
        rawAttributes: combined,
        geometry: geom,
      });
    });
  });

  return { segments, milestones };
}

interface KmlPlacemarkRawMeta {
  originalId: string | null;
  xmlAttrs: Record<string, string>;
  schemaUrls: string[];
  rawName: string;
  rawDescriptionHtml: string;
  rawDescriptionText: string;
}

/**
 * Directly inspects every XML tag inside a KML <Placemark>:
 * - <ExtendedData> -> <SimpleData name="...">, <Data name="..."><value>, and direct leaf tags
 * - <name> and <description> (stripping HTML tags to plain text)
 * Preserves raw Brazilian decimal/station strings (e.g. "134,000", "134+000") that
 * schema-based numeric converters can otherwise turn into NaN.
 */
function extractKmlPlacemarkMetadata(placemarkEl: Element): KmlPlacemarkRawMeta {
  const originalId = placemarkEl.getAttribute('id');
  const xmlAttrs: Record<string, string> = {};
  const schemaUrls: string[] = [];
  let rawName = '';
  let rawDescriptionHtml = '';

  const directChildren = Array.from(placemarkEl.children);
  for (const child of directChildren) {
    const tag = (child.localName || child.nodeName || '').toLowerCase();
    if (tag === 'name' && !rawName) {
      rawName = (child.textContent || '').trim();
    } else if (tag === 'description' && !rawDescriptionHtml) {
      rawDescriptionHtml = (child.textContent || '').trim();
    } else if (tag === 'extendeddata') {
      // Handle direct leaf tags inside <ExtendedData> (e.g. <km_ini>134.000</km_ini>)
      for (const extChild of Array.from(child.children)) {
        const extTag = (extChild.localName || extChild.nodeName || '').toLowerCase();
        if (
          extTag !== 'data' &&
          extTag !== 'schemadata' &&
          extTag !== 'simpledata' &&
          extChild.children.length === 0
        ) {
          const val = (extChild.textContent || '').trim();
          const key = extChild.localName || extChild.nodeName;
          if (key && val) xmlAttrs[key] = val;
        }
      }
    }
  }

  // Walk all descendants inside <Placemark> to capture <SchemaData>, <SimpleData> and <Data><value>
  // regardless of XML namespace prefixes or casing.
  const allDescendants = Array.from(placemarkEl.getElementsByTagName('*'));
  for (const el of allDescendants) {
    const tag = (el.localName || el.nodeName || '').toLowerCase();
    if (tag === 'schemadata') {
      const schemaUrl = (
        el.getAttribute('schemaUrl') ||
        el.getAttribute('schemaurl') ||
        el.getAttribute('SCHEMAURL') ||
        ''
      ).trim();
      if (schemaUrl && !schemaUrls.includes(schemaUrl)) {
        schemaUrls.push(schemaUrl);
      }
    } else if (tag === 'simpledata') {
      const key = (el.getAttribute('name') || el.getAttribute('NAME') || '').trim();
      const val = (el.textContent || '').trim();
      if (key && val) {
        xmlAttrs[key] = val;
      }
    } else if (tag === 'data') {
      const key = (el.getAttribute('name') || el.getAttribute('NAME') || '').trim();
      let val = '';
      let displayName = '';
      for (const dataChild of Array.from(el.children)) {
        const childTag = (dataChild.localName || dataChild.nodeName || '').toLowerCase();
        if (childTag === 'value') {
          val = (dataChild.textContent || '').trim();
        } else if (childTag === 'displayname') {
          displayName = (dataChild.textContent || '').trim();
        }
      }
      if (!val && el.children.length === 0) {
        val = (el.textContent || '').trim();
      }
      if (key && val) {
        xmlAttrs[key] = val;
      }
      if (displayName && val && !(displayName in xmlAttrs)) {
        xmlAttrs[displayName] = val;
      }
    }
  }

  const rawDescriptionText = rawDescriptionHtml
    ? extractPlainTextFromHtml(rawDescriptionHtml)
    : '';

  return {
    originalId,
    xmlAttrs,
    schemaUrls,
    rawName,
    rawDescriptionHtml,
    rawDescriptionText,
  };
}

export function parseGeoJsonNetwork(rawText: string): RoadSegment[] {
  return parseNetworkFile(rawText, 'malha.geojson');
}

function parseNetworkFileInternal(
  rawText: string,
  fileName: string
): { segments: RoadSegment[]; milestones: KmMilestonePoint[] } {
  const trimmed = (rawText || '').replace(/^\uFEFF/, '').trim();

  if (!trimmed) {
    throw new Error(
      'O arquivo selecionado está vazio ou incompleto. Verifique se o arquivo foi salvo corretamente antes de enviar.'
    );
  }

  // Guard against binary ZIP/KMZ passed directly as text
  if (trimmed.startsWith('PK') || trimmed.includes('\u0000')) {
    throw new Error(
      'Este arquivo parece estar compactado ou corrompido. Envie um arquivo .geojson, .kml ou .kmz válido.'
    );
  }

  const lowerName = fileName.toLowerCase();
  const looksLikeXml = trimmed.startsWith('<');
  const isKml =
    lowerName.endsWith('.kml') ||
    (looksLikeXml && !trimmed.startsWith('{') && !trimmed.startsWith('['));

  if (isKml) {
    // 1. Regex-first extraction: immune to Google Earth Web XML namespaces (xmlns:ex, gx:CascadingStyle),
    // supports <LineString>, <MultiGeometry>, <gx:Track>/<gx:MultiTrack> even without <description>/<ExtendedData>.
    const regexResult = parseKmlStringViaRegex(trimmed);
    if (regexResult.segments.length > 0) {
      let milestones: KmMilestonePoint[] = [];
      if (
        trimmed.length <= LARGE_KML_THRESHOLD_BYTES &&
        /<(?:[\w-]+:)?Point\b/i.test(trimmed) &&
        /(?:KmPRE|S_KmPRE|km1|\bKM\b)/i.test(trimmed)
      ) {
        try {
          milestones = parseKmlDomFallback(trimmed).milestones;
        } catch {
          // Non-fatal: keep Regex-extracted lines even if DOMParser rejects custom XML namespaces
        }
      }
      return { segments: regexResult.segments, milestones };
    }

    // 2. Fallback to DOMParser + @tmcw/togeojson when Regex finds no <Placemark> line geometries
    return parseKmlDomFallback(trimmed);
  }

  // Otherwise parse as GeoJSON / JSON
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(trimmed);
  } catch {
    throw new Error(
      'O arquivo está incompleto, cortado ou inválido. Não foi possível concluir a leitura do GeoJSON — verifique se o arquivo foi salvo por completo.'
    );
  }

  return extractSegmentsAndMilestonesFromGeoJsonObject(parsedJson);
}

const LARGE_KML_THRESHOLD_BYTES = 2 * 1024 * 1024; // 2 MB
const PROJECT_FILE_FALLBACK_MAX_BYTES = 5 * 1024 * 1024; // 5 MB

export interface ParseNetworkProgress {
  stage: string;
  percent?: number;
  matchedCount?: number;
  scannedPlacemarks?: number;
}

export interface ParseNetworkOptions {
  /** Optional highway filter (e.g. "SC-156", "SC 156", "SC156"). */
  rodoviaFilter?: string;
  /** Optional segment/locality filter (e.g. "São Domingos", "Abelardo Luz / Passos Maia"). */
  trechoFilter?: string;
  /** Progress callback for non-blocking UI loading indicators. */
  onProgress?: (progress: ParseNetworkProgress) => void;
}

export interface ParseNetworkDetailedResult {
  segments: RoadSegment[];
  totalLinePlacemarks: number;
  skippedNonLinePlacemarks: number;
  appliedRodoviaFilter: string | null;
  appliedTrechoFilter: string | null;
  usedStreamingParser: boolean;
  /** True when a non-SRE-SC project file (or < 5 MB file with no filter matches) bypassed text filtering and loaded all polylines. */
  usedProjectFallback?: boolean;
  fallbackSkippedFilter?: string | null;
  /** Internal flag indicating whether any SRE-SC metadata tags were detected in the KML stream. */
  hasSreScMetadata?: boolean;
}

const SRE_SC_TEXT_DETECTOR_RE =
  /\b(?:SGRODOVIA|NUKMTRECHO|NUKMTREC_1|NMTRECHOIN|NMTRECHOFI|SGPRE)\b|Rodovia\s*\/\s*Acesso|In[íi]cio\s+do\s+Trecho|Final\s+do\s+Trecho/i;

function hasSreScMetadataInKmlText(kmlText: string): boolean {
  return SRE_SC_TEXT_DETECTOR_RE.test(kmlText);
}

function hasSreScKeysInRecord(attrs: Record<string, string>): boolean {
  for (const key of Object.keys(attrs)) {
    if (SRE_SC_SCHEMA_KEYS.has(normalizeKey(key))) {
      return true;
    }
  }
  return false;
}

function parseKmlDomFallback(trimmed: string): {
  segments: RoadSegment[];
  milestones: KmMilestonePoint[];
} {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(trimmed, 'text/xml');
  const parserError = xmlDoc.getElementsByTagName('parsererror');
  const hasKmlRoot =
    xmlDoc.getElementsByTagName('kml').length > 0 ||
    xmlDoc.getElementsByTagNameNS('*', 'kml').length > 0 ||
    xmlDoc.documentElement?.localName?.toLowerCase() === 'kml' ||
    xmlDoc.documentElement?.nodeName.toLowerCase() === 'kml';

  if (parserError.length > 0 || !hasKmlRoot) {
    throw new Error(
      'O arquivo KML está incompleto, cortado ou com estrutura XML inválida. Verifique se o arquivo não foi truncado e tente novamente.'
    );
  }

  // Extract raw XML metadata (<SchemaData>, <SimpleData>, <Data><value>, <name>, <description>)
  // from every <Placemark> and tag each node with a deterministic tracking ID before conversion.
  const placemarkNodes = Array.from(xmlDoc.getElementsByTagNameNS('*', 'Placemark'));
  const fallbackPlacemarks =
    placemarkNodes.length > 0
      ? placemarkNodes
      : Array.from(xmlDoc.getElementsByTagName('Placemark'));
  const placemarkMetaMap = new Map<string, KmlPlacemarkRawMeta>();

  fallbackPlacemarks.forEach((pm, idx) => {
    const trackId = `__kml_pm_meta_${idx}__`;
    placemarkMetaMap.set(trackId, extractKmlPlacemarkMetadata(pm));
    pm.setAttribute('id', trackId);
  });

  let converted: FeatureCollection;
  try {
    converted = kml(xmlDoc) as FeatureCollection;
  } catch {
    throw new Error(
      'Não foi possível converter o arquivo KML porque ele está incompleto ou corrompido.'
    );
  }

  // Merge directly extracted XML metadata onto each converted GeoJSON feature
  if (converted && Array.isArray(converted.features)) {
    for (const feature of converted.features) {
      if (!feature) continue;
      const meta =
        feature.id !== undefined ? placemarkMetaMap.get(String(feature.id)) : undefined;
      if (!meta) continue;

      if (meta.originalId !== null && meta.originalId !== '') {
        feature.id = meta.originalId;
      } else {
        delete feature.id;
      }

      const props = (feature.properties || {}) as Record<string, unknown>;
      for (const [k, v] of Object.entries(meta.xmlAttrs)) {
        props[k] = v;
      }
      if (Object.keys(meta.xmlAttrs).length > 0) {
        props._kml_extended_data = meta.xmlAttrs;
      }
      if (meta.schemaUrls.length > 0) {
        props._kml_schema_urls = meta.schemaUrls;
      }
      if (meta.rawName) {
        props._kml_name = meta.rawName;
        if (!props.name) props.name = meta.rawName;
      }
      if (meta.rawDescriptionHtml && !props.description) {
        props.description = meta.rawDescriptionHtml;
      }
      if (meta.rawDescriptionText) {
        props._kml_description_text = meta.rawDescriptionText;
      }
      feature.properties = props;
    }
  }

  return extractSegmentsAndMilestonesFromGeoJsonObject(converted);
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function decodeXmlEntities(raw: string): string {
  if (!raw) return '';
  // Unwrap one or more <![CDATA[...]]> blocks even if surrounded by whitespace/newlines
  let text = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();
  if (!text.includes('&')) return text;
  // Decode XML/HTML entities (handles double-encoded entities inside XML-escaped HTML descriptions)
  text = decodeHtmlNamedEntities(text);
  if (text.includes('&')) {
    text = decodeHtmlNamedEntities(text);
  }
  return text.trim();
}

function stripHtmlTagsFast(html: string): string {
  if (!html) return '';
  const stripped = html
    .replace(/<\s*br\s*\/?>/gi, ' ')
    .replace(/<\/\s*(?:p|div|li|tr|td|th)\s*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  return decodeHtmlNamedEntities(stripped)
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Regex-based HTML table extractor safe against arbitrarily nested <table> wrappers
 * (standard in ArcGIS / Google Earth / SRE-SC KML <description><![CDATA[...]]>).
 */
function parseDescriptionHtmlFast(html: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  if (!html) return attrs;

  // Normalize self-closing empty cells (<td/> / <th/>) so pair alignment stays intact
  const normalized = html.replace(/<(td|th)\b[^>]*\/>/gi, '<$1></$1>');
  const leafCellRe = /<(?:td|th)\b[^>]*>((?:(?!<(?:td|th|table)\b)[\s\S])*?)<\/(?:td|th)>/gi;

  // 1. Extract pairs from every innermost (leaf) <tr>...</tr> (never spans across nested <tr>)
  const leafRowRe = /<tr\b[^>]*>((?:(?!<tr\b)[\s\S])*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;
  let foundRowPairs = 0;

  while ((rowMatch = leafRowRe.exec(normalized)) !== null) {
    const rowInner = rowMatch[1];
    const cells: string[] = [];
    leafCellRe.lastIndex = 0;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = leafCellRe.exec(rowInner)) !== null) {
      cells.push(stripHtmlTagsFast(cellMatch[1]));
    }

    if (cells.length >= 2) {
      if (cells.length >= 4 && cells.length % 2 === 0) {
        for (let i = 0; i < cells.length; i += 2) {
          const k = cells[i];
          const v = cells[i + 1];
          if (k && v && k.length <= 100 && !(k in attrs)) {
            attrs[k] = v;
            foundRowPairs++;
          }
        }
      } else {
        const k = cells[0];
        const v = cells[1];
        if (k && v && k.length <= 100 && !(k in attrs)) {
          attrs[k] = v;
          foundRowPairs++;
        }
      }
    }
  }

  // 2. Fallback: consecutive leaf <td>chave</td><td>valor</td> pairs even without <tr> tags
  if (foundRowPairs === 0) {
    const pairRe =
      /<(?:td|th)\b[^>]*>((?:(?!<(?:td|th|table)\b)[\s\S])*?)<\/(?:td|th)>\s*<(?:td|th)\b[^>]*>((?:(?!<(?:td|th|table)\b)[\s\S])*?)<\/(?:td|th)>/gi;
    let pairMatch: RegExpExecArray | null;
    while ((pairMatch = pairRe.exec(normalized)) !== null) {
      const k = stripHtmlTagsFast(pairMatch[1]);
      const v = stripHtmlTagsFast(pairMatch[2]);
      if (k && v && k.length <= 100 && !(k in attrs)) {
        attrs[k] = v;
      }
    }
  }

  // 3. Fallback: plain-text "chave: valor" or "chave = valor" lines (separated by <br>, <p>, newlines)
  const plainLines = decodeHtmlNamedEntities(
    normalized
      .replace(/<\s*br\s*\/?>/gi, '\n')
      .replace(/<\/\s*(?:p|div|li|tr|h[1-6])\s*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\u00a0/g, ' ')
    .split(/\r?\n/);

  for (const line of plainLines) {
    const sepMatch = line.match(/^([^:=]{1,60})[:=](.+)$/);
    if (sepMatch) {
      const k = sepMatch[1].replace(/\s+/g, ' ').trim();
      const v = sepMatch[2].replace(/\s+/g, ' ').trim();
      if (k && v && !(k in attrs)) {
        attrs[k] = v;
      }
    }
  }

  return attrs;
}

export function matchesRodoviaToken(candRaw: string | undefined, filterNorm: string): boolean {
  if (!candRaw || !filterNorm) return false;
  const candNorm = normalizeCompactToken(candRaw);
  if (!candNorm) return false;
  if (candNorm === filterNorm) return true;

  // Numeric-only shortcut (e.g. "156" matches "SC156" or "BR156")
  if (/^\d+$/.test(filterNorm)) {
    return candNorm === `SC${filterNorm}` || candNorm === `BR${filterNorm}`;
  }

  // Boundary-aware match (so "SC-156" matches "SC-156/SC" & "RODOVIA SC156", but "SC-15" does NOT match "SC-156")
  if (candNorm.startsWith(filterNorm)) {
    const nextChar = candNorm[filterNorm.length];
    if (!nextChar || !/\d/.test(nextChar)) return true;
  }
  if (filterNorm.startsWith(candNorm)) {
    const nextChar = filterNorm[candNorm.length];
    if (!nextChar || !/\d/.test(nextChar)) return true;
  }

  return false;
}

function containsCompactWithDigitBoundary(haystackCompact: string, needleCompact: string): boolean {
  if (!haystackCompact || !needleCompact) return false;
  const endsWithDigit = /\d$/.test(needleCompact);
  const startsWithDigit = /^\d/.test(needleCompact);
  let pos = haystackCompact.indexOf(needleCompact);
  while (pos !== -1) {
    const prevChar = pos > 0 ? haystackCompact[pos - 1] : '';
    const nextChar = haystackCompact[pos + needleCompact.length] || '';
    const prevOk = !startsWithDigit || !/\d/.test(prevChar);
    const nextOk = !endsWithDigit || !/\d/.test(nextChar);
    if (prevOk && nextOk) return true;
    pos = haystackCompact.indexOf(needleCompact, pos + 1);
  }
  return false;
}

const TRECHO_STOP_PARTS = new Set([
  'ENTR',
  'ENTRONCAMENTO',
  'ACESSO',
  'TRECHO',
  'RODOVIA',
  'INICIO',
  'FINAL',
  'FIM',
  'KM',
  'DIVISA',
  'CONTORNO',
  'VARIANTE',
]);

function matchesUniversalTextFilter(
  haystackCompact: string,
  haystackSpaced: string,
  queryRaw: string,
  isRoadMode: boolean
): boolean {
  const queryCompact = normalizeCompactToken(queryRaw);
  const querySpaced = normalizeSearchText(queryRaw);
  if (!queryCompact && !querySpaced) return true;

  // Numeric-only highway shortcut (e.g. "156" -> matches "SC156", "BR156", or standalone " 156 ")
  if (isRoadMode && /^\d+$/.test(queryCompact)) {
    if (
      containsCompactWithDigitBoundary(haystackCompact, `SC${queryCompact}`) ||
      containsCompactWithDigitBoundary(haystackCompact, `BR${queryCompact}`)
    ) {
      return true;
    }
    return ` ${haystackSpaced} `.includes(` ${queryCompact} `);
  }

  // Direct compact match (accent-, space-, and hyphen-insensitive: "SC-156" == "SC 156" == "SC156", "São Domingos" == "SAO DOMINGOS")
  if (queryCompact && containsCompactWithDigitBoundary(haystackCompact, queryCompact)) {
    return true;
  }

  // Direct normalized word-sequence match
  if (querySpaced && haystackSpaced.includes(querySpaced)) {
    return true;
  }

  // For Trecho queries like "Abelardo Luz / Passos Maia" or "Entr. SC-466 - Seara",
  // also check individual clauses separated by /, -, –, —, ;, ,
  if (!isRoadMode) {
    const rawParts = queryRaw
      .split(/[\/;|,\u2013\u2014]|\s+-\s+/)
      .map((p) => p.trim())
      .filter(Boolean);

    if (rawParts.length > 1) {
      const meaningfulParts = rawParts
        .map((p) => normalizeCompactToken(p))
        .filter((cp) => cp.length >= 3 && !TRECHO_STOP_PARTS.has(cp));
      if (
        meaningfulParts.some((cp) => containsCompactWithDigitBoundary(haystackCompact, cp))
      ) {
        return true;
      }
    }

    // All significant words present anywhere in the segment metadata/description/name
    const words = querySpaced.split(' ').filter((w) => w.length >= 3 && !TRECHO_STOP_PARTS.has(w));
    if (words.length > 1 && words.every((w) => haystackSpaced.includes(w))) {
      return true;
    }
  }

  return false;
}

function buildPlacemarkSearchHaystack(
  rodovia: string,
  localInicio: string,
  localFim: string,
  sreCode: string,
  combined: Record<string, string>,
  rawName: string,
  descPlainText: string
): { compact: string; spaced: string } {
  const parts: string[] = [];
  if (rodovia && rodovia !== 'Rodovia não informada') parts.push(rodovia);
  if (sreCode) parts.push(sreCode);
  if (localInicio && localInicio !== 'Início não informado') parts.push(localInicio);
  if (localFim && localFim !== 'Fim não informado') parts.push(localFim);
  if (rawName) parts.push(rawName);
  if (descPlainText) parts.push(descPlainText);
  for (const [k, v] of Object.entries(combined)) {
    if (k === '_descricao_texto' || k === '_kml_name') continue;
    if (v) parts.push(v);
  }
  const joined = parts.join(' ');
  return {
    compact: normalizeCompactToken(joined),
    spaced: normalizeSearchText(joined),
  };
}

function matchesPlacemarkFilters(
  rodovia: string,
  localInicio: string,
  localFim: string,
  sreCode: string,
  combined: Record<string, string>,
  rawName: string,
  descPlainText: string,
  rodoviaFilterRaw: string,
  trechoFilterRaw: string
): boolean {
  if (!rodoviaFilterRaw && !trechoFilterRaw) return true;

  const haystack = buildPlacemarkSearchHaystack(
    rodovia,
    localInicio,
    localFim,
    sreCode,
    combined,
    rawName,
    descPlainText
  );

  if (rodoviaFilterRaw) {
    const rodCompact = normalizeCompactToken(rodoviaFilterRaw);
    const directRoadMatch =
      (rodovia !== 'Rodovia não informada' && matchesRodoviaToken(rodovia, rodCompact)) ||
      matchesRodoviaToken(rawName, rodCompact) ||
      matchesUniversalTextFilter(haystack.compact, haystack.spaced, rodoviaFilterRaw, true);
    if (!directRoadMatch) return false;
  }

  if (trechoFilterRaw) {
    const trechoMatch = matchesUniversalTextFilter(
      haystack.compact,
      haystack.spaced,
      trechoFilterRaw,
      false
    );
    if (!trechoMatch) return false;
  }

  return true;
}

/**
 * Accent-, space-, and hyphen-insensitive universal matcher for UI filtering of RoadSegments
 * across extracted attributes (Rodovia, Início, Fim, SRE, Km) and full <description> / <name>.
 */
export function matchesSegmentUniversalQuery(seg: RoadSegment, rawQuery: string): boolean {
  const q = rawQuery.trim();
  if (!q) return true;

  const attrs = seg.rawAttributes || {};
  const kmStr =
    typeof seg.kmInicio === 'number' && typeof seg.kmFim === 'number'
      ? `${seg.kmInicio.toFixed(3)} ${seg.kmFim.toFixed(3)} ${seg.kmInicio
          .toFixed(2)
          .replace('.', ',')} ${seg.kmFim.toFixed(2).replace('.', ',')}`
      : '';
  const combinedText = [
    seg.rodovia,
    seg.sreCode,
    seg.localInicio,
    seg.localFim,
    kmStr,
    attrs._kml_name || '',
    attrs._descricao_texto || '',
  ].join(' ');

  const compact = normalizeCompactToken(combinedText);
  const spaced = normalizeSearchText(combinedText);
  const looksLikeHighway = /^(?:SC|BR|PR|RS|SP|MG|GO|MT|MS|BA|ES|RJ)\s*-?\s*\d+$/i.test(q);

  return matchesUniversalTextFilter(compact, spaced, q, looksLikeHighway);
}

function segmentMatchesFilters(
  seg: RoadSegment,
  rodoviaFilterRaw: string,
  trechoFilterRaw: string
): boolean {
  const attrs = seg.rawAttributes || {};
  return matchesPlacemarkFilters(
    seg.rodovia,
    seg.localInicio,
    seg.localFim,
    seg.sreCode,
    attrs,
    attrs._kml_name || attrs.name || '',
    attrs._descricao_texto || '',
    rodoviaFilterRaw,
    trechoFilterRaw
  );
}

function parseKmlCoordinatesString(coordText: string): number[][] {
  const coords: number[][] = [];
  // Normalize whitespace around commas if present (e.g. "-52.53, -26.55, 0")
  const normalized =
    coordText.includes(', ') || coordText.includes(' ,') || coordText.includes(',\t')
      ? coordText.replace(/[ \t]*,[ \t]*/g, ',')
      : coordText;
  const len = normalized.length;
  let i = 0;

  while (i < len) {
    while (i < len && normalized.charCodeAt(i) <= 32) i++;
    if (i >= len) break;

    const start = i;
    while (i < len && normalized.charCodeAt(i) > 32) i++;

    const firstComma = normalized.indexOf(',', start);
    if (firstComma === -1 || firstComma >= i) continue;
    const secondComma = normalized.indexOf(',', firstComma + 1);
    const latEnd = secondComma !== -1 && secondComma < i ? secondComma : i;

    const lng = Number(normalized.slice(start, firstComma));
    const lat = Number(normalized.slice(firstComma + 1, latEnd));
    if (
      Number.isFinite(lng) &&
      Number.isFinite(lat) &&
      lng >= -180 &&
      lng <= 180 &&
      lat >= -90 &&
      lat <= 90
    ) {
      coords.push([lng, lat]);
    }
  }

  return coords;
}

function parseGxTrackCoordinates(trackBlock: string): number[][] {
  const coords: number[][] = [];
  const coordRe = /<(?:[\w-]+:)?coord\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?coord>/gi;
  let match: RegExpExecArray | null;
  while ((match = coordRe.exec(trackBlock)) !== null) {
    const parts = match[1].trim().split(/[\s,]+/);
    if (parts.length < 2) continue;
    const lng = Number(parts[0]);
    const lat = Number(parts[1]);
    if (
      Number.isFinite(lng) &&
      Number.isFinite(lat) &&
      lng >= -180 &&
      lng <= 180 &&
      lat >= -90 &&
      lat <= 90
    ) {
      coords.push([lng, lat]);
    }
  }
  return coords;
}

function extractLineArraysFromPlacemarkBlock(pmBlock: string): number[][][] {
  const lines: number[][][] = [];

  if (pmBlock.includes('LineString') || pmBlock.includes('linestring')) {
    const lineStringRe =
      /<(?:[\w-]+:)?LineString\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?LineString>/gi;
    let lsMatch: RegExpExecArray | null;
    while ((lsMatch = lineStringRe.exec(pmBlock)) !== null) {
      const coordMatch = lsMatch[1].match(
        /<(?:[\w-]+:)?coordinates\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?coordinates>/i
      );
      if (!coordMatch) continue;
      const coords = parseKmlCoordinatesString(coordMatch[1]);
      if (coords.length >= 2) {
        lines.push(coords);
      }
    }
  }

  if (pmBlock.includes('Track') || pmBlock.includes('track')) {
    const trackRe = /<(?:[\w-]+:)?Track\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?Track>/gi;
    let trMatch: RegExpExecArray | null;
    while ((trMatch = trackRe.exec(pmBlock)) !== null) {
      const coords = parseGxTrackCoordinates(trMatch[1]);
      if (coords.length >= 2) {
        lines.push(coords);
      }
    }
  }

  return lines;
}

function parsePlacemarkBlockFast(
  pmBlock: string,
  index: number,
  rodoviaFilterRaw: string,
  trechoFilterRaw: string
): {
  status: 'non_line' | 'filtered_out' | 'matched';
  segment?: RoadSegment;
  hasSreScMeta?: boolean;
} {
  // 1. Discard Point / Polygon / locality / district / old milestone placemarks immediately.
  // Accept <LineString>, <MultiGeometry>, <gx:Track> and <gx:MultiTrack> (including Google Earth Web exports).
  const hasSupportedGeom =
    pmBlock.includes('<LineString') ||
    pmBlock.includes('<MultiGeometry') ||
    pmBlock.includes('<gx:Track') ||
    pmBlock.includes('<gx:MultiTrack') ||
    /<(?:[\w-]+:)?(?:LineString|MultiGeometry|Track|MultiTrack)\b/i.test(pmBlock);

  if (!hasSupportedGeom) {
    return { status: 'non_line' };
  }

  const hasLineOrTrack =
    pmBlock.includes('<LineString') ||
    pmBlock.includes('<gx:Track') ||
    /<(?:[\w-]+:)?(?:LineString|Track)\b/i.test(pmBlock);
  if (!hasLineOrTrack) {
    return { status: 'non_line' };
  }

  // 2. Lightweight regex attribute extraction (zero DOMParser allocations; works without <description> or <ExtendedData>)
  const xmlAttrs: Record<string, string> = {};
  const combined: Record<string, string> = {};

  if (pmBlock.includes('SimpleData') || pmBlock.includes('simpledata')) {
    const simpleDataRe =
      /<(?:[\w-]+:)?SimpleData\b[^>]*\bname\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/(?:[\w-]+:)?SimpleData>/gi;
    let sdMatch: RegExpExecArray | null;
    while ((sdMatch = simpleDataRe.exec(pmBlock)) !== null) {
      const key = sdMatch[1].trim();
      const val = decodeXmlEntities(sdMatch[2]);
      if (key && val) {
        xmlAttrs[key] = val;
        combined[key] = val;
      }
    }
  }

  if (pmBlock.includes('<Data') || pmBlock.includes('<data') || pmBlock.includes(':Data')) {
    const dataRe =
      /<(?:[\w-]+:)?Data\b[^>]*\bname\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/(?:[\w-]+:)?Data>/gi;
    let dMatch: RegExpExecArray | null;
    while ((dMatch = dataRe.exec(pmBlock)) !== null) {
      const key = dMatch[1].trim();
      const inner = dMatch[2];
      const valMatch = inner.match(
        /<(?:[\w-]+:)?value\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?value>/i
      );
      const val = decodeXmlEntities(valMatch ? valMatch[1] : inner);
      if (key && val) {
        xmlAttrs[key] = val;
        if (!(key in combined)) combined[key] = val;
      }
    }
  }

  const nameMatch = pmBlock.match(/<(?:[\w-]+:)?name\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?name>/i);
  const rawName = nameMatch ? decodeXmlEntities(nameMatch[1]) : '';
  if (rawName) {
    combined._kml_name = rawName;
    if (!combined.name) combined.name = rawName;
  }

  let descPlainText = '';
  const descMatch = pmBlock.match(
    /<(?:[\w-]+:)?description\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?description>/i
  );
  if (descMatch) {
    const descHtml = decodeXmlEntities(descMatch[1]);
    if (descHtml) {
      const descTableAttrs = parseDescriptionHtmlFast(descHtml);
      for (const [k, v] of Object.entries(descTableAttrs)) {
        if (!(k in combined)) combined[k] = v;
      }
      descPlainText = stripHtmlTagsFast(descHtml);
      if (descPlainText) combined._descricao_texto = descPlainText;
    }
  }

  const hasSreScMeta = hasSreScKeysInRecord(combined);
  if (!hasSreScMeta) {
    combined._is_project_geometry = 'true';
  }

  const meta = extractRoadSegmentMeta(
    combined,
    index,
    descPlainText,
    Object.keys(xmlAttrs).length > 0 ? xmlAttrs : undefined
  );

  // 3. Apply universal Rodovia & Trecho filter BEFORE parsing coordinates to save RAM & CPU
  if (
    (rodoviaFilterRaw || trechoFilterRaw) &&
    !matchesPlacemarkFilters(
      meta.rodovia,
      meta.localInicio,
      meta.localFim,
      meta.sreCode,
      combined,
      rawName,
      descPlainText,
      rodoviaFilterRaw,
      trechoFilterRaw
    )
  ) {
    return { status: 'filtered_out', hasSreScMeta };
  }

  // 4. Parse all <LineString><coordinates> and <gx:Track><gx:coord> blocks directly
  const lines = extractLineArraysFromPlacemarkBlock(pmBlock);

  if (lines.length === 0) {
    return { status: 'non_line', hasSreScMeta };
  }

  const geometry: LineString | MultiLineString =
    lines.length === 1
      ? { type: 'LineString', coordinates: lines[0] }
      : { type: 'MultiLineString', coordinates: lines };

  return {
    status: 'matched',
    hasSreScMeta,
    segment: {
      id: `${meta.sreCode}-${index}-0`,
      sreCode: meta.sreCode,
      rodovia: meta.rodovia,
      localInicio: meta.localInicio,
      localFim: meta.localFim,
      extensao: meta.extensao,
      kmInicio: meta.kmInicio !== null ? meta.kmInicio : undefined,
      kmFim: meta.kmFim !== null ? meta.kmFim : undefined,
      rawAttributes: combined,
      geometry,
    },
  };
}

function findNextPlacemarkOpen(text: string, fromIndex: number): { start: number; end: number } | null {
  const re = /<(?:[\w-]+:)?Placemark\b[^>]*>/gi;
  re.lastIndex = fromIndex;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    // Skip self-closing empty <Placemark ... /> tags
    if (match[0].endsWith('/>')) {
      continue;
    }
    return { start: match.index, end: match.index + match[0].length };
  }
  return null;
}

function findPlacemarkCloseEnd(text: string, fromIndex: number): number {
  const fastIdx = text.indexOf('</Placemark>', fromIndex);
  if (fastIdx !== -1) {
    return fastIdx + '</Placemark>'.length;
  }
  const re = /<\/(?:[\w-]+:)?Placemark\s*>/gi;
  re.lastIndex = fromIndex;
  const match = re.exec(text);
  if (!match) return -1;
  return match.index + match[0].length;
}

/**
 * Synchronous, namespace-agnostic Regex extractor for KML strings (<= 2 MB).
 * Handles Google Earth Web KMLs (xmlns:ex, gx:CascadingStyle, gx:Track) and standard SRE-SC KMLs
 * without relying on DOMParser strict XML validation.
 */
function parseKmlStringViaRegex(
  rawText: string,
  rodoviaFilterRaw = '',
  trechoFilterRaw = ''
): {
  segments: RoadSegment[];
  totalLinePlacemarks: number;
  skippedNonLinePlacemarks: number;
  hasSreScMetadata: boolean;
} {
  const segments: RoadSegment[] = [];
  let totalLinePlacemarks = 0;
  let skippedNonLinePlacemarks = 0;
  let hasSreScMetadata = false;
  let cursor = 0;
  const totalLen = rawText.length;

  while (cursor < totalLen) {
    const open = findNextPlacemarkOpen(rawText, cursor);
    if (!open) break;

    const closeEnd = findPlacemarkCloseEnd(rawText, open.end);
    if (closeEnd === -1) break;

    const pmBlock = rawText.slice(open.start, closeEnd);
    cursor = closeEnd;

    const parsed = parsePlacemarkBlockFast(
      pmBlock,
      totalLinePlacemarks,
      rodoviaFilterRaw,
      trechoFilterRaw
    );
    if (parsed.hasSreScMeta) hasSreScMetadata = true;

    if (parsed.status === 'non_line') {
      skippedNonLinePlacemarks++;
    } else if (parsed.status === 'filtered_out') {
      totalLinePlacemarks++;
    } else if (parsed.status === 'matched' && parsed.segment) {
      totalLinePlacemarks++;
      segments.push(parsed.segment);
    }
  }

  return {
    segments,
    totalLinePlacemarks,
    skippedNonLinePlacemarks,
    hasSreScMetadata,
  };
}

/**
 * Streams a large .kml File (> 2 MB) chunk-by-chunk via ReadableStream so the full 80+ MB file
 * is never loaded into DOMParser or even kept whole in memory.
 */
async function streamParseLargeKmlFromFile(
  file: File,
  options?: ParseNetworkOptions
): Promise<ParseNetworkDetailedResult> {
  const rodoviaFilterRaw = options?.rodoviaFilter?.trim() || '';
  const trechoFilterRaw = options?.trechoFilter?.trim() || '';
  const filterLabel = [rodoviaFilterRaw, trechoFilterRaw].filter(Boolean).join(' · ');
  const totalBytes = file.size;

  const segments: RoadSegment[] = [];
  let totalLinePlacemarks = 0;
  let skippedNonLinePlacemarks = 0;
  let scannedPlacemarks = 0;
  let hasSreScMetadata = false;
  let bytesRead = 0;
  let carry = '';
  let lastYieldTime = performance.now();

  options?.onProgress?.({
    stage: filterLabel
      ? `Processando malha KML (filtrando ${filterLabel})...`
      : 'Processando malha KML...',
    percent: 0,
    matchedCount: 0,
    scannedPlacemarks: 0,
  });
  await yieldToMainThread();

  const reader = file.stream().getReader();
  const decoder = new TextDecoder('utf-8');

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (value) {
        bytesRead += value.byteLength;
        carry += decoder.decode(value, { stream: true });
      }
      if (done) {
        carry += decoder.decode();
      }

      let cursor = 0;
      while (true) {
        const open = findNextPlacemarkOpen(carry, cursor);
        if (!open) {
          // Keep tiny tail in case "<Placemark" was split across chunk boundary
          carry = done ? '' : carry.slice(Math.max(cursor, carry.length - 64));
          break;
        }

        const closeEnd = findPlacemarkCloseEnd(carry, open.end);
        if (closeEnd === -1) {
          // Incomplete Placemark — discard everything before open.start and read next chunk
          carry = done ? '' : carry.slice(open.start);
          break;
        }

        const pmBlock = carry.slice(open.start, closeEnd);
        cursor = closeEnd;
        scannedPlacemarks++;

        const parsed = parsePlacemarkBlockFast(
          pmBlock,
          totalLinePlacemarks,
          rodoviaFilterRaw,
          trechoFilterRaw
        );
        if (parsed.hasSreScMeta) hasSreScMetadata = true;

        if (parsed.status === 'non_line') {
          skippedNonLinePlacemarks++;
        } else if (parsed.status === 'filtered_out') {
          totalLinePlacemarks++;
        } else if (parsed.status === 'matched' && parsed.segment) {
          totalLinePlacemarks++;
          segments.push(parsed.segment);
        }

        if (performance.now() - lastYieldTime >= 16) {
          const percent =
            totalBytes > 0 ? Math.min(99, Math.round((bytesRead / totalBytes) * 100)) : 0;
          options?.onProgress?.({
            stage: filterLabel
              ? `Processando malha KML (${filterLabel})...`
              : 'Processando malha KML...',
            percent,
            matchedCount: segments.length,
            scannedPlacemarks,
          });
          await yieldToMainThread();
          lastYieldTime = performance.now();
        }
      }

      if (done) break;
    }
  } finally {
    reader.releaseLock();
  }

  options?.onProgress?.({
    stage: 'Finalizando leitura da malha KML...',
    percent: 100,
    matchedCount: segments.length,
    scannedPlacemarks,
  });

  return {
    segments,
    totalLinePlacemarks,
    skippedNonLinePlacemarks,
    appliedRodoviaFilter: rodoviaFilterRaw || null,
    appliedTrechoFilter: trechoFilterRaw || null,
    usedStreamingParser: true,
    hasSreScMetadata,
  };
}

/**
 * Incrementally scans a large KML string (> 2 MB, e.g. extracted from a .kmz archive)
 * without using DOMParser and yielding periodically to keep the UI spinner responsive.
 */
async function streamParseLargeKmlString(
  rawText: string,
  options?: ParseNetworkOptions
): Promise<ParseNetworkDetailedResult> {
  const rodoviaFilterRaw = options?.rodoviaFilter?.trim() || '';
  const trechoFilterRaw = options?.trechoFilter?.trim() || '';
  const filterLabel = [rodoviaFilterRaw, trechoFilterRaw].filter(Boolean).join(' · ');
  const totalLen = rawText.length;

  const segments: RoadSegment[] = [];
  let totalLinePlacemarks = 0;
  let skippedNonLinePlacemarks = 0;
  let scannedPlacemarks = 0;
  let hasSreScMetadata = false;
  let cursor = 0;
  let lastYieldTime = performance.now();

  options?.onProgress?.({
    stage: filterLabel
      ? `Processando malha KML (filtrando ${filterLabel})...`
      : 'Processando malha KML...',
    percent: 0,
    matchedCount: 0,
    scannedPlacemarks: 0,
  });
  await yieldToMainThread();

  while (cursor < totalLen) {
    const open = findNextPlacemarkOpen(rawText, cursor);
    if (!open) break;

    const closeEnd = findPlacemarkCloseEnd(rawText, open.end);
    if (closeEnd === -1) break;

    const pmBlock = rawText.slice(open.start, closeEnd);
    cursor = closeEnd;
    scannedPlacemarks++;

    const parsed = parsePlacemarkBlockFast(
      pmBlock,
      totalLinePlacemarks,
      rodoviaFilterRaw,
      trechoFilterRaw
    );
    if (parsed.hasSreScMeta) hasSreScMetadata = true;

    if (parsed.status === 'non_line') {
      skippedNonLinePlacemarks++;
    } else if (parsed.status === 'filtered_out') {
      totalLinePlacemarks++;
    } else if (parsed.status === 'matched' && parsed.segment) {
      totalLinePlacemarks++;
      segments.push(parsed.segment);
    }

    if (performance.now() - lastYieldTime >= 16) {
      const percent = totalLen > 0 ? Math.min(99, Math.round((cursor / totalLen) * 100)) : 0;
      options?.onProgress?.({
        stage: filterLabel
          ? `Processando malha KML (${filterLabel})...`
          : 'Processando malha KML...',
        percent,
        matchedCount: segments.length,
        scannedPlacemarks,
      });
      await yieldToMainThread();
      lastYieldTime = performance.now();
    }
  }

  options?.onProgress?.({
    stage: 'Finalizando leitura da malha KML...',
    percent: 100,
    matchedCount: segments.length,
    scannedPlacemarks,
  });

  return {
    segments,
    totalLinePlacemarks,
    skippedNonLinePlacemarks,
    appliedRodoviaFilter: rodoviaFilterRaw || null,
    appliedTrechoFilter: trechoFilterRaw || null,
    usedStreamingParser: true,
    hasSreScMetadata,
  };
}

export function parseNetworkFile(rawText: string, fileName: string): RoadSegment[] {
  const { segments, milestones } = parseNetworkFileInternal(rawText, fileName);

  if (segments.length === 0) {
    throw new Error(
      'O arquivo foi lido, mas está incompleto ou não possui linhas de rodovia válidas (LineString, MultiLineString ou gx:Track).'
    );
  }

  applyMilestonesToSegments(segments, milestones);
  return segments;
}

export async function parseNetworkUploadedFileDetailed(
  file: File,
  options?: ParseNetworkOptions
): Promise<ParseNetworkDetailedResult> {
  if (!file || file.size === 0) {
    throw new Error(
      'O arquivo selecionado está vazio ou incompleto. Verifique se o arquivo foi salvo corretamente antes de enviar.'
    );
  }

  const lowerName = file.name.toLowerCase();
  const rodoviaFilterRaw = options?.rodoviaFilter?.trim() || '';
  const trechoFilterRaw = options?.trechoFilter?.trim() || '';
  const isSmallProjectFile = file.size < PROJECT_FILE_FALLBACK_MAX_BYTES;
  const activeFilterText = [rodoviaFilterRaw, trechoFilterRaw].filter(Boolean).join(' · ') || null;

  // Inspect only the first 4 bytes to detect ZIP/KMZ without buffering 80+ MB KML files
  const headBuf = await file.slice(0, 4).arrayBuffer();
  const headBytes = new Uint8Array(headBuf);
  const hasZipSignature = headBytes.length >= 2 && headBytes[0] === 0x50 && headBytes[1] === 0x4b;
  const isKmz = lowerName.endsWith('.kmz') || hasZipSignature;

  if (isKmz) {
    options?.onProgress?.({ stage: 'Abrindo arquivo KMZ (ignorando imagens internas)...' });
    await yieldToMainThread();

    // Pass File directly to JSZip (avoids duplicating photo-heavy KMZ into RAM)
    let zip: JSZip;
    try {
      zip = await JSZip.loadAsync(file);
    } catch {
      throw new Error(
        'O arquivo KMZ está incompleto, cortado ou corrompido. Exporte o arquivo novamente e tente outra vez.'
      );
    }

    // Locate ONLY internal .kml files, explicitly ignoring photos/*, files/*, __MACOSX/* and binary assets
    const kmlEntries = Object.values(zip.files)
      .filter((entry) => {
        if (entry.dir) return false;
        const normalizedPath = entry.name.replace(/\\/g, '/').toLowerCase();
        if (!normalizedPath.endsWith('.kml')) return false;
        if (
          normalizedPath.startsWith('photos/') ||
          normalizedPath.includes('/photos/') ||
          normalizedPath.startsWith('files/') ||
          normalizedPath.includes('/files/') ||
          normalizedPath.startsWith('__macosx/')
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aNorm = a.name.replace(/\\/g, '/').toLowerCase();
        const bNorm = b.name.replace(/\\/g, '/').toLowerCase();
        const aIsDoc = aNorm === 'doc.kml' || aNorm.endsWith('/doc.kml');
        const bIsDoc = bNorm === 'doc.kml' || bNorm.endsWith('/doc.kml');
        if (aIsDoc && !bIsDoc) return -1;
        if (!aIsDoc && bIsDoc) return 1;
        return a.name.localeCompare(b.name);
      });

    if (kmlEntries.length === 0) {
      throw new Error(
        'Nenhum arquivo .kml foi encontrado dentro do arquivo .kmz. Verifique se a exportação está completa.'
      );
    }

    const combinedSegments: RoadSegment[] = [];
    const unfilteredSmallSegments: RoadSegment[] = [];
    const streamedEntryTexts: string[] = [];
    const combinedMilestones: KmMilestonePoint[] = [];
    let totalLinePlacemarks = 0;
    let skippedNonLinePlacemarks = 0;
    let usedStreamingParser = false;
    let anyEntryHasSreScMeta = false;
    let totalKmlChars = 0;
    let lastError: Error | null = null;

    for (const entry of kmlEntries) {
      try {
        options?.onProgress?.({ stage: `Lendo ${entry.name} do KMZ...` });
        await yieldToMainThread();
        // Read ONLY the internal .kml text (embedded photos/files are never decompressed)
        const kmlText = await entry.async('string');
        totalKmlChars += kmlText.length;

        // Automatic filter bypass when KML has NO SRE-SC metadata (e.g. Google Earth Web project KMZ,
        // even if the .kmz archive is large due to embedded photos)
        const entryHasSreSc = hasSreScMetadataInKmlText(kmlText);
        if (entryHasSreSc) anyEntryHasSreScMeta = true;

        const shouldFilterEntry = entryHasSreSc && Boolean(rodoviaFilterRaw || trechoFilterRaw);
        const isSmallKmlEntry = kmlText.length < PROJECT_FILE_FALLBACK_MAX_BYTES;

        if (kmlText.length > LARGE_KML_THRESHOLD_BYTES) {
          usedStreamingParser = true;
          const res = await streamParseLargeKmlString(kmlText, {
            rodoviaFilter: shouldFilterEntry ? rodoviaFilterRaw : undefined,
            trechoFilter: shouldFilterEntry ? trechoFilterRaw : undefined,
            onProgress: options?.onProgress,
          });
          if (res.hasSreScMetadata) anyEntryHasSreScMeta = true;
          combinedSegments.push(...res.segments);
          totalLinePlacemarks += res.totalLinePlacemarks;
          skippedNonLinePlacemarks += res.skippedNonLinePlacemarks;
          if (isSmallKmlEntry && shouldFilterEntry && res.segments.length === 0) {
            streamedEntryTexts.push(kmlText);
          }
        } else {
          const { segments, milestones } = parseNetworkFileInternal(kmlText, entry.name);
          if (!entryHasSreSc) {
            for (const seg of segments) {
              seg.rawAttributes._is_project_geometry = 'true';
            }
          }
          totalLinePlacemarks += segments.length;
          if (isSmallKmlEntry) {
            unfilteredSmallSegments.push(...segments);
          }
          if (shouldFilterEntry) {
            combinedSegments.push(
              ...segments.filter((seg) =>
                segmentMatchesFilters(seg, rodoviaFilterRaw, trechoFilterRaw)
              )
            );
          } else {
            combinedSegments.push(...segments);
          }
          combinedMilestones.push(...milestones);
        }
      } catch (err) {
        lastError = err instanceof Error ? err : new Error('Erro ao ler KML interno do KMZ.');
      }
    }

    if (totalLinePlacemarks === 0 && combinedSegments.length === 0) {
      throw (
        lastError ||
        new Error(
          'O arquivo KML dentro do .kmz está incompleto ou não contém linhas válidas (<LineString>, <MultiGeometry> ou <gx:Track>).'
        )
      );
    }

    // Automatic bypass for non-SRE-SC KMZ (e.g. Google Earth Web / project KMZ with or without embedded photos)
    if (!anyEntryHasSreScMeta) {
      if (combinedMilestones.length > 0 && combinedSegments.length > 0) {
        applyMilestonesToSegments(combinedSegments, combinedMilestones);
      }
      return {
        segments: combinedSegments,
        totalLinePlacemarks,
        skippedNonLinePlacemarks,
        appliedRodoviaFilter: null,
        appliedTrechoFilter: null,
        usedStreamingParser,
        usedProjectFallback: true,
        fallbackSkippedFilter: activeFilterText,
        hasSreScMetadata: false,
      };
    }

    // Small KML inside KMZ fallback (< 5 MB KML text): if Rodovia/Trecho filter didn't match, load ALL polylines
    const isSmallKmlPayload = totalKmlChars < PROJECT_FILE_FALLBACK_MAX_BYTES;
    if (
      isSmallKmlPayload &&
      (rodoviaFilterRaw || trechoFilterRaw) &&
      combinedSegments.length === 0 &&
      totalLinePlacemarks > 0
    ) {
      const fallbackSegments: RoadSegment[] = [...unfilteredSmallSegments];
      for (const kmlText of streamedEntryTexts) {
        const res = await streamParseLargeKmlString(kmlText, {
          onProgress: options?.onProgress,
        });
        fallbackSegments.push(...res.segments);
      }

      if (combinedMilestones.length > 0 && fallbackSegments.length > 0) {
        applyMilestonesToSegments(fallbackSegments, combinedMilestones);
      }

      return {
        segments: fallbackSegments,
        totalLinePlacemarks,
        skippedNonLinePlacemarks,
        appliedRodoviaFilter: null,
        appliedTrechoFilter: null,
        usedStreamingParser,
        usedProjectFallback: true,
        fallbackSkippedFilter: activeFilterText,
        hasSreScMetadata: anyEntryHasSreScMeta,
      };
    }

    if (combinedMilestones.length > 0 && combinedSegments.length > 0) {
      applyMilestonesToSegments(combinedSegments, combinedMilestones);
    }

    return {
      segments: combinedSegments,
      totalLinePlacemarks,
      skippedNonLinePlacemarks,
      appliedRodoviaFilter: rodoviaFilterRaw || null,
      appliedTrechoFilter: trechoFilterRaw || null,
      usedStreamingParser,
      hasSreScMetadata: anyEntryHasSreScMeta,
    };
  }

  // Large KML (> 2 MB): stream chunk-by-chunk directly from File without DOMParser
  const isLikelyKml =
    lowerName.endsWith('.kml') ||
    (!lowerName.endsWith('.json') &&
      !lowerName.endsWith('.geojson') &&
      headBytes.length > 0 &&
      headBytes[0] === 0x3c); // '<'

  if (isLikelyKml && file.size > LARGE_KML_THRESHOLD_BYTES) {
    const res = await streamParseLargeKmlFromFile(file, options);
    if (res.totalLinePlacemarks === 0 && res.segments.length === 0) {
      throw new Error(
        'O arquivo KML foi lido, mas não possui linhas de rodovia válidas (<LineString>, <MultiGeometry> ou <gx:Track>).'
      );
    }

    // Automatic bypass when streamed KML has NO SRE-SC metadata (or < 5 MB project file with 0 filter matches)
    if (
      (rodoviaFilterRaw || trechoFilterRaw) &&
      res.segments.length === 0 &&
      res.totalLinePlacemarks > 0 &&
      (!res.hasSreScMetadata || isSmallProjectFile)
    ) {
      const unfilteredRes = await streamParseLargeKmlFromFile(file, {
        onProgress: options?.onProgress,
      });
      return {
        ...unfilteredRes,
        appliedRodoviaFilter: null,
        appliedTrechoFilter: null,
        usedProjectFallback: true,
        fallbackSkippedFilter: activeFilterText,
      };
    }

    if (!res.hasSreScMetadata) {
      return {
        ...res,
        appliedRodoviaFilter: null,
        appliedTrechoFilter: null,
        usedProjectFallback: true,
        fallbackSkippedFilter: activeFilterText,
      };
    }

    return res;
  }

  // Small KML (<= 2 MB) or GeoJSON
  options?.onProgress?.({ stage: 'Processando malha...' });
  await yieldToMainThread();

  const text = await file.text();
  const { segments, milestones } = parseNetworkFileInternal(text, file.name);
  const totalLinePlacemarks = segments.length;

  if (totalLinePlacemarks === 0) {
    throw new Error(
      'O arquivo foi lido, mas está incompleto ou não possui linhas de rodovia válidas (<LineString>, <MultiGeometry> ou <gx:Track>).'
    );
  }

  applyMilestonesToSegments(segments, milestones);

  const hasSreScMeta = isLikelyKml
    ? hasSreScMetadataInKmlText(text)
    : segments.some((seg) => !isProjectGeometrySegment(seg));

  // Automatic filter bypass whenever the file does NOT contain SRE-SC metadata
  if (!hasSreScMeta) {
    for (const seg of segments) {
      seg.rawAttributes._is_project_geometry = 'true';
    }
    return {
      segments,
      totalLinePlacemarks,
      skippedNonLinePlacemarks: 0,
      appliedRodoviaFilter: null,
      appliedTrechoFilter: null,
      usedStreamingParser: false,
      usedProjectFallback: true,
      fallbackSkippedFilter: activeFilterText,
      hasSreScMetadata: false,
    };
  }

  const filteredSegments =
    rodoviaFilterRaw || trechoFilterRaw
      ? segments.filter((seg) => segmentMatchesFilters(seg, rodoviaFilterRaw, trechoFilterRaw))
      : segments;

  // Project KML/GeoJSON fallback (< 5 MB): never return empty when filter misses non-SRE-SC project lines
  if (
    isSmallProjectFile &&
    (rodoviaFilterRaw || trechoFilterRaw) &&
    filteredSegments.length === 0 &&
    segments.length > 0
  ) {
    return {
      segments,
      totalLinePlacemarks,
      skippedNonLinePlacemarks: 0,
      appliedRodoviaFilter: null,
      appliedTrechoFilter: null,
      usedStreamingParser: false,
      usedProjectFallback: true,
      fallbackSkippedFilter: activeFilterText,
      hasSreScMetadata: true,
    };
  }

  return {
    segments: filteredSegments,
    totalLinePlacemarks,
    skippedNonLinePlacemarks: 0,
    appliedRodoviaFilter: rodoviaFilterRaw || null,
    appliedTrechoFilter: trechoFilterRaw || null,
    usedStreamingParser: false,
    hasSreScMetadata: true,
  };
}

export async function parseNetworkUploadedFile(
  file: File,
  options?: ParseNetworkOptions
): Promise<RoadSegment[]> {
  const result = await parseNetworkUploadedFileDetailed(file, options);
  if (result.segments.length === 0) {
    const activeFilter = [result.appliedRodoviaFilter, result.appliedTrechoFilter]
      .filter(Boolean)
      .join(' / ');
    if (activeFilter && result.totalLinePlacemarks > 0) {
      throw new Error(
        `Nenhum segmento encontrado para "${activeFilter}" (${result.totalLinePlacemarks} segmentos de linha lidos no arquivo).`
      );
    }
    throw new Error(
      'O arquivo foi lido, mas não possui linhas de rodovia válidas (LineString ou MultiLineString).'
    );
  }
  return result.segments;
}

function getLineParts(geometry: LineString | MultiLineString): Feature<LineString>[] {
  if (geometry.type === 'LineString') {
    if (geometry.coordinates.length < 2) return [];
    return [turf.lineString(geometry.coordinates)];
  }
  return geometry.coordinates
    .filter((coords) => coords.length >= 2)
    .map((coords) => turf.lineString(coords));
}

/**
 * Finds the closest road segment to a GPS point using Turf.js and computes
 * perpendicular distance to axis + approximate distance to the start of the segment.
 */
export function findNearestSegment(
  segments: RoadSegment[],
  lat: number,
  lng: number
): MatchedSegment | null {
  if (segments.length === 0) return null;

  const userPt = turf.point([lng, lat]);
  let bestMatch: MatchedSegment | null = null;

  for (const segment of segments) {
    const parts = getLineParts(segment.geometry);
    if (parts.length === 0) continue;

    // First vertex of the segment represents its start ("início do trecho")
    const firstCoord = parts[0].geometry.coordinates[0];
    const startPt = turf.point([firstCoord[0], firstCoord[1]]);
    const distanceToStartKm = turf.distance(userPt, startPt, { units: 'kilometers' });

    for (const part of parts) {
      const distMeters = turf.pointToLineDistance(userPt, part, { units: 'meters' });

      if (!bestMatch || distMeters < bestMatch.distanceToLineMeters) {
        const snapped = turf.nearestPointOnLine(part, userPt, { units: 'kilometers' });
        const [snapLng, snapLat] = snapped.geometry.coordinates;
        const alongTrackKm = typeof snapped.properties?.location === 'number'
          ? snapped.properties.location
          : distanceToStartKm;

        bestMatch = {
          segment,
          distanceToLineMeters: distMeters,
          distanceToStartKm,
          alongTrackKm,
          snappedLatLng: [snapLat, snapLng],
        };
      }
    }
  }

  return bestMatch;
}

export function formatDistanceFromMeters(meters: number): string {
  if (!Number.isFinite(meters)) return '—';
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  return `${(meters / 1000).toFixed(2).replace('.', ',')} km`;
}

export function formatKm(km: number): string {
  if (!Number.isFinite(km)) return '—';
  if (km < 1) {
    return `${Math.round(km * 1000)} m`;
  }
  return `${km.toFixed(2).replace('.', ',')} km`;
}

export function toKmDecimal(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? raw : null;
  }
  if (raw === null || raw === undefined) return null;

  const cleaned = String(raw)
    .replace(/\u00a0/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/^km\s*[:=]?\s*/i, '')
    .replace(/\s*km$/i, '')
    .trim();
  if (!cleaned) return null;

  // Format "134+000" or "36+443" -> 134.000 / 36.443
  const plusMatch = cleaned.match(/^(\d+)\s*\+\s*(\d+(?:[.,]\d+)?)$/);
  if (plusMatch) {
    const kmPart = parseFloat(plusMatch[1]);
    const metersPart = parseFloat(plusMatch[2].replace(',', '.'));
    if (Number.isFinite(kmPart) && Number.isFinite(metersPart)) {
      return kmPart + metersPart / 1000;
    }
  }

  // Strict decimal/integer format only (prevents codes like "101BSC0150" from parsing as 101)
  if (!/^\d+(?:[.,]\d+)?$/.test(cleaned)) {
    return null;
  }

  const numeric = parseFloat(cleaned.replace(',', '.'));
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : null;
}

export function parseKmReferencia(raw?: string | number | null): number {
  return toKmDecimal(raw) ?? 0;
}

export function parseKmValueInput(raw?: string): number | null {
  return toKmDecimal(raw);
}

export function getObraKmInicio(obra: ObraRecord | null | undefined): number {
  if (!obra) return 0;
  return toKmDecimal(obra.kmInicioObra) ?? toKmDecimal(obra.kmInicialReferencia) ?? 0;
}

export function getObraKmFim(obra: ObraRecord | null | undefined): number | null {
  if (!obra) return null;
  return toKmDecimal(obra.kmFimObra);
}

/**
 * Parses a signed Km offset in kilometers (e.g. "-6.000", "+6,000", "-0.450 km").
 * Returns 0 if blank or unparseable.
 */
export function parseSignedKmOffset(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : 0;
  }
  if (raw === null || raw === undefined) return 0;

  const cleaned = String(raw)
    .trim()
    .toLowerCase()
    .replace(/\s*km$/i, '')
    .replace(/\s+/g, '')
    .replace(',', '.');
  if (!cleaned || cleaned === '-' || cleaned === '+') return 0;

  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function resolveLoteByKm(
  obra: ObraRecord | null | undefined,
  totalKm: number | string | null | undefined
): string | null {
  const kmDecimal = toKmDecimal(totalKm);
  if (!obra?.lotesFaixas || obra.lotesFaixas.length === 0 || kmDecimal === null) {
    return null;
  }

  const validFaixas: Array<{ nome: string; kmInicial: number; kmFinal: number }> = [];
  for (const faixa of obra.lotesFaixas) {
    const nome = String(faixa.nome || '').trim();
    const rawIni = toKmDecimal(faixa.kmInicio) ?? parseFloat(String(faixa.kmInicio).replace(',', '.'));
    const rawFim = toKmDecimal(faixa.kmFim) ?? parseFloat(String(faixa.kmFim).replace(',', '.'));
    if (nome && Number.isFinite(rawIni) && Number.isFinite(rawFim)) {
      validFaixas.push({
        nome,
        kmInicial: Math.min(rawIni, rawFim),
        kmFinal: Math.max(rawIni, rawFim),
      });
    }
  }

  if (validFaixas.length === 0) return null;

  // 1. Prefer half-open [kmInicial, kmFinal) so exact boundary (ex: 22.500) resolves to Lote 2
  for (const faixa of validFaixas) {
    if (kmDecimal >= faixa.kmInicial && kmDecimal < faixa.kmFinal) {
      return faixa.nome;
    }
  }

  // 2. Inclusive check kmDecimal >= kmInicial && kmDecimal <= kmFinal (catches final endpoint, ex: 42.000)
  for (const faixa of validFaixas) {
    if (kmDecimal >= faixa.kmInicial - 0.0005 && kmDecimal <= faixa.kmFinal + 0.0005) {
      return faixa.nome;
    }
  }

  return null;
}

export function formatRodoviarioKm(totalKm: number): string {
  if (!Number.isFinite(totalKm)) return 'Km 0+000';
  const normalized = totalKm > -0.0005 && totalKm < 0 ? 0 : totalKm;
  const isNeg = normalized < 0;
  const absKm = Math.abs(normalized);
  let kmInt = Math.floor(absKm);
  let metersRem = Math.round((absKm - kmInt) * 1000);
  if (metersRem >= 1000) {
    kmInt += 1;
    metersRem -= 1000;
  }
  return `${isNeg ? '-' : ''}Km ${kmInt}+${String(metersRem).padStart(3, '0')}`;
}

function coordDistanceMeters(a: number[], b: number[]): number {
  return turf.distance(turf.point([a[0], a[1]]), turf.point([b[0], b[1]]), {
    units: 'meters',
  });
}

interface ChainedLinePart {
  part: Feature<LineString>;
  segment: RoadSegment;
  lengthKm: number;
}

/**
 * Orders and orients multiple RoadSegment line parts into a single continuous directed chain
 * from start to end of the Obra, reversing parts as needed to match connected endpoints.
 * When invertDirection is true, reverses the entire concatenated chain.
 */
export function chainObraLineParts(
  targetSegments: RoadSegment[],
  invertDirection = false
): ChainedLinePart[] {
  const rawParts: Array<{ coords: number[][]; segment: RoadSegment }> = [];

  for (const segment of targetSegments) {
    for (const part of getLineParts(segment.geometry)) {
      if (part.geometry.coordinates.length >= 2) {
        rawParts.push({ coords: part.geometry.coordinates, segment });
      }
    }
  }

  if (rawParts.length === 0) return [];

  let forwardChain: Array<{ coords: number[][]; segment: RoadSegment }>;

  if (rawParts.length === 1) {
    forwardChain = [rawParts[0]];
  } else {
    // Compute minimum distance from each endpoint to any endpoint of another part
    const endpoints: Array<{
      partIdx: number;
      isEnd: boolean;
      coord: number[];
      minOtherDist: number;
    }> = [];

    for (let i = 0; i < rawParts.length; i++) {
      const c = rawParts[i].coords;
      const startCoord = c[0];
      const endCoord = c[c.length - 1];

      let minStart = Number.POSITIVE_INFINITY;
      let minEnd = Number.POSITIVE_INFINITY;

      for (let j = 0; j < rawParts.length; j++) {
        if (i === j) continue;
        const jc = rawParts[j].coords;
        const jStart = jc[0];
        const jEnd = jc[jc.length - 1];
        minStart = Math.min(
          minStart,
          coordDistanceMeters(startCoord, jStart),
          coordDistanceMeters(startCoord, jEnd)
        );
        minEnd = Math.min(
          minEnd,
          coordDistanceMeters(endCoord, jStart),
          coordDistanceMeters(endCoord, jEnd)
        );
      }

      endpoints.push({ partIdx: i, isEnd: false, coord: startCoord, minOtherDist: minStart });
      endpoints.push({ partIdx: i, isEnd: true, coord: endCoord, minOtherDist: minEnd });
    }

    // Outer endpoints are those not touching another part (> 200 m away, or the two farthest)
    const outerEndpoints = endpoints.filter((ep) => ep.minOtherDist > 200);
    const anchorStartCoord = rawParts[0].coords[0];

    let startChoice = endpoints[0];
    if (outerEndpoints.length > 0) {
      startChoice = outerEndpoints.reduce((best, cand) =>
        coordDistanceMeters(cand.coord, anchorStartCoord) <
        coordDistanceMeters(best.coord, anchorStartCoord)
          ? cand
          : best
      );
    }

    const used = new Set<number>([startChoice.partIdx]);
    const firstCoords = startChoice.isEnd
      ? [...rawParts[startChoice.partIdx].coords].reverse()
      : rawParts[startChoice.partIdx].coords;

    forwardChain = [{ coords: firstCoords, segment: rawParts[startChoice.partIdx].segment }];

    while (used.size < rawParts.length) {
      const prevCoords = forwardChain[forwardChain.length - 1].coords;
      const tailCoord = prevCoords[prevCoords.length - 1];

      let bestIdx = -1;
      let bestReverse = false;
      let bestDist = Number.POSITIVE_INFINITY;

      for (let i = 0; i < rawParts.length; i++) {
        if (used.has(i)) continue;
        const c = rawParts[i].coords;
        const dStart = coordDistanceMeters(tailCoord, c[0]);
        const dEnd = coordDistanceMeters(tailCoord, c[c.length - 1]);
        if (dStart < bestDist) {
          bestDist = dStart;
          bestIdx = i;
          bestReverse = false;
        }
        if (dEnd < bestDist) {
          bestDist = dEnd;
          bestIdx = i;
          bestReverse = true;
        }
      }

      if (bestIdx === -1) break;
      used.add(bestIdx);
      const chosen = rawParts[bestIdx];
      forwardChain.push({
        coords: bestReverse ? [...chosen.coords].reverse() : chosen.coords,
        segment: chosen.segment,
      });
    }
  }

  const directedChain = invertDirection
    ? [...forwardChain].reverse().map((item) => ({
        coords: [...item.coords].reverse(),
        segment: item.segment,
      }))
    : forwardChain;

  return directedChain.map((item) => {
    const line = turf.lineString(item.coords);
    return {
      part: line,
      segment: item.segment,
      lengthKm: turf.length(line, { units: 'kilometers' }),
    };
  });
}

export function getSegmentsTotalLengthKm(targetSegments: RoadSegment[]): number {
  const parts = chainObraLineParts(targetSegments, false);
  return parts.reduce((acc, p) => acc + p.lengthKm, 0);
}

export interface ExtractedSegmentsKmRange {
  kmInicio: number;
  kmFim: number;
  lengthKm: number;
  source: 'attributes' | 'milestones' | 'length';
  milestonesRef?: string;
}

/**
 * Extracts Km Início and Km Fim from one or more linked/imported RoadSegments.
 * Prioritizes official SRE-SC / rm schema attributes (NUKMTRECHO, NUKMTREC_1),
 * generic KMZ/KML/GeoJSON bounds (km_ini, km_fim, KM_INICIAL, KM_FINAL, etc.),
 * S_KmPRE_Antigo_III kilometer milestone markers (KM / km1), and "Km XX+XXX" text patterns.
 * Falls back to 0.000 and turf.length total in km when absent.
 */
export function extractSegmentsKmRange(
  targetSegments: RoadSegment[]
): ExtractedSegmentsKmRange {
  const eixo = buildObraConcatenatedLine(targetSegments, false);
  const lengthKm = eixo
    ? turf.length(eixo, { units: 'kilometers' })
    : getSegmentsTotalLengthKm(targetSegments);

  if (targetSegments.length === 0) {
    return { kmInicio: 0, kmFim: 0, lengthKm: 0, source: 'length' };
  }

  const milestoneRefs = Array.from(
    new Set(
      targetSegments
        .map((s) => s.rawAttributes?._marcos_km_ref)
        .filter((v): v is string => Boolean(v))
    )
  );
  const milestonesRef = milestoneRefs.length > 0 ? milestoneRefs.join(' · ') : undefined;

  const perSegBounds: Array<{ ini: number | null; fim: number | null; fromMilestones: boolean }> =
    [];
  for (const seg of targetSegments) {
    let ini = toKmDecimal(seg.kmInicio);
    let fim = toKmDecimal(seg.kmFim);
    const fromMilestones = seg.rawAttributes?._km_source === 'milestones';
    if (ini === null || fim === null) {
      const fromMeta = extractKmBoundsFromMeta(
        seg.rawAttributes || {},
        seg.localInicio,
        seg.localFim
      );
      if (ini === null) ini = fromMeta.kmInicio;
      if (fim === null) fim = fromMeta.kmFim;
    }
    if (ini !== null || fim !== null) {
      perSegBounds.push({ ini, fim, fromMilestones });
    }
  }

  const resolvedSource: 'attributes' | 'milestones' =
    perSegBounds.length > 0 && perSegBounds.every((b) => b.fromMilestones)
      ? 'milestones'
      : 'attributes';

  if (perSegBounds.length === 1 && targetSegments.length === 1) {
    const { ini, fim } = perSegBounds[0];
    if (ini !== null && fim !== null) {
      return {
        kmInicio: ini,
        kmFim: fim,
        lengthKm,
        source: resolvedSource,
        milestonesRef,
      };
    }
    if (ini !== null) {
      return {
        kmInicio: ini,
        kmFim: ini + lengthKm,
        lengthKm,
        source: resolvedSource,
        milestonesRef,
      };
    }
    if (fim !== null) {
      return {
        kmInicio: Math.max(0, fim - lengthKm),
        kmFim: fim,
        lengthKm,
        source: resolvedSource,
        milestonesRef,
      };
    }
  } else if (perSegBounds.length > 0) {
    const allNums: number[] = [];
    for (const b of perSegBounds) {
      if (b.ini !== null) allNums.push(b.ini);
      if (b.fim !== null) allNums.push(b.fim);
    }
    if (allNums.length >= 2) {
      const minKm = Math.min(...allNums);
      const maxKm = Math.max(...allNums);
      if (maxKm > minKm) {
        return {
          kmInicio: minKm,
          kmFim: maxKm,
          lengthKm,
          source: resolvedSource,
          milestonesRef,
        };
      }
      return {
        kmInicio: minKm,
        kmFim: minKm + lengthKm,
        lengthKm,
        source: resolvedSource,
        milestonesRef,
      };
    }
    if (allNums.length === 1) {
      return {
        kmInicio: allNums[0],
        kmFim: allNums[0] + lengthKm,
        lengthKm,
        source: resolvedSource,
        milestonesRef,
      };
    }
  }

  return {
    kmInicio: 0,
    kmFim: lengthKm,
    lengthKm,
    source: 'length',
    milestonesRef,
  };
}

export interface SegmentAutoFillMeta {
  rodovia: string;
  trecho: string;
  sreReferencias: string;
}

const SRE_SC_SCHEMA_KEYS = new Set([
  'nukmtrecho',
  'nukmtrec_1',
  'sgrodovia',
  'sgpre',
  'nmtrechoin',
  'nmtrechofi',
  'rodovia_acesso',
  'inicio_do_trecho',
  'final_do_trecho',
]);

/**
 * Returns true when a RoadSegment comes from a custom project KML/KMZ/GeoJSON
 * without SRE-SC metadata (identified solely by its Placemark <name>).
 */
export function isProjectGeometrySegment(seg: RoadSegment): boolean {
  const attrs = seg.rawAttributes || {};
  if (attrs._is_project_geometry === 'true') return true;
  if (attrs.origem_geometria) return false;

  const hasSreKeys = Object.keys(attrs).some((k) => SRE_SC_SCHEMA_KEYS.has(normalizeKey(k)));
  if (hasSreKeys) return false;

  const missingLocals =
    (!seg.localInicio || seg.localInicio === 'Início não informado') &&
    (!seg.localFim || seg.localFim === 'Fim não informado');
  return missingLocals;
}

/**
 * Extracts official SRE-SC / rm schema identification fields from one or more segments:
 * - rodovia: SGRODOVIA (or segment.rodovia)
 * - trecho: NMTRECHOIN / NMTRECHOFI (or firstSegment.localInicio / lastSegment.localFim)
 * - sreReferencias: unique SGPRE (or segment.sreCode) values joined by ", "
 */
export function buildSegmentAutoFillMeta(
  targetSegments: RoadSegment[]
): SegmentAutoFillMeta {
  if (targetSegments.length === 0) {
    return { rodovia: '', trecho: '', sreReferencias: '' };
  }

  const orderedParts = chainObraLineParts(targetSegments, false);
  const orderedSegs: RoadSegment[] = [];
  const seenIds = new Set<string>();
  for (const item of orderedParts) {
    if (!seenIds.has(item.segment.id)) {
      seenIds.add(item.segment.id);
      orderedSegs.push(item.segment);
    }
  }
  const segs = orderedSegs.length > 0 ? orderedSegs : targetSegments;
  const allProject = segs.every(isProjectGeometrySegment);

  // Rodovia: prioritize explicit SGRODOVIA attribute (do not invent Rodovia from project Placemark names)
  let rodovia = '';
  if (!allProject) {
    for (const seg of segs) {
      const rawRod = pickAttribute(seg.rawAttributes || {}, ['sgrodovia']);
      if (rawRod) {
        rodovia = rawRod;
        break;
      }
    }
    if (!rodovia) {
      const fallbackRod = segs.find(
        (s) => s.rodovia && s.rodovia !== 'Rodovia não informada'
      )?.rodovia;
      rodovia = fallbackRod || '';
    }
  }

  // SRE / PRE codes: prioritize explicit SGPRE attribute
  const sreSet = new Set<string>();
  for (const seg of segs) {
    const code =
      pickAttribute(seg.rawAttributes || {}, ['sgpre']) || seg.sreCode?.trim() || '';
    if (code && !code.startsWith('Trecho ') && !code.startsWith('Linha ')) {
      sreSet.add(code);
    }
  }
  if (sreSet.size === 0) {
    for (const seg of segs) {
      if (seg.sreCode?.trim()) sreSet.add(seg.sreCode.trim());
    }
  }
  const sreReferencias = Array.from(sreSet).join(', ');

  // Trecho: NMTRECHOIN (first segment) + " / " + NMTRECHOFI (last segment)
  const firstSeg = segs[0];
  const lastSeg = segs[segs.length - 1] || firstSeg;

  const cleanLocal = (val?: string, placeholder?: string): string => {
    const trimmed = (val || '')
      .replace(/\s*\(Ponto [AB]\)$/i, '')
      .trim();
    if (!trimmed || (placeholder && trimmed === placeholder)) return '';
    return trimmed;
  };

  const inicioNome =
    cleanLocal(pickAttribute(firstSeg.rawAttributes || {}, ['nmtrechoin'])) ||
    cleanLocal(firstSeg.localInicio, 'Início não informado');
  const fimNome =
    cleanLocal(pickAttribute(lastSeg.rawAttributes || {}, ['nmtrechofi'])) ||
    cleanLocal(lastSeg.localFim, 'Fim não informado');

  let trecho = '';
  if (inicioNome && fimNome) {
    trecho = inicioNome === fimNome ? inicioNome : `${inicioNome} / ${fimNome}`;
  } else {
    trecho = inicioNome || fimNome;
  }

  return { rodovia, trecho, sreReferencias };
}

export interface SegmentXmlSummary {
  prefix: 'SRE-SC' | 'Projeto' | 'XML';
  isSreScSchema: boolean;
  rodovia: string;
  trecho: string;
  sgpre: string;
  kmInicioFormatted: string;
  kmFimFormatted: string;
  baseKmInicioFormatted?: string;
  baseKmFimFormatted?: string;
  isTrimmed: boolean;
  milestonesRef?: string;
  summaryLine: string;
}

/**
 * Builds a clean, dynamic summary of the attributes read from XML / KML / KMZ / GeoJSON
 * for one or more selected segments (ex: "SRE-SC: SC-350 | Abelardo Luz / Passos Maia | Km 134.000 ao 156.000").
 */
export function buildSegmentXmlSummary(
  targetSegments: RoadSegment[]
): SegmentXmlSummary | null {
  if (targetSegments.length === 0) return null;

  const meta = buildSegmentAutoFillMeta(targetSegments);
  const kmRange = extractSegmentsKmRange(targetSegments);
  const allProject = targetSegments.every(isProjectGeometrySegment);

  let isSreScSchema = false;
  let isTrimmed = false;
  let baseIni: string | undefined;
  let baseFim: string | undefined;

  for (const seg of targetSegments) {
    const attrs = seg.rawAttributes || {};
    if (attrs.recorte_aplicado) {
      isTrimmed = true;
    }
    if (!baseIni && attrs._nukmtrecho_base) {
      baseIni = attrs._nukmtrecho_base;
    }
    if (!baseFim && attrs._nukmtrec_1_base) {
      baseFim = attrs._nukmtrec_1_base;
    }
    if (!isSreScSchema) {
      for (const k of Object.keys(attrs)) {
        if (SRE_SC_SCHEMA_KEYS.has(normalizeKey(k))) {
          isSreScSchema = true;
          break;
        }
      }
    }
  }

  const prefix: 'SRE-SC' | 'Projeto' | 'XML' = isSreScSchema
    ? 'SRE-SC'
    : allProject
    ? 'Projeto'
    : 'XML';
  const rodovia = meta.rodovia || 'Rodovia não informada';
  const trecho = meta.trecho || 'Trecho não informado';
  const sgpre = meta.sreReferencias || '';
  const kmInicioFormatted = kmRange.kmInicio.toFixed(3);
  const kmFimFormatted = kmRange.kmFim.toFixed(3);

  const summaryLine = allProject
    ? `Projeto KML/KMZ: ${sgpre || targetSegments[0].sreCode} | Extensão: ${kmRange.lengthKm
        .toFixed(3)
        .replace('.', ',')} km`
    : `${prefix}: ${rodovia} | ${trecho} | Km ${kmInicioFormatted} ao ${kmFimFormatted}`;

  return {
    prefix,
    isSreScSchema,
    rodovia,
    trecho,
    sgpre: allProject ? '' : sgpre,
    kmInicioFormatted,
    kmFimFormatted,
    baseKmInicioFormatted: baseIni,
    baseKmFimFormatted: baseFim,
    isTrimmed,
    milestonesRef: kmRange.milestonesRef,
    summaryLine,
  };
}

function deduplicateLineCoords(coords: number[][]): number[][] {
  const out: number[][] = [];
  for (const coord of coords) {
    if (!Array.isArray(coord) || coord.length < 2) continue;
    const prev = out[out.length - 1];
    if (
      !prev ||
      Math.abs(coord[0] - prev[0]) > 1e-8 ||
      Math.abs(coord[1] - prev[1]) > 1e-8
    ) {
      out.push([coord[0], coord[1]]);
    }
  }
  return out;
}

/**
 * Builds a single continuous GeoJSON LineString representing the concatenated Obra axis
 * (`eixoConcatenado`) across one or more ordered RoadSegments.
 */
export function buildObraConcatenatedLine(
  targetSegments: RoadSegment[],
  invertDirection = false
): Feature<LineString> | null {
  const orderedParts = chainObraLineParts(targetSegments, invertDirection);
  if (orderedParts.length === 0) return null;

  const combinedCoords: number[][] = [];
  for (const item of orderedParts) {
    for (const c of item.part.geometry.coordinates) {
      combinedCoords.push(c);
    }
  }

  const cleanCoords = deduplicateLineCoords(combinedCoords);
  if (cleanCoords.length < 2) return null;

  return turf.lineString(cleanCoords);
}

/**
 * Concatenates one or more selected KML/KMZ RoadSegments into a single continuous
 * LineString in spatial & kilometric order, adopting the lowest Km Início and highest Km Fim.
 */
export function mergeRoadSegmentsInOrder(segments: RoadSegment[]): RoadSegment | null {
  if (segments.length === 0) return null;
  if (segments.length === 1) return segments[0];

  const getSortKm = (seg: RoadSegment): number | null => {
    if (typeof seg.kmInicio === 'number' && Number.isFinite(seg.kmInicio)) return seg.kmInicio;
    if (typeof seg.kmFim === 'number' && Number.isFinite(seg.kmFim)) return seg.kmFim;
    return null;
  };

  const withKmCount = segments.filter((s) => getSortKm(s) !== null).length;
  const orderedInput =
    withKmCount >= 2
      ? [...segments].sort((a, b) => {
          const ka = getSortKm(a);
          const kb = getSortKm(b);
          if (ka !== null && kb !== null && ka !== kb) return ka - kb;
          if (ka !== null && kb === null) return -1;
          if (ka === null && kb !== null) return 1;
          return 0;
        })
      : [...segments];

  const orderedParts = chainObraLineParts(orderedInput, false);
  if (orderedParts.length === 0) return orderedInput[0];

  let coords = deduplicateLineCoords(
    orderedParts.flatMap((item) => item.part.geometry.coordinates)
  );
  if (coords.length < 2) return orderedInput[0];

  const firstKmSeg = orderedInput[0];
  const lastKmSeg = orderedInput[orderedInput.length - 1];

  // Ensure merged polyline orientation goes from the lowest-Km segment toward the highest-Km segment
  if (withKmCount >= 2 && firstKmSeg !== lastKmSeg) {
    const firstPart = getLineParts(firstKmSeg.geometry)[0];
    const lastPart = getLineParts(lastKmSeg.geometry)[0];
    if (firstPart && lastPart) {
      const startPt = turf.point([coords[0][0], coords[0][1]]);
      const dToFirst = turf.pointToLineDistance(startPt, firstPart, { units: 'meters' });
      const dToLast = turf.pointToLineDistance(startPt, lastPart, { units: 'meters' });
      if (dToLast + 10 < dToFirst) {
        coords = [...coords].reverse();
      }
    }
  }

  const mergedLine = turf.lineString(coords);
  const lengthKm = turf.length(mergedLine, { units: 'kilometers' });

  const kmIniVals: number[] = [];
  const kmFimVals: number[] = [];
  for (const seg of orderedInput) {
    if (typeof seg.kmInicio === 'number' && Number.isFinite(seg.kmInicio)) {
      kmIniVals.push(seg.kmInicio);
    }
    if (typeof seg.kmFim === 'number' && Number.isFinite(seg.kmFim)) {
      kmFimVals.push(seg.kmFim);
    }
  }

  let kmInicio: number;
  let kmFim: number;
  const hasExplicitKm = kmIniVals.length > 0 || kmFimVals.length > 0;
  if (kmIniVals.length > 0 && kmFimVals.length > 0) {
    kmInicio = Math.min(...kmIniVals, ...kmFimVals);
    kmFim = Math.max(...kmIniVals, ...kmFimVals);
  } else if (kmIniVals.length > 0) {
    kmInicio = Math.min(...kmIniVals);
    kmFim = kmInicio + lengthKm;
  } else if (kmFimVals.length > 0) {
    kmFim = Math.max(...kmFimVals);
    kmInicio = Math.max(0, kmFim - lengthKm);
  } else {
    kmInicio = 0;
    kmFim = lengthKm;
  }

  const uniqueRodovias = Array.from(
    new Set(
      orderedInput
        .map((s) => s.rodovia.trim())
        .filter((r) => Boolean(r) && r !== 'Rodovia não informada')
    )
  );
  const rodovia = uniqueRodovias.length > 0 ? uniqueRodovias.join(' / ') : 'Rodovia não informada';

  const uniqueSres = Array.from(
    new Set(
      orderedInput
        .map((s) => s.sreCode.trim())
        .filter((c) => Boolean(c) && !/^Trecho \d+$/i.test(c))
    )
  );
  const sreCode =
    uniqueSres.length > 0 ? uniqueSres.join(' + ') : `${rodovia} (${orderedInput.length} segs)`;

  const startRefSeg = withKmCount >= 2 ? firstKmSeg : orderedParts[0].segment;
  const endRefSeg = withKmCount >= 2 ? lastKmSeg : orderedParts[orderedParts.length - 1].segment;

  const localInicio =
    startRefSeg.localInicio && startRefSeg.localInicio !== 'Início não informado'
      ? startRefSeg.localInicio
      : orderedInput.find((s) => s.localInicio && s.localInicio !== 'Início não informado')
          ?.localInicio || 'Início não informado';

  const localFim =
    endRefSeg.localFim && endRefSeg.localFim !== 'Fim não informado'
      ? endRefSeg.localFim
      : [...orderedInput]
          .reverse()
          .find((s) => s.localFim && s.localFim !== 'Fim não informado')?.localFim ||
        'Fim não informado';

  const allProject = orderedInput.every(isProjectGeometrySegment);
  const baseRaw = { ...(startRefSeg.rawAttributes || {}) };
  baseRaw._segmentos_unidos = String(orderedInput.length);

  if (allProject) {
    baseRaw._is_project_geometry = 'true';
  } else {
    baseRaw.SGRODOVIA = rodovia;
    baseRaw.NMTRECHOIN = localInicio;
    baseRaw.NMTRECHOFI = localFim;
    baseRaw.SGPRE = sreCode;
  }
  if (hasExplicitKm) {
    baseRaw.NUKMTRECHO = kmInicio.toFixed(3);
    baseRaw.NUKMTREC_1 = kmFim.toFixed(3);
    baseRaw._nukmtrecho_base = kmInicio.toFixed(3);
    baseRaw._nukmtrec_1_base = kmFim.toFixed(3);
  }

  return {
    id: `unido-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    sreCode,
    rodovia,
    localInicio,
    localFim,
    extensao: `${lengthKm.toFixed(3).replace('.', ',')} km`,
    kmInicio: hasExplicitKm ? kmInicio : undefined,
    kmFim: hasExplicitKm ? kmFim : undefined,
    rawAttributes: baseRaw,
    geometry: {
      type: 'LineString',
      coordinates: coords,
    },
  };
}

export interface OsrmRouteResult {
  geometry: LineString;
  distanceKm: number;
  durationMinutes: number;
  snappedStartLatLng: [number, number];
  snappedEndLatLng: [number, number];
}

/**
 * Builds a direct freehand GeoJSON LineString connecting clicked [lat, lng] waypoints in order
 * (works 100% offline for brand-new bypasses / contornos not yet mapped in OpenStreetMap).
 */
export function buildFreehandPolylineFromWaypoints(
  waypoints: Array<[number, number]>
): { geometry: LineString; distanceKm: number } | null {
  const validCoords = deduplicateLineCoords(
    waypoints
      .filter(
        (pt) =>
          Array.isArray(pt) &&
          pt.length >= 2 &&
          Number.isFinite(pt[0]) &&
          Number.isFinite(pt[1])
      )
      .map(([lat, lng]) => [lng, lat])
  );

  if (validCoords.length < 2) return null;

  const geometry: LineString = {
    type: 'LineString',
    coordinates: validCoords,
  };
  const distanceKm = turf.length(turf.lineString(validCoords), { units: 'kilometers' });

  return { geometry, distanceKm };
}

/**
 * Queries the public OSRM driving router (router.project-osrm.org) across 2 or more ordered
 * [lat, lng] waypoints to obtain a road-snapped GeoJSON LineString following actual highway curves.
 */
export async function fetchOsrmRoadRouteWaypoints(
  waypoints: Array<[number, number]>
): Promise<OsrmRouteResult> {
  if (!Array.isArray(waypoints) || waypoints.length < 2) {
    throw new Error('Marque pelo menos 2 pontos (Início e Fim) no mapa para traçar a rota.');
  }

  for (const [lat, lng] of waypoints) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      throw new Error('Coordenadas inválidas para traçar a rota viária.');
    }
  }

  const coordsParam = waypoints
    .map(([lat, lng]) => `${lng.toFixed(6)},${lat.toFixed(6)}`)
    .join(';');
  const url = `https://router.project-osrm.org/route/v1/driving/${coordsParam}?geometries=geojson&overview=full`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);

  let response: Response;
  try {
    response = await fetch(url, { signal: controller.signal });
  } catch (err) {
    clearTimeout(timeoutId);
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(
        'Tempo limite esgotado ao consultar o serviço de rotas OSRM. Verifique sua conexão ou desmarque "Seguir vias do mapa (OSRM)" para traçado livre.'
      );
    }
    throw new Error(
      'Não foi possível conectar ao serviço de rotas OSRM (dispositivo offline ou bloqueado). Desmarque "Seguir vias do mapa (OSRM)" para traçado livre.'
    );
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response.ok) {
    throw new Error(`O serviço de rotas OSRM retornou erro HTTP ${response.status}.`);
  }

  const data = (await response.json()) as {
    code?: string;
    message?: string;
    routes?: Array<{
      distance?: number;
      duration?: number;
      geometry?: {
        type?: string;
        coordinates?: number[][];
      };
    }>;
  };

  if (data.code !== 'Ok' || !Array.isArray(data.routes) || data.routes.length === 0) {
    throw new Error(
      data.message ||
        'Não foi encontrada uma rota viária entre os pontos clicados. Clique mais próximo à rodovia ou desmarque "Seguir vias do mapa (OSRM)" para traçado livre.'
    );
  }

  const bestRoute = data.routes[0];
  const rawCoords = bestRoute.geometry?.coordinates;
  if (!Array.isArray(rawCoords) || rawCoords.length < 2) {
    throw new Error('A rota retornada pelo OSRM não possui geometria válida.');
  }

  const validCoords = deduplicateLineCoords(rawCoords.filter(isValidCoordPair));
  if (validCoords.length < 2) {
    throw new Error('Os pontos escolhidos são muito próximos ou inválidos para gerar um traçado.');
  }

  const geometry: LineString = {
    type: 'LineString',
    coordinates: validCoords,
  };

  const turfLenKm = turf.length(turf.lineString(validCoords), { units: 'kilometers' });
  const distanceKm =
    typeof bestRoute.distance === 'number' &&
    Number.isFinite(bestRoute.distance) &&
    bestRoute.distance > 0
      ? bestRoute.distance / 1000
      : turfLenKm;
  const durationMinutes =
    typeof bestRoute.duration === 'number' && Number.isFinite(bestRoute.duration)
      ? bestRoute.duration / 60
      : 0;

  const firstCoord = validCoords[0];
  const lastCoord = validCoords[validCoords.length - 1];

  return {
    geometry,
    distanceKm: turfLenKm > 0 ? turfLenKm : distanceKm,
    durationMinutes,
    snappedStartLatLng: [firstCoord[1], firstCoord[0]],
    snappedEndLatLng: [lastCoord[1], lastCoord[0]],
  };
}

/**
 * Convenience wrapper for 2-point OSRM road routing.
 */
export async function fetchOsrmRoadRoute(
  startLatLng: [number, number],
  endLatLng: [number, number]
): Promise<OsrmRouteResult> {
  return fetchOsrmRoadRouteWaypoints([startLatLng, endLatLng]);
}

export function snapPointToTrace(
  line: Feature<LineString>,
  lat: number,
  lng: number
): { latLng: [number, number]; locationKm: number; lineLengthKm: number } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const lineLengthKm = turf.length(line, { units: 'kilometers' });
  const snapped = turf.nearestPointOnLine(line, turf.point([lng, lat]), {
    units: 'kilometers',
  });
  const [snapLng, snapLat] = snapped.geometry.coordinates;
  const rawLoc =
    typeof snapped.properties?.location === 'number' ? snapped.properties.location : 0;

  return {
    latLng: [snapLat, snapLng],
    locationKm: Math.max(0, Math.min(lineLengthKm, rawLoc)),
    lineLengthKm,
  };
}

export interface SlicedObraTraceResult {
  slicedSegment: RoadSegment;
  lengthKm: number;
  sourceLengthKm: number;
  rawPropA: number;
  rawPropB: number;
  propA: number;
  propB: number;
  snappedALatLng: [number, number];
  snappedBLatLng: [number, number];
}

function measureDistanceAlongLineKm(
  line: Feature<LineString>,
  snappedPt: Feature<GeoJSON.Point>,
  totalLengthKm: number
): number {
  const startCoord = line.geometry.coordinates[0];
  let distKm = 0;
  try {
    const slice = turf.lineSlice(turf.point(startCoord), snappedPt, line);
    distKm = turf.length(slice, { units: 'kilometers' });
  } catch {
    distKm = typeof snappedPt.properties?.location === 'number' ? snappedPt.properties.location : 0;
  }
  if (!Number.isFinite(distKm)) distKm = 0;
  return Math.max(0, Math.min(totalLengthKm, distKm));
}

/**
 * Slices the concatenated Obra axis (`eixoConcatenado`) between Ponto A (Início da Obra)
 * and Ponto B (Fim da Obra) using `turf.lineSlice(pontoA, pontoB, eixoConcatenado)`,
 * discarding leftover tails before Ponto A and after Ponto B.
 *
 * Also computes exact proportional positions `propA` and `propB` along the complete
 * original line (`distA / L_total`, `distB / L_total`, applying `1 - rawProp` when
 * `invertDirection` is true) so Km Início and Km Fim can be recalculated proportionally.
 */
export function sliceObraTraceByPoints(
  sourceSegments: RoadSegment[],
  pointALatLng: [number, number],
  pointBLatLng: [number, number],
  invertDirection = false,
  kmBoundsOverride?: { kmInicio: number; kmFim: number }
): SlicedObraTraceResult | null {
  const eixoRaw = buildObraConcatenatedLine(sourceSegments, false);
  const eixoConcatenado = buildObraConcatenatedLine(sourceSegments, invertDirection);
  if (!eixoRaw || !eixoConcatenado) return null;

  const sourceLengthKm = turf.length(eixoRaw, { units: 'kilometers' });
  const rawPtA = turf.nearestPointOnLine(
    eixoRaw,
    turf.point([pointALatLng[1], pointALatLng[0]]),
    { units: 'kilometers' }
  );
  const rawPtB = turf.nearestPointOnLine(
    eixoRaw,
    turf.point([pointBLatLng[1], pointBLatLng[0]]),
    { units: 'kilometers' }
  );
  const distA = measureDistanceAlongLineKm(eixoRaw, rawPtA, sourceLengthKm);
  const distB = measureDistanceAlongLineKm(eixoRaw, rawPtB, sourceLengthKm);
  const rawPropA = sourceLengthKm > 0 ? Math.max(0, Math.min(1, distA / sourceLengthKm)) : 0;
  const rawPropB = sourceLengthKm > 0 ? Math.max(0, Math.min(1, distB / sourceLengthKm)) : 0;
  const propA = invertDirection ? 1 - rawPropA : rawPropA;
  const propB = invertDirection ? 1 - rawPropB : rawPropB;

  const pontoA = turf.nearestPointOnLine(
    eixoConcatenado,
    turf.point([pointALatLng[1], pointALatLng[0]]),
    { units: 'kilometers' }
  );
  const pontoB = turf.nearestPointOnLine(
    eixoConcatenado,
    turf.point([pointBLatLng[1], pointBLatLng[0]]),
    { units: 'kilometers' }
  );

  const locA = typeof pontoA.properties?.location === 'number' ? pontoA.properties.location : 0;
  const locB = typeof pontoB.properties?.location === 'number' ? pontoB.properties.location : 0;

  const sliced = turf.lineSlice(pontoA, pontoB, eixoConcatenado);
  let coords = deduplicateLineCoords(sliced.geometry.coordinates);
  if (coords.length < 2) return null;

  // turf.lineSlice always follows eixoConcatenado's coordinate order;
  // reverse when Ponto A is further along eixoConcatenado than Ponto B so A -> B is preserved.
  if (locA > locB) {
    coords = [...coords].reverse();
  }

  // Since chainObraLineParts(..., true) reverses stored coordinates at calculation time,
  // store reversed when invertDirection=true so Km Início remains anchored at Ponto A.
  const storedCoords = invertDirection ? [...coords].reverse() : coords;

  const slicedLine = turf.lineString(storedCoords);
  const lengthKm = turf.length(slicedLine, { units: 'kilometers' });

  const orderedParts = chainObraLineParts(sourceSegments, invertDirection);
  const orderedSegs =
    orderedParts.length > 0 ? orderedParts.map((p) => p.segment) : sourceSegments;
  const firstSeg = orderedSegs[0] || sourceSegments[0];
  const lastSeg = orderedSegs[orderedSegs.length - 1] || firstSeg;

  const uniqueSres = Array.from(
    new Set(orderedSegs.map((s) => s.sreCode.trim()).filter(Boolean))
  );
  const sreLabel =
    uniqueSres.length > 0 ? uniqueSres.join(' + ') : firstSeg?.sreCode || 'Trecho Recortado';

  const validRodovia =
    orderedSegs.find((s) => s.rodovia && s.rodovia !== 'Rodovia não informada')?.rodovia ||
    firstSeg?.rodovia ||
    'Rodovia não informada';

  const cleanInicio = (firstSeg?.localInicio || 'Início').replace(/\s*\(Ponto A\)$/i, '');
  const cleanFim = (lastSeg?.localFim || 'Fim').replace(/\s*\(Ponto B\)$/i, '');

  const computedKmInicio = kmBoundsOverride
    ? invertDirection
      ? kmBoundsOverride.kmFim -
        (kmBoundsOverride.kmFim - kmBoundsOverride.kmInicio) * rawPropA
      : kmBoundsOverride.kmInicio +
        (kmBoundsOverride.kmFim - kmBoundsOverride.kmInicio) * rawPropA
    : undefined;
  const computedKmFim = kmBoundsOverride
    ? invertDirection
      ? kmBoundsOverride.kmFim -
        (kmBoundsOverride.kmFim - kmBoundsOverride.kmInicio) * rawPropB
      : kmBoundsOverride.kmInicio +
        (kmBoundsOverride.kmFim - kmBoundsOverride.kmInicio) * rawPropB
    : undefined;

  const slicedSegment: RoadSegment = {
    id: `recorte-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    sreCode: sreLabel,
    rodovia: validRodovia,
    localInicio: `${cleanInicio} (Ponto A)`,
    localFim: `${cleanFim} (Ponto B)`,
    extensao: `${lengthKm.toFixed(3).replace('.', ',')} km`,
    kmInicio: computedKmInicio,
    kmFim: computedKmFim,
    rawAttributes: {
      ...(firstSeg?.rawAttributes || {}),
      recorte_aplicado: 'Sim (Ponto A → Ponto B)',
      extensao_recortada_km: lengthKm.toFixed(3).replace('.', ','),
      ...(kmBoundsOverride
        ? {
            _nukmtrecho_base: kmBoundsOverride.kmInicio.toFixed(3),
            _nukmtrec_1_base: kmBoundsOverride.kmFim.toFixed(3),
          }
        : {}),
      ...(computedKmInicio !== undefined
        ? {
            NUKMTRECHO: computedKmInicio.toFixed(3),
            km_ini: computedKmInicio.toFixed(3),
          }
        : {}),
      ...(computedKmFim !== undefined
        ? {
            NUKMTREC_1: computedKmFim.toFixed(3),
            km_fim: computedKmFim.toFixed(3),
          }
        : {}),
    },
    geometry: {
      type: 'LineString',
      coordinates: storedCoords,
    },
  };

  const [aLng, aLat] = pontoA.geometry.coordinates;
  const [bLng, bLat] = pontoB.geometry.coordinates;

  return {
    slicedSegment,
    lengthKm,
    sourceLengthKm,
    rawPropA,
    rawPropB,
    propA,
    propB,
    snappedALatLng: [aLat, aLng],
    snappedBLatLng: [bLat, bLng],
  };
}

export interface CalculatedKmResult {
  formattedKm: string;
  totalKm: number;
  accumulatedKm: number;
  lineLengthKm: number;
  distanceFromStartKm: number;
  rawProportion: number;
  proportion: number;
  kmInicialUsed: number;
  kmFinalUsed: number;
  usedProportionalRange: boolean;
  offsetAjusteKm: number;
  inverted: boolean;
  trechoName: string;
  distanceToLineMeters: number;
  sreCode: string;
  rodovia: string;
}

/**
 * Proportional interpolation along a single LineString (or flattened MultiLineString)
 * using turf.length (L) and turf.lineSlice (d):
 *   rawP = L > 0 ? d / L : 0
 *   P = invertido ? (1 - rawP) : rawP
 *   kmCalculado = kmInicial + ((kmFinal - kmInicial) * P) + ajusteFino
 */
export function calculatePREKm(
  road: {
    feature: Feature<LineString | MultiLineString>;
    snapped: Feature<GeoJSON.Point>;
  },
  preData: {
    kmInicial: number | string;
    kmFinal?: number | string | null;
    invertido?: boolean;
    ajusteFino?: number | string;
  }
): {
  kmCalculado: number;
  lineLength: number;
  distanceAlongLine: number;
  rawProportion: number;
  proportion: number;
  kmInicial: number;
  kmFinal: number;
} {
  let lineFeature: Feature<LineString>;
  if (road.feature.geometry.type === 'MultiLineString') {
    const flatCoords = deduplicateLineCoords(
      road.feature.geometry.coordinates.flat()
    );
    lineFeature = turf.lineString(
      flatCoords.length >= 2 ? flatCoords : road.feature.geometry.coordinates[0]
    );
  } else {
    lineFeature = road.feature as Feature<LineString>;
  }

  const lineLength = turf.length(lineFeature, { units: 'kilometers' });
  const startCoord = lineFeature.geometry.coordinates[0];

  let distanceAlongLine = 0;
  try {
    const sliced = turf.lineSlice(turf.point(startCoord), road.snapped, lineFeature);
    distanceAlongLine = turf.length(sliced, { units: 'kilometers' });
  } catch {
    const fallbackLoc =
      typeof road.snapped.properties?.location === 'number'
        ? road.snapped.properties.location
        : 0;
    distanceAlongLine = fallbackLoc;
  }

  if (!Number.isFinite(distanceAlongLine)) distanceAlongLine = 0;
  distanceAlongLine = Math.max(0, Math.min(lineLength, distanceAlongLine));

  const rawProportion = lineLength > 0 ? Math.max(0, Math.min(1, distanceAlongLine / lineLength)) : 0;
  const proportion = preData.invertido ? 1 - rawProportion : rawProportion;

  const kmInicial = parseKmReferencia(preData.kmInicial);
  const parsedFinal = toKmDecimal(preData.kmFinal);
  const kmFinal = parsedFinal !== null ? parsedFinal : kmInicial + lineLength;
  const ajusteFino = parseSignedKmOffset(preData.ajusteFino);

  const kmCalculado = preData.invertido
    ? kmFinal - (kmFinal - kmInicial) * rawProportion + ajusteFino
    : kmInicial + (kmFinal - kmInicial) * rawProportion + ajusteFino;

  return {
    kmCalculado,
    lineLength,
    distanceAlongLine,
    rawProportion,
    proportion,
    kmInicial,
    kmFinal,
  };
}

function formatSegmentLabel(seg: RoadSegment, partCount: number): string {
  const rawAttrName =
    seg.rawAttributes?.name ||
    seg.rawAttributes?.Name ||
    seg.rawAttributes?.nome ||
    seg.rawAttributes?.Nome ||
    '';
  const baseName =
    rawAttrName && rawAttrName !== seg.sreCode
      ? seg.sreCode.startsWith('Trecho ')
        ? rawAttrName
        : `${seg.sreCode} (${rawAttrName})`
      : seg.sreCode;

  return partCount > 1 ? `${baseName} · eixo ${partCount} trechos` : baseName;
}

/**
 * Calculates Km along the target trace using Proportional Interpolation between
 * kmInicial and kmFinal (defaulting kmFinal to kmInicial + L when omitted):
 *   1. L = turf.length(eixo), d = turf.length(turf.lineSlice(start, snapped, eixo))
 *   2. rawP = L > 0 ? d / L : 0; P = invertDirection ? (1 - rawP) : rawP
 *   3. kmCalculado = kmInicial + ((kmFinal - kmInicial) * P) + ajusteFino
 */
export function calculateKmAlongTrace(
  lat: number,
  lng: number,
  targetSegments: RoadSegment[],
  kmInicialRefStr?: string | number | null,
  invertDirection = false,
  concatenateSegments = true,
  kmOffsetAjuste: number | string = 0,
  kmFinalRef?: string | number | null
): CalculatedKmResult | null {
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    targetSegments.length === 0
  ) {
    return null;
  }

  const pontoFoto = turf.point([lng, lat]);
  const hasExplicitFinal = toKmDecimal(kmFinalRef) !== null;
  const ajusteKm = parseSignedKmOffset(kmOffsetAjuste);

  if (concatenateSegments) {
    const orderedParts = chainObraLineParts(targetSegments, false);
    if (orderedParts.length === 0) return null;

    const eixo = buildObraConcatenatedLine(targetSegments, false);
    if (!eixo) return null;

    let bestIdx = 0;
    let bestDistMeters = Number.POSITIVE_INFINITY;
    for (let i = 0; i < orderedParts.length; i++) {
      const d = turf.pointToLineDistance(pontoFoto, orderedParts[i].part, { units: 'meters' });
      if (d < bestDistMeters) {
        bestDistMeters = d;
        bestIdx = i;
      }
    }

    const bestItem = orderedParts[bestIdx];
    const snapped = turf.nearestPointOnLine(eixo, pontoFoto, { units: 'kilometers' });

    const pre = calculatePREKm(
      { feature: eixo, snapped },
      {
        kmInicial: kmInicialRefStr ?? 0,
        kmFinal: kmFinalRef,
        invertido: invertDirection,
        ajusteFino: ajusteKm,
      }
    );

    const interpolatedSpan = (pre.kmFinal - pre.kmInicial) * pre.proportion;

    return {
      formattedKm: formatRodoviarioKm(pre.kmCalculado),
      totalKm: pre.kmCalculado,
      accumulatedKm: interpolatedSpan,
      lineLengthKm: pre.lineLength,
      distanceFromStartKm: pre.distanceAlongLine,
      rawProportion: pre.rawProportion,
      proportion: pre.proportion,
      kmInicialUsed: pre.kmInicial,
      kmFinalUsed: pre.kmFinal,
      usedProportionalRange: hasExplicitFinal,
      offsetAjusteKm: ajusteKm,
      inverted: invertDirection,
      trechoName: formatSegmentLabel(bestItem.segment, orderedParts.length),
      distanceToLineMeters: bestDistMeters,
      sreCode: bestItem.segment.sreCode,
      rodovia: bestItem.segment.rodovia,
    };
  }

  // Unlinked full-network fallback: isolate ONLY the single nearest LineString
  let bestLine: Feature<LineString> | null = null;
  let bestSegment: RoadSegment | null = null;
  let bestDistMeters = Number.POSITIVE_INFINITY;

  for (const segment of targetSegments) {
    for (const part of getLineParts(segment.geometry)) {
      const distMeters = turf.pointToLineDistance(pontoFoto, part, { units: 'meters' });
      if (distMeters < bestDistMeters) {
        bestDistMeters = distMeters;
        bestLine = part;
        bestSegment = segment;
      }
    }
  }

  if (!bestLine || !bestSegment) return null;

  const snapped = turf.nearestPointOnLine(bestLine, pontoFoto, { units: 'kilometers' });
  const pre = calculatePREKm(
    { feature: bestLine, snapped },
    {
      kmInicial: kmInicialRefStr ?? 0,
      kmFinal: kmFinalRef,
      invertido: invertDirection,
      ajusteFino: ajusteKm,
    }
  );

  const interpolatedSpan = (pre.kmFinal - pre.kmInicial) * pre.proportion;

  return {
    formattedKm: formatRodoviarioKm(pre.kmCalculado),
    totalKm: pre.kmCalculado,
    accumulatedKm: interpolatedSpan,
    lineLengthKm: pre.lineLength,
    distanceFromStartKm: pre.distanceAlongLine,
    rawProportion: pre.rawProportion,
    proportion: pre.proportion,
    kmInicialUsed: pre.kmInicial,
    kmFinalUsed: pre.kmFinal,
    usedProportionalRange: hasExplicitFinal,
    offsetAjusteKm: ajusteKm,
    inverted: invertDirection,
    trechoName: formatSegmentLabel(bestSegment, 1),
    distanceToLineMeters: bestDistMeters,
    sreCode: bestSegment.sreCode,
    rodovia: bestSegment.rodovia,
  };
}

/**
 * Single unified entry point used by Vistoria (+) (Recalcular, foto EXIF, GPS, troca de obra)
 * to calculate proportional Km from an Obra's linked geometry, Km Início, Km Fim, inversion & Ajuste Fino.
 */
export function calculateObraProportionalKm(
  obra: ObraRecord | null | undefined,
  lat: number,
  lng: number,
  targetSegments: RoadSegment[]
): CalculatedKmResult | null {
  const kmInicial = getObraKmInicio(obra);
  const kmFinal = getObraKmFim(obra);
  const invertido = Boolean(obra?.inverterEstaqueamento);
  const ajusteFino = parseSignedKmOffset(obra?.kmOffsetAjuste);

  return calculateKmAlongTrace(
    lat,
    lng,
    targetSegments,
    kmInicial,
    invertido,
    Boolean(obra),
    ajusteFino,
    kmFinal
  );
}

export interface ObraTraceEndpoints {
  startLatLng: [number, number];
  startBearingDeg: number;
  endLatLng: [number, number];
  startKmLabel: string;
  endKmLabel: string;
  totalLengthKm: number;
}

/**
 * Computes the visual Km Inicial and Km Final coordinates, initial direction bearing,
 * and formatted Km labels along the continuously ordered Obra trace, respecting
 * proportional kmInicial -> kmFinal, inverterEstaqueamento, and kmOffsetAjuste.
 */
export function getObraTraceEndpoints(
  targetSegments: RoadSegment[],
  kmInicialRefStr?: string | number | null,
  invertDirection = false,
  kmOffsetAjuste: number | string = 0,
  kmFinalRef?: string | number | null
): ObraTraceEndpoints | null {
  const orderedParts = chainObraLineParts(targetSegments, invertDirection);
  if (orderedParts.length === 0) return null;

  const firstCoords = orderedParts[0].part.geometry.coordinates;
  const lastCoords = orderedParts[orderedParts.length - 1].part.geometry.coordinates;
  const startCoord = firstCoords[0];
  const nextCoord = firstCoords[1];
  const endCoord = lastCoords[lastCoords.length - 1];

  const startBearingDeg = turf.bearing(
    turf.point([startCoord[0], startCoord[1]]),
    turf.point([nextCoord[0], nextCoord[1]])
  );

  const totalLengthKm = orderedParts.reduce((sum, p) => sum + p.lengthKm, 0);
  const kmInicial = parseKmReferencia(kmInicialRefStr);
  const parsedFinal = toKmDecimal(kmFinalRef);
  const kmFinal = parsedFinal !== null ? parsedFinal : kmInicial + totalLengthKm;
  const ajusteFino = parseSignedKmOffset(kmOffsetAjuste);

  return {
    startLatLng: [startCoord[1], startCoord[0]],
    startBearingDeg,
    endLatLng: [endCoord[1], endCoord[0]],
    startKmLabel: formatRodoviarioKm(kmInicial + ajusteFino),
    endKmLabel: formatRodoviarioKm(kmFinal + ajusteFino),
    totalLengthKm,
  };
}

export function resolveObraLinkedSegments(
  obra: ObraRecord,
  networkSegments: RoadSegment[]
): RoadSegment[] {
  if (obra.geometriaSegments && obra.geometriaSegments.length > 0) {
    return obra.geometriaSegments;
  }

  if (obra.sreReferencias.trim() && networkSegments.length > 0) {
    const refTokens = obra.sreReferencias
      .split(/[,;\n\s]+/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    const matching: RoadSegment[] = [];
    for (const netSeg of networkSegments) {
      const code = netSeg.sreCode.toLowerCase();
      if (refTokens.some((token) => code === token || code.includes(token))) {
        matching.push(netSeg);
      }
    }
    return matching;
  }

  return [];
}

export function findMatchingObra(
  obras: ObraRecord[],
  activeObraId: string | null,
  lat: number | null,
  lng: number | null,
  networkSegments: RoadSegment[],
  toleranceMeters = 500
): MatchedObra | null {
  if (obras.length === 0) return null;

  const hasValidCoords =
    lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng);
  const userPt = hasValidCoords ? turf.point([lng as number, lat as number]) : null;

  // 1. Prioridade absoluta: Obra Ativa selecionada no seletor do topo
  if (activeObraId) {
    const active = obras.find((o) => o.id === activeObraId);
    if (active) {
      let distanceMeters: number | undefined;
      if (userPt) {
        const candidateSegments = resolveObraLinkedSegments(active, networkSegments);
        let minDist = Infinity;
        for (const seg of candidateSegments) {
          for (const part of getLineParts(seg.geometry)) {
            const d = turf.pointToLineDistance(userPt, part, { units: 'meters' });
            if (d < minDist) minDist = d;
          }
        }
        if (Number.isFinite(minDist)) {
          distanceMeters = minDist;
        }
      }
      return {
        obra: active,
        source: 'ativa',
        distanceMeters,
      };
    }
  }

  // 2. Caso nenhuma Obra Ativa esteja selecionada, detecta pelo GPS dentro da tolerância
  if (userPt) {
    let bestObra: ObraRecord | null = null;
    let bestDistance = Infinity;

    for (const obra of obras) {
      const candidateSegments = resolveObraLinkedSegments(obra, networkSegments);

      for (const seg of candidateSegments) {
        const parts = getLineParts(seg.geometry);
        for (const part of parts) {
          const distMeters = turf.pointToLineDistance(userPt, part, { units: 'meters' });
          if (distMeters <= toleranceMeters && distMeters < bestDistance) {
            bestDistance = distMeters;
            bestObra = obra;
          }
        }
      }
    }

    if (bestObra) {
      return {
        obra: bestObra,
        source: 'gps',
        distanceMeters: bestDistance,
      };
    }
  }

  return null;
}

export function exportVistoriasAsGeoJson(vistorias: VistoriaRecord[]): void {
  const features: Feature[] = vistorias
    .filter((v) => v.latitude !== null && v.longitude !== null)
    .map((v) => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [v.longitude as number, v.latitude as number],
      },
      properties: {
        id: v.id,
        data: v.data,
        hora: v.hora,
        obra: v.nomeObra || '',
        lote: v.lote || '',
        fiscal: v.fiscalResponsavel || '',
        trecho_sre: v.trechoSre,
        rodovia: v.rodovia || '',
        trecho: v.trecho || '',
        estaca_km: v.estacaKm,
        categoria: v.categoria,
        status: v.status,
        observacoes: v.observacoes,
        possui_foto: Boolean(v.fotoDataUrl),
        criado_em: new Date(v.createdAt).toISOString(),
      },
    }));

  const collection: FeatureCollection = {
    type: 'FeatureCollection',
    features,
  };

  const blob = new Blob([JSON.stringify(collection, null, 2)], {
    type: 'application/geo+json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const today = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `vistorias-diario-obra-${today}.geojson`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function getSampleGeoJsonString(): string {
  const sample: FeatureCollection = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {
          Name: '101BSC0150',
          description: `
            <table>
              <tr><td><b>Código SRE</b></td><td>101BSC0150</td></tr>
              <tr><td><b>Rodovia</b></td><td>BR-101/SC</td></tr>
              <tr><td><b>Local de Início</b></td><td>Joinville (Entr. SC-418)</td></tr>
              <tr><td><b>Local de Fim</b></td><td>Araquari (Entr. BR-280)</td></tr>
              <tr><td><b>Extensão</b></td><td>14,8 km</td></tr>
            </table>
          `,
        },
        geometry: {
          type: 'LineString',
          coordinates: [
            [-48.8665, -26.2695],
            [-48.8648, -26.2880],
            [-48.8615, -26.3105],
            [-48.8562, -26.3340],
            [-48.8470, -26.3580],
            [-48.8310, -26.3745],
          ],
        },
      },
      {
        type: 'Feature',
        properties: {
          Name: '280BSC0040',
          description: `
            <table>
              <tr><td><b>Código SRE</b></td><td>280BSC0040</td></tr>
              <tr><td><b>Rodovia</b></td><td>BR-280/SC</td></tr>
              <tr><td><b>Local de Início</b></td><td>Araquari (Entr. BR-101)</td></tr>
              <tr><td><b>Local de Fim</b></td><td>São Francisco do Sul</td></tr>
              <tr><td><b>Extensão</b></td><td>21,2 km</td></tr>
            </table>
          `,
        },
        geometry: {
          type: 'LineString',
          coordinates: [
            [-48.8310, -26.3745],
            [-48.7950, -26.3690],
            [-48.7520, -26.3560],
            [-48.7050, -26.3380],
            [-48.6650, -26.3150],
          ],
        },
      },
      {
        type: 'Feature',
        properties: {
          Name: '116BSP0210',
          description: `
            <table>
              <tr><td><b>Código SRE</b></td><td>116BSP0210</td></tr>
              <tr><td><b>Rodovia</b></td><td>BR-116/SP (Régis Bittencourt)</td></tr>
              <tr><td><b>Local de Início</b></td><td>Taboão da Serra</td></tr>
              <tr><td><b>Local de Fim</b></td><td>Embu das Artes</td></tr>
              <tr><td><b>Extensão</b></td><td>9,6 km</td></tr>
            </table>
          `,
        },
        geometry: {
          type: 'LineString',
          coordinates: [
            [-46.7740, -23.6085],
            [-46.7980, -23.6220],
            [-46.8240, -23.6380],
            [-46.8510, -23.6490],
          ],
        },
      },
    ],
  };

  return JSON.stringify(sample);
}
