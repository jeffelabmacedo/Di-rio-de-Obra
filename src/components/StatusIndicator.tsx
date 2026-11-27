import { AlertTriangle, CheckCircle2, OctagonAlert } from 'lucide-react';
import type { VistoriaStatus } from '../types';

interface StatusIndicatorProps {
  status: VistoriaStatus;
  className?: string;
}

export function StatusIndicator({ status, className = '' }: StatusIndicatorProps) {
  if (status === 'Conforme') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800 ${className}`}
      >
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
        <span>Conforme</span>
      </span>
    );
  }

  if (status === 'Pendência') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 text-xs font-bold text-amber-800 ${className}`}
      >
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
        <span>Pendência</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-bold text-red-800 ${className}`}
    >
      <OctagonAlert className="h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
      <span>Paralisado</span>
    </span>
  );
}
