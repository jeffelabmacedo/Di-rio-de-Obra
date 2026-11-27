import { Download, PlusSquare, Share, X } from 'lucide-react';
import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { canPrompt, isIOS, isInstalled, promptInstall } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || (!canPrompt && !isIOS)) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (canPrompt) {
            void promptInstall();
          } else if (isIOS) {
            setShowIOSGuide(true);
          }
        }}
        title="Instalar na tela inicial do celular"
        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-900 bg-slate-950 px-2.5 py-1 text-xs font-bold text-white shadow-sm transition-colors hover:bg-slate-800 whitespace-nowrap"
      >
        <Download className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
        <span className="hidden xs:inline sm:inline">Instalar App</span>
      </button>

      {showIOSGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-ios-guide-title"
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-300 bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="pwa-ios-guide-title"
                  className="font-display text-base font-bold text-slate-950"
                >
                  Adicionar à Tela de Início
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  Use em tela cheia no iPhone/iPad mesmo sem internet.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Fechar instruções"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <ol className="mt-4 space-y-3 text-xs text-slate-800">
              <li className="flex items-start gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-950 font-bold text-amber-400">
                  1
                </span>
                <span className="pt-0.5">
                  Toque no botão{' '}
                  <strong className="inline-flex items-center gap-1 text-slate-950">
                    <Share className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                    Compartilhar
                  </strong>{' '}
                  na barra inferior do Safari.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-950 font-bold text-amber-400">
                  2
                </span>
                <span className="pt-0.5">
                  Role o menu e toque em{' '}
                  <strong className="inline-flex items-center gap-1 text-slate-950">
                    <PlusSquare className="h-3.5 w-3.5 text-slate-900" aria-hidden="true" />
                    Adicionar à Tela de Início
                  </strong>
                  .
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-950 font-bold text-amber-400">
                  3
                </span>
                <span className="pt-0.5">
                  Toque em <strong className="text-slate-950">Adicionar</strong> no canto superior
                  direito para abrir em tela cheia como aplicativo nativo.
                </span>
              </li>
            </ol>

            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 min-h-[42px] w-full rounded-xl bg-slate-950 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              Entendi
            </button>
          </div>
        </div>
      )}
    </>
  );
}
