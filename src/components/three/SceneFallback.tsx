import { Box } from 'lucide-react';
import { useAppStore } from '../../app/store';
import { getDictionary } from '../../i18n';

interface SceneFallbackProps {
  className?: string;
  label?: string;
}

/**
 * Compact zero-CLS Liquid Glass loading skeleton for lazy-loaded Three.js 3D scenes.
 */
export function SceneFallback({ className = 'h-[360px]', label }: SceneFallbackProps) {
  const language = useAppStore((s) => s.language);
  const t = getDictionary(language);
  return (
    <div
      className={`aq-skeleton flex w-full items-center justify-center rounded-[var(--radius-xl)] border border-hairline bg-surface/60 ${className}`}
    >
      <div className="inline-flex items-center gap-2 rounded-full border border-hairline bg-bg/80 px-3.5 py-1.5 text-xs font-medium text-text-secondary">
        <Box className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
        <span>{label ?? t.three.loading3d}</span>
      </div>
    </div>
  );
}
