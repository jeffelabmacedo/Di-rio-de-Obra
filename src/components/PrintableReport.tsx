import { ArrowLeft, Printer } from 'lucide-react';
import { useMemo } from 'react';
import type { ObraRecord, VistoriaRecord } from '../types';
import { toKmDecimal } from '../utils/geoParser';
import {
  formatDateBr,
  formatKmPlusNotation,
  sortVistoriasByKmAscending,
} from '../utils/officeExports';
import { StatusIndicator } from './StatusIndicator';

interface PrintableReportProps {
  vistorias: VistoriaRecord[];
  obras: ObraRecord[];
  activeObraId: string | null;
  selectedObraFilterId?: string;
  networkFileName: string | null;
  reportTitle?: string;
  reportDate?: string;
  onClose: () => void;
}

export function PrintableReport({
  vistorias,
  obras,
  activeObraId,
  selectedObraFilterId,
  networkFileName,
  reportTitle,
  reportDate,
  onClose,
}: PrintableReportProps) {
  // Always render continuous PDF report in ascending Km order
  const orderedItems = useMemo(() => sortVistoriasByKmAscending(vistorias), [vistorias]);

  const total = orderedItems.length;
  const conformeCount = orderedItems.filter((v) => v.status === 'Conforme').length;
  const pendenciaCount = orderedItems.filter((v) => v.status === 'Pendência').length;
  const paralisadoCount = orderedItems.filter((v) => v.status === 'Paralisado').length;

  const generatedAt = new Date().toLocaleString('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });

  // Resolve full technical sheet(s) for the work(s) represented in the report
  const obrasForReport: ObraRecord[] = useMemo(() => {
    if (selectedObraFilterId && selectedObraFilterId !== 'todas') {
      const explicit = obras.find((o) => o.id === selectedObraFilterId);
      if (explicit) return [explicit];
    }

    const linkedIds = new Set(
      orderedItems.map((v) => v.obraId).filter((id): id is string => Boolean(id))
    );
    const matchedById = obras.filter((o) => linkedIds.has(o.id));
    if (matchedById.length > 0) return matchedById;

    const linkedNames = new Set(
      orderedItems.map((v) => (v.nomeObra || '').trim().toLowerCase()).filter(Boolean)
    );
    const matchedByName = obras.filter((o) =>
      linkedNames.has(o.nome.trim().toLowerCase())
    );
    if (matchedByName.length > 0) return matchedByName;

    if (activeObraId) {
      const active = obras.find((o) => o.id === activeObraId);
      if (active) return [active];
    }

    return [];
  }, [orderedItems, obras, activeObraId, selectedObraFilterId]);

  const displayTitle =
    (reportTitle || '').trim() ||
    orderedItems.find((v) => v.tituloVistoria)?.tituloVistoria ||
    'Diário de Obra & Vistoria';

  return (
    <div className="print-only-container fixed inset-0 z-50 overflow-y-auto bg-white text-slate-950">
      {/* Screen-only action bar */}
      <div className="no-print sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-slate-300 bg-slate-950 px-4 py-3 text-white shadow-md sm:px-6">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Voltar</span>
        </button>

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-sm font-bold text-white hover:bg-amber-700 whitespace-nowrap"
        >
          <Printer className="h-4 w-4" aria-hidden="true" />
          <span>Imprimir / Salvar PDF</span>
        </button>
      </div>

      {/* Formatted Continuous Technical A4 Document */}
      <div className="mx-auto max-w-4xl px-5 py-8 sm:px-8">
        <header className="border-b-2 border-slate-950 pb-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-bold tracking-wider text-amber-700 uppercase">
                Relatório Técnico Corrido de Vistoria (Ordem Crescente de Km)
              </p>
              <h1 className="font-display mt-1 text-2xl font-extrabold text-slate-950 sm:text-3xl">
                {displayTitle}
              </h1>
              {reportDate && (
                <p className="mt-1 text-xs font-semibold text-slate-700">
                  Data da Vistoria: <strong className="text-slate-950">{formatDateBr(reportDate)}</strong>
                </p>
              )}
              {networkFileName && (
                <p className="mt-0.5 text-xs text-slate-600">
                  Malha de referência: <strong className="text-slate-900">{networkFileName}</strong>
                </p>
              )}
            </div>

            <div className="text-left text-xs text-slate-700 sm:text-right font-mono-tabular">
              <div>
                Emissão: <strong className="text-slate-950">{generatedAt}</strong>
              </div>
              <div className="mt-0.5">
                Pontos / Fotos: <strong className="text-slate-950">{total}</strong>
              </div>
            </div>
          </div>

          {/* Ficha Técnica Completa da(s) Obra(s) */}
          {obrasForReport.length > 0 && (
            <div className="mt-5 space-y-4">
              {obrasForReport.map((obra) => (
                <div
                  key={obra.id}
                  className="print-break-avoid overflow-hidden rounded-xl border-2 border-slate-900"
                >
                  <div className="bg-slate-950 px-4 py-2 text-xs font-bold tracking-wide text-white uppercase">
                    Ficha Técnica da Obra · {obra.situacao}
                  </div>
                  <table className="w-full border-collapse text-left text-xs">
                    <tbody>
                      <tr className="border-b border-slate-200">
                        <th className="w-36 bg-slate-50 px-3 py-2 font-bold text-slate-700">
                          Obra
                        </th>
                        <td colSpan={3} className="px-3 py-2 font-bold text-slate-950">
                          {obra.nome}
                        </td>
                      </tr>
                      <tr className="border-b border-slate-200">
                        <th className="bg-slate-50 px-3 py-2 font-bold text-slate-700">
                          Rodovia / Lote
                        </th>
                        <td className="font-mono-tabular px-3 py-2 font-semibold text-slate-950">
                          {obra.rodovia || '—'} {obra.lote ? `· ${obra.lote}` : ''}
                        </td>
                        <th className="w-36 bg-slate-50 px-3 py-2 font-bold text-slate-700">
                          Trecho
                        </th>
                        <td className="px-3 py-2 font-semibold text-slate-950">
                          {obra.trecho || '—'}
                        </td>
                      </tr>
                      <tr className="border-b border-slate-200">
                        <th className="bg-slate-50 px-3 py-2 font-bold text-slate-700">
                          Extensão / SRE
                        </th>
                        <td
                          colSpan={3}
                          className="font-mono-tabular px-3 py-2 font-semibold text-slate-950"
                        >
                          {obra.extensaoKm || '—'}
                          {toKmDecimal(obra.kmFimObra) !== null
                            ? ` · Faixa Km ${(
                                toKmDecimal(obra.kmInicialReferencia) ??
                                toKmDecimal(obra.kmInicioObra) ??
                                0
                              ).toFixed(3)} a ${toKmDecimal(obra.kmFimObra)!.toFixed(3)}`
                            : obra.kmInicialReferencia
                            ? ` · Início Km ${obra.kmInicialReferencia}`
                            : ''}
                          {obra.kmOffsetAjuste
                            ? ` · Ajuste ${obra.kmOffsetAjuste > 0 ? '+' : ''}${obra.kmOffsetAjuste.toFixed(3)} km`
                            : ''}
                          {obra.inverterEstaqueamento ? ' · Sentido invertido' : ''}
                          {obra.sreReferencias ? ` · SRE ${obra.sreReferencias}` : ''}
                        </td>
                      </tr>
                      <tr className="border-b border-slate-200">
                        <th className="bg-slate-50 px-3 py-2 font-bold text-slate-700">
                          Contrato / Edital
                        </th>
                        <td className="font-mono-tabular px-3 py-2 font-semibold text-slate-950">
                          {obra.numeroContrato || '—'}
                        </td>
                        <th className="bg-slate-50 px-3 py-2 font-bold text-slate-700">
                          Fiscal Responsável
                        </th>
                        <td className="px-3 py-2 font-semibold text-slate-950">
                          {obra.fiscalResponsavel || '—'}
                        </td>
                      </tr>
                      <tr
                        className={
                          obra.lotesFaixas && obra.lotesFaixas.length > 0
                            ? 'border-b border-slate-200'
                            : ''
                        }
                      >
                        <th className="bg-slate-50 px-3 py-2 font-bold text-slate-700">
                          Empresa / Consórcio
                        </th>
                        <td className="px-3 py-2 font-semibold text-slate-950">
                          {obra.empresaExecutora || '—'}
                        </td>
                        <th className="bg-slate-50 px-3 py-2 font-bold text-slate-700">
                          Prazos (OS → Término)
                        </th>
                        <td className="font-mono-tabular px-3 py-2 font-semibold text-slate-950">
                          {formatDateBr(obra.dataInicio)} → {formatDateBr(obra.dataTerminoPrevisto)}
                        </td>
                      </tr>
                      {obra.lotesFaixas && obra.lotesFaixas.length > 0 && (
                        <tr>
                          <th className="bg-slate-50 px-3 py-2 font-bold text-slate-700">
                            Divisão de Lotes
                          </th>
                          <td
                            colSpan={3}
                            className="font-mono-tabular px-3 py-2 font-semibold text-slate-950"
                          >
                            {obra.lotesFaixas
                              .map((f) => {
                                const ini = toKmDecimal(f.kmInicio);
                                const fim = toKmDecimal(f.kmFim);
                                return `${f.nome}: Km ${
                                  ini !== null ? ini.toFixed(3) : f.kmInicio
                                } até Km ${fim !== null ? fim.toFixed(3) : f.kmFim}`;
                              })
                              .join(' · ')}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}

          {/* Summary Table */}
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-300 bg-slate-50 p-3">
              <div className="text-xs font-semibold text-slate-600">Total de Ocorrências</div>
              <div className="font-mono-tabular mt-1 text-2xl font-bold text-slate-950">
                {total}
              </div>
            </div>
            <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3">
              <div className="text-xs font-semibold text-emerald-900">Conforme</div>
              <div className="font-mono-tabular mt-1 text-2xl font-bold text-emerald-900">
                {conformeCount}
              </div>
            </div>
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3">
              <div className="text-xs font-semibold text-amber-900">Pendência</div>
              <div className="font-mono-tabular mt-1 text-2xl font-bold text-amber-900">
                {pendenciaCount}
              </div>
            </div>
            <div className="rounded-xl border border-red-300 bg-red-50 p-3">
              <div className="text-xs font-semibold text-red-900">Paralisado</div>
              <div className="font-mono-tabular mt-1 text-2xl font-bold text-red-900">
                {paralisadoCount}
              </div>
            </div>
          </div>
        </header>

        {/* Continuous Inspection Items Ordered by Ascending Km */}
        <section className="mt-6 space-y-5">
          {orderedItems.map((item, idx) => {
            const kmLabel = formatKmPlusNotation(item.estacaKm) || 'Sem Km informado';
            return (
              <article
                key={item.id}
                className="print-break-avoid rounded-xl border border-slate-300 bg-white p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="font-mono-tabular text-xs font-bold text-slate-500">
                      #{String(idx + 1).padStart(2, '0')}
                    </span>
                    <h2 className="font-mono-tabular text-base font-extrabold text-amber-900">
                      {kmLabel}
                    </h2>
                    <span className="text-sm font-bold text-slate-950">· {item.categoria}</span>
                    {item.trechoSre && item.trechoSre !== 'Não informado' && (
                      <span className="font-mono-tabular text-xs font-semibold text-slate-600">
                        · SRE {item.trechoSre}
                      </span>
                    )}
                    {item.lote && (
                      <span className="text-xs font-semibold text-slate-600">· {item.lote}</span>
                    )}
                  </div>

                  <StatusIndicator status={item.status} />
                </div>

                <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-12">
                  <div className={item.fotoDataUrl ? 'sm:col-span-7' : 'sm:col-span-12'}>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                      <div>
                        <dt className="font-semibold text-slate-500">Data e Hora</dt>
                        <dd className="font-mono-tabular font-semibold text-slate-950">
                          {formatDateBr(item.data)} {item.hora ? `· ${item.hora}` : ''}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-slate-500">Coordenadas (GPS)</dt>
                        <dd className="font-mono-tabular text-slate-800">
                          {item.latitude !== null && item.longitude !== null
                            ? `${item.latitude.toFixed(6)}, ${item.longitude.toFixed(6)}`
                            : 'Não informadas'}
                        </dd>
                      </div>
                    </dl>

                    <div className="mt-3 border-t border-slate-100 pt-2.5">
                      <div className="text-xs font-semibold text-slate-500">
                        Observação Técnica
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-900">
                        {item.observacoes || 'Sem observações registradas.'}
                      </p>
                    </div>
                  </div>

                  {item.fotoDataUrl && (
                    <div className="sm:col-span-5">
                      <img
                        src={item.fotoDataUrl}
                        alt={`Registro fotográfico ${kmLabel} ${item.categoria}`}
                        className="max-h-60 w-full rounded-lg border border-slate-300 bg-slate-50 object-contain"
                      />
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      </div>
    </div>
  );
}
