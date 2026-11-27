import {
  CameraOff,
  Download,
  FileText,
  MapPin,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ObraRecord, VistoriaRecord, VistoriaStatus } from '../types';
import { exportVistoriasAsGeoJson } from '../utils/geoParser';
import { PrintableReport } from './PrintableReport';
import { StatusIndicator } from './StatusIndicator';

interface RecordsTabProps {
  vistorias: VistoriaRecord[];
  obras: ObraRecord[];
  activeObraId: string | null;
  networkFileName: string | null;
  onDeleteVistoria: (id: string) => Promise<void>;
  onGoToNewInspection: () => void;
}

export function RecordsTab({
  vistorias,
  obras,
  activeObraId,
  networkFileName,
  onDeleteVistoria,
  onGoToNewInspection,
}: RecordsTabProps) {
  const [statusFilter, setStatusFilter] = useState<'Todos' | VistoriaStatus>('Todos');
  const [obraFilterId, setObraFilterId] = useState<string>('todas');
  const [searchTerm, setSearchTerm] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [expandedPhoto, setExpandedPhoto] = useState<VistoriaRecord | null>(null);
  const [showReport, setShowReport] = useState(false);

  const filtered = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return vistorias.filter((item) => {
      if (statusFilter !== 'Todos' && item.status !== statusFilter) return false;
      if (obraFilterId !== 'todas' && item.obraId !== obraFilterId) return false;
      if (!query) return true;
      return (
        item.trechoSre.toLowerCase().includes(query) ||
        (item.nomeObra || '').toLowerCase().includes(query) ||
        (item.lote || '').toLowerCase().includes(query) ||
        (item.rodovia || '').toLowerCase().includes(query) ||
        (item.trecho || '').toLowerCase().includes(query) ||
        item.estacaKm.toLowerCase().includes(query) ||
        item.categoria.toLowerCase().includes(query) ||
        item.observacoes.toLowerCase().includes(query)
      );
    });
  }, [vistorias, statusFilter, obraFilterId, searchTerm]);

  const counts = useMemo(() => {
    return {
      total: filtered.length,
      conforme: filtered.filter((v) => v.status === 'Conforme').length,
      pendencia: filtered.filter((v) => v.status === 'Pendência').length,
      paralisado: filtered.filter((v) => v.status === 'Paralisado').length,
    };
  }, [filtered]);

  return (
    <div className="h-full overflow-y-auto bg-slate-50 px-3 py-4 pb-24 sm:px-6 sm:py-6">
      <div className="mx-auto max-w-6xl">
        {/* Top Action Bar */}
        <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">
              Registros Salvos
            </h1>
            <div className="font-mono-tabular mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-slate-600">
              <span>
                <strong className="text-slate-950">{counts.total}</strong> total
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-800">
                <strong>{counts.conforme}</strong> conforme
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-amber-800">
                <strong>{counts.pendencia}</strong> pendência
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-red-800">
                <strong>{counts.paralisado}</strong> paralisado
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => setShowReport(true)}
              disabled={filtered.length === 0}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-slate-800 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:flex-initial sm:text-sm whitespace-nowrap"
            >
              <FileText className="h-4 w-4 text-amber-400" aria-hidden="true" />
              <span>Gerar Relatório (PDF/Impressão)</span>
            </button>

            <button
              type="button"
              onClick={() => exportVistoriasAsGeoJson(filtered)}
              disabled={filtered.length === 0}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl border-2 border-slate-900 bg-white px-4 py-2.5 text-xs font-bold text-slate-950 shadow-sm transition-colors hover:bg-slate-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 sm:flex-initial sm:text-sm whitespace-nowrap"
            >
              <Download className="h-4 w-4 text-slate-800" aria-hidden="true" />
              <span>Exportar GeoJSON</span>
            </button>
          </div>
        </div>

        {/* Filter & Search Bar */}
        {vistorias.length > 0 && (
          <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 overflow-x-auto rounded-xl border border-slate-300 bg-white p-1">
                {(['Todos', 'Conforme', 'Pendência', 'Paralisado'] as const).map((tab) => {
                  const active = statusFilter === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setStatusFilter(tab)}
                      className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-slate-950 text-white'
                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                      }`}
                    >
                      {tab}
                    </button>
                  );
                })}
              </div>

              {obras.length > 0 && (
                <select
                  value={obraFilterId}
                  onChange={(e) => setObraFilterId(e.target.value)}
                  aria-label="Filtrar registros por obra"
                  className="min-h-[44px] max-w-xs rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-slate-950 focus:outline-none"
                >
                  <option value="todas">Todas as obras</option>
                  {obras.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.rodovia ? `${o.rodovia} · ` : ''}
                      {o.nome}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="relative w-full lg:max-w-xs">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar obra, SRE, km, categoria..."
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-950 placeholder:text-slate-400 focus:border-slate-950 focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* Empty State */}
        {vistorias.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-slate-300 bg-white p-8 text-center shadow-sm">
            <p className="text-base font-bold text-slate-950">
              Nenhuma vistoria registrada neste aparelho
            </p>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-600">
              Todos os registros e fotos são armazenados localmente no navegador para funcionamento
              completo sem internet.
            </p>
            <button
              type="button"
              onClick={onGoToNewInspection}
              className="mt-5 inline-flex min-h-[48px] items-center justify-center rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-amber-700"
            >
              Registrar Primeira Vistoria
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-slate-300 bg-white p-6 text-center text-sm text-slate-600">
            Nenhum registro encontrado para o filtro aplicado.
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
            {filtered.map((item) => (
              <article
                key={item.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-300 bg-white p-4 shadow-sm"
              >
                <div>
                  {/* Card Header: SRE + Status */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono-tabular truncate text-base font-bold text-slate-950">
                        SRE {item.trechoSre || 'Não informado'}
                      </div>
                      <div className="font-mono-tabular mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-600">
                        {item.estacaKm && (
                          <span className="font-bold text-amber-800">{item.estacaKm}</span>
                        )}
                        {item.estacaKm && <span aria-hidden="true">·</span>}
                        <span>
                          {item.data} {item.hora}
                        </span>
                      </div>
                    </div>

                    <StatusIndicator status={item.status} className="shrink-0" />
                  </div>

                  {item.nomeObra && (
                    <div className="mt-2 truncate text-xs font-semibold text-slate-800">
                      {item.nomeObra}
                      {item.lote ? ` · ${item.lote}` : ''}
                    </div>
                  )}

                  {/* Photo Thumbnail + Details */}
                  <div className="mt-3 flex gap-3">
                    {item.fotoDataUrl ? (
                      <button
                        type="button"
                        onClick={() => setExpandedPhoto(item)}
                        className="h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-slate-300 bg-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-950"
                        aria-label="Ampliar foto da vistoria"
                      >
                        <img
                          src={item.fotoDataUrl}
                          alt={`Foto ${item.trechoSre} ${item.estacaKm}`}
                          className="h-full w-full object-cover"
                        />
                      </button>
                    ) : (
                      <div className="flex h-24 w-24 shrink-0 flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-400">
                        <CameraOff className="h-5 w-5" aria-hidden="true" />
                        <span className="mt-1 text-[11px] font-medium">Sem foto</span>
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-slate-900">{item.categoria}</div>
                      {(item.rodovia || item.trecho) && (
                        <div className="mt-0.5 truncate text-xs text-slate-600">
                          {[item.rodovia, item.trecho].filter(Boolean).join(' · ')}
                        </div>
                      )}
                      <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-slate-700">
                        {item.observacoes || 'Sem observações registradas.'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Card Footer: Coordinates & Inline Delete */}
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                  <div className="font-mono-tabular flex items-center gap-1 text-[11px] text-slate-600">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                    <span>
                      {item.latitude !== null && item.longitude !== null
                        ? `${item.latitude.toFixed(5)}, ${item.longitude.toFixed(5)}`
                        : 'Sem GPS'}
                    </span>
                  </div>

                  {confirmDeleteId === item.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteVistoria(item.id);
                          setConfirmDeleteId(null);
                        }}
                        className="min-h-[36px] rounded-lg bg-red-700 px-2.5 py-1 text-xs font-bold text-white hover:bg-red-800"
                      >
                        Confirmar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(item.id)}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-red-50 hover:text-red-800"
                      aria-label="Excluir registro"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Excluir</span>
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Photo Lightbox Modal */}
      {expandedPhoto && expandedPhoto.fotoDataUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4"
          onClick={() => setExpandedPhoto(null)}
        >
          <div
            className="relative max-h-[90vh] w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <div className="font-mono-tabular text-sm font-bold text-slate-950">
                  SRE {expandedPhoto.trechoSre} · {expandedPhoto.estacaKm || expandedPhoto.categoria}
                </div>
                <div className="text-xs text-slate-600">
                  {expandedPhoto.nomeObra ? `${expandedPhoto.nomeObra} · ` : ''}
                  {expandedPhoto.trecho ? `${expandedPhoto.trecho} · ` : ''}
                  {expandedPhoto.data} {expandedPhoto.hora}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExpandedPhoto(null)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100"
                aria-label="Fechar foto"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <img
              src={expandedPhoto.fotoDataUrl}
              alt="Foto ampliada da vistoria"
              className="max-h-[75vh] w-full bg-slate-100 object-contain"
            />
          </div>
        </div>
      )}

      {/* Printable PDF Report Overlay */}
      {showReport && (
        <PrintableReport
          vistorias={filtered}
          obras={obras}
          activeObraId={activeObraId}
          selectedObraFilterId={obraFilterId}
          networkFileName={networkFileName}
          onClose={() => setShowReport(false)}
        />
      )}
    </div>
  );
}
