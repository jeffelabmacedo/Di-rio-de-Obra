import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  ImageRun,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import type { ObraRecord, VistoriaRecord, VistoriaStatus } from '../types';
import {
  cleanTechnicalDescription,
  formatDateBr,
  formatDateTimeBr,
  formatKmPlusNotation,
  generateTechnicalProseByKm,
  sanitizeFileToken,
  sortVistoriasByKmAscending,
  triggerBlobDownload,
} from './officeExports';

export interface WordExportOptions {
  vistorias: VistoriaRecord[];
  selectedObra: ObraRecord | null;
  obras: ObraRecord[];
  reportTitle?: string;
  reportDate?: string;
}

export interface WordExportResult {
  fileName: string;
  photoCount: number;
  totalCount: number;
}

// Standard 7.5 cm x 5.5 cm photo box at 96 DPI (landscape: 283x208 px; portrait: 208x283 px)
const LANDSCAPE_WIDTH_PX = 283;
const LANDSCAPE_HEIGHT_PX = 208;
const PORTRAIT_WIDTH_PX = 208;
const PORTRAIT_HEIGHT_PX = 283;

const FONT_FAMILY = 'Calibri';
const COLOR_DARK = '0F172A';
const COLOR_MUTED = '475569';
const COLOR_BORDER = 'CBD5E1';
const COLOR_GRID_BORDER = 'E2E8F0';
const COLOR_ACCENT = 'B45309';
const COLOR_SHADE_HEADER = 'F1F5F9';
const COLOR_SHADE_CARD = 'F8FAFC';

function getTodayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getStatusHexColor(status: VistoriaStatus): string {
  switch (status) {
    case 'Conforme':
      return '15803D';
    case 'Pendência':
      return 'B45309';
    case 'Paralisado':
      return 'B91C1C';
    default:
      return COLOR_DARK;
  }
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return Uint8Array.from(Buffer.from(clean, 'base64'));
}

/**
 * Pure binary header inspection for PNG and JPEG dimensions (works in browser and Node).
 */
function readImageDimensionsFromBytes(
  bytes: Uint8Array,
  type: 'jpg' | 'png'
): { width: number; height: number } | null {
  try {
    if (type === 'png' && bytes.length >= 24) {
      // PNG IHDR width (bytes 16..19) and height (bytes 20..23), big-endian
      const width =
        ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0;
      const height =
        ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0;
      if (width > 0 && height > 0) return { width, height };
    }

    if (type === 'jpg' && bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
      let offset = 2;
      while (offset + 4 < bytes.length) {
        if (bytes[offset] !== 0xff) {
          offset += 1;
          continue;
        }
        while (offset < bytes.length && bytes[offset] === 0xff) {
          offset += 1;
        }
        if (offset >= bytes.length) break;
        const marker = bytes[offset];
        offset += 1;

        // Standalone markers without length
        if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
          continue;
        }
        if (offset + 2 > bytes.length) break;
        const segmentLength = (bytes[offset] << 8) | bytes[offset + 1];
        if (segmentLength < 2) break;

        // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
        const isSof =
          (marker >= 0xc0 && marker <= 0xc3) ||
          (marker >= 0xc5 && marker <= 0xc7) ||
          (marker >= 0xc9 && marker <= 0xcb) ||
          (marker >= 0xcd && marker <= 0xcf);

        if (isSof && offset + 7 < bytes.length) {
          const height = (bytes[offset + 3] << 8) | bytes[offset + 4];
          const width = (bytes[offset + 5] << 8) | bytes[offset + 6];
          if (width > 0 && height > 0) return { width, height };
        }
        offset += segmentLength;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function measureDataUrlInBrowser(
  dataUrl: string
): Promise<{ width: number; height: number; convertedJpegUrl?: string } | null> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || img.width || 0;
      const height = img.naturalHeight || img.height || 0;
      if (width <= 0 || height <= 0) {
        resolve(null);
        return;
      }

      const isSupportedDirectly = /^data:image\/(?:jpe?g|png);/i.test(dataUrl);
      if (isSupportedDirectly) {
        resolve({ width, height });
        return;
      }

      // Convert unsupported formats (e.g. WebP) to JPEG for maximum Microsoft Word compatibility
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          const convertedJpegUrl = canvas.toDataURL('image/jpeg', 0.84);
          canvas.width = 0;
          canvas.height = 0;
          resolve({ width, height, convertedJpegUrl });
          return;
        }
      } catch {
        // Fall through
      }
      resolve({ width, height });
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

/**
 * Computes orientation-aware Word image dimensions bounded to 7.5 cm x 5.5 cm
 * (283 x 208 px for landscape, 208 x 283 px for portrait) while strictly preserving
 * the natural aspect ratio so photos never stretch or distort.
 */
export function computeStandardPhotoBox(
  naturalWidth: number,
  naturalHeight: number
): { width: number; height: number; orientation: 'landscape' | 'portrait' } {
  if (naturalWidth <= 0 || naturalHeight <= 0) {
    return {
      width: LANDSCAPE_WIDTH_PX,
      height: LANDSCAPE_HEIGHT_PX,
      orientation: 'landscape',
    };
  }

  const isLandscape = naturalWidth >= naturalHeight;
  const maxWidth = isLandscape ? LANDSCAPE_WIDTH_PX : PORTRAIT_WIDTH_PX;
  const maxHeight = isLandscape ? LANDSCAPE_HEIGHT_PX : PORTRAIT_HEIGHT_PX;
  const orientation = isLandscape ? 'landscape' : 'portrait';

  const scale = Math.min(maxWidth / naturalWidth, maxHeight / naturalHeight);
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));

  return { width, height, orientation };
}

async function prepareEmbeddedImage(dataUrl: string): Promise<{
  bytes: Uint8Array;
  type: 'jpg' | 'png';
  width: number;
  height: number;
} | null> {
  if (!dataUrl || !dataUrl.includes(',')) return null;

  let workingUrl = dataUrl;
  let naturalDims: { width: number; height: number } | null = null;

  const isPngInitially = /^data:image\/png;/i.test(workingUrl);
  const isJpegInitially = /^data:image\/jpe?g;/i.test(workingUrl);

  if (!isPngInitially && !isJpegInitially) {
    const measured = await measureDataUrlInBrowser(workingUrl);
    if (!measured) return null;
    naturalDims = { width: measured.width, height: measured.height };
    if (measured.convertedJpegUrl) {
      workingUrl = measured.convertedJpegUrl;
    }
  }

  const commaIdx = workingUrl.indexOf(',');
  if (commaIdx < 0) return null;
  const b64 = workingUrl.slice(commaIdx + 1);
  if (!b64) return null;

  const type: 'jpg' | 'png' = /^data:image\/png;/i.test(workingUrl) ? 'png' : 'jpg';
  const bytes = base64ToUint8Array(b64);
  if (bytes.length === 0) return null;

  if (!naturalDims) {
    naturalDims = readImageDimensionsFromBytes(bytes, type);
  }
  if (!naturalDims) {
    const measured = await measureDataUrlInBrowser(workingUrl);
    if (measured) {
      naturalDims = { width: measured.width, height: measured.height };
    }
  }

  const box = computeStandardPhotoBox(
    naturalDims?.width || 1600,
    naturalDims?.height || 1200
  );

  return {
    bytes,
    type,
    width: box.width,
    height: box.height,
  };
}

function buildMetaTableRow(label: string, value: string): TableRow {
  const cellBorder = {
    style: BorderStyle.SINGLE,
    size: 4,
    color: COLOR_BORDER,
  };

  return new TableRow({
    cantSplit: true,
    children: [
      new TableCell({
        width: { size: 30, type: WidthType.PERCENTAGE },
        shading: { fill: COLOR_SHADE_HEADER, type: ShadingType.CLEAR, color: 'auto' },
        verticalAlign: VerticalAlign.CENTER,
        margins: { top: 80, bottom: 80, left: 140, right: 140 },
        borders: { top: cellBorder, bottom: cellBorder, left: cellBorder, right: cellBorder },
        children: [
          new Paragraph({
            spacing: { before: 0, after: 0 },
            children: [
              new TextRun({
                text: label,
                bold: true,
                size: 20, // 10pt
                font: FONT_FAMILY,
                color: COLOR_DARK,
              }),
            ],
          }),
        ],
      }),
      new TableCell({
        width: { size: 70, type: WidthType.PERCENTAGE },
        verticalAlign: VerticalAlign.CENTER,
        margins: { top: 80, bottom: 80, left: 140, right: 140 },
        borders: { top: cellBorder, bottom: cellBorder, left: cellBorder, right: cellBorder },
        children: [
          new Paragraph({
            spacing: { before: 0, after: 0 },
            children: [
              new TextRun({
                text: value || 'Não informado',
                size: 20, // 10pt
                font: FONT_FAMILY,
                color: COLOR_DARK,
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function buildSectionHeading(title: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 320, after: 160 },
    keepNext: true,
    border: {
      bottom: {
        style: BorderStyle.SINGLE,
        size: 12,
        color: COLOR_ACCENT,
        space: 4,
      },
    },
    children: [
      new TextRun({
        text: title,
        bold: true,
        size: 26, // 13pt
        font: FONT_FAMILY,
        color: COLOR_DARK,
      }),
    ],
  });
}

function resolvePrimaryObra(
  ordered: VistoriaRecord[],
  selectedObra: ObraRecord | null,
  obras: ObraRecord[]
): ObraRecord | null {
  if (selectedObra) return selectedObra;
  const obrasById = new Map(obras.map((o) => [o.id, o]));
  for (const item of ordered) {
    if (item.obraId && obrasById.has(item.obraId)) {
      return obrasById.get(item.obraId) || null;
    }
  }
  const byName = new Map(
    obras.filter((o) => o.nome).map((o) => [o.nome.trim().toLowerCase(), o])
  );
  for (const item of ordered) {
    const key = (item.nomeObra || '').trim().toLowerCase();
    if (key && byName.has(key)) {
      return byName.get(key) || null;
    }
  }
  return null;
}

export function buildWordReportFileName(
  primaryObra: ObraRecord | null,
  ordered: VistoriaRecord[],
  reportDate?: string
): string {
  const rawObraName =
    (primaryObra?.nome || '').trim() ||
    (primaryObra?.rodovia || '').trim() ||
    (ordered.find((r) => r.nomeObra)?.nomeObra || '').trim() ||
    (ordered.find((r) => r.rodovia)?.rodovia || '').trim() ||
    'Geral';

  const obraToken = sanitizeFileToken(rawObraName, 44) || 'Geral';
  const dateToken =
    reportDate && /^\d{4}-\d{2}-\d{2}$/.test(reportDate)
      ? reportDate
      : getTodayIsoLocal();

  return `Relatorio_Vistoria_${obraToken}_${dateToken}.docx`;
}

/**
 * Builds the complete in-memory Word (.docx) Document for a Vistoria or filtered record set.
 */
export async function buildVistoriaWordDocument(
  options: WordExportOptions
): Promise<{
  doc: Document;
  fileName: string;
  photoCount: number;
  totalCount: number;
}> {
  const ordered = sortVistoriasByKmAscending(options.vistorias);
  const primaryObra = resolvePrimaryObra(ordered, options.selectedObra, options.obras);
  const fileName = buildWordReportFileName(primaryObra, ordered, options.reportDate);

  const todayIso = getTodayIsoLocal();
  const emissionDateBr = formatDateBr(todayIso);
  const vistoriaDateBr = options.reportDate ? formatDateBr(options.reportDate) : null;

  const nomeObra = (primaryObra?.nome || ordered.find((r) => r.nomeObra)?.nomeObra || '').trim();
  const rodovia = (primaryObra?.rodovia || ordered.find((r) => r.rodovia)?.rodovia || '').trim();
  const trecho = (primaryObra?.trecho || ordered.find((r) => r.trecho)?.trecho || '').trim();
  const obraRodoviaLabel =
    [nomeObra, rodovia ? (trecho ? `${rodovia} (${trecho})` : rodovia) : trecho]
      .filter(Boolean)
      .join(' — ') || 'Não informado';

  const contrato = (primaryObra?.numeroContrato || '').trim() || 'Não informado';
  const empresa = (primaryObra?.empresaExecutora || '').trim() || 'Não informada';
  const fiscal = (
    primaryObra?.fiscalResponsavel ||
    ordered.find((r) => r.fiscalResponsavel)?.fiscalResponsavel ||
    ''
  ).trim();
  const resolvedTitle = (
    options.reportTitle ||
    ordered.find((r) => r.tituloVistoria)?.tituloVistoria ||
    ''
  ).trim();

  const totalCount = ordered.length;
  const totalPhotos = ordered.filter((r) => Boolean(r.fotoDataUrl)).length;
  const conformeCount = ordered.filter((r) => r.status === 'Conforme').length;
  const pendenciaCount = ordered.filter((r) => r.status === 'Pendência').length;
  const paralisadoCount = ordered.filter((r) => r.status === 'Paralisado').length;

  const registrosSummary = `${totalCount} ${
    totalCount === 1 ? 'registro' : 'registros'
  } (${totalPhotos} ${
    totalPhotos === 1 ? 'foto' : 'fotos'
  }) — ${conformeCount} Conforme · ${pendenciaCount} Pendência · ${paralisadoCount} Paralisado`;

  // 1. Header & Metadata Table
  const metaRows: TableRow[] = [
    buildMetaTableRow('Obra / Rodovia', obraRodoviaLabel),
    buildMetaTableRow('Contrato', contrato),
    buildMetaTableRow('Empresa Executora', empresa),
    buildMetaTableRow(
      'Data de Emissão',
      vistoriaDateBr && vistoriaDateBr !== emissionDateBr
        ? `${emissionDateBr} (Vistoria em ${vistoriaDateBr})`
        : emissionDateBr
    ),
    buildMetaTableRow('Quantidade de Registros', registrosSummary),
  ];

  if (fiscal) {
    metaRows.push(buildMetaTableRow('Fiscal Responsável', fiscal));
  }

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: resolvedTitle ? 80 : 200 },
      border: {
        bottom: {
          style: BorderStyle.SINGLE,
          size: 18,
          color: COLOR_DARK,
          space: 6,
        },
      },
      children: [
        new TextRun({
          text: 'RELATÓRIO TÉCNICO DE VISTORIA DE OBRA',
          bold: true,
          size: 32, // 16pt
          font: FONT_FAMILY,
          color: COLOR_DARK,
        }),
      ],
    }),
  ];

  if (resolvedTitle) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 60, after: 180 },
        children: [
          new TextRun({
            text: resolvedTitle,
            bold: true,
            size: 24, // 12pt
            font: FONT_FAMILY,
            color: COLOR_ACCENT,
          }),
        ],
      })
    );
  }

  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: metaRows,
    })
  );

  // 2. Seção: Relatório Técnico Corrido (Ordem por Km)
  children.push(buildSectionHeading('1. RELATÓRIO TÉCNICO CORRIDO (ORDEM POR KM)'));

  const prose = generateTechnicalProseByKm(ordered, primaryObra, options.obras, resolvedTitle);
  const proseParagraphs = prose
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  for (const paraText of proseParagraphs) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.JUSTIFIED,
        spacing: { before: 60, after: 140, line: 276 }, // 1.15 line spacing
        children: [
          new TextRun({
            text: paraText,
            size: 22, // 11pt
            font: FONT_FAMILY,
            color: COLOR_DARK,
          }),
        ],
      })
    );
  }

  // 3. Seção: Registro Fotográfico (grade limpa de 2 colunas em ordem crescente de Km)
  children.push(buildSectionHeading('2. REGISTRO FOTOGRÁFICO'));

  let embeddedPhotoCount = 0;

  if (ordered.length === 0) {
    children.push(
      new Paragraph({
        spacing: { before: 80, after: 160 },
        children: [
          new TextRun({
            text: 'Não há registros fotográficos ou ocorrências selecionadas.',
            italics: true,
            size: 21,
            font: FONT_FAMILY,
            color: COLOR_MUTED,
          }),
        ],
      })
    );
  } else {
    const subtleCellBorder = {
      style: BorderStyle.SINGLE,
      size: 4,
      color: COLOR_GRID_BORDER,
    };
    const noBorder = {
      style: BorderStyle.NONE,
      size: 0,
      color: 'FFFFFF',
    };

    const buildGridCellForItem = async (
      item: VistoriaRecord,
      idx: number
    ): Promise<TableCell> => {
      const itemNumber = String(idx + 1).padStart(2, '0');
      const kmLabel = formatKmPlusNotation(item.estacaKm) || 'Sem Km informado';
      const coordsLabel =
        item.latitude !== null &&
        item.longitude !== null &&
        Number.isFinite(item.latitude) &&
        Number.isFinite(item.longitude)
          ? `${item.latitude.toFixed(6)}, ${item.longitude.toFixed(6)}`
          : 'Sem GPS';
      const dateTimeLabel = formatDateTimeBr(item.data, item.hora);
      const cleanObs =
        cleanTechnicalDescription(item.observacoes) ||
        'Sem observações técnicas registradas.';

      const cellParagraphs: Paragraph[] = [
        new Paragraph({
          alignment: AlignmentType.LEFT,
          spacing: { before: 0, after: 80 },
          keepNext: true,
          children: [
            new TextRun({
              text: `#${itemNumber} · ${kmLabel}`,
              bold: true,
              size: 19, // 9.5pt
              font: FONT_FAMILY,
              color: COLOR_DARK,
            }),
            new TextRun({
              text: ` · ${item.categoria}${item.lote ? ` (${item.lote})` : ''}`,
              size: 18, // 9pt
              font: FONT_FAMILY,
              color: COLOR_MUTED,
            }),
          ],
        }),
      ];

      if (item.fotoDataUrl) {
        const prepared = await prepareEmbeddedImage(item.fotoDataUrl);
        if (prepared) {
          embeddedPhotoCount += 1;
          cellParagraphs.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 20, after: 90 },
              keepNext: true,
              children: [
                new ImageRun({
                  type: prepared.type,
                  data: prepared.bytes,
                  transformation: {
                    width: prepared.width,
                    height: prepared.height,
                  },
                }),
              ],
            })
          );
        }
      } else {
        cellParagraphs.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 120, after: 120 },
            keepNext: true,
            children: [
              new TextRun({
                text: '[Ponto registrado sem fotografia]',
                italics: true,
                size: 17,
                font: FONT_FAMILY,
                color: COLOR_MUTED,
              }),
            ],
          })
        );
      }

      // Compact technical caption immediately below the photo
      cellParagraphs.push(
        new Paragraph({
          spacing: { before: 0, after: 40 },
          children: [
            new TextRun({
              text: 'Km/Estaca: ',
              bold: true,
              size: 17, // 8.5pt
              font: FONT_FAMILY,
              color: COLOR_DARK,
            }),
            new TextRun({
              text: kmLabel,
              bold: true,
              size: 17,
              font: FONT_FAMILY,
              color: COLOR_ACCENT,
            }),
            new TextRun({
              text: '  |  Status: ',
              bold: true,
              size: 17,
              font: FONT_FAMILY,
              color: COLOR_DARK,
            }),
            new TextRun({
              text: item.status,
              bold: true,
              size: 17,
              font: FONT_FAMILY,
              color: getStatusHexColor(item.status),
            }),
          ],
        }),
        new Paragraph({
          spacing: { before: 0, after: 50 },
          children: [
            new TextRun({
              text: 'Coord.: ',
              bold: true,
              size: 16, // 8pt
              font: FONT_FAMILY,
              color: COLOR_DARK,
            }),
            new TextRun({
              text: `${coordsLabel}  ·  ${dateTimeLabel}`,
              size: 16,
              font: FONT_FAMILY,
              color: COLOR_MUTED,
            }),
          ],
        }),
        new Paragraph({
          alignment: AlignmentType.LEFT,
          spacing: { before: 0, after: 0, line: 230 },
          children: [
            new TextRun({
              text: 'Obs.: ',
              bold: true,
              size: 17, // 8.5pt
              font: FONT_FAMILY,
              color: COLOR_DARK,
            }),
            new TextRun({
              text: cleanObs,
              size: 17,
              font: FONT_FAMILY,
              color: COLOR_DARK,
            }),
          ],
        })
      );

      return new TableCell({
        width: { size: 50, type: WidthType.PERCENTAGE },
        verticalAlign: VerticalAlign.TOP,
        shading: { fill: COLOR_SHADE_CARD, type: ShadingType.CLEAR, color: 'auto' },
        margins: { top: 110, bottom: 120, left: 110, right: 110 },
        borders: {
          top: subtleCellBorder,
          bottom: subtleCellBorder,
          left: subtleCellBorder,
          right: subtleCellBorder,
        },
        children: cellParagraphs,
      });
    };

    const gridRows: TableRow[] = [];
    for (let i = 0; i < ordered.length; i += 2) {
      const leftCell = await buildGridCellForItem(ordered[i], i);
      const rightCell =
        i + 1 < ordered.length
          ? await buildGridCellForItem(ordered[i + 1], i + 1)
          : new TableCell({
              width: { size: 50, type: WidthType.PERCENTAGE },
              verticalAlign: VerticalAlign.TOP,
              margins: { top: 110, bottom: 120, left: 110, right: 110 },
              borders: {
                top: noBorder,
                bottom: noBorder,
                left: noBorder,
                right: noBorder,
              },
              children: [new Paragraph({ spacing: { before: 0, after: 0 } })],
            });

      gridRows.push(
        new TableRow({
          cantSplit: true,
          children: [leftCell, rightCell],
        })
      );
    }

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          top: noBorder,
          bottom: noBorder,
          left: noBorder,
          right: noBorder,
          insideHorizontal: subtleCellBorder,
          insideVertical: subtleCellBorder,
        },
        rows: gridRows,
      })
    );
  }

  const doc = new Document({
    creator: 'Diário de Obra & Vistoria',
    title: resolvedTitle || 'Relatório Técnico de Vistoria de Obra',
    description: `Relatório técnico gerado em ${emissionDateBr} com ${totalCount} registros.`,
    sections: [
      {
        properties: {
          page: {
            size: {
              // A4 portrait in twips (210mm x 297mm)
              width: 11906,
              height: 16838,
            },
            margin: {
              top: 1134, // 2.0 cm
              bottom: 1134, // 2.0 cm
              left: 1021, // 1.8 cm (17.4 cm printable width -> two 7.5 cm photos fit cleanly)
              right: 1021, // 1.8 cm
            },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: 'Relatório Técnico de Vistoria de Obra  ·  Página ',
                    size: 17, // 8.5pt
                    font: FONT_FAMILY,
                    color: COLOR_MUTED,
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    size: 17,
                    font: FONT_FAMILY,
                    color: COLOR_MUTED,
                  }),
                  new TextRun({
                    text: ' de ',
                    size: 17,
                    font: FONT_FAMILY,
                    color: COLOR_MUTED,
                  }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    size: 17,
                    font: FONT_FAMILY,
                    color: COLOR_MUTED,
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return {
    doc,
    fileName,
    photoCount: embeddedPhotoCount,
    totalCount,
  };
}

/**
 * Generates and triggers browser download of 'Relatorio_Vistoria_[NomeDaObra]_[Data].docx'
 * 100% client-side using the 'docx' library (zero server calls).
 */
export async function exportVistoriasAsWord(
  options: WordExportOptions
): Promise<WordExportResult> {
  const { doc, fileName, photoCount, totalCount } = await buildVistoriaWordDocument(options);
  const blob = await Packer.toBlob(doc);
  triggerBlobDownload(blob, fileName);
  return { fileName, photoCount, totalCount };
}
