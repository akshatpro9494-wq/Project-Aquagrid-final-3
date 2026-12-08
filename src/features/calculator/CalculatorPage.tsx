import { lazy, Suspense, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Baby,
  CheckCircle2,
  Clock,
  Droplets,
  HeartPulse,
  Minus,
  Plus,
  Printer,
  RotateCcw,
  ShieldAlert,
  UserRound,
} from 'lucide-react';
import { selectCalculatorResult, useAppStore } from '../../app/store';
import { SceneFallback } from '../../components/three/SceneFallback';
import { AnimatedNumber } from '../../components/ui/AnimatedNumber';
import { ErrorBoundary } from '../../components/ui/ErrorBoundary';
import { GlassButton } from '../../components/ui/GlassButton';
import { ProvenanceBadge } from '../../components/ui/ProvenanceBadge';
import { showToast } from '../../components/ui/Toast';
import type { HouseholdReserveStatus } from '../../engine';
import { getDictionary } from '../../i18n';
import { formatLitres, formatNumber } from '../../utils/format';
import { EmergencyCard } from '../emergency/EmergencyCard';

const HouseholdTank3D = lazy(() => import('../../components/three/HouseholdTank3D'));

const STATUS_CALLOUT: Record<
  HouseholdReserveStatus,
  { container: string; icon: typeof CheckCircle2 }
> = {
  sufficient_for_window: {
    container: 'bg-status-restored-bg text-status-restored border-status-restored/35',
    icon: CheckCircle2,
  },
  tight: {
    container:
      'bg-status-unconfirmed-bg text-status-unconfirmed border-status-unconfirmed/35',
    icon: Clock,
  },
  deficit: {
    container: 'bg-status-reported-bg text-status-reported border-status-reported/35',
    icon: AlertTriangle,
  },
};

const HOUR_PRESETS = [12, 24, 48, 72] as const;
const LITRE_INCREMENTS = [20, 50, 100] as const;

export function CalculatorPage() {
  const language = useAppStore((s) => s.language);
  const calculatorInput = useAppStore((s) => s.calculatorInput);
  const updateCalculatorInput = useAppStore((s) => s.updateCalculatorInput);
  const resetCalculatorInput = useAppStore((s) => s.resetCalculatorInput);
  const [emergencyOpen, setEmergencyOpen] = useState(false);

  const t = getDictionary(language);

  const result = useMemo(
    () => selectCalculatorResult({ calculatorInput }),
    [calculatorInput],
  );

  const callout = STATUS_CALLOUT[result.reserveStatus];
  const StatusIcon = callout.icon;

  const scaleMax = Math.max(
    result.recommendedReserveTargetL,
    result.storedLitres,
    1,
  );
  const storedPct = Math.min(100, (result.storedLitres / scaleMax) * 100);
  const minMarkerPct = Math.min(100, (result.breakdown.totalRequiredL / scaleMax) * 100);
  const targetMarkerPct = Math.min(
    100,
    (result.recommendedReserveTargetL / scaleMax) * 100,
  );

  const breakdownRows = [
    {
      label: t.calculator.drinking,
      value: result.breakdown.drinkingL,
      color: 'bg-accent',
    },
    {
      label: t.calculator.cooking,
      value: result.breakdown.cookingL,
      color: 'bg-status-restored',
    },
    {
      label: t.calculator.hygiene,
      value: result.breakdown.hygieneL,
      color: 'bg-status-no-report',
    },
    ...(result.breakdown.specialNeedsBufferL > 0
      ? [
          {
            label: t.calculator.specialBuffer,
            value: result.breakdown.specialNeedsBufferL,
            color: 'bg-status-unconfirmed',
          },
        ]
      : []),
  ];

  const specialToggles = [
    {
      key: 'hasInfants' as const,
      label: t.calculator.infants,
      checked: calculatorInput.hasInfants,
      icon: Baby,
    },
    {
      key: 'hasElderly' as const,
      label: t.calculator.elderly,
      checked: calculatorInput.hasElderly,
      icon: UserRound,
    },
    {
      key: 'hasMedicalNeed' as const,
      label: t.calculator.medical,
      checked: calculatorInput.hasMedicalNeed,
      icon: HeartPulse,
    },
  ];

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2 max-w-3xl">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-text">
            {t.calculator.title}
          </h1>
          <p className="text-sm sm:text-base text-text-secondary leading-relaxed">
            {t.calculator.subtitle}
          </p>
        </div>
        <GlassButton variant="subtle" size="md" onClick={() => setEmergencyOpen(true)}>
          <Printer className="h-4 w-4 text-accent" aria-hidden="true" />
          <span>{t.emergency.openBtn}</span>
        </GlassButton>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Inputs panel */}
        <section
          aria-labelledby="calc-inputs-heading"
          className="lg:col-span-5 rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 sm:p-6 space-y-6"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 id="calc-inputs-heading" className="text-lg font-semibold text-text">
                {t.calculator.inputsHeading}
              </h2>
              <ProvenanceBadge provenance="USER_ENTERED" language={language} />
            </div>
            <GlassButton
              variant="subtle"
              size="sm"
              onClick={() => {
                resetCalculatorInput();
                showToast(t.toasts.calcReset, 'info');
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.calculator.reset}</span>
            </GlassButton>
          </div>

          {/* Household size stepper */}
          <div className="space-y-2">
            <label htmlFor="calc-members" className="text-xs font-semibold text-text">
              {t.calculator.membersLabel}
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label={t.a11y.decreaseMembers}
                onClick={() =>
                  updateCalculatorInput({
                    householdSize: Math.max(1, calculatorInput.householdSize - 1),
                  })
                }
                className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-sm)] border border-hairline bg-bg text-text hover:border-text/30 cursor-pointer"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <input
                id="calc-members"
                type="number"
                min={1}
                max={50}
                value={calculatorInput.householdSize}
                onChange={(e) => {
                  const val = Math.max(1, Math.min(50, Math.floor(Number(e.target.value) || 1)));
                  updateCalculatorInput({ householdSize: val });
                }}
                className="h-10 flex-1 rounded-[var(--radius-sm)] border border-hairline bg-bg px-3 text-center text-base font-semibold tabular-nums text-text focus-visible:outline-2 focus-visible:outline-accent"
              />
              <button
                type="button"
                aria-label={t.a11y.increaseMembers}
                onClick={() =>
                  updateCalculatorInput({
                    householdSize: Math.min(50, calculatorInput.householdSize + 1),
                  })
                }
                className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-sm)] border border-hairline bg-bg text-text hover:border-text/30 cursor-pointer"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Outage duration */}
          <div className="space-y-2">
            <label htmlFor="calc-hours" className="text-xs font-semibold text-text">
              {t.calculator.outageHoursLabel}
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label={t.a11y.decreaseHours}
                onClick={() =>
                  updateCalculatorInput({
                    outageHours: Math.max(1, calculatorInput.outageHours - 6),
                  })
                }
                className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-sm)] border border-hairline bg-bg text-text hover:border-text/30 cursor-pointer"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <input
                id="calc-hours"
                type="number"
                min={1}
                max={336}
                value={calculatorInput.outageHours}
                onChange={(e) => {
                  const val = Math.max(1, Math.min(336, Math.floor(Number(e.target.value) || 1)));
                  updateCalculatorInput({ outageHours: val });
                }}
                className="h-10 flex-1 rounded-[var(--radius-sm)] border border-hairline bg-bg px-3 text-center text-base font-semibold tabular-nums text-text focus-visible:outline-2 focus-visible:outline-accent"
              />
              <button
                type="button"
                aria-label={t.a11y.increaseHours}
                onClick={() =>
                  updateCalculatorInput({
                    outageHours: Math.min(336, calculatorInput.outageHours + 6),
                  })
                }
                className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-sm)] border border-hairline bg-bg text-text hover:border-text/30 cursor-pointer"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {HOUR_PRESETS.map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => updateCalculatorInput({ outageHours: h })}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums cursor-pointer transition-colors ${
                    calculatorInput.outageHours === h
                      ? 'border-accent bg-accent/10 text-accent'
                      : 'border-hairline bg-bg text-text-secondary hover:text-text'
                  }`}
                >
                  {formatNumber(h, language)}h
                </button>
              ))}
            </div>
          </div>

          {/* Stored litres */}
          <div className="space-y-2">
            <label htmlFor="calc-stored" className="text-xs font-semibold text-text">
              {t.calculator.storedLitresLabel}
            </label>
            <input
              id="calc-stored"
              type="number"
              min={0}
              max={50000}
              step={5}
              value={calculatorInput.storedLitres}
              onChange={(e) => {
                const val = Math.max(0, Math.min(50000, Number(e.target.value) || 0));
                updateCalculatorInput({ storedLitres: val });
              }}
              className="h-10 w-full rounded-[var(--radius-sm)] border border-hairline bg-bg px-3 text-base font-semibold tabular-nums text-text focus-visible:outline-2 focus-visible:outline-accent"
            />
            <div className="flex flex-wrap gap-1.5">
              {LITRE_INCREMENTS.map((inc) => (
                <button
                  key={inc}
                  type="button"
                  onClick={() =>
                    updateCalculatorInput({
                      storedLitres: calculatorInput.storedLitres + inc,
                    })
                  }
                  className="rounded-md border border-hairline bg-bg px-2.5 py-1 text-xs font-medium tabular-nums text-text-secondary hover:text-text hover:border-text/25 cursor-pointer"
                >
                  +{formatLitres(inc, language)}
                </button>
              ))}
            </div>
          </div>

          {/* Special needs toggles */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-text">
              {t.calculator.specialNeedsLabel}
            </legend>
            <div className="space-y-2">
              {specialToggles.map((item) => {
                const Icon = item.icon;
                return (
                  <label
                    key={item.key}
                    className={`flex items-center justify-between gap-3 rounded-[var(--radius-md)] border px-3.5 py-2.5 text-sm cursor-pointer transition-colors ${
                      item.checked
                        ? 'border-accent bg-accent/10 text-text'
                        : 'border-hairline bg-bg text-text-secondary hover:text-text'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          item.checked ? 'text-accent' : 'text-text-secondary'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="font-medium">{item.label}</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={item.checked}
                      onChange={(e) =>
                        updateCalculatorInput({ [item.key]: e.target.checked })
                      }
                      className="h-4 w-4 accent-accent cursor-pointer"
                    />
                  </label>
                );
              })}
            </div>
          </fieldset>
        </section>

        {/* Results panel */}
        <section
          aria-labelledby="calc-results-heading"
          className="lg:col-span-7 space-y-5"
        >
          <div className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="calc-results-heading" className="text-lg font-semibold text-text">
                {t.calculator.resultsHeading}
              </h2>
              <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} showIcon />
            </div>

            {/* Reserve status callout */}
            <div
              role="status"
              className={`flex items-center gap-3 rounded-[var(--radius-lg)] border px-4 py-3.5 text-sm font-semibold ${callout.container}`}
            >
              <StatusIcon className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{t.calculator.statuses[result.reserveStatus]}</span>
            </div>

            {/* Interactive 3D Glass Household Water Tank */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-text">{t.three.tankHeading}</h3>
                  <p className="text-[11px] text-text-secondary">{t.three.tankSubtitle}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <ProvenanceBadge provenance="USER_ENTERED" language={language} />
                  <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
                </div>
              </div>
              <ErrorBoundary>
                <Suspense fallback={<SceneFallback className="h-[270px] sm:h-[300px]" />}>
                  <HouseholdTank3D
                    storedLitres={result.storedLitres}
                    requiredLitres={result.breakdown.totalRequiredL}
                    recommendedTargetL={result.recommendedReserveTargetL}
                    reserveStatus={result.reserveStatus}
                    className="h-[270px] sm:h-[300px] w-full"
                  />
                </Suspense>
              </ErrorBoundary>
            </div>

            {/* Progress bar comparing stored vs minimum vs 15% buffer */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary tabular-nums">
                <span>
                  {t.calculator.stored}:{' '}
                  <strong className="text-text font-semibold">
                    {formatLitres(result.storedLitres, language, 1)}
                  </strong>
                </span>
                <span>
                  {t.calculator.safetyTarget}:{' '}
                  <strong className="text-text font-semibold">
                    {formatLitres(result.recommendedReserveTargetL, language, 1)}
                  </strong>
                </span>
              </div>

              <div className="relative h-4 w-full rounded-full bg-bg border border-hairline overflow-hidden">
                <div
                  className={`h-full transition-all duration-200 ${
                    result.reserveStatus === 'sufficient_for_window'
                      ? 'bg-status-restored'
                      : result.reserveStatus === 'tight'
                        ? 'bg-status-unconfirmed'
                        : 'bg-status-reported'
                  }`}
                  style={{ width: `${storedPct}%` }}
                />
                {/* Minimum threshold tick */}
                <div
                  title={`${t.calculator.required}: ${formatLitres(result.breakdown.totalRequiredL, language, 1)}`}
                  style={{ left: `${minMarkerPct}%` }}
                  className="absolute top-0 bottom-0 w-0.5 bg-text/75"
                />
                {/* 15% safety buffer tick */}
                <div
                  title={`${t.calculator.safetyTarget}: ${formatLitres(result.recommendedReserveTargetL, language, 1)}`}
                  style={{ left: `${Math.min(99.5, targetMarkerPct)}%` }}
                  className="absolute top-0 bottom-0 w-0.5 bg-accent"
                />
              </div>

              <div className="flex flex-wrap items-center gap-4 text-[11px] text-text-secondary tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-0.5 bg-text/75 inline-block" aria-hidden="true" />
                  {t.calculator.required}:{' '}
                  {formatLitres(result.breakdown.totalRequiredL, language, 1)}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-0.5 bg-accent inline-block" aria-hidden="true" />
                  {t.calculator.safetyTarget}:{' '}
                  {formatLitres(result.recommendedReserveTargetL, language, 1)}
                </span>
              </div>
            </div>

            {/* Primary KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3.5 space-y-1">
                <p className="text-[11px] text-text-secondary">{t.calculator.required}</p>
                <p className="text-xl font-semibold tabular-nums text-text">
                  <AnimatedNumber
                    value={result.breakdown.totalRequiredL}
                    language={language}
                    format={(v) => formatLitres(v, language, 1)}
                  />
                </p>
                <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
              </div>

              <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3.5 space-y-1">
                <p className="text-[11px] text-text-secondary">{t.calculator.stored}</p>
                <p className="text-xl font-semibold tabular-nums text-text">
                  <AnimatedNumber
                    value={result.storedLitres}
                    language={language}
                    format={(v) => formatLitres(v, language, 1)}
                  />
                </p>
                <ProvenanceBadge provenance="USER_ENTERED" language={language} />
              </div>

              <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3.5 space-y-1">
                <p className="text-[11px] text-text-secondary">
                  {result.deficitL > 0 ? t.calculator.deficit : t.calculator.surplus}
                </p>
                <p
                  className={`text-xl font-semibold tabular-nums ${
                    result.deficitL > 0 ? 'text-status-reported' : 'text-status-restored'
                  }`}
                >
                  <AnimatedNumber
                    value={result.deficitL > 0 ? result.deficitL : result.surplusL}
                    language={language}
                    format={(v) =>
                      result.deficitL > 0
                        ? `−${formatLitres(v, language, 1)}`
                        : `+${formatLitres(v, language, 1)}`
                    }
                  />
                </p>
                <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
              </div>

              <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3.5 space-y-1">
                <p className="text-[11px] text-text-secondary">
                  {t.calculator.hoursRemaining}
                </p>
                <p className="text-xl font-semibold tabular-nums text-text">
                  <AnimatedNumber
                    value={result.estimatedHoursRemaining}
                    language={language}
                    maxDecimals={1}
                  />{' '}
                  <span className="text-xs font-normal text-text-secondary">
                    {t.calculator.hoursUnit}
                  </span>
                </p>
                <p className="text-[10px] text-text-secondary tabular-nums">
                  {t.calculator.hourlyUse}:{' '}
                  {formatLitres(result.hourlyConsumptionL, language, 2)}/h
                </p>
              </div>
            </div>

            {/* Itemized breakdown bars */}
            <div className="space-y-3 pt-2 border-t border-hairline">
              <h3 className="text-sm font-semibold text-text">
                {t.calculator.breakdownHeading}
              </h3>
              <div className="space-y-2.5">
                {breakdownRows.map((row) => {
                  const pct =
                    result.breakdown.totalRequiredL > 0
                      ? (row.value / result.breakdown.totalRequiredL) * 100
                      : 0;
                  return (
                    <div key={row.label} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-text-secondary">{row.label}</span>
                        <span className="font-medium text-text tabular-nums">
                          {formatLitres(row.value, language, 1)} (
                          {formatNumber(pct, language)}%)
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-bg overflow-hidden">
                        <div
                          className={`h-full rounded-full ${row.color}`}
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Conservation tips */}
          <div className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 sm:p-6 space-y-3">
            <div className="flex items-center gap-2">
              <Droplets className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
              <h3 className="text-base font-semibold text-text">
                {t.calculator.tipsHeading}
              </h3>
            </div>
            <ul className="space-y-2 text-sm text-text-secondary leading-relaxed list-disc pl-5">
              {result.conservationTips.map((tip) => (
                <li key={tip.key}>{tip.text[language]}</li>
              ))}
            </ul>
          </div>

          {/* Safety notice */}
          <div className="flex items-start gap-3 rounded-[var(--radius-lg)] border border-status-unconfirmed/35 bg-status-unconfirmed-bg/60 p-4 text-xs text-text">
            <ShieldAlert
              className="h-4.5 w-4.5 shrink-0 text-status-unconfirmed mt-0.5"
              aria-hidden="true"
            />
            <p className="leading-relaxed">{result.safetyNotice[language]}</p>
          </div>
        </section>
      </div>
      <EmergencyCard open={emergencyOpen} onClose={() => setEmergencyOpen(false)} />
    </div>
  );
}
