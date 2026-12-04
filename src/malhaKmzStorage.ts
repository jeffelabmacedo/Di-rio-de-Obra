export interface EixoMalhaSegmento {
  id: string;
  nome: string;
  rodovia: string;
  kmInicial: number | null;
  kmFinal: number | null;
  coordenadas: [number, number][]; // [lon, lat]
  comprimentoKm: number;
}

export interface MalhaSalvaLocal {
  nomeArquivo: string;
  dataImportacao: string;
  segmentos: EixoMalhaSegmento[];
}

const DB_NAME = 'diario_obra_malha_db';
const DB_VERSION = 1;
const STORE_NAME = 'malha_unica';
const RECORD_KEY = 'ativa';

function abrirBaseIndexedDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error('Falha ao abrir o armazenamento local.'));
  });
}

async function guardarMalhaNoIndexedDb(malha: MalhaSalvaLocal): Promise<void> {
  const db = await abrirBaseIndexedDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(malha, RECORD_KEY);

    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error || new Error('Não foi possível salvar a malha no dispositivo.'));
  });
}

export async function obterMalhaSalva(): Promise<MalhaSalvaLocal | null> {
  try {
    const db = await abrirBaseIndexedDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(RECORD_KEY);

      req.onsuccess = () => resolve((req.result as MalhaSalvaLocal) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function limparMalhaSalva(): Promise<void> {
  try {
    const db = await abrirBaseIndexedDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(RECORD_KEY);

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignora erro de limpeza
  }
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

function calcularComprimentoLinha(coords: [number, number][]): number {
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += haversineKm(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]);
  }
  return total;
}

function extrairNumeroTabela(html: string, rotulo: string): number | null {
  const regex = new RegExp(`<td>\\s*${rotulo}\\s*<\\/td>[\\s\\S]*?<td>(.*?)<\\/td>`, 'i');
  const match = html.match(regex);
  if (!match) return null;
  const limpo = match[1].replace(/<[^>]+>/g, '').trim().replace(',', '.');
  const num = parseFloat(limpo);
  return Number.isNaN(num) ? null : num;
}

function extrairCodigoRodovia(texto: string): string {
  const match = texto.toUpperCase().match(/\b(SC|BR)-\d{3}\b/);
  return match ? match[0] : texto.trim().toUpperCase();
}

async function extrairKmlDeKmz(buffer: ArrayBuffer): Promise<string> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let offset = 0;

  while (offset + 30 < bytes.length) {
    const signature = view.getUint32(offset, true);
    if (signature !== 0x04034b50) break;

    const compression = view.getUint16(offset + 8, true);
    const compressedSize = view.getUint32(offset + 18, true);
    const fileNameLength = view.getUint16(offset + 26, true);
    const extraFieldLength = view.getUint16(offset + 28, true);

    const nameBytes = bytes.slice(offset + 30, offset + 30 + fileNameLength);
    const fileName = new TextDecoder().decode(nameBytes);

    const dataStart = offset + 30 + fileNameLength + extraFieldLength;
    const dataEnd = dataStart + compressedSize;
    const fileData = bytes.slice(dataStart, dataEnd);

    if (fileName.toLowerCase().endsWith('.kml')) {
      if (compression === 0) {
        return new TextDecoder('utf-8').decode(fileData);
      }
      if (compression === 8 && 'DecompressionStream' in window) {
        const ds = new DecompressionStream('deflate-raw');
        const writer = ds.writable.getWriter();
        writer.write(fileData);
        writer.close();
        const outBuffer = await new Response(ds.readable).arrayBuffer();
        return new TextDecoder('utf-8').decode(outBuffer);
      }
    }

    offset = dataEnd;
  }

  throw new Error('Não foi possível localizar o arquivo KML interno dentro do KMZ.');
}

export async function importarECarregarMalhaUnica(file: File): Promise<MalhaSalvaLocal> {
  const nomeLower = file.name.toLowerCase();
  let kmlTexto = '';

  if (nomeLower.endsWith('.kmz')) {
    const buffer = await file.arrayBuffer();
    kmlTexto = await extrairKmlDeKmz(buffer);
  } else {
    kmlTexto = await file.text();
  }

  const parser = new DOMParser();
  const xml = parser.parseFromString(kmlTexto, 'text/xml');
  const placemarks = Array.from(xml.getElementsByTagName('Placemark'));

  const segmentos: EixoMalhaSegmento[] = [];

  placemarks.forEach((pm, idx) => {
    const nome = pm.getElementsByTagName('name')[0]?.textContent?.trim() || `Segmento ${idx + 1}`;
    const desc = pm.getElementsByTagName('description')[0]?.textContent || '';
    const lineStrings = Array.from(pm.getElementsByTagName('LineString'));

    lineStrings.forEach((ls, lsIdx) => {
      const coordText = ls.getElementsByTagName('coordinates')[0]?.textContent?.trim() || '';
      const coordenadas: [number, number][] = coordText
        .split(/\s+/)
        .map((par) => {
          const [lonStr, latStr] = par.split(',');
          const lon = parseFloat(lonStr);
          const lat = parseFloat(latStr);
          if (Number.isNaN(lon) || Number.isNaN(lat)) return null;
          return [lon, lat] as [number, number];
        })
        .filter((p): p is [number, number] => p !== null);

      if (coordenadas.length < 2) return;

      const kmIni = extrairNumeroTabela(desc, 'Km Inicial');
      const kmFim = extrairNumeroTabela(desc, 'Km Final');
      const rodovia = extrairCodigoRodovia(nome);
      const comprimentoKm = calcularComprimentoLinha(coordenadas);

      segmentos.push({
        id: `seg-${idx}-${lsIdx}-${Date.now()}`,
        nome,
        rodovia,
        kmInicial: kmIni,
        kmFinal: kmFim,
        coordenadas,
        comprimentoKm,
      });
    });
  });

  if (segmentos.length === 0) {
    throw new Error('Nenhuma linha de eixo rodoviário foi encontrada no arquivo.');
  }

  const malha: MalhaSalvaLocal = {
    nomeArquivo: file.name,
    dataImportacao: new Date().toLocaleString('pt-BR'),
    segmentos,
  };

  await guardarMalhaNoIndexedDb(malha);
  return malha;
}

export function calcularKmNaMalha(
  lat: number,
  lon: number,
  malha: MalhaSalvaLocal,
  rodoviaPreferencial?: string,
  kmIniObra?: number,
  kmFimObra?: number
): { km: number; distanciaMetros: number; segmentoNome: string } | null {
  if (!malha?.segmentos?.length) return null;

  const alvoRodovia = rodoviaPreferencial?.toUpperCase().trim();
  const candidatos = alvoRodovia
    ? malha.segmentos.filter(
        (s) => s.rodovia.includes(alvoRodovia) || s.nome.toUpperCase().includes(alvoRodovia)
      )
    : malha.segmentos;

  const listaBusca = candidatos.length > 0 ? candidatos : malha.segmentos;

  let melhor: {
    seg: EixoMalhaSegmento;
    distKm: number;
    distPercorridaKm: number;
  } | null = null;

  for (const seg of listaBusca) {
    let acumuladoKm = 0;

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
      const trechoSegKm = haversineKm(ax, ay, bx, by);
      const distPercorrida = acumuladoKm + trechoSegKm * t;

      if (!melhor || distPontoKm < melhor.distKm) {
        melhor = {
          seg,
          distKm: distPontoKm,
          distPercorridaKm: distPercorrida,
        };
      }

      acumuladoKm += trechoSegKm;
    }
  }

  if (!melhor) return null;

  const proporcao =
    melhor.seg.comprimentoKm > 0 ? melhor.distPercorridaKm / melhor.seg.comprimentoKm : 0;

  const ini = melhor.seg.kmInicial ?? kmIniObra ?? 0;
  const fim = melhor.seg.kmFinal ?? kmFimObra ?? ini + melhor.seg.comprimentoKm;

  const kmCalculado = ini + (fim - ini) * proporcao;

  return {
    km: Number(kmCalculado.toFixed(3)),
    distanciaMetros: Math.round(melhor.distKm * 1000),
    segmentoNome: melhor.seg.nome,
  };
}

export async function extrairGpsDeFoto(file: File): Promise<{ lat: number; lon: number } | null> {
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
      const firstIfdOffset = view.getUint32(tiffStart + 4, little);
      const ifd0 = tiffStart + firstIfdOffset;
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
        const vals: number[] = [];
        for (let k = 0; k < 3; k++) {
          const num = view.getUint32(valOffset + k * 8, little);
          const den = view.getUint32(valOffset + k * 8 + 4, little);
          vals.push(den ? num / den : 0);
        }
        return [vals[0], vals[1], vals[2]];
      };

      const gpsEntries = view.getUint16(gpsOffset, little);
      let latRef = 'S';
      let lonRef = 'W';
      let latDms: [number, number, number] | null = null;
      let lonDms: [number, number, number] | null = null;

      for (let i = 0; i < gpsEntries; i++) {
        const entry = gpsOffset + 2 + i * 12;
        const tag = view.getUint16(entry, little);
        const valueOffset = tiffStart + view.getUint32(entry + 8, little);

        if (tag === 1) latRef = String.fromCharCode(view.getUint8(entry + 8));
        if (tag === 2) latDms = lerRacionais(valueOffset);
        if (tag === 3) lonRef = String.fromCharCode(view.getUint8(entry + 8));
        if (tag === 4) lonDms = lerRacionais(valueOffset);
      }

      if (!latDms || !lonDms) return null;

      let lat = latDms[0] + latDms[1] / 60 + latDms[2] / 3600;
      let lon = lonDms[0] + lonDms[1] / 60 + lonDms[2] / 3600;
      if (latRef === 'S') lat *= -1;
      if (lonRef === 'W') lon *= -1;

      return { lat, lon };
    }

    if ((marker & 0xff00) !== 0xff00) break;
    const size = view.getUint16(offset, false);
    offset += size;
  }

  return null;
}