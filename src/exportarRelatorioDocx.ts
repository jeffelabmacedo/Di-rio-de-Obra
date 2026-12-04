import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  ShadingType,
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
  coordenadas: string;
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
  programa?: string;
  rodovia: string;
  trecho: string;
  contrato: string;
  contratada: string;
  fiscal: string;
  dataRelatorio: string;
  andamentoObra?: string;
  informacoesAmbientais?: string;
  informacoesFundiarias?: string;
  textosCorridos: TextoCorridoDocx[];
  fotos: FotoRegistroDocx[];
}

const DIM_PAISAGEM = { width: 283, height: 208 }; // 7,5 cm x 5,5 cm
const DIM_RETRATO = { width: 208, height: 283 };  // 5,5 cm x 7,5 cm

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
  const alvo = ehRetrato ? DIM_RETRATO : DIM_PAISAGEM;

  return {
    data,
    type: resolverTipoImagemDocx(foto),
    width: alvo.width,
    height: alvo.height,
  };
}

async function montarCelulaFoto(foto: FotoRegistroDocx, larguraColunaDxa: number): Promise<TableCell> {
  const { data, type, width, height } = await prepararImagemSemDistorcao(foto);
  const obsLimpa = sanitizarSemOdometro(foto.observacao);

  return new TableCell({
    width: { size: larguraColunaDxa, type: WidthType.DXA },
    margins: { top: 120, bottom: 160, left: 120, right: 120 },
    borders: {
      top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
      left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    },
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 80 },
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
        spacing: { before: 0, after: 35, line: 215 },
        children: [
          new TextRun({
            text: `${foto.kmEstaca}  •  `,
            bold: true,
            size: 18,
            color: '0F172A',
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
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 35, line: 205 },
        children: [
          new TextRun({
            text: `Coord.: ${foto.coordenadas}`,
            size: 17,
            color: '475569',
            font: 'Consolas',
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 0, line: 215 },
        children: [
          new TextRun({
            text: 'Obs.: ',
            bold: true,
            size: 18,
            color: '1E293B',
            font: 'Calibri',
          }),
          new TextRun({
            text: obsLimpa,
            size: 18,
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
    margins: { top: 120, bottom: 160, left: 120, right: 120 },
    borders: {
      top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    },
    children: [new Paragraph({ text: '' })],
  });
}

export async function exportarDocxRelatorio(dados: DadosRelatorioDocx): Promise<void> {
  const orgao = dados.orgao || 'ESTADO DE SANTA CATARINA';
  const secretaria =
    dados.secretaria || 'SECRETARIA DE ESTADO DA INFRAESTRUTURA E MOBILIDADE — SIE/SC';
  const programa = dados.programa || 'GESTÃO E ACOMPANHAMENTO TÉCNICO RODOVIÁRIO';

  const textosOrdenados = [...dados.textosCorridos].sort((a, b) => a.kmNumerico - b.kmNumerico);
  const fotosOrdenadas = [...dados.fotos].sort((a, b) => a.kmNumerico - b.kmNumerico);

  const larguraUtilDxa = 10860;
  const larguraColunaDxa = Math.floor(larguraUtilDxa / 2);

  const bordaFicha = { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' };

  const cabecalhoInstitucional = new Table({
    width: { size: larguraUtilDxa, type: WidthType.DXA },
    rows: [
      // Faixa superior sofisticada com barra lateral âmbar e hierarquia institucional
      new TableRow({
        children: [
          new TableCell({
            columnSpan: 2,
            shading: { fill: '0B1324', type: ShadingType.CLEAR },
            margins: { top: 190, bottom: 190, left: 240, right: 240 },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 6, color: '0B1324' },
              bottom: { style: BorderStyle.SINGLE, size: 18, color: 'D97706' },
              left: { style: BorderStyle.SINGLE, size: 24, color: 'F59E0B' },
              right: { style: BorderStyle.SINGLE, size: 6, color: '0B1324' },
            },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { after: 30 },
                children: [
                  new TextRun({
                    text: orgao.toUpperCase(),
                    bold: true,
                    size: 18,
                    color: 'CBD5E1',
                    font: 'Calibri',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { after: 80 },
                children: [
                  new TextRun({
                    text: secretaria.toUpperCase(),
                    bold: true,
                    size: 17,
                    color: 'FBBF24',
                    font: 'Calibri',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { after: 50 },
                children: [
                  new TextRun({
                    text: 'RELATÓRIO TÉCNICO DE ACOMPANHAMENTO E VISTORIA',
                    bold: true,
                    size: 25,
                    color: 'FFFFFF',
                    font: 'Calibri',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: programa.toUpperCase(),
                    size: 16,
                    color: '94A3B8',
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
      // Ficha técnica estruturada em duas colunas
      new TableRow({
        children: [
          new TableCell({
            width: { size: larguraColunaDxa, type: WidthType.DXA },
            shading: { fill: 'F8FAFC', type: ShadingType.CLEAR },
            margins: { top: 110, bottom: 110, left: 180, right: 160 },
            borders: {
              top: bordaFicha,
              bottom: bordaFicha,
              left: { style: BorderStyle.SINGLE, size: 12, color: '1E293B' },
              right: bordaFicha,
            },
            children: [
              new Paragraph({
                spacing: { after: 45 },
                children: [
                  new TextRun({
                    text: 'RODOVIA: ',
                    bold: true,
                    size: 18,
                    color: '0F172A',
                    font: 'Calibri',
                  }),
                  new TextRun({
                    text: dados.rodovia,
                    bold: true,
                    size: 19,
                    color: 'B45309',
                    font: 'Calibri',
                  }),
                ],
              }),
              new Paragraph({
                spacing: { after: 45 },
                children: [
                  new TextRun({
                    text: 'TRECHO: ',
                    bold: true,
                    size: 18,
                    color: '0F172A',
                    font: 'Calibri',
                  }),
                  new TextRun({
                    text: dados.trecho,
                    size: 19,
                    color: '1E293B',
                    font: 'Calibri',
                  }),
                ],
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text: 'CONTRATO: ',
                    bold: true,
                    size: 18,
                    color: '0F172A',
                    font: 'Calibri',
                  }),
                  new TextRun({
                    text: dados.contrato,
                    size: 19,
                    color: '1E293B',
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            width: { size: larguraColunaDxa, type: WidthType.DXA },
            shading: { fill: 'F8FAFC', type: ShadingType.CLEAR },
            margins: { top: 110, bottom: 110, left: 180, right: 160 },
            borders: {
              top: bordaFicha,
              bottom: bordaFicha,
              left: bordaFicha,
              right: bordaFicha,
            },
            children: [
              new Paragraph({
                spacing: { after: 45 },
                children: [
                  new TextRun({
                    text: 'CONTRATADA: ',
                    bold: true,
                    size: 18,
                    color: '0F172A',
                    font: 'Calibri',
                  }),
                  new TextRun({
                    text: dados.contratada,
                    size: 19,
                    color: '1E293B',
                    font: 'Calibri',
                  }),
                ],
              }),
              new Paragraph({
                spacing: { after: 45 },
                children: [
                  new TextRun({
                    text: 'FISCALIZAÇÃO: ',
                    bold: true,
                    size: 18,
                    color: '0F172A',
                    font: 'Calibri',
                  }),
                  new TextRun({
                    text: dados.fiscal,
                    size: 19,
                    color: '1E293B',
                    font: 'Calibri',
                  }),
                ],
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text: 'DATA DA VISTORIA: ',
                    bold: true,
                    size: 18,
                    color: '0F172A',
                    font: 'Calibri',
                  }),
                  new TextRun({
                    text: dados.dataRelatorio,
                    size: 19,
                    color: '1E293B',
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const secoesComplementares: Paragraph[] = [];

  if (dados.andamentoObra?.trim()) {
    secoesComplementares.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 220, after: 80 },
        children: [
          new TextRun({
            text: 'ANDAMENTO DA OBRA',
            bold: true,
            size: 21,
            color: '0F172A',
            font: 'Calibri',
          }),
        ],
      }),
      new Paragraph({
        spacing: { before: 40, after: 100, line: 235 },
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

  const paragrafosCorridos: Paragraph[] = [
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 240, after: 100 },
      children: [
        new TextRun({
          text: 'RELATÓRIO TÉCNICO CORRIDO (DIÁRIO DE VISITA)',
          bold: true,
          size: 21,
          color: '0F172A',
          font: 'Calibri',
        }),
      ],
    }),
  ];

  for (const item of textosOrdenados) {
    paragrafosCorridos.push(
      new Paragraph({
        spacing: { before: 50, after: 110, line: 235 },
        children: [
          new TextRun({
            text: `${item.kmEstaca}${item.lote ? ` (${item.lote})` : ''}: `,
            bold: true,
            size: 20,
            color: '0F172A',
            font: 'Calibri',
          }),
          new TextRun({
            text: sanitizarSemOdometro(item.texto),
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
        spacing: { before: 240, after: 80 },
        children: [
          new TextRun({
            text: 'INFORMAÇÕES AMBIENTAIS',
            bold: true,
            size: 21,
            color: '0F172A',
            font: 'Calibri',
          }),
        ],
      }),
      new Paragraph({
        spacing: { before: 40, after: 100, line: 235 },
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
        spacing: { before: 220, after: 80 },
        children: [
          new TextRun({
            text: 'INFORMAÇÕES FUNDIÁRIAS',
            bold: true,
            size: 21,
            color: '0F172A',
            font: 'Calibri',
          }),
        ],
      }),
      new Paragraph({
        spacing: { before: 40, after: 100, line: 235 },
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
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
    },
    rows: linhasGrade,
  });

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: { top: 900, bottom: 900, left: 1020, right: 1020 },
          },
        },
        children: [
          cabecalhoInstitucional,
          ...paragrafosCorridos,
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 300, after: 130 },
            children: [
              new TextRun({
                text: 'REGISTRO FOTOGRÁFICO',
                bold: true,
                size: 21,
                color: '0F172A',
                font: 'Calibri',
              }),
            ],
          }),
          tabelaGrade2Colunas,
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