import { useMemo, useState, type FormEvent } from 'react';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Droplet,
  DropletOff,
  Trash2,
} from 'lucide-react';
import { useAppStore } from '../../app/store';
import { AnimatedNumber } from '../../components/ui/AnimatedNumber';
import { GlassButton } from '../../components/ui/GlassButton';
import { ProvenanceBadge } from '../../components/ui/ProvenanceBadge';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { showToast } from '../../components/ui/Toast';
import {
  DIARY_PRESSURE_LEVELS,
  DIARY_VISUAL_NOTES,
  MAX_DIARY_NOTE_LENGTH,
  computeDiaryContinuityStats,
  exportDiaryToCsv,
  exportDiaryToJson,
  type DiaryPressure,
  type DiaryVisualNote,
  type WaterDiaryValidationError,
} from '../../engine';
import { getDictionary } from '../../i18n';
import { formatNumber } from '../../utils/format';

function getTodayIso(referenceNowIso: string | null): string {
  const base = referenceNowIso ? new Date(referenceNowIso) : new Date();
  if (!Number.isFinite(base.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  return base.toISOString().slice(0, 10);
}

function triggerDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function WaterDiaryPanel() {
  const data = useAppStore((s) => s.data);
  const language = useAppStore((s) => s.language);
  const pinnedZoneId = useAppStore((s) => s.pinnedZoneId);
  const referenceNowIso = useAppStore((s) => s.referenceNowIso);
  const waterDiary = useAppStore((s) => s.waterDiary);
  const addWaterDiaryEntry = useAppStore((s) => s.addWaterDiaryEntry);
  const deleteWaterDiaryEntry = useAppStore((s) => s.deleteWaterDiaryEntry);
  const clearAllWaterDiary = useAppStore((s) => s.clearAllWaterDiary);

  const t = getDictionary(language);

  const [date, setDate] = useState(() => getTodayIso(referenceNowIso));
  const [zoneId, setZoneId] = useState(pinnedZoneId ?? '');
  const [supplyReceived, setSupplyReceived] = useState(true);
  const [arrivalTime, setArrivalTime] = useState('06:30');
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [pressure, setPressure] = useState<DiaryPressure>('normal');
  const [visualNote, setVisualNote] = useState<DiaryVisualNote>('not_checked');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<WaterDiaryValidationError[]>([]);
  const [confirmClear, setConfirmClear] = useState(false);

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

  const nowIso = referenceNowIso ?? new Date().toISOString();
  const stats7d = useMemo(
    () => computeDiaryContinuityStats(waterDiary, nowIso, 7),
    [waterDiary, nowIso],
  );
  const stats30d = useMemo(
    () => computeDiaryContinuityStats(waterDiary, nowIso, 30),
    [waterDiary, nowIso],
  );

  if (!data) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const res = addWaterDiaryEntry({
      date,
      zoneId,
      supplyReceived,
      arrivalTime: supplyReceived ? arrivalTime || null : null,
      durationMinutes: supplyReceived ? durationMinutes : 0,
      pressure: supplyReceived ? pressure : 'none',
      visualNote: supplyReceived ? visualNote : 'not_checked',
      note,
    });
    if (!res.ok) {
      setErrors(res.errors);
      return;
    }
    setErrors([]);
    setNote('');
    setConfirmClear(false);
    showToast(t.toasts.diarySaved, 'success');
  };

  const handleExportJson = () => {
    const json = exportDiaryToJson(waterDiary);
    triggerDownload(
      json,
      `aquagrid-water-diary-${getTodayIso(referenceNowIso)}.json`,
      'application/json;charset=utf-8',
    );
    showToast(t.toasts.diaryExported, 'info');
  };

  const handleExportCsv = () => {
    const csv = exportDiaryToCsv(waterDiary, data.zones);
    triggerDownload(
      csv,
      `aquagrid-water-diary-${getTodayIso(referenceNowIso)}.csv`,
      'text/csv;charset=utf-8',
    );
    showToast(t.toasts.diaryExported, 'info');
  };

  const hasZoneError = errors.some((e) => e.field === 'zoneId');

  return (
    <div className="space-y-6">
      {/* 7-day & 30-day continuity stat cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(
          [
            { title: t.diary.stats7d, stats: stats7d },
            { title: t.diary.stats30d, stats: stats30d },
          ] as const
        ).map(({ title, stats }) => (
          <div
            key={title}
            className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-text">
                <Calendar className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                <span>{title}</span>
              </span>
              <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
            </div>
            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
                <p className="text-[11px] text-text-secondary">{t.diary.daysLogged}</p>
                <p className="mt-1 text-xl font-semibold tabular-nums text-text">
                  <AnimatedNumber value={stats.daysLogged} language={language} />
                </p>
              </div>
              <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
                <p className="text-[11px] text-text-secondary">{t.diary.noSupplyDays}</p>
                <p
                  className={`mt-1 text-xl font-semibold tabular-nums ${
                    stats.noSupplyDays > 0 ? 'text-status-reported' : 'text-text'
                  }`}
                >
                  <AnimatedNumber value={stats.noSupplyDays} language={language} />
                </p>
              </div>
              <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
                <p className="text-[11px] text-text-secondary">{t.diary.avgDuration}</p>
                <p className="mt-1 text-xl font-semibold tabular-nums text-text">
                  <AnimatedNumber value={stats.avgDurationMinutes} language={language} />
                  <span className="text-xs font-normal text-text-secondary ml-0.5">
                    {t.diary.minUnit}
                  </span>
                </p>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Diary Form */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="lg:col-span-6 rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-text">{t.diary.formHeading}</h2>
            <ProvenanceBadge provenance="USER_ENTERED" language={language} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1.5 text-xs">
              <span className="font-semibold text-text block">{t.diary.dateLabel}</span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="h-10 w-full rounded-[var(--radius-sm)] border border-hairline bg-bg px-3 text-sm text-text"
              />
            </label>

            <label className="space-y-1.5 text-xs">
              <span className="font-semibold text-text block">{t.diary.zoneLabel}</span>
              <select
                value={zoneId}
                onChange={(e) => {
                  setZoneId(e.target.value);
                  setErrors((prev) => prev.filter((err) => err.field !== 'zoneId'));
                }}
                aria-invalid={hasZoneError}
                className="h-10 w-full rounded-[var(--radius-sm)] border border-hairline bg-bg px-3 text-sm text-text"
              >
                <option value="">{t.report.zonePlaceholder}</option>
                {sortedZones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name[language]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {hasZoneError && (
            <p role="alert" className="text-xs text-status-reported">
              {t.report.errors.required}
            </p>
          )}

          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-text">
              {t.diary.receivedLabel}
            </span>
            <SegmentedControl<'yes' | 'no'>
              value={supplyReceived ? 'yes' : 'no'}
              onChange={(val) => {
                const received = val === 'yes';
                setSupplyReceived(received);
                if (!received) {
                  setPressure('none');
                  setVisualNote('not_checked');
                } else if (pressure === 'none') {
                  setPressure('normal');
                }
              }}
              ariaLabel={t.diary.receivedLabel}
              size="sm"
              fullWidth
              options={[
                { value: 'yes', label: t.diary.receivedYes },
                { value: 'no', label: t.diary.receivedNo },
              ]}
            />
          </div>

          {supplyReceived && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1.5 text-xs">
                  <span className="font-semibold text-text block">
                    {t.diary.arrivalLabel}
                  </span>
                  <input
                    type="time"
                    value={arrivalTime}
                    onChange={(e) => setArrivalTime(e.target.value)}
                    className="h-10 w-full rounded-[var(--radius-sm)] border border-hairline bg-bg px-3 text-sm text-text tabular-nums"
                  />
                </label>

                <label className="space-y-1.5 text-xs">
                  <span className="font-semibold text-text block">
                    {t.diary.durationLabel}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    step={5}
                    value={durationMinutes}
                    onChange={(e) =>
                      setDurationMinutes(
                        Math.max(0, Math.min(1440, Math.floor(Number(e.target.value) || 0))),
                      )
                    }
                    className="h-10 w-full rounded-[var(--radius-sm)] border border-hairline bg-bg px-3 text-sm text-text tabular-nums"
                  />
                </label>
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-text">
                  {t.diary.pressureLabel}
                </span>
                <SegmentedControl<DiaryPressure>
                  value={pressure}
                  onChange={setPressure}
                  ariaLabel={t.diary.pressureLabel}
                  size="sm"
                  fullWidth
                  options={DIARY_PRESSURE_LEVELS.map((p) => ({
                    value: p,
                    label: t.diary.pressures[p],
                  }))}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="diary-visual"
                  className="block text-xs font-semibold text-text"
                >
                  {t.diary.visualLabel}
                </label>
                <select
                  id="diary-visual"
                  value={visualNote}
                  onChange={(e) => setVisualNote(e.target.value as DiaryVisualNote)}
                  className="h-10 w-full rounded-[var(--radius-sm)] border border-hairline bg-bg px-3 text-sm text-text"
                >
                  {DIARY_VISUAL_NOTES.map((v) => (
                    <option key={v} value={v}>
                      {t.diary.visuals[v]}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-status-unconfirmed leading-snug">
                  {t.diary.visualHint}
                </p>
              </div>
            </>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="diary-note" className="font-semibold text-text">
                {t.diary.noteLabel}
              </label>
              <span className="text-[11px] text-text-secondary tabular-nums">
                {formatNumber(MAX_DIARY_NOTE_LENGTH - note.length, language)} {t.report.charsLeft}
              </span>
            </div>
            <textarea
              id="diary-note"
              rows={3}
              maxLength={MAX_DIARY_NOTE_LENGTH}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t.diary.notePlaceholder}
              className="w-full rounded-[var(--radius-sm)] border border-hairline bg-bg px-3 py-2 text-sm text-text placeholder:text-text-secondary/70 resize-y"
            />
          </div>

          <GlassButton type="submit" variant="primary" size="md">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            <span>{t.diary.saveBtn}</span>
          </GlassButton>
        </form>

        {/* Diary Log & Exports */}
        <section className="lg:col-span-6 rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-text">
              {t.diary.listHeading}{' '}
              <span className="text-sm font-normal text-text-secondary tabular-nums">
                ({formatNumber(waterDiary.length, language)})
              </span>
            </h2>
            {waterDiary.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <GlassButton variant="subtle" size="sm" onClick={handleExportJson}>
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.diary.exportJson}</span>
                </GlassButton>
                <GlassButton variant="subtle" size="sm" onClick={handleExportCsv}>
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.diary.exportCsv}</span>
                </GlassButton>
                {confirmClear ? (
                  <>
                    <GlassButton
                      variant="danger"
                      size="sm"
                      onClick={() => {
                        clearAllWaterDiary();
                        setConfirmClear(false);
                        showToast(t.toasts.diaryCleared, 'warning');
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.diary.clearAll}</span>
                    </GlassButton>
                    <GlassButton
                      variant="subtle"
                      size="sm"
                      onClick={() => setConfirmClear(false)}
                    >
                      {t.map.dismiss}
                    </GlassButton>
                  </>
                ) : (
                  <GlassButton
                    variant="subtle"
                    size="sm"
                    onClick={() => setConfirmClear(true)}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </GlassButton>
                )}
              </div>
            )}
          </div>

          {waterDiary.length === 0 ? (
            <div className="rounded-[var(--radius-lg)] border border-dashed border-hairline bg-bg px-6 py-10 text-center space-y-2.5">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-hairline bg-surface text-text-secondary">
                <BookOpen className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="text-sm font-medium text-text">{t.diary.empty}</p>
              <p className="text-xs text-text-secondary max-w-xs mx-auto leading-relaxed">
                {t.diary.emptyHint}
              </p>
            </div>
          ) : (
            <ul className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
              {waterDiary.map((entry) => {
                const zone = zoneMap.get(entry.zoneId);
                return (
                  <li
                    key={entry.id}
                    className="rounded-[var(--radius-lg)] border border-hairline bg-bg p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold tabular-nums text-text">
                            {entry.date}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-[var(--radius-pill)] border px-2 py-0.5 text-[10px] font-medium ${
                              entry.supplyReceived
                                ? 'border-status-restored/35 bg-status-restored-bg text-status-restored'
                                : 'border-status-reported/35 bg-status-reported-bg text-status-reported'
                            }`}
                          >
                            {entry.supplyReceived ? (
                              <Droplet className="h-3 w-3" aria-hidden="true" />
                            ) : (
                              <DropletOff className="h-3 w-3" aria-hidden="true" />
                            )}
                            <span>
                              {entry.supplyReceived ? t.diary.receivedYes : t.diary.receivedNo}
                            </span>
                          </span>
                          <ProvenanceBadge provenance="USER_ENTERED" language={language} />
                        </div>
                        <p className="text-sm font-semibold text-text">
                          {zone ? zone.name[language] : entry.zoneId}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          deleteWaterDiaryEntry(entry.id);
                          showToast(t.toasts.diaryDeleted, 'info');
                        }}
                        aria-label={t.diary.deleteEntry}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:text-status-reported hover:bg-status-reported-bg cursor-pointer shrink-0"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>

                    {entry.supplyReceived && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-text-secondary tabular-nums">
                        {entry.arrivalTime && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {entry.arrivalTime}
                          </span>
                        )}
                        <span>
                          {formatNumber(entry.durationMinutes, language)} {t.diary.minUnit}
                        </span>
                        <span>
                          {t.diary.pressureLabel}: {t.diary.pressures[entry.pressure]}
                        </span>
                        <span>{t.diary.visuals[entry.visualNote]}</span>
                      </div>
                    )}

                    {entry.note && (
                      <p className="text-xs text-text-secondary leading-relaxed whitespace-pre-wrap break-words">
                        {entry.note}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
