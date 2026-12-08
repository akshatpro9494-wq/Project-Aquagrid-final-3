import { useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  DropletOff,
  Gauge,
  Lock,
  Trash2,
  Truck,
  Wrench,
} from 'lucide-react';
import { useAppStore } from '../../app/store';
import { CloudSyncPill } from '../../components/ui/CloudSyncPill';
import { DataLoadingState } from '../../components/ui/DataLoadingState';
import { GlassButton } from '../../components/ui/GlassButton';
import { ProvenanceBadge } from '../../components/ui/ProvenanceBadge';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { showToast } from '../../components/ui/Toast';
import {
  CITIZEN_REPORT_CATEGORIES,
  MAX_REPORT_NOTE_LENGTH,
  type CitizenReportCategory,
  type CitizenReportSeverity,
  type CitizenReportValidationError,
} from '../../engine';
import { getDictionary } from '../../i18n';
import { formatDateTime, formatNumber } from '../../utils/format';
import { WaterDiaryPanel } from './WaterDiaryPanel';

const CATEGORY_ICONS: Record<CitizenReportCategory, typeof DropletOff> = {
  no_supply: DropletOff,
  low_pressure: Gauge,
  pipeline_leak: Wrench,
  tanker_needed: Truck,
};

const SEVERITY_BADGE_STYLES: Record<CitizenReportSeverity, string> = {
  1: 'bg-status-no-report-bg text-status-no-report border-status-no-report/35',
  2: 'bg-status-unconfirmed-bg text-status-unconfirmed border-status-unconfirmed/35',
  3: 'bg-status-reported-bg text-status-reported border-status-reported/35',
};

export function ReportPage() {
  const data = useAppStore((s) => s.data);
  const language = useAppStore((s) => s.language);
  const pinnedZoneId = useAppStore((s) => s.pinnedZoneId);
  const citizenReports = useAppStore((s) => s.citizenReports);
  const reportAuthorNames = useAppStore((s) => s.reportAuthorNames);
  const addCitizenReport = useAppStore((s) => s.addCitizenReport);
  const deleteCitizenReport = useAppStore((s) => s.deleteCitizenReport);
  const clearAllCitizenReports = useAppStore((s) => s.clearAllCitizenReports);

  const [activeTab, setActiveTab] = useState<'issue' | 'diary'>('issue');
  const [zoneId, setZoneId] = useState<string>(pinnedZoneId ?? '');
  const [category, setCategory] = useState<CitizenReportCategory>('no_supply');
  const [severity, setSeverity] = useState<CitizenReportSeverity>(2);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<CitizenReportValidationError[]>([]);
  const [savedBanner, setSavedBanner] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const t = getDictionary(language);

  const sortedZones = useMemo(() => {
    if (!data) return [];
    return data.zones
      .slice()
      .sort((a, b) => a.name[language].localeCompare(b.name[language]));
  }, [data, language]);

  const zoneMap = useMemo(() => {
    const map = new Map<string, NonNullable<typeof data>['zones'][number]>();
    if (data) {
      for (const z of data.zones) map.set(z.id, z);
    }
    return map;
  }, [data]);

  if (!data) {
    return <DataLoadingState />;
  }

  const remainingChars = MAX_REPORT_NOTE_LENGTH - note.length;

  const getFieldError = (field: CitizenReportValidationError['field']): string | null => {
    const match = errors.find((e) => e.field === field);
    if (!match) return null;
    return t.report.errors[match.code] ?? match.message;
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSavedBanner(false);
    const result = addCitizenReport({
      zoneId,
      category,
      severity,
      note,
    });
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors([]);
    setNote('');
    setSavedBanner(true);
    setConfirmClear(false);
    showToast(t.toasts.reportSaved, 'success');
  };

  const severityOptions = (['1', '2', '3'] as const).map((val) => ({
    value: val,
    label: t.report.severities[val],
  }));

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-text">
              {activeTab === 'diary' ? t.diary.heading : t.report.title}
            </h1>
            <ProvenanceBadge provenance="USER_ENTERED" language={language} showIcon />
            <CloudSyncPill />
          </div>
          <p className="text-sm sm:text-base text-text-secondary leading-relaxed">
            {activeTab === 'diary' ? t.diary.subtitle : t.report.subtitle}
          </p>
        </div>

        <SegmentedControl<'issue' | 'diary'>
          value={activeTab}
          onChange={setActiveTab}
          ariaLabel={t.report.title}
          size="sm"
          options={[
            { value: 'issue', label: t.report.tabs.issue },
            { value: 'diary', label: t.report.tabs.diary },
          ]}
        />
      </header>

      {/* Explicit local-only privacy notice */}
      <div
        role="note"
        className="flex items-start gap-3 rounded-[var(--radius-lg)] border border-accent/25 bg-accent/8 p-4 text-xs sm:text-sm"
      >
        <Lock className="h-4.5 w-4.5 shrink-0 text-accent mt-0.5" aria-hidden="true" />
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold text-text">{t.report.privacyTitle}</p>
            <ProvenanceBadge provenance="USER_ENTERED" language={language} />
          </div>
          <p className="text-text-secondary leading-relaxed">{t.report.privacyBody}</p>
        </div>
      </div>

      {activeTab === 'diary' ? (
        <WaterDiaryPanel />
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Form card */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="lg:col-span-6 rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-text">{t.report.formHeading}</h2>
            <ProvenanceBadge provenance="USER_ENTERED" language={language} />
          </div>

          {/* Zone select */}
          <div className="space-y-1.5">
            <label htmlFor="report-zone" className="block text-xs font-semibold text-text">
              {t.report.zoneLabel}
            </label>
            <select
              id="report-zone"
              value={zoneId}
              onChange={(e) => {
                setZoneId(e.target.value);
                setErrors((prev) => prev.filter((err) => err.field !== 'zoneId'));
                setSavedBanner(false);
              }}
              aria-invalid={getFieldError('zoneId') !== null}
              className="w-full h-10 rounded-[var(--radius-sm)] border border-hairline bg-bg px-3 text-sm text-text focus-visible:outline-2 focus-visible:outline-accent"
            >
              <option value="">{t.report.zonePlaceholder}</option>
              {sortedZones.map((zone) => (
                <option key={zone.id} value={zone.id}>
                  {zone.name[language]}
                </option>
              ))}
            </select>
            {getFieldError('zoneId') && (
              <p role="alert" className="text-xs text-status-reported">
                {getFieldError('zoneId')}
              </p>
            )}
          </div>

          {/* Category grid */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-text">
              {t.report.categoryLabel}
            </legend>
            <div className="grid grid-cols-2 gap-2.5">
              {CITIZEN_REPORT_CATEGORIES.map((cat) => {
                const Icon = CATEGORY_ICONS[cat];
                const isSelected = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setCategory(cat);
                      setSavedBanner(false);
                    }}
                    className={`flex items-center gap-2.5 rounded-[var(--radius-md)] border px-3.5 py-3 text-left text-sm font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent ${
                      isSelected
                        ? 'border-accent bg-accent/10 text-accent'
                        : 'border-hairline bg-bg text-text hover:border-text/25'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t.report.categories[cat]}</span>
                  </button>
                );
              })}
            </div>
            {getFieldError('category') && (
              <p role="alert" className="text-xs text-status-reported">
                {getFieldError('category')}
              </p>
            )}
          </fieldset>

          {/* Severity control */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-text">
              {t.report.severityLabel}
            </label>
            <SegmentedControl
              value={String(severity) as '1' | '2' | '3'}
              options={severityOptions}
              onChange={(val) => {
                setSeverity(Number(val) as CitizenReportSeverity);
                setSavedBanner(false);
              }}
              ariaLabel={t.report.severityLabel}
              size="sm"
              fullWidth
            />
            {getFieldError('severity') && (
              <p role="alert" className="text-xs text-status-reported">
                {getFieldError('severity')}
              </p>
            )}
          </div>

          {/* Note textarea */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="report-note" className="text-xs font-semibold text-text">
                {t.report.noteLabel}
              </label>
              <span
                className={`text-[11px] tabular-nums ${
                  remainingChars < 0 ? 'text-status-reported font-semibold' : 'text-text-secondary'
                }`}
              >
                {formatNumber(remainingChars, language)} {t.report.charsLeft}
              </span>
            </div>
            <textarea
              id="report-note"
              rows={4}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                setErrors((prev) => prev.filter((err) => err.field !== 'note'));
                setSavedBanner(false);
              }}
              placeholder={t.report.notePlaceholder}
              aria-invalid={getFieldError('note') !== null}
              className="w-full rounded-[var(--radius-sm)] border border-hairline bg-bg px-3 py-2.5 text-sm text-text placeholder:text-text-secondary/70 focus-visible:outline-2 focus-visible:outline-accent resize-y"
            />
            {getFieldError('note') && (
              <p role="alert" className="text-xs text-status-reported">
                {getFieldError('note')}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <GlassButton type="submit" variant="primary" size="md">
              <span>{t.report.submit}</span>
            </GlassButton>

            {savedBanner && (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-status-restored"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t.report.savedSuccess}</span>
              </span>
            )}
          </div>
        </form>

        {/* Saved reports list */}
        <section
          aria-labelledby="saved-reports-heading"
          className="lg:col-span-6 rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="saved-reports-heading" className="text-lg font-semibold text-text">
              {t.report.listHeading}{' '}
              <span className="text-sm font-normal text-text-secondary tabular-nums">
                ({formatNumber(citizenReports.length, language)})
              </span>
            </h2>

            {citizenReports.length > 0 && (
              confirmClear ? (
                <div className="flex items-center gap-2">
                  <GlassButton
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      clearAllCitizenReports();
                      setConfirmClear(false);
                      showToast(t.toasts.reportsCleared, 'warning');
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.report.clearAll}</span>
                  </GlassButton>
                  <GlassButton
                    variant="subtle"
                    size="sm"
                    onClick={() => setConfirmClear(false)}
                  >
                    <span>{t.map.dismiss}</span>
                  </GlassButton>
                </div>
              ) : (
                <GlassButton
                  variant="subtle"
                  size="sm"
                  onClick={() => setConfirmClear(true)}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.report.clearAll}</span>
                </GlassButton>
              )
            )}
          </div>

          {citizenReports.length === 0 ? (
            <div className="rounded-[var(--radius-lg)] border border-dashed border-hairline bg-bg px-6 py-10 text-center space-y-3">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-hairline bg-surface text-text-secondary">
                <ClipboardList className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-1 max-w-xs mx-auto">
                <p className="text-sm font-medium text-text">{t.report.emptyList}</p>
                <p className="text-xs leading-relaxed text-text-secondary">
                  {t.empty.reportHint}
                </p>
              </div>
              <GlassButton
                variant="subtle"
                size="sm"
                onClick={() => {
                  const selectEl = document.getElementById('report-zone');
                  if (selectEl) {
                    selectEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    selectEl.focus();
                  }
                }}
              >
                <span>{t.empty.reportCta}</span>
              </GlassButton>
            </div>
          ) : (
            <ul className="space-y-3">
              {citizenReports.map((rep) => {
                const Icon = CATEGORY_ICONS[rep.category];
                const zone = zoneMap.get(rep.zoneId);
                return (
                  <li
                    key={rep.id}
                    className="rounded-[var(--radius-lg)] border border-hairline bg-bg p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-text">
                            <Icon className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                            <span>{t.report.categories[rep.category]}</span>
                          </span>
                          <span
                            className={`rounded-[var(--radius-pill)] border px-2 py-0.5 text-[10px] font-medium ${
                              SEVERITY_BADGE_STYLES[rep.severity]
                            }`}
                          >
                            {t.report.severities[String(rep.severity) as '1' | '2' | '3']}
                          </span>
                          <ProvenanceBadge
                            provenance={rep.provenance}
                            language={language}
                          />
                        </div>
                        <p className="text-sm font-semibold text-text">
                          {zone ? zone.name[language] : rep.zoneId}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          deleteCitizenReport(rep.id);
                          showToast(t.toasts.reportDeleted, 'info');
                        }}
                        aria-label={t.report.deleteReport}
                        title={t.report.deleteReport}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-text-secondary hover:text-status-reported hover:border-status-reported/30 hover:bg-status-reported-bg transition-colors cursor-pointer shrink-0"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>

                    {rep.note && (
                      <p className="text-xs sm:text-sm text-text-secondary leading-relaxed whitespace-pre-wrap break-words">
                        {rep.note}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-secondary tabular-nums">
                      <span>{formatDateTime(rep.createdAt, language)}</span>
                      {reportAuthorNames[rep.id] && (
                        <span>
                          {t.cloud.sharedBy}: {reportAuthorNames[rep.id]}
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
      )}
    </div>
  );
}
