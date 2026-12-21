import { AlertTriangle, ClipboardList, Percent } from 'lucide-react';
import type { EvaluationRecord } from '../types/evaluation';

interface KpiSummaryCardsProps {
  allRecords: EvaluationRecord[];
  activeMonth: string;
  selectedCampus: string;
  isLoading: boolean;
}

function getDaysInMonth(monthYear: string): number {
  const [mStr, yStr] = monthYear.split('/');
  const month = Number(mStr);
  const year = Number(yStr);
  if (!month || !year) return 31;
  return new Date(year, month, 0).getDate();
}

function getDayFromRecord(record: EvaluationRecord): number | null {
  if (record.isoDate) {
    const day = Number(record.isoDate.split('-')[2]);
    if (Number.isFinite(day) && day >= 1 && day <= 31) return day;
  }
  if (record.evaluationDate) {
    const day = Number(record.evaluationDate.split('/')[0]);
    if (Number.isFinite(day) && day >= 1 && day <= 31) return day;
  }
  return null;
}

function getWeekBoundsForDay(day: number, daysInMonth: number): [number, number] {
  if (day <= 6) return [1, 6];
  if (day <= 13) return [7, 13];
  if (day <= 20) return [14, 20];
  return [21, daysInMonth];
}

function formatPct(numerator: number, denominator: number): string {
  if (denominator <= 0) return '0.0%';
  return `${((numerator / denominator) * 100).toFixed(1)}%`;
}

export function KpiSummaryCards({
  allRecords,
  activeMonth,
  selectedCampus,
  isLoading,
}: KpiSummaryCardsProps) {
  // Scope breakdown (Ngày mới nhất / Tuần này / Tháng) by selected campus and active month
  const campusScopedRecords =
    selectedCampus !== 'ALL'
      ? allRecords.filter((r) => r.campus === selectedCampus)
      : allRecords;

  const monthRecords = campusScopedRecords.filter((r) => r.month === activeMonth);
  const resolvedMonth =
    monthRecords.length > 0 ? activeMonth : campusScopedRecords[0]?.month || activeMonth;
  const activeMonthRecords =
    monthRecords.length > 0
      ? monthRecords
      : campusScopedRecords.filter((r) => r.month === resolvedMonth);

  const isoDates = activeMonthRecords.map((r) => r.isoDate).filter(Boolean).sort();
  const latestIsoDate = isoDates.length > 0 ? isoDates[isoDates.length - 1] : '';

  const monthShort = resolvedMonth.split('/')[0] || '--';
  const latestDateShort = latestIsoDate
    ? `${latestIsoDate.split('-')[2]}/${latestIsoDate.split('-')[1]}`
    : `--/${monthShort}`;

  const daysInMonth = getDaysInMonth(resolvedMonth);
  const latestDayNum = latestIsoDate ? Number(latestIsoDate.split('-')[2]) : 1;
  const [weekStart, weekEnd] = getWeekBoundsForDay(
    Number.isFinite(latestDayNum) && latestDayNum >= 1 ? latestDayNum : 1,
    daysInMonth
  );
  const weekRangeShort = `${String(weekStart).padStart(2, '0')}/${monthShort}–${String(
    weekEnd
  ).padStart(2, '0')}/${monthShort}`;

  const dayRecords = latestIsoDate
    ? activeMonthRecords.filter((r) => r.isoDate === latestIsoDate)
    : [];
  const weekRecords = activeMonthRecords.filter((r) => {
    const d = getDayFromRecord(r);
    return d !== null && d >= weekStart && d <= weekEnd;
  });

  const dayTotal = dayRecords.length;
  const dayViolations = dayRecords.filter((r) => r.isViolation).length;

  const weekTotal = weekRecords.length;
  const weekViolations = weekRecords.filter((r) => r.isViolation).length;

  const monthTotal = activeMonthRecords.length;
  const monthViolations = activeMonthRecords.filter((r) => r.isViolation).length;

  if (isLoading) {
    return (
      <section aria-labelledby="section-overview" className="space-y-4">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center rounded-md bg-[#165193] px-3 py-1 text-sm font-bold tracking-wide text-white uppercase whitespace-nowrap shrink-0">
            PHẦN 1
          </span>
          <h2
            id="section-overview"
            className="text-base font-bold tracking-wide text-slate-900 uppercase"
          >
            TỔNG QUAN
          </h2>
        </div>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="h-44 animate-pulse rounded-xl border border-slate-200/90 bg-white p-6"
            >
              <div className="h-5 w-36 rounded bg-slate-100" />
              <div className="mt-5 space-y-2.5 border-t border-slate-100 pt-4">
                <div className="h-4 w-full rounded bg-slate-100" />
                <div className="h-4 w-full rounded bg-slate-100" />
                <div className="h-4 w-full rounded bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="section-overview" className="space-y-4">
      <div className="flex items-center gap-2.5">
        <span className="inline-flex items-center rounded-md bg-[#165193] px-3 py-1 text-sm font-bold tracking-wide text-white uppercase whitespace-nowrap shrink-0">
          PHẦN 1
        </span>
        <h2
          id="section-overview"
          className="text-base font-bold tracking-wide text-slate-900 uppercase"
        >
          TỔNG QUAN
        </h2>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        {/* Card 1: Tổng lượt đánh giá */}
        <article className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between gap-4">
            <h3 className="text-base font-bold text-slate-800">Tổng lượt đánh giá</h3>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
              <ClipboardList className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>

          <div className="mt-4 space-y-2 border-t border-slate-100 pt-4 text-sm tabular-nums">
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-600">Ngày {latestDateShort}:</span>
              <span className="font-mono text-slate-600">
                <strong className="text-[15px] font-bold text-slate-900">
                  {dayTotal.toLocaleString('vi-VN')}
                </strong>{' '}
                lượt
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-600">Tuần này ({weekRangeShort}):</span>
              <span className="font-mono text-slate-600">
                <strong className="text-[15px] font-bold text-slate-900">
                  {weekTotal.toLocaleString('vi-VN')}
                </strong>{' '}
                lượt
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-600">Tháng {resolvedMonth}:</span>
              <span className="font-mono text-slate-600">
                <strong className="text-[15px] font-bold text-slate-900">
                  {monthTotal.toLocaleString('vi-VN')}
                </strong>{' '}
                lượt
              </span>
            </div>
          </div>
        </article>

        {/* Card 2: Tổng lượt vi phạm */}
        <article className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between gap-4">
            <h3 className="text-base font-bold text-slate-800">Tổng lượt vi phạm</h3>
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                monthViolations > 0 ? 'bg-rose-50 text-rose-600' : 'bg-slate-100 text-slate-500'
              }`}
            >
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>

          <div className="mt-4 space-y-2 border-t border-slate-100 pt-4 text-sm tabular-nums">
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-600">Ngày {latestDateShort}:</span>
              <span className="font-mono text-slate-600">
                <strong
                  className={`text-[15px] font-bold ${
                    dayViolations > 0 ? 'text-rose-600' : 'text-emerald-700'
                  }`}
                >
                  {dayViolations.toLocaleString('vi-VN')}
                </strong>{' '}
                lượt
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-600">Tuần này ({weekRangeShort}):</span>
              <span className="font-mono text-slate-600">
                <strong
                  className={`text-[15px] font-bold ${
                    weekViolations > 0 ? 'text-rose-600' : 'text-emerald-700'
                  }`}
                >
                  {weekViolations.toLocaleString('vi-VN')}
                </strong>{' '}
                lượt
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-600">Tháng {resolvedMonth}:</span>
              <span className="font-mono text-slate-600">
                <strong
                  className={`text-[15px] font-bold ${
                    monthViolations > 0 ? 'text-rose-600' : 'text-emerald-700'
                  }`}
                >
                  {monthViolations.toLocaleString('vi-VN')}
                </strong>{' '}
                lượt
              </span>
            </div>
          </div>
        </article>

        {/* Card 3: Tỷ lệ vi phạm */}
        <article className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between gap-4">
            <h3 className="text-base font-bold text-slate-800">Tỷ lệ vi phạm</h3>
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                monthTotal > 0 && (monthViolations / monthTotal) * 100 >= 10
                  ? 'bg-rose-50 text-rose-600'
                  : monthViolations > 0
                    ? 'bg-amber-50 text-amber-600'
                    : 'bg-emerald-50 text-emerald-600'
              }`}
            >
              <Percent className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>

          <div className="mt-4 space-y-2 border-t border-slate-100 pt-4 text-sm tabular-nums">
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-600">Ngày {latestDateShort}:</span>
              <span className="font-mono text-slate-600">
                <strong className="text-[15px] font-bold text-slate-900">
                  {formatPct(dayViolations, dayTotal)}
                </strong>{' '}
                ({dayViolations}/{dayTotal} lượt)
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-600">Tuần này ({weekRangeShort}):</span>
              <span className="font-mono text-slate-600">
                <strong className="text-[15px] font-bold text-slate-900">
                  {formatPct(weekViolations, weekTotal)}
                </strong>{' '}
                ({weekViolations}/{weekTotal} lượt)
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-600">Tháng {resolvedMonth}:</span>
              <span className="font-mono text-slate-600">
                <strong className="text-[15px] font-bold text-slate-900">
                  {formatPct(monthViolations, monthTotal)}
                </strong>{' '}
                ({monthViolations}/{monthTotal} lượt)
              </span>
            </div>
          </div>
        </article>
      </div>
    </section>
  );
}
