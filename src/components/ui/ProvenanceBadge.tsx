import { Info } from 'lucide-react';
import type { Provenance } from '../../data/types';
import { getDictionary, type Language } from '../../i18n';

interface ProvenanceBadgeProps {
  provenance: Provenance;
  language: Language;
  showIcon?: boolean;
  className?: string;
}

const PROVENANCE_STYLES: Record<Provenance, string> = {
  VERIFIED_PUBLIC:
    'text-status-restored bg-status-restored-bg/70 border-status-restored/30',
  PUBLIC_OLD:
    'text-status-no-report bg-status-no-report-bg border-status-no-report/30',
  USER_ENTERED:
    'text-accent bg-accent/10 border-accent/30',
  SYNTHETIC:
    'text-status-unconfirmed bg-status-unconfirmed-bg/75 border-status-unconfirmed/30',
  MODEL_OUTPUT:
    'text-status-simulated bg-status-simulated-bg/75 border-status-simulated/35',
};

export function ProvenanceBadge({
  provenance,
  language,
  showIcon = false,
  className = '',
}: ProvenanceBadgeProps) {
  const t = getDictionary(language);
  const meta = t.provenance[provenance];

  return (
    <span
      title={`${provenance}: ${meta.desc}`}
      aria-label={`${t.provenance.label}: ${meta.short}. ${meta.desc}`}
      className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide leading-none whitespace-nowrap select-none ${PROVENANCE_STYLES[provenance]} ${className}`}
    >
      {showIcon && <Info className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />}
      <span>{meta.short}</span>
    </span>
  );
}
