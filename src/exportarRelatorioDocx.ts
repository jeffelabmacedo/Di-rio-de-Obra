import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

export interface FotoRegistroDocx {
  id: string;
  src: string;
  tipo?: 'jpg' | 'jpeg' | 'png' | 'webp' | 'gif';
  kmNumerico: number;
  kmEstaca: string;
  status: string;
  coordenadas?: string;
  observacao: string;
}

export interface TextoCorridoDocx {
  kmNumerico: number;
  kmEstaca: string;
  lote?: string;
  texto: string;
}

export interface DadosRelatorioDocx {
  orgao?: string;
  secretaria?: string;
  superintendencia?: string;
  diretoria?: string;
  gerencia?: string;
  tituloCapa?: string;
  subtituloCapa?: string;
  descricaoCapa?: string;
  mesAnoCapa?: string;
  rodovia: string;
  trecho: string;
  contrato: string;
  contratada: string;
  fiscal: string;
  dataRelatorio: string;
  andamentoObra?: string;
  informacoesAmbientais?: string;
  informacoesFundiarias?: string;
  textosCorridos?: TextoCorridoDocx[];
  fotos: FotoRegistroDocx[];
}

// Dimensões maiores mantendo proporção sem distorcer
const DIM_PAISAGEM_MAIOR = { width: 325, height: 245 };
const DIM_RETRATO_MAIOR = { width: 245, height: 325 };

// Dimensões da página A4 em pixels (~96 DPI) para a capa completa
const LARGURA_CAPA_PX = 794;
const ALTURA_CAPA_PX = 1123;

function sanitizarSemOdometro(texto: string): string {
  return texto
    .replace(/\b(od[ôo]metro|hod[ôo]metro)\b[^\n.;]*[.;]?/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function srcParaUint8Array(src: string): Uint8Array {
  if (src.startsWith('data:')) {
    const base64 = src.split(',')[1] || '';
    const binario = atob(base64);
    const bytes = new Uint8Array(binario.length);
    for (let i = 0; i < binario.length; i++) {
      bytes[i] = binario.charCodeAt(i);
    }
    return bytes;
  }

  const binario = atob(src);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) {
    bytes[i] = binario.charCodeAt(i);
  }
  return bytes;
}

function trancarContornoSantaCatarina(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  escala: number
): void {
  // Contorno aproximado do estado de Santa Catarina (oeste -> planalto/serra -> litoral/norte)
  const pts: [number, number][] = [
    [-1.0, -0.14], // Extremo Oeste
    [-0.84, -0.26],
    [-0.62, -0.28],
    [-0.36, -0.22],
    [-0.08, -0.24],
    [0.18, -0.34],
    [0.44, -0.44],
    [0.62, -0.52], // Extremo Norte / Joinville
    [0.66, -0.34],
    [0.72, -0.12], // Florianópolis / Litoral Central
    [0.86, 0.06],
    [0.98, 0.24],
    [0.84, 0.44], // Extremo Sul
    [0.58, 0.36],
    [0.32, 0.26],
    [0.04, 0.28],
    [-0.26, 0.22],
    [-0.56, 0.14],
    [-0.82, 0.04],
  ];

  ctx.beginPath();
  pts.forEach(([px, py], idx) => {
    const x = cx + px * escala;
    const y = cy + py * escala * 0.62;
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
}

function desenharColagemEmTonsDeCinza(
  ctx: CanvasRenderingContext2D,
  imgs: HTMLImageElement[],
  x0: number,
  y0: number,
  w: number,
  h: number
): void {
  const cols = 2;
  const rows = 2;
  const cellW = w / cols;
  const cellH = h / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const dx = x0 + c * cellW;
      const dy = y0 + r * cellH;

      ctx.save();
      ctx.beginPath();
      ctx.rect(dx, dy, cellW, cellH);
      ctx.clip();

      if (imgs.length > 0) {
        const img = imgs[idx % imgs.length];
        const natW = img.naturalWidth || img.width || 1;
        const natH = img.naturalHeight || img.height || 1;
        const escala = Math.max(cellW / natW, cellH / natH);
        const drawW = natW * escala;
        const drawH = natH * escala;
        const ox = dx + (cellW - drawW) / 2;
        const oy = dy + (cellH - drawH) / 2;
        ctx.filter = 'grayscale(100%) contrast(1.08) brightness(0.95)';
        ctx.drawImage(img, ox, oy, drawW, drawH);
      } else {
        // Fallback geométrico em tons de cinza caso não haja fotos
        const tons = ['#9CA3AF', '#6B7280', '#D1D5DB', '#4B5563'];
        ctx.fillStyle = tons[idx % tons.length];
        ctx.fillRect(dx, dy, cellW, cellH);

        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(dx, dy + cellH * 0.72);
        ctx.lineTo(dx + cellW * 0.55, dy + cellH * 0.35);
        ctx.lineTo(dx + cellW, dy + cellH * 0.65);
        ctx.stroke();
      }

      ctx.restore();

      // Divisórias discretas entre os quadros da colagem
      ctx.strokeStyle = 'rgba(210, 220, 218, 0.75)';
      ctx.lineWidth = 2;
      ctx.strokeRect(dx, dy, cellW, cellH);
    }
  }
}

async function carregarImagensParaCapa(fotos: FotoRegistroDocx[]): Promise<HTMLImageElement[]> {
  if (typeof document === 'undefined' || !fotos.length) return [];

  const selecionadas = fotos.slice(0, 4);
  const carregadas: HTMLImageElement[] = [];

  for (const f of selecionadas) {
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = 'anonymous';
        el.onload = () => resolve(el);
        el.onerror = (err) => reject(err);
        el.src = f.src;
      });
      carregadas.push(img);
    } catch {
      // ignora foto que falhar ao carregar
    }
  }

  return carregadas;
}

async function gerarFolhaDeRostoImagem(dados: DadosRelatorioDocx): Promise<Uint8Array | null> {
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = LARGURA_CAPA_PX;
  canvas.height = ALTURA_CAPA_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Fundo cinza-azulado claro institucional
  ctx.fillStyle = '#D5DFDD';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Brasão simplificado + cabeçalho institucional no topo esquerdo
  const brasaoX = 96;
  const brasaoY = 74;
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#991B1B';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(brasaoX, brasaoY, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#15803D';
  ctx.font = 'bold 14px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SC', brasaoX, brasaoY + 1);
  ctx.restore();

  const orgao = (dados.orgao || 'ESTADO DE SANTA CATARINA').toUpperCase();
  const secretaria = (
    dados.secretaria || 'SECRETARIA DE ESTADO DA INFRAESTRUTURA E MOBILIDADE - SIE'
  ).toUpperCase();
  const superint = (
    dados.superintendencia || 'SUPERINTENDÊNCIA DE PLANEJAMENTO E GESTÃO - SPG'
  ).toUpperCase();
  const diretoria = (dados.diretoria || 'DIRETORIA DE PLANEJAMENTO - DPLA').toUpperCase();
  const gerencia = (
    dados.gerencia || 'GERÊNCIA DE CAPTAÇÃO DE RECURSOS E GESTÃO DE PROJETOS ESPECIAIS - GECAP'
  ).toUpperCase();

  ctx.save();
  ctx.fillStyle = '#111827';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  ctx.font = 'bold 11.5px Arial, sans-serif';
  ctx.fillText(orgao, 134, 46);

  ctx.font = 'bold 10.5px Arial, sans-serif';
  ctx.fillText(secretaria, 134, 61);

  ctx.font = '10px Arial, sans-serif';
  ctx.fillText(superint, 134, 75);
  ctx.fillText(diretoria, 134, 88);
  ctx.fillText(gerencia, 134, 101);
  ctx.restore();

  // Título central e contrato
  const tituloPrincipal = (
    dados.tituloCapa || `ACOMPANHAMENTO E VISTORIA — ${dados.rodovia}`
  ).toUpperCase();
  const subtituloPrincipal = (
    dados.subtituloCapa || dados.trecho
  ).toUpperCase();
  const codigoContrato = (dados.contrato || '').toUpperCase();

  ctx.save();
  ctx.fillStyle = '#111827';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  ctx.font = 'bold 21px Arial, sans-serif';
  ctx.fillText(tituloPrincipal, canvas.width / 2, 166);

  ctx.font = 'bold 18px Arial, sans-serif';
  ctx.fillText(subtituloPrincipal, canvas.width / 2, 195);

  if (codigoContrato) {
    ctx.font = '15px Arial, sans-serif';
    ctx.fillText(codigoContrato, canvas.width / 2, 245);
  }
  ctx.restore();

  // Mapa de Santa Catarina com colagem fotográfica em tons de cinza e sombra suave
  const imgs = await carregarImagensParaCapa(dados.fotos);
  const cx = canvas.width / 2;
  const cy = 445;
  const escalaMapa = 265;

  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.28)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 8;
  trancarContornoSantaCatarina(ctx, cx, cy, escalaMapa);
  ctx.fillStyle = '#CBD5E1';
  ctx.fill();
  ctx.restore();

  ctx.save();
  trancarContornoSantaCatarina(ctx, cx, cy, escalaMapa);
  ctx.clip();
  desenharColagemEmTonsDeCinza(
    ctx,
    imgs,
    cx - escalaMapa,
    cy - escalaMapa * 0.62,
    escalaMapa * 2,
    escalaMapa * 1.24
  );
  ctx.restore();

  ctx.save();
  trancarContornoSantaCatarina(ctx, cx, cy, escalaMapa);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // Título "RELATÓRIO DE VISTORIA" centralizado
  ctx.save();
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 25px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('RELATÓRIO DE VISTORIA', canvas.width / 2, 625);
  ctx.restore();

  // Texto descritivo alinhado à direita
  const textoDescritivo = sanitizarSemOdometro(
    dados.descricaoCapa ||
      `Acompanhamento técnico e registro fotográfico de vistoria referente à ${dados.rodovia} (${dados.trecho}), sob fiscalização de ${dados.fiscal} e execução da contratada ${dados.contratada}.`
  );

  ctx.save();
  ctx.fillStyle = '#1F2937';
  ctx.font = 'italic 12.5px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  const blocoX = 335;
  const blocoW = 375;
  const palavras = textoDescritivo.split(/\s+/);
  const linhas: string[] = [];
  let linhaAtual = '';

  for (const palavra of palavras) {
    const teste = linhaAtual ? `${linhaAtual} ${palavra}` : palavra;
    if (ctx.measureText(teste).width > blocoW && linhaAtual) {
      linhas.push(linhaAtual);
      linhaAtual = palavra;
    } else {
      linhaAtual = teste;
    }
  }
  if (linhaAtual) linhas.push(linhaAtual);

  linhas.slice(0, 7).forEach((ln, i) => {
    ctx.fillText(ln, blocoX, 678 + i * 18);
  });
  ctx.restore();

  // Data / referência no canto inferior esquerdo
  const referenciaData = (dados.mesAnoCapa || dados.dataRelatorio || '').toUpperCase();
  ctx.save();
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 17px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(referenciaData, 76, 945);
  ctx.restore();

  // Selo / logotipo APPE no canto inferior direito
  const boxX = 638;
  const boxY = 918;
  const boxW = 74;
  const boxH = 82;

  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(boxX, boxY, boxW, boxH);

  ctx.fillStyle = '#1F2937';
  ctx.fillRect(boxX + 10, boxY + 8, boxW - 20, 44);

  ctx.strokeStyle = '#DC2626';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(boxX + 14, boxY + 46);
  ctx.lineTo(boxX + 34, boxY + 26);
  ctx.lineTo(boxX + 46, boxY + 34);
  ctx.lineTo(boxX + 60, boxY + 14);
  ctx.stroke();

  ctx.fillStyle = '#DC2626';
  ctx.font = 'bold 15px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('APPE', boxX + boxW / 2, boxY + 62);

  ctx.fillStyle = '#374151';
  ctx.font = 'bold 6.5px Arial, sans-serif';
  ctx.fillText('ASSESSORIA PARA', boxX + boxW / 2, boxY + 73);
  ctx.fillText('PROJETOS ESPECIAIS', boxX + boxW / 2, boxY + 79);
  ctx.restore();

  return srcParaUint8Array(canvas.toDataURL('image/png'));
}

function resolverTipoImagemDocx(foto: FotoRegistroDocx): 'jpg' | 'png' | 'gif' {
  const tipo = foto.tipo?.toLowerCase();
  if (tipo === 'png') return 'png';
  if (tipo === 'gif') return 'gif';
  if (tipo === 'jpg' || tipo === 'jpeg') return 'jpg';
  if (/^data:image\/png;/i.test(foto.src) || /\.png(?:[?#].*)?$/i.test(foto.src)) return 'png';
  if (/^data:image\/gif;/i.test(foto.src) || /\.gif(?:[?#].*)?$/i.test(foto.src)) return 'gif';
  return 'jpg';
}

async function prepararImagemSemDistorcao(
  foto: FotoRegistroDocx
): Promise<{ data: Uint8Array; type: 'jpg' | 'png' | 'gif'; width: number; height: number }> {
  const dimensoes = await new Promise<{ natW: number; natH: number }>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      resolve({
        natW: img.naturalWidth || img.width,
        natH: img.naturalHeight || img.height,
      });
    };
    img.onerror = (err) => reject(err);
    img.src = foto.src;
  });

  let data: Uint8Array;
  if (foto.src.startsWith('http://') || foto.src.startsWith('https://')) {
    const resp = await fetch(foto.src);
    const buffer = await resp.arrayBuffer();
    data = new Uint8Array(buffer);
  } else {
    data = srcParaUint8Array(foto.src);
  }

  const ehRetrato = dimensoes.natH > dimensoes.natW;
  const alvo = ehRetrato ? DIM_RETRATO_MAIOR : DIM_PAISAGEM_MAIOR;

  return {
    data,
    type: resolverTipoImagemDocx(foto),
    width: alvo.width,
    height: alvo.height,
  };
}

async function montarCelulaFoto(foto: FotoRegistroDocx, larguraColunaDxa: number): Promise<TableCell> {
  const { data, type, width, height } = await prepararImagemSemDistorcao(foto);
  const obsLimpa = sanitizarSemOdometro(foto.observacao || '');

  return new TableCell({
    width: { size: larguraColunaDxa, type: WidthType.DXA },
    margins: { top: 220, bottom: 260, left: 160, right: 160 },
    borders: {
      top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      bottom: { style: BorderStyle.SINGLE, size: 6, color: 'CBD5E1' },
      left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    },
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 40, after: 140 },
        children: [
          new ImageRun({
            type,
            data,
            transformation: { width, height },
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 20, after: 80, line: 230 },
        children: [
          new TextRun({
            text: `${foto.kmEstaca}  •  `,
            bold: true,
            size: 19,
            color: '15803D',
            font: 'Calibri',
          }),
          new TextRun({
            text: `Status: ${foto.status}`,
            bold: true,
            size: 18,
            color: 'B45309',
            font: 'Calibri',
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.JUSTIFIED,
        spacing: { before: 0, after: 60, line: 240 },
        children: [
          new TextRun({
            text: 'Observação: ',
            bold: true,
            size: 19,
            color: '166534',
            font: 'Calibri',
          }),
          new TextRun({
            text: obsLimpa || 'Sem observação registrada.',
            size: 19,
            color: '1E293B',
            font: 'Calibri',
          }),
        ],
      }),
    ],
  });
}

function montarCelulaVazia(larguraColunaDxa: number): TableCell {
  return new TableCell({
    width: { size: larguraColunaDxa, type: WidthType.DXA },
    margins: { top: 220, bottom: 260, left: 160, right: 160 },
    borders: {
      top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    },
    children: [new Paragraph({ text: '' })],
  });
}

function construirDiarioDeVisitaAPartirDasFotos(fotosOrdenadas: FotoRegistroDocx[]): Paragraph[] {
  const trechos = fotosOrdenadas
    .map((f) => sanitizarSemOdometro(f.observacao || ''))
    .filter((obs) => obs.length > 0);

  if (trechos.length === 0) {
    return [
      new Paragraph({
        alignment: AlignmentType.JUSTIFIED,
        spacing: { before: 80, after: 180, line: 265 },
        children: [
          new TextRun({
            text: 'Nenhuma observação foi preenchida nas fotografias desta vistoria.',
            size: 20,
            color: '475569',
            font: 'Calibri',
          }),
        ],
      }),
    ];
  }

  const textoUnificado = trechos
    .map((obs) => (/[.!?]$/.test(obs) ? obs : `${obs}.`))
    .join(' ');

  return [
    new Paragraph({
      alignment: AlignmentType.JUSTIFIED,
      spacing: { before: 80, after: 200, line: 265 },
      children: [
        new TextRun({
          text: textoUnificado,
          size: 20,
          color: '1E293B',
          font: 'Calibri',
        }),
      ],
    }),
  ];
}

export async function exportarDocxRelatorio(dados: DadosRelatorioDocx): Promise<void> {
  const fotosOrdenadas = [...dados.fotos].sort((a, b) => a.kmNumerico - b.kmNumerico);

  const larguraUtilDxa = 10860;
  const larguraColunaDxa = Math.floor(larguraUtilDxa / 2);

  const capaBytes = await gerarFolhaDeRostoImagem(dados);

  const linhasGrade: TableRow[] = [];
  for (let i = 0; i < fotosOrdenadas.length; i += 2) {
    const f1 = fotosOrdenadas[i];
    const f2 = fotosOrdenadas[i + 1];

    const c1 = await montarCelulaFoto(f1, larguraColunaDxa);
    const c2 = f2 ? await montarCelulaFoto(f2, larguraColunaDxa) : montarCelulaVazia(larguraColunaDxa);

    linhasGrade.push(
      new TableRow({
        cantSplit: true,
        children: [c1, c2],
      })
    );
  }

  const tabelaGrade2Colunas = new Table({
    width: { size: larguraUtilDxa, type: WidthType.DXA },
    borders: {
      top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
      insideVertical: { style: BorderStyle.SINGLE, size: 6, color: 'CBD5E1' },
    },
    rows: linhasGrade,
  });

  const secoesComplementares: Paragraph[] = [];

  if (dados.andamentoObra?.trim()) {
    secoesComplementares.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 320, after: 120 },
        children: [
          new TextRun({
            text: 'ANDAMENTO DA OBRA',
            bold: true,
            size: 21,
            color: '166534',
            font: 'Calibri',
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.JUSTIFIED,
        spacing: { before: 60, after: 180, line: 260 },
        children: [
          new TextRun({
            text: sanitizarSemOdometro(dados.andamentoObra),
            size: 20,
            color: '1E293B',
            font: 'Calibri',
          }),
        ],
      })
    );
  }

  if (dados.informacoesAmbientais?.trim()) {
    secoesComplementares.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 320, after: 120 },
        children: [
          new TextRun({
            text: 'INFORMAÇÕES AMBIENTAIS',
            bold: true,
            size: 21,
            color: '166534',
            font: 'Calibri',
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.JUSTIFIED,
        spacing: { before: 60, after: 180, line: 260 },
        children: [
          new TextRun({
            text: sanitizarSemOdometro(dados.informacoesAmbientais),
            size: 20,
            color: '1E293B',
            font: 'Calibri',
          }),
        ],
      })
    );
  }

  if (dados.informacoesFundiarias?.trim()) {
    secoesComplementares.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 320, after: 120 },
        children: [
          new TextRun({
            text: 'INFORMAÇÕES FUNDIÁRIAS',
            bold: true,
            size: 21,
            color: '166534',
            font: 'Calibri',
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.JUSTIFIED,
        spacing: { before: 60, after: 180, line: 260 },
        children: [
          new TextRun({
            text: sanitizarSemOdometro(dados.informacoesFundiarias),
            size: 20,
            color: '1E293B',
            font: 'Calibri',
          }),
        ],
      })
    );
  }

  const paragrafosCapa: Paragraph[] = capaBytes
    ? [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 0, after: 0 },
          children: [
            new ImageRun({
              type: 'png',
              data: capaBytes,
              transformation: {
                width: 585,
                height: 827,
              },
            }),
          ],
        }),
        new Paragraph({ children: [new PageBreak()] }),
      ]
    : [];

  const doc = new Document({
    sections: [
      {
        properties: {
          titlePage: true,
          page: {
            margin: { top: 720, bottom: 720, left: 720, right: 720 },
          },
        },
        headers: {
          first: new Header({ children: [] }),
          default: new Header({ children: [] }),
        },
        footers: {
          first: new Footer({ children: [] }),
          default: new Footer({ children: [] }),
        },
        children: [
          ...paragrafosCapa,
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 120, after: 160 },
            children: [
              new TextRun({
                text: 'REGISTRO FOTOGRÁFICO',
                bold: true,
                size: 22,
                color: '166534',
                font: 'Calibri',
              }),
            ],
          }),
          tabelaGrade2Colunas,
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 380, after: 140 },
            children: [
              new TextRun({
                text: 'DIÁRIO DE VISITA',
                bold: true,
                size: 22,
                color: '166534',
                font: 'Calibri',
              }),
            ],
          }),
          ...construirDiarioDeVisitaAPartirDasFotos(fotosOrdenadas),
          ...secoesComplementares,
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Relatorio_${dados.rodovia.replace(/\s+/g, '_')}.docx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}