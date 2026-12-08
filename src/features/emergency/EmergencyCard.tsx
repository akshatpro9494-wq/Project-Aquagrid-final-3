import { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronRight,
  Droplets,
  Phone,
  Printer,
  Save,
  ShieldAlert,
  X,
} from 'lucide-react';
import { selectCalculatorResult, selectForecastReport, useAppStore } from '../../app/store';
import { GlassButton } from '../../components/ui/GlassButton';
import { ProvenanceBadge } from '../../components/ui/ProvenanceBadge';
import { StatusPill } from '../../components/ui/StatusPill';
import { showToast } from '../../components/ui/Toast';
import { useFocusTrap } from '../../components/ui/useFocusTrap';
import { calculateHouseholdWater } from '../../engine';
import { getDictionary } from '../../i18n';
import { backdropTransition, springSmooth } from '../../styles/motion';
import { formatDateTime, formatLitres, formatNumber } from '../../utils/format';

interface EmergencyCardProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Print-ready Offline Emergency Water Card modal/sheet.
 * Auto-populates pinned locality, Plant → Tank → Locality chain, latest cached
 * status, dataset refresh timestamp, household daily emergency water target,
 * storage/boiling precautions, and user-editable local contacts (stored only
 * in localStorage as USER_ENTERED — NEVER invents fake helpline numbers).
 */
export function EmergencyCard({ open, onClose }: EmergencyCardProps) {
  const {
    data,
    language,
    pinnedZoneId,
    setPinnedZoneId,
    calculatorInput,
    referenceNowIso,
    emergencyContacts,
    updateEmergencyContacts,
  } = useAppStore();

  const t = getDictionary(language);
  const panelRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(panelRef, open, onClose);

  const [wardDraft, setWardDraft] = useState(emergencyContacts.wardOffice);
  const [familyDraft, setFamilyDraft] = useState(emergencyContacts.familyContact);
  const [notesDraft, setNotesDraft] = useState(emergencyContacts.notes);

  const sortedZones = useMemo(() => {
    if (!data) return [];
    return data.zones
      .slice()
      .sort((a, b) => a.name[language].localeCompare(b.name[language]));
  }, [data, language]);

  const activeZone = useMemo(() => {
    if (!data) return null;
    if (pinnedZoneId) {
      const match = data.zones.find((z) => z.id === pinnedZoneId);
      if (match) return match;
    }
    return sortedZones[0] ?? null;
  }, [data, pinnedZoneId, sortedZones]);

  const activeTank = useMemo(() => {
    if (!data || !activeZone) return null;
    return data.tanks.find((tk) => tk.id === activeZone.tankId) ?? null;
  }, [data, activeZone]);

  const activePlant = useMemo(() => {
    if (!data || !activeTank?.plantId) return null;
    return data.plants.find((p) => p.id === activeTank.plantId) ?? null;
  }, [data, activeTank]);

  const forecast = useMemo(
    () => selectForecastReport({ data, referenceNowIso }),
    [data, referenceNowIso],
  );

  const dailyTarget = useMemo(
    () =>
      calculateHouseholdWater({
        ...calculatorInput,
        outageHours: 24,
      }),
    [calculatorInput],
  );

  const windowResult = useMemo(
    () => selectCalculatorResult({ calculatorInput }),
    [calculatorInput],
  );

  const zoneStatus = activeZone
    ? (forecast?.zoneById[activeZone.id]?.currentStatus ?? 'no_recent_report')
    : 'no_recent_report';

  const handleSaveContacts = () => {
    updateEmergencyContacts({
      wardOffice: wardDraft.trim(),
      familyContact: familyDraft.trim(),
      notes: notesDraft.trim(),
    });
    showToast(t.toasts.emergencySaved, 'success');
  };

  const handlePrint = () => {
    updateEmergencyContacts({
      wardOffice: wardDraft.trim(),
      familyContact: familyDraft.trim(),
      notes: notesDraft.trim(),
    });
    window.print();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="emergency-card-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={backdropTransition}
          className="emergency-print-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-5 backdrop-blur-xs overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="emergency-card-title"
            tabIndex={-1}
            initial={{ opacity: 0, scale: 0.96, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={springSmooth}
            className="emergency-print-sheet my-auto w-full max-w-2xl rounded-[var(--radius-xl)] border border-hairline bg-surface shadow-2xl overflow-hidden text-text focus:outline-none"
          >
            {/* Header bar */}
            <div className="flex items-start justify-between gap-4 border-b border-hairline bg-surface-elevated px-5 py-4">
              <div className="flex items-start gap-3 min-w-0">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-white">
                  <Droplets className="h-4.5 w-4.5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2
                    id="emergency-card-title"
                    className="text-lg font-semibold tracking-tight text-text"
                  >
                    {t.emergency.title}
                  </h2>
                  <p className="text-xs text-text-secondary">
                    {t.app.name} · {t.app.city} — {t.emergency.subtitle}
                  </p>
                </div>
              </div>
              <div className="no-print flex items-center gap-2 shrink-0">
                <GlassButton variant="primary" size="sm" onClick={handlePrint}>
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">{t.emergency.printBtn}</span>
                </GlassButton>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t.emergency.close}
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-hairline bg-bg text-text-secondary hover:text-text cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Card content */}
            <div className="max-h-[78dvh] overflow-y-auto px-5 py-5 space-y-5 bg-bg">
              {/* Locality + Chain + Status */}
              <section className="rounded-[var(--radius-lg)] border border-hairline bg-surface p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 flex-1 min-w-[200px]">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                      {t.emergency.localityLabel}
                    </p>
                    <p className="text-xl font-semibold text-text">
                      {activeZone ? activeZone.name[language] : '—'}
                    </p>
                    {!pinnedZoneId && (
                      <p className="no-print text-[11px] text-text-secondary">
                        {t.emergency.noPinHint}
                      </p>
                    )}
                    <select
                      aria-label={t.emergency.localityLabel}
                      value={activeZone?.id ?? ''}
                      onChange={(e) => setPinnedZoneId(e.target.value || null)}
                      className="no-print mt-1 h-8 w-full max-w-xs rounded-[var(--radius-sm)] border border-hairline bg-bg px-2.5 text-xs text-text"
                    >
                      {sortedZones.map((z) => (
                        <option key={z.id} value={z.id}>
                          {z.name[language]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col items-start sm:items-end gap-1.5">
                    <span className="text-[10px] font-medium uppercase tracking-wide text-text-secondary">
                      {t.emergency.statusLabel}
                    </span>
                    <StatusPill status={zoneStatus} language={language} />
                    {data?.meta.lastSuccessfulRefresh && (
                      <span className="text-[10px] text-text-secondary tabular-nums">
                        {t.emergency.lastChecked}:{' '}
                        {formatDateTime(data.meta.lastSuccessfulRefresh, language)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="pt-2 border-t border-hairline space-y-1.5">
                  <p className="text-[11px] font-medium text-text-secondary">
                    {t.emergency.supplyChain}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="rounded-md border border-hairline bg-bg px-2 py-0.5 text-text">
                      {activePlant
                        ? `${activePlant.name[language]} (${formatNumber(activePlant.capacityMld, language)} ${t.landing.mldUnit})`
                        : t.map.inspector.unmappedPlant}
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 text-text-secondary" aria-hidden="true" />
                    <span className="rounded-md border border-hairline bg-bg px-2 py-0.5 text-text">
                      {activeTank ? activeTank.name[language] : '—'}
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 text-text-secondary" aria-hidden="true" />
                    <span className="rounded-md border border-accent/30 bg-accent/10 px-2 py-0.5 font-medium text-accent">
                      {activeZone ? activeZone.name[language] : '—'}
                    </span>
                  </div>
                </div>
              </section>

              {/* Household reserve target */}
              <section className="rounded-[var(--radius-lg)] border border-hairline bg-surface p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-text">
                    {t.emergency.targetHeading}
                  </h3>
                  <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
                    <p className="text-text-secondary">{t.calculator.membersLabel}</p>
                    <p className="mt-1 text-lg font-semibold tabular-nums text-text">
                      {formatNumber(calculatorInput.householdSize, language)}
                    </p>
                    <p className="text-[10px] text-text-secondary mt-0.5">
                      {[
                        calculatorInput.hasInfants ? t.calculator.infants : null,
                        calculatorInput.hasElderly ? t.calculator.elderly : null,
                        calculatorInput.hasMedicalNeed ? t.calculator.medical : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || '15 L/person/day'}
                    </p>
                  </div>
                  <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
                    <p className="text-text-secondary">{t.emergency.targetPerDay}</p>
                    <p className="mt-1 text-lg font-semibold tabular-nums text-accent">
                      {formatLitres(dailyTarget.recommendedReserveTargetL, language, 0)} / day
                    </p>
                    <p className="text-[10px] text-text-secondary tabular-nums mt-0.5">
                      {t.calculator.required}:{' '}
                      {formatLitres(dailyTarget.breakdown.totalRequiredL, language, 0)}
                    </p>
                  </div>
                  <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
                    <p className="text-text-secondary">
                      {t.emergency.targetWindow} ({formatNumber(calculatorInput.outageHours, language)}h)
                    </p>
                    <p className="mt-1 text-lg font-semibold tabular-nums text-text">
                      {formatLitres(windowResult.recommendedReserveTargetL, language, 0)}
                    </p>
                    <p className="text-[10px] text-text-secondary tabular-nums mt-0.5">
                      {t.calculator.stored}:{' '}
                      {formatLitres(windowResult.storedLitres, language, 0)}
                    </p>
                  </div>
                </div>
              </section>

              {/* Storage & boiling precautions */}
              <section className="rounded-[var(--radius-lg)] border border-hairline bg-surface p-4 space-y-2.5">
                <h3 className="text-sm font-semibold text-text">
                  {t.emergency.precautionsHeading}
                </h3>
                <ul className="list-disc pl-5 space-y-1.5 text-xs leading-relaxed text-text-secondary">
                  {t.emergency.precautions.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                <div className="flex items-start gap-2 rounded-[var(--radius-md)] border border-status-unconfirmed/35 bg-status-unconfirmed-bg/60 p-3 text-[11px] text-text">
                  <ShieldAlert
                    className="h-4 w-4 shrink-0 text-status-unconfirmed mt-0.5"
                    aria-hidden="true"
                  />
                  <span>{t.emergency.safetyWarning}</span>
                </div>
              </section>

              {/* Editable user local contacts (NEVER invented) */}
              <section className="rounded-[var(--radius-lg)] border border-hairline bg-surface p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                    <h3 className="text-sm font-semibold text-text">
                      {t.emergency.contactsHeading}
                    </h3>
                  </div>
                  <ProvenanceBadge provenance="USER_ENTERED" language={language} />
                </div>
                <p className="text-[11px] leading-relaxed text-text-secondary">
                  {t.emergency.contactsNotice}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1 text-xs">
                    <span className="font-medium text-text block">
                      {t.emergency.wardLabel}
                    </span>
                    <input
                      type="text"
                      maxLength={140}
                      value={wardDraft}
                      onChange={(e) => setWardDraft(e.target.value)}
                      placeholder={t.emergency.wardPlaceholder}
                      className="h-9 w-full rounded-[var(--radius-sm)] border border-hairline bg-bg px-2.5 text-xs text-text placeholder:text-text-secondary/70"
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="font-medium text-text block">
                      {t.emergency.familyLabel}
                    </span>
                    <input
                      type="text"
                      maxLength={140}
                      value={familyDraft}
                      onChange={(e) => setFamilyDraft(e.target.value)}
                      placeholder={t.emergency.familyPlaceholder}
                      className="h-9 w-full rounded-[var(--radius-sm)] border border-hairline bg-bg px-2.5 text-xs text-text placeholder:text-text-secondary/70"
                    />
                  </label>
                </div>

                <label className="space-y-1 text-xs block">
                  <span className="font-medium text-text block">
                    {t.emergency.notesLabel}
                  </span>
                  <input
                    type="text"
                    maxLength={300}
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    placeholder={t.emergency.notesPlaceholder}
                    className="h-9 w-full rounded-[var(--radius-sm)] border border-hairline bg-bg px-2.5 text-xs text-text placeholder:text-text-secondary/70"
                  />
                </label>

                <div className="no-print flex flex-wrap items-center justify-between gap-2 pt-1">
                  <GlassButton variant="subtle" size="sm" onClick={handleSaveContacts}>
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.emergency.saveContacts}</span>
                  </GlassButton>
                  <GlassButton variant="primary" size="sm" onClick={handlePrint}>
                    <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.emergency.printBtn}</span>
                  </GlassButton>
                </div>
              </section>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
