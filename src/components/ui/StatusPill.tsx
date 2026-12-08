import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FlaskConical,
  MinusCircle,
} from 'lucide-react';
import type { SimulatedDisplayStatus } from '../../engine';
import { getDictionary, type Language } from '../../i18n';

interface StatusPillProps {
  status: SimulatedDisplayStatus;
  language: Language;
  compact?: boolean;
  className?: string;
}

const STYLE_MAP: Record<
  SimulatedDisplayStatus,
  { container: string; icon: typeof AlertTriangle }
> = {
  reported: {
    container:
      'bg-status-reported-bg text-status-reported border border-status-reported/35',
    icon: AlertTriangle,
  },
  unconfirmed: {
    container:
      'bg-status-unconfirmed-bg text-status-unconfirmed border border-status-unconfirmed/35',
    icon: Clock,
  },
  restored: {
    container:
      'bg-status-restored-bg text-status-restored border border-status-restored/35',
    icon: CheckCircle2,
  },
  no_recent_report: {
    container:
      'bg-status-no-report-bg text-status-no-report border border-status-no-report/35',
    icon: MinusCircle,
  },
  simulated: {
    container:
      'bg-status-simulated-bg text-status-simulated border border-dashed border-status-simulated/70',
    icon: FlaskConical,
  },
};

/**
 * Renders the five strict AquaGrid status states with accessible contrast and icons.
 * NEVER renders "Water available" or guarantees safe drinking water.
 */
export function StatusPill({
  status,
  language,
  compact = false,
  className = '',
}: StatusPillProps) {
  const t = getDictionary(language);
  const cfg = STYLE_MAP[status];
  const Icon = cfg.icon;

  const label =
    compact && status === 'unconfirmed'
      ? t.status.unconfirmedShort
      : t.status[status];

  return (
    <span
      title={status === 'no_recent_report' ? t.status.noReportHint : label}
      className={`inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] font-medium leading-none whitespace-nowrap ${
        compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'
      } ${cfg.container} ${className}`}
    >
      <Icon className={compact ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5 shrink-0'} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
