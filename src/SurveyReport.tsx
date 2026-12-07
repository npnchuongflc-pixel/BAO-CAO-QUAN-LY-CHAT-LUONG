import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { SheetRowItem, FilterState, PeriodReportData, FacilityMetrics, Part1DrilldownState } from './types';
import {
  fetchGoogleSheetData,
  formatDateInput,
  formatMonthKey,
  isDateInRange,
  getDaysBetween,
  calculatePercentile,
  calculateDelta,
  formatDate,
  MIN_RANK_REPLIES
} from './services/sheetService';
import { computePart1Metrics, hasActionableFeedbackText } from './services/zaloPart1Service';
import { FilterPanel, MonthOption } from './components/FilterPanel';
import { KpiGrid } from './components/KpiGrid';
import { DashboardGrid } from './components/DashboardGrid';
import { Part1DrilldownModal } from './components/Part1DrilldownModal';
import { FacilityTable } from './components/FacilityTable';
import { FeedbackTable } from './components/FeedbackTable';

function getCurrentMonthRange(referenceDate = new Date()) {
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();

  return {
    start: formatDateInput(new Date(year, month, 1)),
    end: formatDateInput(new Date(year, month + 1, 0))
  };
}

function getAllTimeDateRange(rows: SheetRowItem[]): { startDate: Date; endDate: Date } {
  let minTs = Infinity;
  let maxTs = -Infinity;
  for (const row of rows) {
    if (row.sentAt) {
      const t = row.sentAt.getTime();
      if (t < minTs) minTs = t;
      if (t > maxTs) maxTs = t;
    }
    if (row.responseAt) {
      const t = row.responseAt.getTime();
      if (t < minTs) minTs = t;
      if (t > maxTs) maxTs = t;
    }
  }
  if (!Number.isFinite(minTs) || !Number.isFinite(maxTs)) {
    const cur = getCurrentMonthRange();
    return {
      startDate: new Date(`${cur.start}T00:00:00`),
      endDate: new Date(`${cur.end}T23:59:59`)
    };
  }
  const minD = new Date(minTs);
  const maxD = new Date(maxTs);
  return {
    startDate: new Date(minD.getFullYear(), minD.getMonth(), minD.getDate(), 0, 0, 0, 0),
    endDate: new Date(maxD.getFullYear(), maxD.getMonth(), maxD.getDate(), 23, 59, 59, 999)
  };
}

interface SurveyReportProps {
  refreshKey: number;
  onSyncStatus: (loading: boolean, time: Date | null) => void;
}

export default function SurveyReport({ refreshKey, onSyncStatus }: SurveyReportProps) {
  const [data, setData] = useState<SheetRowItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');
  const [syncTime, setSyncTime] = useState<Date | null>(null);

  const [filters, setFilters] = useState<FilterState>(() => {
    const currentMonth = getCurrentMonthRange();

    return {
      start: currentMonth.start,
      end: currentMonth.end,
      facility: 'Tất cả',
      subject: 'Tất cả',
      course: 'Tất cả'
    };
  });
  const [sortField, setSortField] = useState<string>('low');
  const [part1Drilldown, setPart1Drilldown] = useState<Part1DrilldownState>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const items = await fetchGoogleSheetData();
      setData(items);
      setSyncTime(new Date());
    } catch (err: any) {
      setError(err instanceof Error ? err.message : 'Không thể tải dữ liệu.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData, refreshKey]);

  useEffect(() => {
    let previousMonthRange = getCurrentMonthRange();

    const refreshCalendarMonth = () => {
      const nextMonthRange = getCurrentMonthRange();
      if (nextMonthRange.start === previousMonthRange.start) return;

      setFilters((currentFilters) => {
        const isStillUsingCurrentMonth =
          currentFilters.start === previousMonthRange.start &&
          currentFilters.end === previousMonthRange.end;

        return isStillUsingCurrentMonth
          ? {
              ...currentFilters,
              start: nextMonthRange.start,
              end: nextMonthRange.end
            }
          : currentFilters;
      });

      previousMonthRange = nextMonthRange;
    };

    const intervalId = window.setInterval(refreshCalendarMonth, 60_000);
    window.addEventListener('focus', refreshCalendarMonth);
    document.addEventListener('visibilitychange', refreshCalendarMonth);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refreshCalendarMonth);
      document.removeEventListener('visibilitychange', refreshCalendarMonth);
    };
  }, []);

  useEffect(() => { onSyncStatus(loading, syncTime); }, [loading, syncTime, onSyncStatus]);

  // Unique filter dropdown options
  const filterOptions = useMemo(() => {
    const facilities = (Array.from(new Set(data.map((e) => e.facility).filter(Boolean))) as string[]).sort((a, b) =>
      a.localeCompare(b, 'vi')
    );
    const subjects = (Array.from(new Set(data.map((e) => e.subject).filter(Boolean))) as string[]).sort((a, b) =>
      a.localeCompare(b, 'vi')
    );
    const courses = (Array.from(new Set(data.map((e) => e.course).filter(Boolean))) as string[]).sort((a, b) =>
      a.localeCompare(b, 'vi')
    );
    return { facilities, subjects, courses };
  }, [data]);

  const latestDate = useMemo(() => {
    let latest = -Infinity;
    for (const row of data) {
      if (row.sentAt) latest = Math.max(latest, row.sentAt.getTime());
      if (row.responseAt) latest = Math.max(latest, row.responseAt.getTime());
    }
    return Number.isFinite(latest) ? new Date(latest) : null;
  }, [data]);

  const monthOptions = useMemo<MonthOption[]>(() => {
    const keys = new Set<string>();
    const addDateMonth = (d: Date | null) => {
      if (!d) return;
      keys.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    };
    const now = new Date();
    addDateMonth(now);
    addDateMonth(new Date(now.getFullYear(), now.getMonth() - 1, 1));
    for (const row of data) {
      addDateMonth(row.sentAt);
      addDateMonth(row.responseAt);
    }
    if (filters.start && /^\d{4}-\d{2}/.test(filters.start)) {
      keys.add(filters.start.slice(0, 7));
    }

    return Array.from(keys)
      .sort((a, b) => b.localeCompare(a))
      .map((key) => {
        const [yStr, mStr] = key.split('-');
        const year = Number(yStr);
        const month = Number(mStr);
        const range = getCurrentMonthRange(new Date(year, month - 1, 1));
        return {
          value: key,
          label: `Tháng ${mStr}/${yStr}`,
          start: range.start,
          end: range.end
        };
      });
  }, [data, filters.start]);

  const selectedMonthKey = useMemo(() => {
    if (filters.start === 'all' || filters.end === 'all') return 'all';
    const matched = monthOptions.find((m) => m.start === filters.start && m.end === filters.end);
    if (matched) return matched.value;
    return 'custom';
  }, [filters.start, filters.end, monthOptions]);

  const handleSelectMonth = useCallback((monthKey: string) => {
    if (monthKey === 'all') {
      setFilters((prev) => ({
        ...prev,
        start: 'all',
        end: 'all'
      }));
      return;
    }
    const [yStr, mStr] = monthKey.split('-');
    const year = Number(yStr);
    const month = Number(mStr);
    if (!Number.isFinite(year) || !Number.isFinite(month)) return;
    const range = getCurrentMonthRange(new Date(year, month - 1, 1));
    setFilters((prev) => ({
      ...prev,
      start: range.start,
      end: range.end
    }));
  }, []);

  const handlePresetMonth = useCallback((preset: 'current' | 'previous' | 'all') => {
    if (preset === 'all') {
      setFilters((prev) => ({
        ...prev,
        start: 'all',
        end: 'all'
      }));
      return;
    }
    const anchor = new Date();
    const target =
      preset === 'previous'
        ? new Date(anchor.getFullYear(), anchor.getMonth() - 1, 1)
        : new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const range = getCurrentMonthRange(target);
    setFilters((prev) => ({
      ...prev,
      start: range.start,
      end: range.end
    }));
  }, []);

  const handleResetFilters = useCallback(() => {
    const currentMonth = getCurrentMonthRange();

    setFilters((prev) => ({
      ...prev,
      start: currentMonth.start,
      end: currentMonth.end,
      facility: 'Tất cả',
      subject: 'Tất cả',
      course: 'Tất cả'
    }));
  }, []);

  // Main Report Computation
  const reportData = useMemo<PeriodReportData | null>(() => {
    if (!filters.start || !filters.end) return null;

    const isAllTime = filters.start === 'all' || filters.end === 'all';
    const allRange = isAllTime ? getAllTimeDateRange(data) : null;
    const startDate = allRange ? allRange.startDate : new Date(`${filters.start}T00:00:00`);
    const endDate = allRange ? allRange.endDate : new Date(`${filters.end}T23:59:59.999`);

    // Match facility, subject, course
    const scopedRows = data.filter(
      (e) =>
        (filters.facility === 'Tất cả' || e.facility === filters.facility) &&
        (filters.subject === 'Tất cả' || e.subject === filters.subject) &&
        (filters.course === 'Tất cả' || e.course === filters.course)
    );

    // Current period metrics
    const sentInPeriod = isAllTime
      ? scopedRows.filter((e) => e.sentAt != null)
      : scopedRows.filter((e) => isDateInRange(e.sentAt, startDate, endDate));
    const repliesInPeriod = isAllTime
      ? scopedRows.filter((e) => e.rating != null)
      : scopedRows.filter(
          (e) => e.rating != null && isDateInRange(e.responseAt, startDate, endDate)
        );
    const cohortReplies = sentInPeriod.filter((e) => e.rating != null);
    const lowReplies = repliesInPeriod.filter((e) => (e.rating ?? 5) <= 3);

    const avgRating = repliesInPeriod.length
      ? repliesInPeriod.reduce((sum, e) => sum + (e.rating ?? 0), 0) / repliesInPeriod.length
      : null;

    const legacyRate = sentInPeriod.length
      ? repliesInPeriod.length / sentInPeriod.length
      : null;

    const cohortRate = sentInPeriod.length
      ? cohortReplies.length / sentInPeriod.length
      : null;

    const fiveStarCount = repliesInPeriod.filter((e) => e.rating === 5).length;
    const ratingCounts = [1, 2, 3, 4, 5].map(
      (stars) => repliesInPeriod.filter((e) => e.rating === stars).length
    );

    // Prior period delta calculation
    const daysInPeriod = getDaysBetween(startDate, endDate);
    const prevEndDate = new Date(startDate.getTime() - 1);
    const prevStartDate = new Date(prevEndDate.getTime() - (daysInPeriod - 1) * 86400000);

    const prevSent = isAllTime
      ? []
      : scopedRows.filter((e) => isDateInRange(e.sentAt, prevStartDate, prevEndDate));
    const prevReplies = isAllTime
      ? []
      : scopedRows.filter(
          (e) => e.rating != null && isDateInRange(e.responseAt, prevStartDate, prevEndDate)
        );
    const prevAvg = prevReplies.length
      ? prevReplies.reduce((sum, e) => sum + (e.rating ?? 0), 0) / prevReplies.length
      : 0;
    const prevRate = prevSent.length ? prevReplies.length / prevSent.length : 0;

    // Day timeline map
    const dayMap = new Map<string, { key: string; label: string; sent: number; replies: number }>();
    for (let cur = new Date(startDate); cur <= endDate; cur.setDate(cur.getDate() + 1)) {
      const key = formatDateInput(cur);
      const pad = (n: number) => String(n).padStart(2, '0');
      dayMap.set(key, {
        key,
        label: `${pad(cur.getDate())}/${pad(cur.getMonth() + 1)}`,
        sent: 0,
        replies: 0
      });
    }

    sentInPeriod.forEach((e) => {
      if (e.sentAt) {
        const item = dayMap.get(formatDateInput(e.sentAt));
        if (item) item.sent++;
      }
    });

    repliesInPeriod.forEach((e) => {
      if (e.responseAt) {
        const item = dayMap.get(formatDateInput(e.responseAt));
        if (item) item.replies++;
      }
    });

    // Facility aggregation
    const allFacilityNames = [
      ...new Set([...sentInPeriod.map((e) => e.facility), ...repliesInPeriod.map((e) => e.facility)])
    ];

    const groupByFacility = (rows: SheetRowItem[]) => {
      const groups = new Map<string, SheetRowItem[]>();
      for (const row of rows) {
        const group = groups.get(row.facility);
        if (group) group.push(row);
        else groups.set(row.facility, [row]);
      }
      return groups;
    };
    const sentByFacility = groupByFacility(sentInPeriod);
    const repliesByFacility = groupByFacility(repliesInPeriod);
    const facilityList: FacilityMetrics[] = allFacilityNames.map((fac) => {
      const fSent = sentByFacility.get(fac) ?? [];
      const fReplies = repliesByFacility.get(fac) ?? [];
      const fCohort = fSent.filter((t) => t.rating != null);

      const fRate = fSent.length ? fReplies.length / fSent.length : null;
      const fCohortRate = fSent.length ? fCohort.length / fSent.length : null;

      const dist = [1, 2, 3, 4, 5].map((stars) => fReplies.filter((t) => t.rating === stars).length);
      const distSum = dist.reduce((s, c) => s + c, 0);
      const scoreSum = dist.reduce((s, c, i) => s + c * (i + 1), 0);
      const score = distSum ? scoreSum / distSum : null;
      const low = dist[0] + dist[1] + dist[2];

      const rankDist = [1, 2, 3, 4, 5].map(
        (stars) => fCohort.filter((t) => t.rating === stars).length
      );
      const rankReplies = fCohort.length;
      const rankScoreSum = rankDist.reduce((s, c, i) => s + c * (i + 1), 0);
      const rankScore = rankReplies ? rankScoreSum / rankReplies : null;
      const rankLow = rankDist[0] + rankDist[1] + rankDist[2];

      const rankEligible = rankReplies >= MIN_RANK_REPLIES;
      const status: 'Tốt' | 'Theo dõi' | 'Cần xử lý' =
        rankLow > 0 || (fCohortRate ?? 1) < 0.1
          ? 'Cần xử lý'
          : (fCohortRate ?? 1) < 0.2 || (rankScore ?? 5) < 4.7
          ? 'Theo dõi'
          : 'Tốt';

      return {
        facility: fac,
        sent: fSent.length,
        replies: fReplies.length,
        cohort: rankReplies,
        rate: fRate,
        cohortRate: fCohortRate,
        score,
        dist,
        low,
        status,
        rankEligible,
        rankReplies,
        rankRate: fCohortRate,
        rankScore,
        rankDist,
        rankLow
      };
    });

    // Score & ranking calculation formula
    const sentActiveFacilities = facilityList.filter((f) => f.sent > 0);
    const p90Replies = Math.max(
      1,
      calculatePercentile(sentActiveFacilities.map((f) => f.rankReplies), 0.9)
    );
    const p90Rate = Math.max(
      0.01,
      calculatePercentile(sentActiveFacilities.map((f) => f.rankRate ?? 0), 0.9)
    );

    const totalSystemDist = facilityList.reduce(
      (acc, f) => acc.map((sum, i) => sum + f.rankDist[i]),
      [0, 0, 0, 0, 0]
    );
    const totalSystemSum = totalSystemDist.reduce((acc, c) => acc + c, 0);
    const systemWeights = totalSystemDist.map((c) => (totalSystemSum ? c / totalSystemSum : 0.2));

    const scoredFacilities: FacilityMetrics[] = facilityList.map((fac) => {
      const adjustedStars = fac.rankDist.map(
        (cnt, i) => (cnt + 10 * systemWeights[i]) / (fac.rankReplies + 10)
      );
      const normReplies = Math.min(1, Math.log1p(fac.rankReplies) / Math.log1p(p90Replies));
      const normRate = Math.min(1, (fac.rankRate ?? 0) / p90Rate);
      const responseEffectiveness = 0.8 * normReplies + 0.2 * normRate;

      const rawPerformance =
        55 * responseEffectiveness +
        30 * adjustedStars[4] +
        15 * adjustedStars[3] -
        5 * adjustedStars[2] -
        20 * adjustedStars[1] -
        45 * adjustedStars[0];

      const performanceScore = fac.rankReplies
        ? Math.max(0, Math.min(100, (rawPerformance / 85) * 100))
        : null;

      return {
        ...fac,
        performanceScore,
        responseEffectiveness,
        adjustedStarRates: adjustedStars
      };
    });

    // Assign rank positions to eligible facilities
    const rankedEligible = [...scoredFacilities]
      .filter((f) => f.rankEligible)
      .sort(
        (a, b) =>
          (b.performanceScore ?? -1) - (a.performanceScore ?? -1) ||
          b.rankReplies - a.rankReplies ||
          b.rankDist[4] - a.rankDist[4] ||
          a.rankDist[0] - b.rankDist[0] ||
          (b.rankRate ?? -1) - (a.rankRate ?? -1) ||
          a.facility.localeCompare(b.facility, 'vi')
      );

    const rankMap = new Map<string, number>(rankedEligible.map((f, idx) => [f.facility, idx + 1]));

    const finalFacilities: FacilityMetrics[] = scoredFacilities.map((f) => ({
      ...f,
      rank: rankMap.get(f.facility) ?? null
    }));

    // Apply sorting to table
    finalFacilities.sort((a, b) => {
      if (sortField === 'rate') {
        return (b.rankRate ?? -1) - (a.rankRate ?? -1) || (a.rank ?? 9999) - (b.rank ?? 9999);
      }
      if (sortField === 'score') {
        return (b.rankScore ?? -1) - (a.rankScore ?? -1) || (a.rank ?? 9999) - (b.rank ?? 9999);
      }
      if (sortField === 'low') {
        return b.low - a.low || b.rankLow - a.rankLow || (a.rank ?? 9999) - (b.rank ?? 9999);
      }
      if (sortField === 'replies') {
        return b.rankReplies - a.rankReplies || (a.rank ?? 9999) - (b.rank ?? 9999);
      }
      // 'performance' (default)
      return (b.performanceScore ?? -1) - (a.performanceScore ?? -1) || (a.rank ?? 9999) - (b.rank ?? 9999);
    });

    // 12-Month Trend Aggregation
    const monthMap = new Map<string, { label: string; sent: number; replies: number }>();
    const anchorMonth = new Date(endDate.getFullYear(), endDate.getMonth(), 1);

    for (let i = 11; i >= 0; i--) {
      const curMonth = new Date(anchorMonth.getFullYear(), anchorMonth.getMonth() - i, 1);
      const key = formatMonthKey(curMonth);
      const pad = (n: number) => String(n).padStart(2, '0');
      monthMap.set(key, {
        label: `${pad(curMonth.getMonth() + 1)}/${String(curMonth.getFullYear()).slice(-2)}`,
        sent: 0,
        replies: 0
      });
    }

    scopedRows.forEach((e) => {
      if (e.sentAt) {
        const item = monthMap.get(formatMonthKey(e.sentAt));
        if (item) item.sent++;
      }
      if (e.rating && e.responseAt) {
        const item = monthMap.get(formatMonthKey(e.responseAt));
        if (item) item.replies++;
      }
    });

    const months = [...monthMap.values()].map((m) => ({
      ...m,
      rate: m.sent ? m.replies / m.sent : null
    }));

    // Feedback verification list: chịu sự điều khiển của toàn bộ bộ lọc (Thời gian, Cơ sở, Môn học, Loại khảo sát)
    // Chỉ giữ đánh giá 1-3★ và nhận xét 4-5★ có ý phàn nàn / góp ý
    const feedbackReplies = isAllTime
      ? scopedRows.filter((e) => e.rating != null)
      : scopedRows.filter(
          (e) => e.rating != null && isDateInRange(e.responseAt ?? e.sentAt, startDate, endDate)
        );
    const feedbackList = feedbackReplies
      .filter((e) => (e.rating != null && e.rating <= 3) || hasActionableFeedbackText(e))
      .sort(
        (a, b) =>
          ((b.responseAt ?? b.sentAt)?.getTime() ?? 0) -
          ((a.responseAt ?? a.sentAt)?.getTime() ?? 0)
      );

    // Response latency
    const delays = cohortReplies
      .map((e) =>
        e.sentAt && e.responseAt ? (e.responseAt.getTime() - e.sentAt.getTime()) / 3600000 : null
      )
      .filter((v): v is number => v != null && v >= 0)
      .sort((a, b) => a - b);

    const medianDelay = delays.length ? delays[Math.floor((delays.length - 1) / 2)] : null;
    const within24 = delays.length ? delays.filter((h) => h <= 24).length / delays.length : null;

    // Phân loại lượt phản hồi theo kỳ: Giữa kỳ (Giữa khóa) và Cuối kỳ (Cuối khóa)
    const midTermRepliesCount = repliesInPeriod.filter((e) =>
      (e.course || '').toLowerCase().includes('giữa')
    ).length;
    const finalTermRepliesCount = repliesInPeriod.filter((e) =>
      (e.course || '').toLowerCase().includes('cuối')
    ).length;

    return {
      start: startDate,
      end: endDate,
      sent: sentInPeriod,
      replies: repliesInPeriod,
      cohortReplies,
      low: lowReplies,
      avg: avgRating,
      legacyRate,
      cohortRate,
      fiveStar: fiveStarCount,
      ratingCounts,
      dayPoints: [...dayMap.values()],
      facilities: finalFacilities,
      months,
      feedback: feedbackList,
      medianDelay,
      within24,
      midTermRepliesCount,
      finalTermRepliesCount,
      delta: {
        sent: calculateDelta(sentInPeriod.length, prevSent.length),
        replies: calculateDelta(repliesInPeriod.length, prevReplies.length),
        rate: legacyRate == null ? null : legacyRate - prevRate,
        avg: avgRating == null ? null : avgRating - prevAvg
      }
    };
  }, [data, filters, sortField]);

  // Phần 1 – Chỉ số tổng quan & 3 biểu đồ phân tích
  const part1Metrics = useMemo(() => {
    if (!filters.start || !filters.end) return null;

    const isAllTime = filters.start === 'all' || filters.end === 'all';
    const allRange = isAllTime ? getAllTimeDateRange(data) : null;
    const startDate = allRange ? allRange.startDate : new Date(`${filters.start}T00:00:00`);
    const endDate = allRange ? allRange.endDate : new Date(`${filters.end}T23:59:59`);

    const scopedRows = data.filter(
      (e) =>
        (filters.facility === 'Tất cả' || e.facility === filters.facility) &&
        (filters.subject === 'Tất cả' || e.subject === filters.subject) &&
        (filters.course === 'Tất cả' || e.course === filters.course)
    );

    return computePart1Metrics(scopedRows, startDate, endDate, new Date(), { isAllTime });
  }, [data, filters]);

  const selectedPeriodLabel = useMemo(() => {
    if (selectedMonthKey === 'all') return 'Toàn bộ thời gian';
    if (selectedMonthKey === 'custom') {
      const fmtYmd = (s: string) => {
        const p = s.split('-');
        return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s;
      };
      return `Từ ${fmtYmd(filters.start)} đến ${fmtYmd(filters.end)}`;
    }
    return monthOptions.find((m) => m.value === selectedMonthKey)?.label || selectedMonthKey;
  }, [selectedMonthKey, monthOptions, filters.start, filters.end]);

  const activeFilterSummary = useMemo(() => {
    const facLabel = filters.facility === 'Tất cả' ? 'Tất cả cơ sở' : `Cơ sở ${filters.facility}`;
    const subLabel = filters.subject === 'Tất cả' ? 'Tất cả môn' : `Môn ${filters.subject}`;
    const courseLabel = filters.course === 'Tất cả' ? 'Giữa khóa & Cuối khóa' : filters.course;
    return `${selectedPeriodLabel} · ${facLabel} · ${subLabel} · ${courseLabel}`;
  }, [selectedPeriodLabel, filters.facility, filters.subject, filters.course]);

  // CSV Export Handler
  const handleExportCsv = useCallback(() => {
    if (!reportData) return;
    const header = [
      'Ngày phản hồi',
      'Học viên',
      'Cơ sở',
      'Môn học',
      'Khóa học',
      'Rating',
      'Phản hồi chi tiết'
    ];

    const rows = reportData.replies.map((item) => [
      formatDate(item.responseAt, true),
      item.student,
      item.facility,
      item.subject,
      item.course,
      String(item.rating ?? ''),
      item.detail
    ]);

    const csvContent =
      '\uFEFF' +
      [header, ...rows]
        .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','))
        .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download =
      filters.start === 'all' || filters.end === 'all'
        ? 'bao-cao-zalo-toan-bo-thoi-gian.csv'
        : `bao-cao-zalo-${filters.start}-${filters.end}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }, [reportData, filters]);

  return (
            <section className="zalo-dashboard" aria-label="Báo cáo ZALO OA">
              <FilterPanel
                filters={filters}
                onFilterChange={(updates) => setFilters((prev) => ({ ...prev, ...updates }))}
                onSelectMonth={handleSelectMonth}
                onPresetMonth={handlePresetMonth}
                onReset={handleResetFilters}
                monthOptions={monthOptions}
                selectedMonthKey={selectedMonthKey}
                facilities={filterOptions.facilities}
                subjects={filterOptions.subjects}
                courses={filterOptions.courses}
              />

              {error && (
                <section className="error-banner">
                  <strong>Chưa tải được dữ liệu:</strong> {error}{' '}
                  <button onClick={loadData}>Thử lại</button>
                </section>
              )}

              {loading && data.length === 0 ? (
                <section className="mx-[var(--page-gutter)] mb-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div
                      key={i}
                      className="h-[178px] rounded-xl border border-[#DCE6ED] bg-white animate-pulse"
                    />
                  ))}
                </section>
              ) : (
                reportData &&
                part1Metrics && (
                  <>
                    <div
                      className="zalo-metric-section rounded-2xl border border-[#CFE0ED] bg-[#EAF2F9] p-4 sm:p-5 space-y-4"
                      aria-label="Phần 1 - Chỉ số tổng quan và phân tích trực quan"
                    >
                      <KpiGrid
                        metrics={part1Metrics}
                        onSelectKpi={(kpiId) => setPart1Drilldown({ kind: 'kpi', kpiId })}
                      />
                      <DashboardGrid
                        metrics={part1Metrics}
                        onSelectStar={(stars) => setPart1Drilldown({ kind: 'star', stars })}
                        onSelectIssue={(categoryKey) =>
                          setPart1Drilldown({ kind: 'issue', categoryKey })
                        }
                      />
                    </div>
                    <Part1DrilldownModal
                      drilldown={part1Drilldown}
                      metrics={part1Metrics}
                      onClose={() => setPart1Drilldown(null)}
                    />
                    <FacilityTable
                      facilities={reportData.facilities}
                      replies={reportData.replies}
                      sortField={sortField}
                      onSortChange={setSortField}
                    />
                    <FeedbackTable
                      feedback={reportData.feedback}
                      periodKey={selectedMonthKey}
                      periodLabel={selectedPeriodLabel}
                      selectedMonthKey={selectedMonthKey}
                      filterSummary={activeFilterSummary}
                      onExportCsv={handleExportCsv}
                      onRefresh={loadData}
                    />
                  </>
                )
              )}
            </section>
  );
}
