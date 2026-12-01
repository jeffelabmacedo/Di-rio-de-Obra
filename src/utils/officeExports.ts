import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import type { ObraRecord, VistoriaRecord } from '../types';
import { formatRodoviarioKm, parseKmValueInput } from './geoParser';

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function sanitizeFileToken(raw: string, maxLen = 36): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9+_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen);
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatDateBr(dateStr: string): string {
  if (!dateStr) return '—';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatDateTimeBr(data: string, hora: string): string {
  const d = formatDateBr(data);
  const h = (hora || '').trim();
  return h ? `${d} ${h}` : d;
}

/**
 * Formats an inspection Km/Estaca string into canonical "Km XX+XXX" when numeric,
 * or preserves custom station text cleanly.
 */
export function formatKmPlusNotation(estacaKm: string): string {
  const trimmed = (estacaKm || '').trim();
  if (!trimmed) return '';
  const kmNum = parseKmValueInput(trimmed);
  if (kmNum !== null && Number.isFinite(kmNum)) {
    return formatRodoviarioKm(kmNum);
  }
  return trimmed;
}

/**
 * Deterministic, filesystem-safe JPEG filename for an inspection photo.
 * Identical across Excel (.xlsx), ZIP archive (.zip), and KML (.kml) exports.
 */
export function buildVistoriaPhotoFileName(record: VistoriaRecord): string {
  if (!record.fotoDataUrl) return '';
  if (record.fotoArquivoNome && record.fotoArquivoNome.trim()) {
    return record.fotoArquivoNome.trim();
  }
  const datePart = sanitizeFileToken(record.data || 'sem_data', 12) || 'foto';
  const kmFormatted = formatKmPlusNotation(record.estacaKm);
  const kmPart = kmFormatted ? sanitizeFileToken(kmFormatted.replace(/\s+/g, ''), 18) : 'SemKm';
  const catPart = sanitizeFileToken(record.categoria || 'Vistoria', 20) || 'Vistoria';
  const shortId = sanitizeFileToken(record.id, 6) || '000000';
  return `${datePart}_${kmPart}_${catPart}_${shortId}.jpg`;
}

function resolveObraForVistoria(
  record: VistoriaRecord,
  obrasById: Map<string, ObraRecord>,
  obrasByName: Map<string, ObraRecord>
): ObraRecord | undefined {
  if (record.obraId && obrasById.has(record.obraId)) {
    return obrasById.get(record.obraId);
  }
  const normalizedName = (record.nomeObra || '').trim().toLowerCase();
  if (normalizedName && obrasByName.has(normalizedName)) {
    return obrasByName.get(normalizedName);
  }
  return undefined;
}

function buildObraLookupMaps(obras: ObraRecord[]): {
  obrasById: Map<string, ObraRecord>;
  obrasByName: Map<string, ObraRecord>;
} {
  const obrasById = new Map<string, ObraRecord>();
  const obrasByName = new Map<string, ObraRecord>();
  for (const obra of obras) {
    obrasById.set(obra.id, obra);
    if (obra.nome) {
      obrasByName.set(obra.nome.trim().toLowerCase(), obra);
    }
  }
  return { obrasById, obrasByName };
}

export function sortVistoriasByKmAscending<
  T extends { estacaKm: string; data?: string; hora?: string; createdAt?: number },
>(vistorias: T[]): T[] {
  return [...vistorias].sort((a, b) => {
    const kmA = parseKmValueInput(a.estacaKm);
    const kmB = parseKmValueInput(b.estacaKm);
    if (kmA !== null && kmB !== null && Math.abs(kmA - kmB) > 0.0001) {
      return kmA - kmB;
    }
    if (kmA !== null && kmB === null) return -1;
    if (kmA === null && kmB !== null) return 1;
    const dtA = `${a.data || ''} ${a.hora || ''}`;
    const dtB = `${b.data || ''} ${b.hora || ''}`;
    if (dtA !== dtB) return dtA.localeCompare(dtB);
    return (a.createdAt || 0) - (b.createdAt || 0);
  });
}

function buildExportSlug(fileLabel?: string): string {
  const dateStamp = new Date().toISOString().slice(0, 10);
  const labelPart = fileLabel ? sanitizeFileToken(fileLabel, 28) : '';
  return labelPart ? `vistorias-${labelPart}-${dateStamp}` : `vistorias-${dateStamp}`;
}

/**
 * 1) Exports filtered inspections to Excel (.xlsx) via SheetJS with structured office columns:
 * Data/Hora, Rodovia/Obra, Contrato, Km/Estaca, Latitude, Longitude,
 * Segmento/Categoria, Descrição Técnica e Nome do Arquivo da Foto.
 */
export function exportVistoriasAsExcel(
  vistorias: VistoriaRecord[],
  obras: ObraRecord[],
  fileLabel?: string
): void {
  const { obrasById, obrasByName } = buildObraLookupMaps(obras);
  const ordered = sortVistoriasByKmAscending(vistorias);

  const rows = ordered.map((item) => {
    const obra = resolveObraForVistoria(item, obrasById, obrasByName);
    const rodovia = (item.rodovia || obra?.rodovia || '').trim();
    const nomeObra = (item.nomeObra || obra?.nome || '').trim();
    const rodoviaObra = [rodovia, nomeObra].filter(Boolean).join(' - ') || 'Não informado';
    const contrato = (obra?.numeroContrato || '').trim() || '—';
    const kmEstaca = formatKmPlusNotation(item.estacaKm) || '—';

    const trechoLabel = (item.trecho || obra?.trecho || '').trim();
    const sreLabel =
      item.trechoSre && item.trechoSre !== 'Não informado' ? `SRE ${item.trechoSre}` : '';
    const segmentoBase = trechoLabel || sreLabel;
    const segmentoCategoria = segmentoBase
      ? `${segmentoBase} / ${item.categoria}`
      : item.categoria;

    const cleanObs = cleanTechnicalDescription(item.observacoes);
    const descricaoTecnica = cleanObs
      ? `[${item.status}] ${cleanObs}`
      : `[${item.status}] Sem observações complementares.`;

    const nomeArquivoFoto = buildVistoriaPhotoFileName(item) || 'Sem foto';

    return {
      'Data/Hora': formatDateTimeBr(item.data, item.hora),
      'Rodovia/Obra': rodoviaObra,
      Contrato: contrato,
      'Km/Estaca': kmEstaca,
      Latitude: item.latitude !== null ? Number(item.latitude.toFixed(6)) : '',
      Longitude: item.longitude !== null ? Number(item.longitude.toFixed(6)) : '',
      'Segmento/Categoria': segmentoCategoria,
      'Descrição Técnica': descricaoTecnica,
      'Nome do Arquivo da Foto': nomeArquivoFoto,
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(rows, {
    header: [
      'Data/Hora',
      'Rodovia/Obra',
      'Contrato',
      'Km/Estaca',
      'Latitude',
      'Longitude',
      'Segmento/Categoria',
      'Descrição Técnica',
      'Nome do Arquivo da Foto',
    ],
  });

  worksheet['!cols'] = [
    { wch: 18 }, // Data/Hora
    { wch: 36 }, // Rodovia/Obra
    { wch: 20 }, // Contrato
    { wch: 14 }, // Km/Estaca
    { wch: 13 }, // Latitude
    { wch: 13 }, // Longitude
    { wch: 32 }, // Segmento/Categoria
    { wch: 56 }, // Descrição Técnica
    { wch: 36 }, // Nome do Arquivo da Foto
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Vistorias');

  const arrayBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([arrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(blob, `${buildExportSlug(fileLabel)}.xlsx`);
}

/**
 * 2) Exports all georeferenced inspection points as a Google Earth KML (.kml)
 * with Placemark names in the format "Km XX+XXX - Categoria" and full technical description.
 */
export function exportVistoriasAsKml(
  vistorias: VistoriaRecord[],
  obras: ObraRecord[],
  fileLabel?: string
): { exportedCount: number; skippedNoGps: number } {
  const { obrasById, obrasByName } = buildObraLookupMaps(obras);
  const ordered = sortVistoriasByKmAscending(vistorias);
  const georeferenced = ordered.filter(
    (item) =>
      item.latitude !== null &&
      item.longitude !== null &&
      Number.isFinite(item.latitude) &&
      Number.isFinite(item.longitude)
  );
  const skippedNoGps = ordered.length - georeferenced.length;

  if (georeferenced.length === 0) {
    return { exportedCount: 0, skippedNoGps };
  }

  const docName = fileLabel
    ? `Vistorias de Campo - ${fileLabel}`
    : 'Vistorias de Campo - Diário de Obra';

  const placemarksXml = georeferenced
    .map((item) => {
      const obra = resolveObraForVistoria(item, obrasById, obrasByName);
      const kmFormatted = formatKmPlusNotation(item.estacaKm) || 'Sem Km';
      const placemarkName = `${kmFormatted} - ${item.categoria}`;
      const styleId =
        item.status === 'Conforme'
          ? 'style_conforme'
          : item.status === 'Pendência'
          ? 'style_pendencia'
          : 'style_paralisado';

      const rodovia = (item.rodovia || obra?.rodovia || '—').trim();
      const nomeObra = (item.nomeObra || obra?.nome || '—').trim();
      const trecho = (item.trecho || obra?.trecho || '—').trim();
      const contrato = (obra?.numeroContrato || '—').trim();
      const lote = (item.lote || obra?.lote || '—').trim();
      const fiscal = (item.fiscalResponsavel || obra?.fiscalResponsavel || '—').trim();
      const sre = item.trechoSre || '—';
      const dateTime = formatDateTimeBr(item.data, item.hora);
      const obsClean = cleanTechnicalDescription(item.observacoes) || 'Sem observações registradas.';
      const fotoNome = buildVistoriaPhotoFileName(item) || 'Sem foto';
      const lat = item.latitude as number;
      const lng = item.longitude as number;

      const descriptionHtml = [
        `<div style="font-family:Arial,sans-serif;font-size:12px;line-height:1.45;max-width:380px;">`,
        `<h3 style="margin:0 0 8px 0;color:#0f172a;">${escapeHtml(placemarkName)}</h3>`,
        `<table style="border-collapse:collapse;width:100%;font-size:12px;">`,
        `<tr><td style="padding:3px 6px;font-weight:bold;background:#f1f5f9;">Data/Hora</td><td style="padding:3px 6px;">${escapeHtml(dateTime)}</td></tr>`,
        `<tr><td style="padding:3px 6px;font-weight:bold;background:#f1f5f9;">Rodovia</td><td style="padding:3px 6px;">${escapeHtml(rodovia)}</td></tr>`,
        `<tr><td style="padding:3px 6px;font-weight:bold;background:#f1f5f9;">Obra</td><td style="padding:3px 6px;">${escapeHtml(nomeObra)}</td></tr>`,
        `<tr><td style="padding:3px 6px;font-weight:bold;background:#f1f5f9;">Trecho</td><td style="padding:3px 6px;">${escapeHtml(trecho)}</td></tr>`,
        `<tr><td style="padding:3px 6px;font-weight:bold;background:#f1f5f9;">Contrato</td><td style="padding:3px 6px;">${escapeHtml(contrato)}</td></tr>`,
        `<tr><td style="padding:3px 6px;font-weight:bold;background:#f1f5f9;">Lote / SRE</td><td style="padding:3px 6px;">${escapeHtml(lote)} · SRE ${escapeHtml(sre)}</td></tr>`,
        `<tr><td style="padding:3px 6px;font-weight:bold;background:#f1f5f9;">Km/Estaca</td><td style="padding:3px 6px;">${escapeHtml(kmFormatted)}</td></tr>`,
        `<tr><td style="padding:3px 6px;font-weight:bold;background:#f1f5f9;">Categoria</td><td style="padding:3px 6px;">${escapeHtml(item.categoria)}</td></tr>`,
        `<tr><td style="padding:3px 6px;font-weight:bold;background:#f1f5f9;">Situação</td><td style="padding:3px 6px;"><strong>${escapeHtml(item.status)}</strong></td></tr>`,
        `<tr><td style="padding:3px 6px;font-weight:bold;background:#f1f5f9;">Fiscal</td><td style="padding:3px 6px;">${escapeHtml(fiscal)}</td></tr>`,
        `<tr><td style="padding:3px 6px;font-weight:bold;background:#f1f5f9;">Coordenadas</td><td style="padding:3px 6px;">${lat.toFixed(6)}, ${lng.toFixed(6)}</td></tr>`,
        `<tr><td style="padding:3px 6px;font-weight:bold;background:#f1f5f9;">Foto</td><td style="padding:3px 6px;">${escapeHtml(fotoNome)}</td></tr>`,
        `</table>`,
        `<p style="margin:8px 0 0 0;"><strong>Descrição Técnica:</strong><br/>${escapeHtml(obsClean)}</p>`,
        `</div>`,
      ].join('');

      return `    <Placemark>
      <name>${escapeXml(placemarkName)}</name>
      <styleUrl>#${styleId}</styleUrl>
      <description><![CDATA[${descriptionHtml}]]></description>
      <ExtendedData>
        <Data name="DataHora"><value>${escapeXml(dateTime)}</value></Data>
        <Data name="Rodovia"><value>${escapeXml(rodovia)}</value></Data>
        <Data name="Obra"><value>${escapeXml(nomeObra)}</value></Data>
        <Data name="Trecho"><value>${escapeXml(trecho)}</value></Data>
        <Data name="Contrato"><value>${escapeXml(contrato)}</value></Data>
        <Data name="KmEstaca"><value>${escapeXml(kmFormatted)}</value></Data>
        <Data name="Categoria"><value>${escapeXml(item.categoria)}</value></Data>
        <Data name="Status"><value>${escapeXml(item.status)}</value></Data>
        <Data name="FotoArquivo"><value>${escapeXml(fotoNome)}</value></Data>
      </ExtendedData>
      <Point>
        <coordinates>${lng.toFixed(6)},${lat.toFixed(6)},0</coordinates>
      </Point>
    </Placemark>`;
    })
    .join('\n');

  const kmlContent = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${escapeXml(docName)}</name>
    <Style id="style_conforme">
      <IconStyle>
        <color>ff579605</color>
        <scale>1.1</scale>
        <Icon><href>http://maps.google.com/mapfiles/kml/paddle/grn-circle.png</href></Icon>
      </IconStyle>
    </Style>
    <Style id="style_pendencia">
      <IconStyle>
        <color>ff0677d9</color>
        <scale>1.1</scale>
        <Icon><href>http://maps.google.com/mapfiles/kml/paddle/ylw-circle.png</href></Icon>
      </IconStyle>
    </Style>
    <Style id="style_paralisado">
      <IconStyle>
        <color>ff2626dc</color>
        <scale>1.15</scale>
        <Icon><href>http://maps.google.com/mapfiles/kml/paddle/red-circle.png</href></Icon>
      </IconStyle>
    </Style>
${placemarksXml}
  </Document>
</kml>`;

  const blob = new Blob([kmlContent], {
    type: 'application/vnd.google-earth.kml+xml;charset=utf-8',
  });
  triggerBlobDownload(blob, `${buildExportSlug(fileLabel)}.kml`);

  return { exportedCount: georeferenced.length, skippedNoGps };
}

/**
 * Exports filtered inspections as a .ZIP package containing compressed stamped photos
 * (matching the exact filenames in the Excel sheet) + structured JSON metadata.
 */
export async function exportVistoriasAsZip(
  vistorias: VistoriaRecord[],
  obras: ObraRecord[],
  fileLabel?: string
): Promise<{ photoCount: number; totalCount: number }> {
  const { obrasById, obrasByName } = buildObraLookupMaps(obras);
  const ordered = sortVistoriasByKmAscending(vistorias);
  const zip = new JSZip();
  const photosFolder = zip.folder('fotos');

  let photoCount = 0;
  const manifest = ordered.map((item) => {
    const obra = resolveObraForVistoria(item, obrasById, obrasByName);
    const fotoArquivoNome = buildVistoriaPhotoFileName(item);

    if (item.fotoDataUrl && fotoArquivoNome && photosFolder) {
      const commaIdx = item.fotoDataUrl.indexOf(',');
      const b64 = commaIdx >= 0 ? item.fotoDataUrl.slice(commaIdx + 1) : item.fotoDataUrl;
      if (b64) {
        photosFolder.file(fotoArquivoNome, b64, { base64: true });
        photoCount += 1;
      }
    }

    return {
      id: item.id,
      dataHora: formatDateTimeBr(item.data, item.hora),
      rodovia: item.rodovia || obra?.rodovia || '',
      obra: item.nomeObra || obra?.nome || '',
      trecho: item.trecho || obra?.trecho || '',
      contrato: obra?.numeroContrato || '',
      lote: item.lote || obra?.lote || '',
      sre: item.trechoSre,
      estacaKm: formatKmPlusNotation(item.estacaKm),
      latitude: item.latitude,
      longitude: item.longitude,
      categoria: item.categoria,
      status: item.status,
      observacoes: item.observacoes,
      fotoArquivoNome: fotoArquivoNome || null,
    };
  });

  zip.file('vistorias.json', JSON.stringify(manifest, null, 2));

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  triggerBlobDownload(blob, `${buildExportSlug(fileLabel)}.zip`);

  return { photoCount, totalCount: ordered.length };
}

/**
 * Strips irrelevant telemetry/odometer mentions from raw field notes so office reports
 * and generated technical prose stay crisp and formal.
 */
export function cleanTechnicalDescription(raw: string): string {
  if (!raw) return '';
  const cleaned = raw
    // Remove odometer / hodômetro / GPS precision snippets if accidentally pasted in notes
    .replace(/[;,\s]*\b(?:od[oô]metro|hod[oô]metro)\s*[:=\-]?\s*[\d.,]+\s*(?:km|m)?\b[;,.]*/gi, ' ')
    .replace(
      /[;,\s]*\b(?:precis[aã]o\s*gps|gps\s*precis[aã]o)\s*[:=\-]?\s*[±+-]?\s*[\d.,]+\s*m\b[;,.]*/gi,
      ' '
    )
    .replace(/\s*([.,;:])\s*/g, '$1 ')
    .replace(/^[.,;:\s]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned;
}

function ensureSentenceEnding(text: string): string {
  const t = text.trim();
  if (!t) return '';
  if (/[.!?]$/.test(t)) return t;
  return `${t}.`;
}

function capitalizeInitial(text: string): string {
  const t = text.trim();
  if (!t) return '';
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function lowercaseInitial(text: string): string {
  const t = text.trim();
  if (!t) return '';
  // Preserve acronyms (e.g. "OAE", "CBUQ", "SC-156", "DNIT")
  if (/^[A-ZÀ-Ú]{2,}/.test(t)) return t;
  return t.charAt(0).toLowerCase() + t.slice(1);
}

function joinListPtBr(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} e ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;
}

function describeStatusPhrase(status: VistoriaRecord['status']): string {
  switch (status) {
    case 'Conforme':
      return 'em condição técnica conforme';
    case 'Pendência':
      return 'com pendência técnica identificada';
    case 'Paralisado':
      return 'com frente de serviço paralisada';
    default:
      return '';
  }
}

function describeCategoryLabel(categoria: VistoriaRecord['categoria']): string {
  switch (categoria) {
    case 'OAE':
      return 'Obra de Arte Especial (OAE)';
    case 'Contorno/Interseção':
      return 'contorno/interseção';
    default:
      return categoria.toLowerCase();
  }
}

/**
 * 3) Consolidates occurrences for the selected work in ascending Km/Estaqueamento order,
 * written as formal Brazilian highway engineering prose (excluding irrelevant data like odometer).
 */
export function generateTechnicalProseByKm(
  vistorias: VistoriaRecord[],
  selectedObra: ObraRecord | null,
  obras: ObraRecord[],
  reportTitle?: string
): string {
  if (vistorias.length === 0) {
    return 'Não há ocorrências registradas para gerar o texto técnico.';
  }

  const { obrasById, obrasByName } = buildObraLookupMaps(obras);
  const ordered = sortVistoriasByKmAscending(vistorias);

  // Resolve representative Obra metadata
  const primaryObra =
    selectedObra ||
    (() => {
      const firstLinked = ordered
        .map((v) => resolveObraForVistoria(v, obrasById, obrasByName))
        .find((o): o is ObraRecord => Boolean(o));
      return firstLinked || null;
    })();

  const rodovia = (primaryObra?.rodovia || ordered.find((v) => v.rodovia)?.rodovia || '').trim();
  const trecho = (primaryObra?.trecho || ordered.find((v) => v.trecho)?.trecho || '').trim();
  const nomeObra = (primaryObra?.nome || ordered.find((v) => v.nomeObra)?.nomeObra || '').trim();
  const contrato = (primaryObra?.numeroContrato || '').trim();
  const empresa = (primaryObra?.empresaExecutora || '').trim();
  const fiscal = (
    primaryObra?.fiscalResponsavel ||
    ordered.find((v) => v.fiscalResponsavel)?.fiscalResponsavel ||
    ''
  ).trim();
  const resolvedTitle = (
    reportTitle ||
    ordered.find((v) => v.tituloVistoria)?.tituloVistoria ||
    ''
  ).trim();

  // Compute inspection date range
  const uniqueDates = Array.from(
    new Set(ordered.map((v) => v.data).filter(Boolean))
  ).sort();
  const periodoTexto =
    uniqueDates.length === 1
      ? `em ${formatDateBr(uniqueDates[0])}`
      : uniqueDates.length > 1
      ? `no período de ${formatDateBr(uniqueDates[0])} a ${formatDateBr(
          uniqueDates[uniqueDates.length - 1]
        )}`
      : 'em campo';

  // Split records with valid Km vs without Km
  const withKm: Array<{ record: VistoriaRecord; kmNum: number; kmLabel: string }> = [];
  const withoutKm: VistoriaRecord[] = [];

  for (const item of ordered) {
    const kmNum = parseKmValueInput(item.estacaKm);
    if (kmNum !== null && Number.isFinite(kmNum)) {
      withKm.push({
        record: item,
        kmNum,
        kmLabel: formatRodoviarioKm(kmNum),
      });
    } else {
      withoutKm.push(item);
    }
  }

  // Opening paragraph
  const obraIdentParts: string[] = [];
  if (resolvedTitle) obraIdentParts.push(`registrada sob o título "${resolvedTitle}"`);
  if (nomeObra) obraIdentParts.push(`referente à obra "${nomeObra}"`);
  if (rodovia && trecho) {
    obraIdentParts.push(`na rodovia ${rodovia} (trecho ${trecho})`);
  } else if (rodovia) {
    obraIdentParts.push(`na rodovia ${rodovia}`);
  } else if (trecho) {
    obraIdentParts.push(`no trecho ${trecho}`);
  }
  if (contrato) obraIdentParts.push(`objeto do Contrato ${contrato}`);
  if (empresa) obraIdentParts.push(`executada por ${empresa}`);

  const faixaKmTexto =
    withKm.length >= 2
      ? `, abrangendo o segmento compreendido entre o ${withKm[0].kmLabel} e o ${
          withKm[withKm.length - 1].kmLabel
        } em ordem crescente de quilometragem`
      : withKm.length === 1
      ? `, concentrada no ${withKm[0].kmLabel}`
      : '';

  const introParagraph = `Em vistoria técnica realizada ${periodoTexto}${
    obraIdentParts.length > 0 ? `, ${obraIdentParts.join(', ')}` : ''
  }, foram inspecionados ${ordered.length} ${
    ordered.length === 1 ? 'ponto de verificação' : 'pontos de verificação'
  }${faixaKmTexto}, registrando-se as ocorrências descritas a seguir.`;

  // Group adjacent entries sharing the same formatted Km label
  const groupedByKm: Array<{ kmLabel: string; items: VistoriaRecord[] }> = [];
  for (const entry of withKm) {
    const last = groupedByKm[groupedByKm.length - 1];
    if (last && last.kmLabel === entry.kmLabel) {
      last.items.push(entry.record);
    } else {
      groupedByKm.push({ kmLabel: entry.kmLabel, items: [entry.record] });
    }
  }

  const connectors = [
    'No',
    'Na sequência, no',
    'Avançando para o',
    'Prosseguindo ao',
    'No segmento do',
    'Adiante, no',
  ];

  const bodySentences: string[] = [];

  groupedByKm.forEach((group, groupIdx) => {
    const isLast = groupIdx === groupedByKm.length - 1 && withoutKm.length === 0;
    const prefix =
      groupIdx === 0
        ? 'No'
        : isLast && groupedByKm.length > 2
        ? 'Por fim, no'
        : connectors[groupIdx % connectors.length];

    if (group.items.length === 1) {
      const item = group.items[0];
      const catText = describeCategoryLabel(item.categoria);
      const statusText = describeStatusPhrase(item.status);
      const obsClean = cleanTechnicalDescription(item.observacoes);
      const loteFragment = item.lote ? ` (${item.lote})` : '';

      if (obsClean) {
        bodySentences.push(
          `${prefix} ${group.kmLabel}${loteFragment}, em vistoria de ${catText} (${statusText}), registrou-se: ${capitalizeInitial(
            ensureSentenceEnding(obsClean)
          )}`
        );
      } else {
        bodySentences.push(
          `${prefix} ${group.kmLabel}${loteFragment}, foi realizada verificação de ${catText}, constatando-se o segmento ${statusText}.`
        );
      }
    } else {
      const subParts = group.items.map((item) => {
        const catText = describeCategoryLabel(item.categoria);
        const statusText = describeStatusPhrase(item.status);
        const obsClean = cleanTechnicalDescription(item.observacoes);
        if (obsClean) {
          return `em ${catText} (${statusText}), ${lowercaseInitial(
            obsClean.replace(/[.!?]+$/, '')
          )}`;
        }
        return `em ${catText}, constatou-se condição ${statusText}`;
      });
      bodySentences.push(
        `${prefix} ${group.kmLabel}, foram registradas ${group.items.length} ocorrências: ${subParts.join('; ')}.`
      );
    }
  });

  if (withoutKm.length > 0) {
    const unlocatedParts = withoutKm.map((item) => {
      const catText = describeCategoryLabel(item.categoria);
      const statusText = describeStatusPhrase(item.status);
      const obsClean = cleanTechnicalDescription(item.observacoes);
      const sreHint =
        item.trechoSre && item.trechoSre !== 'Não informado' ? ` (SRE ${item.trechoSre})` : '';
      if (obsClean) {
        return `em ${catText}${sreHint} (${statusText}), ${lowercaseInitial(
          obsClean.replace(/[.!?]+$/, '')
        )}`;
      }
      return `em ${catText}${sreHint}, verificou-se situação ${statusText}`;
    });
    bodySentences.push(
      `Adicionalmente, em pontos sem quilometragem informada, registrou-se: ${unlocatedParts.join('; ')}.`
    );
  }

  // Group body sentences into clean readable paragraphs (up to 3 sentences per paragraph)
  const bodyParagraphs: string[] = [];
  for (let i = 0; i < bodySentences.length; i += 3) {
    bodyParagraphs.push(bodySentences.slice(i, i + 3).join(' '));
  }

  // Closing summary paragraph
  const conformeCount = ordered.filter((v) => v.status === 'Conforme').length;
  const pendenciaCount = ordered.filter((v) => v.status === 'Pendência').length;
  const paralisadoCount = ordered.filter((v) => v.status === 'Paralisado').length;

  const summaryParts: string[] = [];
  if (conformeCount > 0) {
    summaryParts.push(
      `${conformeCount} ${conformeCount === 1 ? 'registro conforme' : 'registros conformes'}`
    );
  }
  if (pendenciaCount > 0) {
    summaryParts.push(
      `${pendenciaCount} ${pendenciaCount === 1 ? 'pendência técnica' : 'pendências técnicas'}`
    );
  }
  if (paralisadoCount > 0) {
    summaryParts.push(
      `${paralisadoCount} ${paralisadoCount === 1 ? 'ponto paralisado' : 'pontos paralisados'}`
    );
  }

  const closingParagraph = `Em síntese, o levantamento técnico totalizou ${
    ordered.length
  } ${ordered.length === 1 ? 'ocorrência' : 'ocorrências'}${
    summaryParts.length > 0 ? `, sendo ${joinListPtBr(summaryParts)}` : ''
  }.${
    pendenciaCount > 0 || paralisadoCount > 0
      ? ' Recomenda-se o acompanhamento e saneamento das pendências e frentes paralisadas apontadas junto à contratada.'
      : ' Os serviços inspecionados apresentaram-se em conformidade técnica no momento da vistoria.'
  }${fiscal ? ` Fiscalização técnica: ${fiscal}.` : ''}`;

  return [introParagraph, ...bodyParagraphs, closingParagraph].join('\n\n');
}
