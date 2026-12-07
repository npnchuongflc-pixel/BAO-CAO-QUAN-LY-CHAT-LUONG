import {
  TeachingAuditItem,
  TeachingViolationHandlingStatus,
  TeachingViolationResolutionRecord,
} from '../types';
import { getWeekOfMonthFromDate } from './teachingSheetService';
import { parseDate } from './sheetService';

export const TEACHING_HANDLING_METHODS = [
  'Nhắc nhở qua Zalo',
  'Trao đổi trực tiếp',
  'Đào tạo lại',
  'Họp online 1-1',
  'Họp offline 1-1',
  'Cảnh cáo / Kỷ luật',
] as const;

const STORAGE_TEACHING_RESOLUTIONS_KEY = 'teaching_violation_resolutions_v1';

export function formatVietnamTimestamp(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
}

export function loadLocalTeachingResolutions(): Map<string, TeachingViolationResolutionRecord> {
  const map = new Map<string, TeachingViolationResolutionRecord>();
  try {
    const raw = localStorage.getItem(STORAGE_TEACHING_RESOLUTIONS_KEY);
    if (!raw) return map;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      parsed.forEach((rec) => {
        if (rec && rec.recordKey) {
          map.set(rec.recordKey, rec);
        }
      });
    } else if (parsed && typeof parsed === 'object') {
      Object.values(parsed).forEach((rec: any) => {
        if (rec && rec.recordKey) {
          map.set(rec.recordKey, rec);
        }
      });
    }
  } catch {
    // Ignore storage read errors
  }
  return map;
}

export function saveLocalTeachingResolutions(map: Map<string, TeachingViolationResolutionRecord>): void {
  try {
    const obj: Record<string, TeachingViolationResolutionRecord> = {};
    map.forEach((v, k) => {
      obj[k] = v;
    });
    localStorage.setItem(STORAGE_TEACHING_RESOLUTIONS_KEY, JSON.stringify(obj));
  } catch {
    // Ignore storage write errors
  }
}

export async function fetchTeachingResolutions(): Promise<Map<string, TeachingViolationResolutionRecord>> {
  const localMap = loadLocalTeachingResolutions();
  try {
    const resp = await fetch(`/api/teaching-violation-resolutions?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!resp.ok) return localMap;
    const json = await resp.json().catch(() => null);
    if (json?.success && Array.isArray(json.records)) {
      const merged = new Map(localMap);
      json.records.forEach((rec: TeachingViolationResolutionRecord) => {
        if (rec && rec.recordKey) {
          const prev = merged.get(rec.recordKey);
          if (!prev || (rec.updatedAt || '') >= (prev.updatedAt || '')) {
            merged.set(rec.recordKey, rec);
          }
        }
      });
      saveLocalTeachingResolutions(merged);
      return merged;
    }
  } catch {
    // Static environment fallback
  }
  return localMap;
}

export async function saveTeachingResolution(
  record: TeachingViolationResolutionRecord
): Promise<TeachingViolationResolutionRecord> {
  const localMap = loadLocalTeachingResolutions();
  localMap.set(record.recordKey, record);
  saveLocalTeachingResolutions(localMap);

  try {
    const resp = await fetch('/api/teaching-violation-resolutions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'upsert', record }),
    });
    if (resp.ok) {
      const json = await resp.json().catch(() => null);
      if (json?.success && json.record) {
        localMap.set(json.record.recordKey, json.record);
        saveLocalTeachingResolutions(localMap);
        return json.record;
      }
    }
  } catch {
    // Saved locally even if server route unreachable
  }
  return record;
}

export interface TeacherRecurrenceItem {
  teacherName: string;
  teacherRank: string;
  subject: string;
  facilities: string[];
  totalAudits: number;
  violationCount: number;
  reViolationCount: number;
  severeCount: number;
  handledCount: number;
  pendingCount: number;
  inProgressCount: number;
  violationRate: number;
  weeksAffected: number[];
  repeatedCategories: Array<{ category: string; count: number }>;
  topCategory: string;
  latestDateStr: string;
  isRepeat: boolean;
  isSameCategoryRepeat: boolean;
}

export interface FacilityRecurrenceItem {
  facility: string;
  totalAudits: number;
  violationCount: number;
  severeCount: number;
  handledCount: number;
  pendingCount: number;
  violationRate: number;
  weeksAffected: number[];
  violatingTeachersCount: number;
  repeatTeachersCount: number;
  topCategory: string;
  isRepeat: boolean;
}

export interface WeekAggregationItem {
  weekNumber: 1 | 2 | 3 | 4;
  label: string;
  dayRange: string;
  totalAudits: number;
  totalShifts: number;
  violationCount: number;
  severeCount: number;
  handledCount: number;
  inProgressCount: number;
  pendingCount: number;
  violationRate: number;
  handledRate: number;
}

export interface Part3CameraAnalytics {
  totalViolations: number;
  handledCount: number;
  inProgressCount: number;
  pendingCount: number;
  handledRate: number;
  severeCount: number;
  severeHandledCount: number;
  avgProcessingDays: number | null;
  timedCount: number;
  totalDiffDays: number;
  methodChosenTotal: number;
  methodBreakdown: Array<{
    method: string;
    count: number;
    percent: number;
  }>;
  recurrence: {
    totalViolatingTeachers: number;
    repeatTeacherCount: number;
    nonRepeatTeacherCount: number;
    repeatTeacherRate: number;
    nonRepeatTeacherRate: number;
    totalTeacherRepeatEvents: number;
    sameCategoryRepeatTeachersCount: number;
    totalViolatingFacilities: number;
    repeatFacilityCount: number;
    repeatFacilityRate: number;
    topRepeatCategory: { category: string; count: number; percent: number } | null;
    topViolationWeekday: { label: string; count: number } | null;
  };
  teacherRecurrenceList: TeacherRecurrenceItem[];
  facilityRecurrenceList: FacilityRecurrenceItem[];
  byWeek: WeekAggregationItem[];
  byCategory: Array<{
    category: string;
    count: number;
    percent: number;
    severeCount: number;
    handledCount: number;
    pendingCount: number;
    repeatTeachersCount: number;
  }>;
}

export function computePart3CameraAnalytics(
  scopedItems: TeachingAuditItem[],
  resolutions: Map<string, TeachingViolationResolutionRecord>
): Part3CameraAnalytics {
  const violations = scopedItems.filter((i) => i.result === 'Vi phạm');
  const totalViolations = violations.length;

  let handledCount = 0;
  let inProgressCount = 0;
  let pendingCount = 0;
  let severeCount = 0;
  let severeHandledCount = 0;
  let totalDiffDays = 0;
  let timedCount = 0;
  let methodChosenTotal = 0;

  const methodCountMap = new Map<string, number>();
  TEACHING_HANDLING_METHODS.forEach((m) => methodCountMap.set(m, 0));

  const weekMap = new Map<
    1 | 2 | 3 | 4,
    {
      weekNumber: 1 | 2 | 3 | 4;
      label: string;
      dayRange: string;
      totalAudits: number;
      totalShifts: number;
      violationCount: number;
      severeCount: number;
      handledCount: number;
      inProgressCount: number;
      pendingCount: number;
    }
  >([
    [1, { weekNumber: 1, label: 'Tuần 1', dayRange: 'Ngày 01 – 08', totalAudits: 0, totalShifts: 0, violationCount: 0, severeCount: 0, handledCount: 0, inProgressCount: 0, pendingCount: 0 }],
    [2, { weekNumber: 2, label: 'Tuần 2', dayRange: 'Ngày 09 – 15', totalAudits: 0, totalShifts: 0, violationCount: 0, severeCount: 0, handledCount: 0, inProgressCount: 0, pendingCount: 0 }],
    [3, { weekNumber: 3, label: 'Tuần 3', dayRange: 'Ngày 16 – 22', totalAudits: 0, totalShifts: 0, violationCount: 0, severeCount: 0, handledCount: 0, inProgressCount: 0, pendingCount: 0 }],
    [4, { weekNumber: 4, label: 'Tuần 4', dayRange: 'Ngày 23 – Cuối tháng', totalAudits: 0, totalShifts: 0, violationCount: 0, severeCount: 0, handledCount: 0, inProgressCount: 0, pendingCount: 0 }],
  ]);

  const teacherAuditCountMap = new Map<string, number>();
  const facilityAuditCountMap = new Map<string, number>();

  scopedItems.forEach((item) => {
    const tName = item.teacherName?.trim();
    if (tName) teacherAuditCountMap.set(tName, (teacherAuditCountMap.get(tName) || 0) + 1);
    const fac = item.facility?.trim();
    if (fac) facilityAuditCountMap.set(fac, (facilityAuditCountMap.get(fac) || 0) + 1);

    const w = getWeekOfMonthFromDate(item.date);
    const wb = weekMap.get(w)!;
    wb.totalAudits += 1;
    wb.totalShifts += item.shiftCount || 0;
  });

  const teacherMap = new Map<
    string,
    {
      teacherName: string;
      teacherRank: string;
      subject: string;
      facilities: Set<string>;
      violationCount: number;
      severeCount: number;
      handledCount: number;
      inProgressCount: number;
      pendingCount: number;
      weeks: Set<number>;
      categories: Map<string, number>;
      latestDateMs: number;
      latestDateStr: string;
    }
  >();

  const facilityMap = new Map<
    string,
    {
      facility: string;
      violationCount: number;
      severeCount: number;
      handledCount: number;
      inProgressCount: number;
      pendingCount: number;
      weeks: Set<number>;
      teachers: Map<string, number>;
      categories: Map<string, number>;
    }
  >();

  const categoryMap = new Map<
    string,
    {
      category: string;
      count: number;
      severeCount: number;
      handledCount: number;
      pendingCount: number;
      teachers: Map<string, number>;
    }
  >();

  const weekdayCountMap = new Map<string, number>();

  violations.forEach((item) => {
    const resRec = resolutions.get(item.recordKey);
    const effectiveStatus: TeachingViolationHandlingStatus =
      (resRec?.status as TeachingViolationHandlingStatus) ||
      (item.status === 'Đã xử lý'
        ? 'Đã xử lý'
        : item.status === 'Đang xử lý'
          ? 'Đang xử lý'
          : 'Chưa xử lý');
    const method = (resRec?.handlingMethod || item.emailSent || '').trim();
    const resolvedAtStr = (resRec?.resolvedAt || item.resolutionDateStr || '').trim();

    if (effectiveStatus === 'Đã xử lý') {
      handledCount++;
    } else if (effectiveStatus === 'Đang xử lý') {
      inProgressCount++;
    } else {
      pendingCount++;
    }

    if (item.isSevere) {
      severeCount++;
      if (effectiveStatus === 'Đã xử lý') severeHandledCount++;
    }

    if (method) {
      methodChosenTotal++;
      methodCountMap.set(method, (methodCountMap.get(method) || 0) + 1);
    }

    if (effectiveStatus === 'Đã xử lý' && resolvedAtStr && item.date) {
      const resolvedDatePart = resolvedAtStr.split(' ')[0];
      const resolvedDate = parseDate(resolvedDatePart);
      if (resolvedDate && !isNaN(resolvedDate.getTime())) {
        const diffDays = Math.max(
          0,
          Math.round((resolvedDate.getTime() - item.date.getTime()) / 86_400_000)
        );
        totalDiffDays += diffDays;
        timedCount++;
      }
    }

    const w = getWeekOfMonthFromDate(item.date);
    const wb = weekMap.get(w)!;
    wb.violationCount += 1;
    if (item.isSevere) wb.severeCount += 1;
    if (effectiveStatus === 'Đã xử lý') wb.handledCount += 1;
    else if (effectiveStatus === 'Đang xử lý') wb.inProgressCount += 1;
    else wb.pendingCount += 1;

    if (item.dayOfWeek && item.dayOfWeek !== 'Chưa rõ') {
      weekdayCountMap.set(item.dayOfWeek, (weekdayCountMap.get(item.dayOfWeek) || 0) + 1);
    }

    const cat = item.violationCategory || item.violationName || 'Khác';
    const tName = item.teacherName?.trim() || 'Chưa rõ';
    const fac = item.facility?.trim() || 'Chưa xác định';

    if (!teacherMap.has(tName)) {
      teacherMap.set(tName, {
        teacherName: tName,
        teacherRank: item.teacherRank,
        subject: item.subject,
        facilities: new Set(),
        violationCount: 0,
        severeCount: 0,
        handledCount: 0,
        inProgressCount: 0,
        pendingCount: 0,
        weeks: new Set(),
        categories: new Map(),
        latestDateMs: 0,
        latestDateStr: '',
      });
    }
    const tEntry = teacherMap.get(tName)!;
    tEntry.facilities.add(fac);
    tEntry.violationCount += 1;
    if (item.isSevere) tEntry.severeCount += 1;
    if (effectiveStatus === 'Đã xử lý') tEntry.handledCount += 1;
    else if (effectiveStatus === 'Đang xử lý') tEntry.inProgressCount += 1;
    else tEntry.pendingCount += 1;
    tEntry.weeks.add(w);
    tEntry.categories.set(cat, (tEntry.categories.get(cat) || 0) + 1);
    const itemMs = item.date && !isNaN(item.date.getTime()) ? item.date.getTime() : 0;
    if (itemMs >= tEntry.latestDateMs) {
      tEntry.latestDateMs = itemMs;
      tEntry.latestDateStr = item.dateStr;
    }

    if (!facilityMap.has(fac)) {
      facilityMap.set(fac, {
        facility: fac,
        violationCount: 0,
        severeCount: 0,
        handledCount: 0,
        inProgressCount: 0,
        pendingCount: 0,
        weeks: new Set(),
        teachers: new Map(),
        categories: new Map(),
      });
    }
    const fEntry = facilityMap.get(fac)!;
    fEntry.violationCount += 1;
    if (item.isSevere) fEntry.severeCount += 1;
    if (effectiveStatus === 'Đã xử lý') fEntry.handledCount += 1;
    else if (effectiveStatus === 'Đang xử lý') fEntry.inProgressCount += 1;
    else fEntry.pendingCount += 1;
    fEntry.weeks.add(w);
    fEntry.teachers.set(tName, (fEntry.teachers.get(tName) || 0) + 1);
    fEntry.categories.set(cat, (fEntry.categories.get(cat) || 0) + 1);

    if (!categoryMap.has(cat)) {
      categoryMap.set(cat, {
        category: cat,
        count: 0,
        severeCount: 0,
        handledCount: 0,
        pendingCount: 0,
        teachers: new Map(),
      });
    }
    const cEntry = categoryMap.get(cat)!;
    cEntry.count += 1;
    if (item.isSevere) cEntry.severeCount += 1;
    if (effectiveStatus === 'Đã xử lý') cEntry.handledCount += 1;
    else cEntry.pendingCount += 1;
    cEntry.teachers.set(tName, (cEntry.teachers.get(tName) || 0) + 1);
  });

  const teacherRecurrenceList: TeacherRecurrenceItem[] = Array.from(teacherMap.values())
    .map((t) => {
      const totalAudits = teacherAuditCountMap.get(t.teacherName) || t.violationCount;
      const repeatedCategories = Array.from(t.categories.entries())
        .map(([category, count]) => ({ category, count }))
        .sort((a, b) => b.count - a.count);
      const isSameCategoryRepeat = repeatedCategories.some((c) => c.count >= 2);
      const isRepeat = t.violationCount >= 2;
      return {
        teacherName: t.teacherName,
        teacherRank: t.teacherRank,
        subject: t.subject,
        facilities: Array.from(t.facilities),
        totalAudits,
        violationCount: t.violationCount,
        reViolationCount: Math.max(0, t.violationCount - 1),
        severeCount: t.severeCount,
        handledCount: t.handledCount,
        pendingCount: t.pendingCount,
        inProgressCount: t.inProgressCount,
        violationRate: totalAudits > 0 ? Number(((t.violationCount / totalAudits) * 100).toFixed(1)) : 0,
        weeksAffected: Array.from(t.weeks).sort((a, b) => a - b),
        repeatedCategories,
        topCategory: repeatedCategories[0]?.category || 'Khác',
        latestDateStr: t.latestDateStr,
        isRepeat,
        isSameCategoryRepeat,
      };
    })
    .sort(
      (a, b) =>
        b.violationCount - a.violationCount ||
        b.severeCount - a.severeCount ||
        b.violationRate - a.violationRate
    );

  const facilityRecurrenceList: FacilityRecurrenceItem[] = Array.from(facilityMap.values())
    .map((f) => {
      const totalAudits = facilityAuditCountMap.get(f.facility) || f.violationCount;
      const repeatTeachersCount = Array.from(f.teachers.values()).filter((c) => c >= 2).length;
      const topCategory =
        Array.from(f.categories.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Khác';
      const isRepeat = f.weeks.size >= 2 || f.violationCount >= 2;
      return {
        facility: f.facility,
        totalAudits,
        violationCount: f.violationCount,
        severeCount: f.severeCount,
        handledCount: f.handledCount,
        pendingCount: f.pendingCount,
        violationRate: totalAudits > 0 ? Number(((f.violationCount / totalAudits) * 100).toFixed(1)) : 0,
        weeksAffected: Array.from(f.weeks).sort((a, b) => a - b),
        violatingTeachersCount: f.teachers.size,
        repeatTeachersCount,
        topCategory,
        isRepeat,
      };
    })
    .sort(
      (a, b) =>
        b.violationCount - a.violationCount ||
        b.weeksAffected.length - a.weeksAffected.length ||
        b.violationRate - a.violationRate
    );

  const totalViolatingTeachers = teacherRecurrenceList.length;
  const repeatTeacherCount = teacherRecurrenceList.filter((t) => t.isRepeat).length;
  const nonRepeatTeacherCount = totalViolatingTeachers - repeatTeacherCount;
  const sameCategoryRepeatTeachersCount = teacherRecurrenceList.filter(
    (t) => t.isSameCategoryRepeat
  ).length;
  const totalTeacherRepeatEvents = teacherRecurrenceList.reduce(
    (sum, t) => sum + t.reViolationCount,
    0
  );

  const totalViolatingFacilities = facilityRecurrenceList.length;
  const repeatFacilityCount = facilityRecurrenceList.filter((f) => f.isRepeat).length;

  const byCategory = Array.from(categoryMap.values())
    .map((c) => ({
      category: c.category,
      count: c.count,
      percent: totalViolations > 0 ? Number(((c.count / totalViolations) * 100).toFixed(1)) : 0,
      severeCount: c.severeCount,
      handledCount: c.handledCount,
      pendingCount: c.pendingCount,
      repeatTeachersCount: Array.from(c.teachers.values()).filter((n) => n >= 2).length,
    }))
    .sort((a, b) => b.count - a.count);

  const topCat = byCategory[0]
    ? { category: byCategory[0].category, count: byCategory[0].count, percent: byCategory[0].percent }
    : null;

  const topWdEntry = Array.from(weekdayCountMap.entries()).sort((a, b) => b[1] - a[1])[0];
  const topViolationWeekday = topWdEntry ? { label: topWdEntry[0], count: topWdEntry[1] } : null;

  const byWeek: WeekAggregationItem[] = Array.from(weekMap.values()).map((w) => ({
    ...w,
    violationRate:
      w.totalAudits > 0 ? Number(((w.violationCount / w.totalAudits) * 100).toFixed(1)) : 0,
    handledRate:
      w.violationCount > 0 ? Number(((w.handledCount / w.violationCount) * 100).toFixed(1)) : 100,
  }));

  const methodBreakdown = Array.from(methodCountMap.entries()).map(([method, count]) => ({
    method,
    count,
    percent: methodChosenTotal > 0 ? Number(((count / methodChosenTotal) * 100).toFixed(1)) : 0,
  }));

  return {
    totalViolations,
    handledCount,
    inProgressCount,
    pendingCount,
    handledRate:
      totalViolations > 0 ? Number(((handledCount / totalViolations) * 100).toFixed(1)) : 100,
    severeCount,
    severeHandledCount,
    avgProcessingDays:
      timedCount > 0 ? Number((totalDiffDays / timedCount).toFixed(1)) : null,
    timedCount,
    totalDiffDays,
    methodChosenTotal,
    methodBreakdown,
    recurrence: {
      totalViolatingTeachers,
      repeatTeacherCount,
      nonRepeatTeacherCount,
      repeatTeacherRate:
        totalViolatingTeachers > 0
          ? Number(((repeatTeacherCount / totalViolatingTeachers) * 100).toFixed(1))
          : 0,
      nonRepeatTeacherRate:
        totalViolatingTeachers > 0
          ? Number(((nonRepeatTeacherCount / totalViolatingTeachers) * 100).toFixed(1))
          : 0,
      totalTeacherRepeatEvents,
      sameCategoryRepeatTeachersCount,
      totalViolatingFacilities,
      repeatFacilityCount,
      repeatFacilityRate:
        totalViolatingFacilities > 0
          ? Number(((repeatFacilityCount / totalViolatingFacilities) * 100).toFixed(1))
          : 0,
      topRepeatCategory: topCat,
      topViolationWeekday,
    },
    teacherRecurrenceList,
    facilityRecurrenceList,
    byWeek,
    byCategory,
  };
}
