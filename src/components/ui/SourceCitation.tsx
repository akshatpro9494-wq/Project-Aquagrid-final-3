import { ExternalLink } from 'lucide-react';
import type { IncidentSource } from '../../data/types';
import { getDictionary, type Language } from '../../i18n';
import { formatDateOnly, formatDateTime } from '../../utils/format';

interface SourceCitationProps {
  source: IncidentSource;
  language: Language;
  lastReportedAt?: string;
  compact?: boolean;
  className?: string;
}

export function SourceCitation({
  source,
  language,
  lastReportedAt,
  compact = false,
  className = '',
}: SourceCitationProps) {
  const t = getDictionary(language);

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary ${
        compact ? '' : 'rounded-[var(--radius-sm)] border border-hairline bg-bg px-3 py-2'
      } ${className}`}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
        <span className="font-medium text-text">{source.name}</span>
        <span aria-hidden="true">·</span>
        <span className="tabular-nums">
          {t.citation.published}: {formatDateOnly(source.publishedAt, language)}
        </span>
        {lastReportedAt && !compact && (
          <>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {t.citation.lastChecked}: {formatDateTime(lastReportedAt, language)}
            </span>
          </>
        )}
      </div>
      <a
        href={source.url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 font-medium text-accent hover:underline whitespace-nowrap shrink-0"
      >
        <span>{t.citation.openSource}</span>
        <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
      </a>
    </div>
  );
}
