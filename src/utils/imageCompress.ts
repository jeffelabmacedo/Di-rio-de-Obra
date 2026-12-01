export interface CompressedImageResult {
  dataUrl: string;
  sizeKb: number;
  width: number;
  height: number;
}

export interface PhotoStampMeta {
  nomeObra?: string;
  lote?: string;
  rodovia?: string;
  trecho?: string;
  estacaKm?: string;
  latitude?: string;
  longitude?: string;
  data?: string;
  hora?: string;
}

export const PHOTO_MAX_DIMENSION_PX = 1600;
export const PHOTO_JPEG_QUALITY = 0.8;

export function estimateDataUrlBytes(dataUrl: string): number {
  if (!dataUrl) return 0;
  const commaIdx = dataUrl.indexOf(',');
  const b64Len = commaIdx >= 0 ? Math.max(0, dataUrl.length - commaIdx - 1) : dataUrl.length;
  return Math.round((b64Len * 3) / 4);
}

function estimateDataUrlKb(dataUrl: string): number {
  return Math.max(1, Math.round(estimateDataUrlBytes(dataUrl) / 1024));
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error('Não foi possível ler o arquivo de imagem selecionado.'));
    img.src = src;
  });
}

function computeTargetDimensions(
  origWidth: number,
  origHeight: number,
  maxDimension: number
): { width: number; height: number } {
  let width = Math.max(1, Math.round(origWidth));
  let height = Math.max(1, Math.round(origHeight));

  if (width > maxDimension || height > maxDimension) {
    if (width >= height) {
      height = Math.max(1, Math.round((height * maxDimension) / width));
      width = maxDimension;
    } else {
      width = Math.max(1, Math.round((width * maxDimension) / height));
      height = maxDimension;
    }
  }

  return { width, height };
}

/**
 * Releases WebKit/Safari iOS offscreen canvas backing memory immediately
 * to prevent tab crashes when processing hundreds of field photos.
 */
function releaseCanvasMemory(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * Compresses smartphone camera images using an offscreen canvas (max 1600px, JPEG 0.80)
 * so offline IndexedDB storage stays fast and lightweight on Safari/iOS even with hundreds of records.
 */
export async function compressImageFile(
  file: File,
  maxDimension = PHOTO_MAX_DIMENSION_PX,
  quality = PHOTO_JPEG_QUALITY
): Promise<CompressedImageResult> {
  const objectUrl = URL.createObjectURL(file);
  const canvas = document.createElement('canvas');
  try {
    const img = await loadImageElement(objectUrl);
    const { width, height } = computeTargetDimensions(
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      maxDimension
    );

    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Não foi possível inicializar o contexto de imagem.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    return {
      dataUrl,
      sizeKb: estimateDataUrlKb(dataUrl),
      width,
      height,
    };
  } finally {
    releaseCanvasMemory(canvas);
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Guarantees that any photo DataURL conforms to max 1600px largest dimension
 * and JPEG quality 0.80 before persisting to IndexedDB.
 */
export async function compressPhotoDataUrl(
  inputDataUrl: string,
  maxDimension = PHOTO_MAX_DIMENSION_PX,
  quality = PHOTO_JPEG_QUALITY
): Promise<CompressedImageResult> {
  const canvas = document.createElement('canvas');
  try {
    const img = await loadImageElement(inputDataUrl);
    const { width, height } = computeTargetDimensions(
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      maxDimension
    );

    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Não foi possível comprimir a imagem.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    return {
      dataUrl,
      sizeKb: estimateDataUrlKb(dataUrl),
      width,
      height,
    };
  } finally {
    releaseCanvasMemory(canvas);
  }
}

/**
 * Stamps a crisp technical footer bar at the bottom of the field photo:
 * Nome da Obra | Lote | Rodovia | Trecho | Km/Estaca | Coordenadas GPS | Data e Hora
 * Enforces max 1600px dimension and JPEG 0.80 compression, releasing canvas buffers for Safari/iOS.
 */
export async function applyTechnicalFooterToDataUrl(
  baseDataUrl: string,
  meta: PhotoStampMeta,
  quality = PHOTO_JPEG_QUALITY,
  maxDimension = PHOTO_MAX_DIMENSION_PX
): Promise<CompressedImageResult> {
  const canvas = document.createElement('canvas');
  try {
    const img = await loadImageElement(baseDataUrl);
    const { width, height } = computeTargetDimensions(
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      maxDimension
    );

    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Não foi possível processar a tarja técnica da foto.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const obraLabel = (meta.nomeObra || '').trim() || 'Obra não vinculada';
    const loteLabel = (meta.lote || '').trim() || 'Lote —';
    const rodoviaLabel = (meta.rodovia || '').trim() || 'Rodovia —';
    const trechoText = (meta.trecho || '').trim();
    const kmLabel = (meta.estacaKm || '').trim() || 'Km/Estaca —';
    const gpsLabel =
      meta.latitude && meta.longitude
        ? `${meta.latitude}, ${meta.longitude}`
        : 'Sem GPS';
    const dateTimeLabel = [meta.data, meta.hora].filter(Boolean).join(' ') || '—';

    const parts = [
      obraLabel,
      loteLabel,
      rodoviaLabel,
      ...(trechoText ? [`Trecho: ${trechoText}`] : []),
      kmLabel,
      gpsLabel,
      dateTimeLabel,
    ];
    const fullPipeLine = parts.join(' | ');

    const fontSize = Math.max(13, Math.min(28, Math.round(width * 0.019)));
    const paddingX = Math.max(14, Math.round(width * 0.02));
    const paddingY = Math.max(10, Math.round(fontSize * 0.65));
    const lineHeight = Math.round(fontSize * 1.38);

    ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;

    const maxTextWidth = width - paddingX * 2;
    const lines: string[] = [];

    if (ctx.measureText(fullPipeLine).width <= maxTextWidth) {
      lines.push(fullPipeLine);
    } else {
      let currentLine = '';
      for (const part of parts) {
        const candidate = currentLine ? `${currentLine} | ${part}` : part;
        if (ctx.measureText(candidate).width <= maxTextWidth) {
          currentLine = candidate;
        } else {
          if (currentLine) lines.push(currentLine);
          currentLine = part;
        }
      }
      if (currentLine) lines.push(currentLine);
    }

    const barHeight = Math.min(
      Math.round(height * 0.36),
      paddingY * 2 + lines.length * lineHeight
    );
    const barTop = height - barHeight;

    // High-contrast dark slate footer scrim
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fillRect(0, barTop, width, barHeight);

    // Crisp safety-amber top rule
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(0, barTop, width, Math.max(3, Math.round(fontSize * 0.2)));

    // Draw crisp white technical text lines
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'top';
    lines.forEach((line, idx) => {
      const y = barTop + paddingY + idx * lineHeight;
      if (y + fontSize <= height) {
        ctx.fillText(line, paddingX, y, maxTextWidth);
      }
    });

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    return {
      dataUrl,
      sizeKb: estimateDataUrlKb(dataUrl),
      width,
      height,
    };
  } finally {
    releaseCanvasMemory(canvas);
  }
}
