import exifr from 'exifr';

export interface PhotoExifData {
  latitude: number | null;
  longitude: number | null;
  data: string | null;
  hora: string | null;
  hasGps: boolean;
  hasDate: boolean;
}

function formatDateYMD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatTimeHM(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function parseExifDateValue(raw: unknown): Date | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw;
  }
  if (typeof raw === 'string' && raw.trim()) {
    // Handle standard EXIF format "YYYY:MM:DD HH:MM:SS"
    const normalized = raw
      .trim()
      .replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3');
    const parsed = new Date(normalized);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  return null;
}

/**
 * Extracts original GPS coordinates and timestamp from camera or gallery photos
 * using exifr. Gracefully returns nulls when EXIF metadata is absent.
 */
export async function readPhotoExif(file: File): Promise<PhotoExifData> {
  try {
    const parsed = (await exifr.parse(file, {
      gps: true,
      exif: true,
      tiff: true,
    })) as Record<string, unknown> | undefined;

    if (!parsed) {
      return {
        latitude: null,
        longitude: null,
        data: null,
        hora: null,
        hasGps: false,
        hasDate: false,
      };
    }

    const rawLat = parsed.latitude;
    const rawLng = parsed.longitude;
    const hasGps =
      typeof rawLat === 'number' &&
      typeof rawLng === 'number' &&
      Number.isFinite(rawLat) &&
      Number.isFinite(rawLng) &&
      Math.abs(rawLat) <= 90 &&
      Math.abs(rawLng) <= 180 &&
      !(rawLat === 0 && rawLng === 0);

    const rawDate =
      parseExifDateValue(parsed.DateTimeOriginal) ||
      parseExifDateValue(parsed.CreateDate) ||
      parseExifDateValue(parsed.ModifyDate);

    return {
      latitude: hasGps ? (rawLat as number) : null,
      longitude: hasGps ? (rawLng as number) : null,
      data: rawDate ? formatDateYMD(rawDate) : null,
      hora: rawDate ? formatTimeHM(rawDate) : null,
      hasGps,
      hasDate: Boolean(rawDate),
    };
  } catch {
    return {
      latitude: null,
      longitude: null,
      data: null,
      hora: null,
      hasGps: false,
      hasDate: false,
    };
  }
}
