import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  ListChecks,
  Loader2,
  RefreshCw,
  Repeat,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  clearCachedToken,
  ensureAccessToken,
  getAccessToken,
  getCurrentUser,
  googleSignIn,
  initAuth,
} from '../lib/firebaseAuth';
import {
  computeHandlingRecidivismStats,
  filterHandlingRecordsByReportFilter,
  formatTodayDmy,
  HANDLING_SHEET_URL,
  HANDLING_SPREADSHEET_ID,
  isCtvOrAcademicLevel,
  normalizeAdminLevelKey,
  ON_EDIT_APPS_SCRIPT,
  sortHandlingRecordsLikeSection2,
  stampApprovalDatesToSheet,
} from '../lib/googleSheetsSync';
import type {
  EvaluationRecord,
  HandlingSheetRecord,
  HandlingSheetResponse,
} from '../types/evaluation';
import { EvidencePreview } from './EvidencePreview';
import { GoogleSignInButton } from './GoogleSignInButton';
import type { TimeFilterMode } from './ReportFilterBar';

type DimensionTab = 'week' | 'action' | 'status' | 'repeat';

interface HandlingSummarySectionProps {
  data: HandlingSheetResponse | null;
  evaluationRecords?: EvaluationRecord[];
  timeMode: TimeFilterMode;
  selectedMonth: string;
  startDate: string;
  endDate: string;
  selectedCampus: string;
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  onRefresh: () => void;
}

interface DimensionGroupRow {
  key: string;
  label: string;
  subLabel?: string;
  adminLevel?: string;
  repeatCount?: number;
  repeatRate?: number;
  total: number;
  unprocessed: number;
  closed: number;
  secondaryEntityCount: number;
  remindedSum: number;
  records: HandlingSheetRecord[];
}

function parseFlexibleDateUtc(raw: string, fallbackYear?: number): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Match dd/mm/yyyy anywhere inside string (handles "HH:mm dd/mm/yyyy" or "dd/mm/yyyy HH:mm:ss")
  const dmyMatch = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(trimmed);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return Date.UTC(year, month - 1, day);
    }
  }

  // Match yyyy-mm-dd
  const isoMatch = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return Date.UTC(year, month - 1, day);
    }
  }

  // Match dd/mm without year (fallback to cutoff year)
  const shortDmy = /(\d{1,2})\/(\d{1,2})/.exec(trimmed);
  if (shortDmy && fallbackYear) {
    const day = Number(shortDmy[1]);
    const month = Number(shortDmy[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return Date.UTC(fallbackYear, month - 1, day);
    }
  }

  return null;
}

function extractNumberedEvidenceLinks(
  raw: string
): { prefix?: string; url: string }[] {
  if (!raw.trim()) return [];
  const results: { prefix?: string; url: string }[] = [];
  for (const line of raw.split(/[\n\r]+/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const prefixMatch = /^(\d+)\.\s*/.exec(trimmed);
    const linePrefix = prefixMatch ? prefixMatch[1] : undefined;

    for (const token of trimmed.split(/\s+/)) {
      if (token.startsWith('http://') || token.startsWith('https://')) {
        results.push({ prefix: linePrefix, url: token });
      }
    }
  }
  return results;
}

function formatViolationSummaryFromEvidence(raw: string): string {
  if (!raw.trim()) return '';
  const cleanedLines: string[] = [];
  for (const line of raw.split(/[\n\r]+/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const prefixMatch = /^(\d+\.)\s*(.*)$/.exec(trimmed);
    const prefix = prefixMatch ? prefixMatch[1] : '';
    const body = (prefixMatch ? prefixMatch[2] : trimmed)
      .replace(/\s*:\s*(?:https?:\/\/\S+.*|chưa có link)\s*$/i, '')
      .trim();

    if (!body) continue;

    // Also support legacy '·' format cleanly
    if (body.includes('·') || body.includes('|')) {
      const parts = body
        .split(/\s*[·|]\s*/)
        .map((p) => p.trim())
        .filter(
          (p) =>
            p &&
            !p.startsWith('http://') &&
            !p.startsWith('https://') &&
            p.toLowerCase() !== 'chưa có link'
        );
      if (parts.length > 0) {
        cleanedLines.push(`${prefix ? `${prefix} ` : ''}${parts.join(' - ')}`);
      }
    } else {
      cleanedLines.push(`${prefix ? `${prefix} ` : ''}${body}`);
    }
  }
  return cleanedLines.join('\n');
}

function classifyHandlingAction(
  rawAction: string
): 'nhac_nho' | 'canh_cao' | 'ky_luat' | 'sa_thai' | null {
  const normalized = rawAction.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized.includes('nhắc nhở') || normalized.includes('nhac nho')) return 'nhac_nho';
  if (normalized.includes('cảnh cáo') || normalized.includes('canh cao')) return 'canh_cao';
  if (normalized.includes('kỷ luật') || normalized.includes('ky luat')) return 'ky_luat';
  if (normalized.includes('sa thải') || normalized.includes('sa thai')) return 'sa_thai';
  return null;
}

function getRowBucketState(row: HandlingSheetRecord): 'unprocessed' | 'closed' {
  return row.leaderApproved ? 'closed' : 'unprocessed';
}

function formatWeekSortKey(row: HandlingSheetRecord): string {
  const monthParts = row.month.split('/');
  const yyyy = monthParts[1] ?? '0000';
  const mm = (monthParts[0] ?? '00').padStart(2, '0');
  const weekNum = row.week.replace(/\D/g, '').padStart(2, '0');
  return `${yyyy}-${mm}-${weekNum}`;
}

const APPROVAL_STORAGE_KEY = 'admin_eval_leader_approval_times_v1';

function makeRowApprovalKey(row: HandlingSheetRecord): string {
  return [
    row.month.trim().toLowerCase(),
    row.week.trim().toLowerCase(),
    row.campus.trim().toLowerCase(),
    row.adminName.trim().toLowerCase(),
    normalizeAdminLevelKey(row.adminLevel),
  ].join('||');
}

function loadStoredApprovalTimes(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(APPROVAL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveStoredApprovalTimes(map: Record<string, string>): void {
  try {
    window.localStorage.setItem(APPROVAL_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function HandlingSummarySection({
  data,
  evaluationRecords = [],
  timeMode,
  selectedMonth,
  startDate,
  endDate,
  selectedCampus,
  isLoading,
  isRefreshing,
  error,
  onRefresh,
}: HandlingSummarySectionProps) {
  const [activeDimension, setActiveDimension] = useState<DimensionTab>('week');
  const [expandedGroupKey, setExpandedGroupKey] = useState<string | null>(null);
  const [approvalTimestamps, setApprovalTimestamps] = useState<Record<string, string>>(() =>
    loadStoredApprovalTimes()
  );
  const [isStampModalOpen, setIsStampModalOpen] = useState(false);
  const [isStamping, setIsStamping] = useState(false);
  const [stampError, setStampError] = useState<string | null>(null);
  const [stampSuccessCount, setStampSuccessCount] = useState<number | null>(null);
  const [isScriptModalOpen, setIsScriptModalOpen] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [signedInUser, setSignedInUser] = useState<User | null>(() => getCurrentUser());
  const [hasToken, setHasToken] = useState<boolean>(() => Boolean(getAccessToken()));
  const [isSigningIn, setIsSigningIn] = useState(false);

  useEffect(() => {
    return initAuth(
      (user, token) => {
        setSignedInUser(user);
        setHasToken(Boolean(token));
      },
      (user) => {
        setSignedInUser(user ?? getCurrentUser());
        setHasToken(Boolean(getAccessToken()));
      }
    );
  }, []);

  const allRows = useMemo(() => data?.records ?? [], [data]);
  const hasUpdatedAtColumn = Boolean(data?.meta.hasUpdatedAtColumn);

  const rowsNeedingSheetDate = useMemo(
    () =>
      hasUpdatedAtColumn
        ? allRows.filter((row) => row.leaderApproved && !row.updatedAt.trim())
        : [],
    [allRows, hasUpdatedAtColumn]
  );

  // Track real-time team leader approval date (dd/MM/yyyy) when Trưởng nhóm đã duyệt (col K) is ticked
  useEffect(() => {
    if (!data) return;

    setApprovalTimestamps((prev) => {
      let changed = false;
      const next = { ...prev };
      const todayFormatted = formatTodayDmy(data.meta.fetchedAt);

      for (const row of allRows) {
        const key = makeRowApprovalKey(row);
        if (row.leaderApproved) {
          const sheetTime = row.updatedAt.trim();
          if (sheetTime) {
            if (next[key] !== sheetTime) {
              next[key] = sheetTime;
              changed = true;
            }
          } else if (!next[key]) {
            next[key] = todayFormatted;
            changed = true;
          }
        } else if (next[key]) {
          delete next[key];
          changed = true;
        }
      }

      if (changed) {
        saveStoredApprovalTimes(next);
        return next;
      }
      return prev;
    });
  }, [allRows, data]);

  useEffect(() => {
    setExpandedGroupKey(null);
  }, [timeMode, selectedMonth, startDate, endDate, selectedCampus]);

  const isFilterModified = timeMode !== 'all' || selectedCampus !== 'ALL';

  const filteredRows = useMemo(() => {
    const filtered = filterHandlingRecordsByReportFilter(allRows, {
      timeMode,
      selectedMonth,
      startDate,
      endDate,
      selectedCampus,
    });
    return sortHandlingRecordsLikeSection2(filtered, evaluationRecords);
  }, [
    allRows,
    evaluationRecords,
    timeMode,
    selectedMonth,
    startDate,
    endDate,
    selectedCampus,
  ]);

  const recidivismStats = useMemo(
    () => computeHandlingRecidivismStats(filteredRows, allRows),
    [filteredRows, allRows]
  );

  // 5 Top KPI Calculations
  const kpiStats = useMemo(() => {
    const total = filteredRows.length;
    const approvedCount = filteredRows.filter((r) => r.leaderApproved).length;
    const pendingCount = total - approvedCount;
    const handlingRate = total > 0 ? (approvedCount / total) * 100 : 0;

    let diffSumDays = 0;
    let timedCount = 0;
    for (const row of filteredRows) {
      if (!row.leaderApproved) continue;
      const key = makeRowApprovalKey(row);
      const approvalTimeText =
        row.updatedAt.trim() ||
        approvalTimestamps[key] ||
        formatTodayDmy(data?.meta.fetchedAt);
      const cutoffUtc = parseFlexibleDateUtc(row.cutoffDate);
      const cutoffYear =
        cutoffUtc !== null ? new Date(cutoffUtc).getUTCFullYear() : new Date().getFullYear();
      const approvalUtc = parseFlexibleDateUtc(approvalTimeText, cutoffYear);
      if (approvalUtc !== null && cutoffUtc !== null) {
        const diffDays = Math.max(0, Math.round((approvalUtc - cutoffUtc) / 86400000));
        diffSumDays += diffDays;
        timedCount += 1;
      }
    }
    const avgDays = timedCount > 0 ? diffSumDays / timedCount : null;

    let nhacNho = 0;
    let canhCao = 0;
    let kyLuat = 0;
    let saThai = 0;
    let anyActionSelected = 0;

    for (const row of filteredRows) {
      if (row.handlingAction.trim()) {
        anyActionSelected += 1;
      }
      const cls = classifyHandlingAction(row.handlingAction);
      if (cls === 'nhac_nho') nhacNho += 1;
      else if (cls === 'canh_cao') canhCao += 1;
      else if (cls === 'ky_luat') kyLuat += 1;
      else if (cls === 'sa_thai') saThai += 1;
    }

    const actionItems = [
      {
        num: '1.',
        label: 'Nhắc nhở',
        count: nhacNho,
        pct: total > 0 ? (nhacNho / total) * 100 : 0,
      },
      {
        num: '2.',
        label: 'Cảnh cáo',
        count: canhCao,
        pct: total > 0 ? (canhCao / total) * 100 : 0,
      },
      {
        num: '3.',
        label: 'Kỷ luật',
        count: kyLuat,
        pct: total > 0 ? (kyLuat / total) * 100 : 0,
      },
      {
        num: '4.',
        label: 'Sa thải',
        count: saThai,
        pct: total > 0 ? (saThai / total) * 100 : 0,
      },
    ];

    return {
      total,
      approvedCount,
      pendingCount,
      handlingRate,
      avgDays,
      timedCount,
      anyActionSelected,
      actionItems,
    };
  }, [filteredRows, approvalTimestamps, data?.meta.fetchedAt]);

  // Multi-dimension aggregations synced dynamically with filteredRows from "Trưởng nhóm xử lý"
  const { weekGroups, actionGroups, statusGroups, repeatGroups } = useMemo(() => {
    const buildGroups = (
      rows: HandlingSheetRecord[],
      getGroupInfo: (row: HandlingSheetRecord) => { key: string; label: string; subLabel?: string }
    ): DimensionGroupRow[] => {
      const map = new Map<
        string,
        {
          label: string;
          subLabel?: string;
          records: HandlingSheetRecord[];
          unprocessed: number;
          closed: number;
          remindedSum: number;
          entities: Set<string>;
        }
      >();

      for (const row of rows) {
        const info = getGroupInfo(row);
        const existing = map.get(info.key) ?? {
          label: info.label,
          subLabel: info.subLabel,
          records: [],
          unprocessed: 0,
          closed: 0,
          remindedSum: 0,
          entities: new Set<string>(),
        };

        existing.records.push(row);
        if (getRowBucketState(row) === 'unprocessed') existing.unprocessed += 1;
        else existing.closed += 1;

        existing.remindedSum += row.remindedCount;
        for (const c of row.campus.split(',')) {
          const trimmedCampus = c.trim();
          if (trimmedCampus) existing.entities.add(trimmedCampus);
        }

        map.set(info.key, existing);
      }

      return Array.from(map.entries()).map(([key, g]) => ({
        key,
        label: g.label,
        subLabel: g.subLabel,
        total: g.records.length,
        unprocessed: g.unprocessed,
        closed: g.closed,
        secondaryEntityCount: g.entities.size,
        remindedSum: g.remindedSum,
        records: g.records,
      }));
    };

    const week = buildGroups(filteredRows, (row) => {
      const wNum = row.week.replace(/\D/g, '');
      const weekDisplay = wNum ? `Tuần ${wNum}` : row.week || 'Tuần';
      const rangeDisplay = row.dateRange ? row.dateRange.replace(' - ', ' – ') : row.month;
      return {
        key: `${row.month}||${row.week}||${row.dateRange}`,
        label: `${rangeDisplay} (${weekDisplay})`,
        subLabel: formatWeekSortKey(row),
      };
    }).sort((a, b) => (b.subLabel || '').localeCompare(a.subLabel || ''));

    const actionBuckets: Record<
      'nhac_nho' | 'canh_cao' | 'ky_luat' | 'sa_thai' | 'unassigned',
      HandlingSheetRecord[]
    > = {
      nhac_nho: [],
      canh_cao: [],
      ky_luat: [],
      sa_thai: [],
      unassigned: [],
    };

    for (const row of filteredRows) {
      const cls = classifyHandlingAction(row.handlingAction);
      if (cls) {
        actionBuckets[cls].push(row);
      } else {
        actionBuckets.unassigned.push(row);
      }
    }

    const toFixedGroup = (
      key: string,
      label: string,
      records: HandlingSheetRecord[]
    ): DimensionGroupRow => {
      let unprocessed = 0;
      let closed = 0;
      let remindedSum = 0;
      const groupCampuses = new Set<string>();
      for (const rec of records) {
        if (getRowBucketState(rec) === 'unprocessed') unprocessed += 1;
        else closed += 1;
        remindedSum += rec.remindedCount;
        if (rec.campus.trim()) groupCampuses.add(rec.campus.trim());
      }
      return {
        key,
        label,
        total: records.length,
        unprocessed,
        closed,
        secondaryEntityCount: groupCampuses.size,
        remindedSum,
        records,
      };
    };

    const action: DimensionGroupRow[] = [
      toFixedGroup('nhac_nho', 'Nhắc nhở', actionBuckets.nhac_nho),
      toFixedGroup('canh_cao', 'Cảnh cáo', actionBuckets.canh_cao),
      toFixedGroup('ky_luat', 'Kỷ luật', actionBuckets.ky_luat),
      toFixedGroup('sa_thai', 'Sa thải', actionBuckets.sa_thai),
      toFixedGroup('unassigned', '(Chưa chọn phương án)', actionBuckets.unassigned),
    ];

    const statusBuckets: Record<'unprocessed' | 'closed', HandlingSheetRecord[]> = {
      unprocessed: [],
      closed: [],
    };
    for (const row of filteredRows) {
      statusBuckets[getRowBucketState(row)].push(row);
    }

    const status: DimensionGroupRow[] = [
      toFixedGroup('unprocessed', 'Chưa xử lý', statusBuckets.unprocessed),
      toFixedGroup('closed', 'Đã đóng', statusBuckets.closed),
    ];

    const repeat: DimensionGroupRow[] = recidivismStats.repeatOffenders.map((offender) => ({
      key: offender.key,
      label: offender.adminName,
      adminLevel: offender.adminLevel,
      repeatCount: offender.repeatCount,
      repeatRate: offender.repeatRate,
      total: offender.totalDossiers,
      unprocessed: offender.unprocessed,
      closed: offender.closed,
      secondaryEntityCount: 0,
      remindedSum: offender.maxRemindedCount,
      records: offender.records,
    }));

    return {
      weekGroups: week,
      actionGroups: action,
      statusGroups: status,
      repeatGroups: repeat,
    };
  }, [filteredRows, recidivismStats]);

  const activeGroups =
    activeDimension === 'week'
      ? weekGroups
      : activeDimension === 'action'
        ? actionGroups
        : activeDimension === 'repeat'
          ? repeatGroups
          : statusGroups;

  const activeColSpan =
    activeDimension === 'week' || activeDimension === 'repeat'
      ? 7
      : activeDimension === 'action'
        ? 4
        : 3;

  const formattedFetchTime = useMemo(() => {
    if (!data?.meta.fetchedAt) return '';
    try {
      return new Intl.DateTimeFormat('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }).format(new Date(data.meta.fetchedAt));
    } catch {
      return '';
    }
  }, [data]);

  const handleOpenStampModal = () => {
    setStampError(null);
    setStampSuccessCount(null);
    setSignedInUser(getCurrentUser());
    setHasToken(Boolean(getAccessToken()));
    setIsStampModalOpen(true);
  };

  const handleStampSignIn = async () => {
    setStampError(null);
    setIsSigningIn(true);
    try {
      const res = await googleSignIn();
      setSignedInUser(res.user);
      setHasToken(Boolean(res.accessToken));
    } catch (err) {
      setStampError(
        err instanceof Error ? err.message : 'Không thể đăng nhập tài khoản Google.'
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleConfirmStampDates = async () => {
    setStampError(null);
    const updates = rowsNeedingSheetDate.map((row) => ({
      sheetName: row.sheetName,
      rowNumber: row.rowNumber ?? row.id,
      dateText: approvalTimestamps[makeRowApprovalKey(row)] || formatTodayDmy(),
    }));

    setIsStamping(true);
    try {
      const token = await ensureAccessToken();
      setHasToken(Boolean(token));
      setSignedInUser(getCurrentUser());

      const count = await stampApprovalDatesToSheet(token, updates);
      setStampSuccessCount(count);
      onRefresh();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Không thể ghi ngày duyệt vào cột Thời gian cập nhật.';
      if (msg.includes('hết hạn')) {
        clearCachedToken();
        setHasToken(false);
      }
      setStampError(msg);
    } finally {
      setIsStamping(false);
    }
  };

  const handleCopyAppsScript = async () => {
    try {
      await navigator.clipboard.writeText(ON_EDIT_APPS_SCRIPT);
      setCopiedScript(true);
      window.setTimeout(() => setCopiedScript(false), 2500);
    } catch {
      // Fallback: ignore if clipboard blocked
    }
  };

  const isStampLinked = Boolean(hasToken || signedInUser);

  return (
    <section aria-labelledby="section-handling-tracking" className="space-y-4">
      {/* Top Section Header Row matching reference */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center rounded-md bg-emerald-600 px-3 py-1 text-sm font-bold tracking-wide text-white uppercase whitespace-nowrap shrink-0">
              PHẦN 3
            </span>
            <h2
              id="section-handling-tracking"
              className="text-base font-bold tracking-wide text-slate-900 uppercase whitespace-nowrap"
            >
              THEO DÕI &amp; XỬ LÝ VI PHẠM ADMIN
            </h2>
          </div>
          <p className="mt-1.5 text-sm text-slate-600">
            Tổng hợp tiến độ duyệt và phương án xử lý trực tiếp từ sheet “ADMIN” &amp; “CTV”
          </p>
        </div>
      </div>

      {/* Main Section 3 Card */}
      <div className="space-y-5 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-6">
        {/* Card Header Bar */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-emerald-200/80 bg-emerald-50 text-emerald-600">
              <FileSpreadsheet className="h-5.5 w-5.5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-base font-bold tracking-wide text-slate-950 uppercase">
                TỔNG HỢP &amp; THEO DÕI XỬ LÝ HỒ SƠ TUẦN (XỬ LÝ VI PHẠM ADMIN)
              </h3>
              <p className="mt-0.5 text-sm text-slate-600">
                Đọc &amp; cập nhật theo thực tế từ Google Sheet ({HANDLING_SPREADSHEET_ID}) · Tự
                động đồng bộ mỗi 10 giây
                {formattedFetchTime ? ` · Cập nhật lúc ${formattedFetchTime}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hasUpdatedAtColumn && rowsNeedingSheetDate.length > 0 && (
              <button
                type="button"
                onClick={handleOpenStampModal}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-sm font-semibold text-amber-900 transition-colors hover:bg-amber-100 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4 text-amber-600" aria-hidden="true" />
                <span>Ghi ngày duyệt vào cột N ({rowsNeedingSheetDate.length})</span>
              </button>
            )}

            {hasUpdatedAtColumn && (
              <button
                type="button"
                onClick={() => {
                  setCopiedScript(false);
                  setIsScriptModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Code2 className="h-4 w-4 text-[#165193]" aria-hidden="true" />
                <span>Tự động điền ngày cột N</span>
              </button>
            )}

            <a
              href={data?.meta.sourceUrl || HANDLING_SHEET_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 whitespace-nowrap shrink-0"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              <span>Mở Google Sheet tổng</span>
            </a>

            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading || isRefreshing}
              className="inline-flex items-center gap-2 rounded-lg bg-[#165193] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#124278] disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw
                className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{isRefreshing ? 'Đang đọc Sheet...' : 'Làm mới từ Sheet'}</span>
            </button>
          </div>
        </div>

        {/* Error Alert if reading target sheet fails */}
        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4.5 w-4.5 shrink-0 text-rose-600" aria-hidden="true" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={onRefresh}
              className="rounded-md bg-rose-700 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-rose-800 cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        )}

        {/* 5 KPI Cards */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {/* Card 1: Số lượt trưởng nhóm tiếp nhận */}
          <div className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-4.5">
            <div>
              <p className="text-xs font-bold tracking-wide text-slate-600 uppercase">
                1. SỐ LƯỢT TRƯỞNG NHÓM TIẾP NHẬN
              </p>
              <div className="mt-2.5 flex items-baseline gap-2">
                {isLoading ? (
                  <div className="h-9 w-16 animate-pulse rounded bg-slate-100" />
                ) : (
                  <span className="font-mono text-3xl font-bold tracking-tight text-slate-950 tabular-nums sm:text-4xl">
                    {kpiStats.total.toLocaleString('vi-VN')}
                  </span>
                )}
                <span className="text-sm font-medium text-slate-600">lượt</span>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs tabular-nums sm:text-sm">
              <span className="text-slate-600">
                Đã tích duyệt:{' '}
                <strong className="font-bold text-emerald-700">
                  {kpiStats.approvedCount}
                </strong>
              </span>
              <span className="text-slate-600">
                Chưa duyệt:{' '}
                <strong className="font-bold text-rose-600">
                  {kpiStats.pendingCount}
                </strong>
              </span>
            </div>
          </div>

          {/* Card 2: Tỷ lệ xử lý */}
          <div className="flex flex-col justify-between rounded-xl border border-sky-200 bg-sky-50/35 p-4.5">
            <div>
              <p className="text-xs font-bold tracking-wide text-[#165193] uppercase">
                2. TỶ LỆ XỬ LÝ
              </p>
              <div className="mt-2.5 flex items-baseline gap-2">
                {isLoading ? (
                  <div className="h-9 w-24 animate-pulse rounded bg-sky-100" />
                ) : (
                  <span className="font-mono text-3xl font-bold tracking-tight text-[#165193] tabular-nums sm:text-4xl">
                    {kpiStats.handlingRate.toFixed(1)}%
                  </span>
                )}
                <span className="font-mono text-sm font-semibold text-slate-600 tabular-nums">
                  ({kpiStats.approvedCount}/{kpiStats.total})
                </span>
              </div>
            </div>

            <div className="mt-4 space-y-2">
              <div className="h-2 w-full overflow-hidden rounded-full bg-sky-100">
                <div
                  className="h-full rounded-full bg-[#165193] transition-all duration-300"
                  style={{ width: `${Math.min(100, kpiStats.handlingRate)}%` }}
                />
              </div>
              <p className="text-xs font-medium text-slate-600">
                Số lượt tick <span className="italic">Trưởng nhóm xử lý</span> / Tổng số hàng
                tương ứng
              </p>
            </div>
          </div>

          {/* Card 3: Số ngày xử lý trung bình */}
          <div className="flex flex-col justify-between rounded-xl border border-amber-200 bg-amber-50/35 p-4.5">
            <div>
              <p className="text-xs font-bold tracking-wide text-amber-900 uppercase">
                3. SỐ NGÀY XỬ LÝ TRUNG BÌNH
              </p>
              <div className="mt-2.5 flex items-baseline gap-2">
                {isLoading ? (
                  <div className="h-9 w-20 animate-pulse rounded bg-amber-100" />
                ) : (
                  <span className="font-mono text-3xl font-bold tracking-tight text-amber-950 tabular-nums sm:text-4xl">
                    {kpiStats.avgDays !== null ? kpiStats.avgDays.toFixed(1) : '--'}
                  </span>
                )}
                <span className="text-sm font-medium text-amber-900">ngày / lượt</span>
              </div>
            </div>

            <div className="mt-4 border-t border-amber-200/70 pt-3 text-xs text-amber-900">
              {kpiStats.avgDays === null ? (
                <p className="italic">Chưa có hồ sơ nào được trưởng nhóm tích duyệt (cột I)</p>
              ) : (
                <p className="font-medium italic">
                  Tính trên {kpiStats.timedCount} hồ sơ trưởng nhóm đã duyệt
                </p>
              )}
              <p className="mt-0.5 text-amber-800">
                = (Ngày trưởng nhóm tích duyệt – Ngày chốt dữ liệu) / Số lượt duyệt
              </p>
            </div>
          </div>

          {/* Card 4: Phương án xử lý */}
          <div className="flex flex-col justify-between rounded-xl border border-emerald-200 bg-emerald-50/35 p-4.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold tracking-wide text-emerald-900 uppercase">
                4. PHƯƠNG ÁN XỬ LÝ
              </p>
              <span className="font-mono text-xs font-bold text-emerald-800 tabular-nums whitespace-nowrap">
                {kpiStats.anyActionSelected}/{kpiStats.total} đã chọn
              </span>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-1.5">
              {kpiStats.actionItems.map((act) => (
                <div
                  key={act.label}
                  className="rounded-lg border border-emerald-200/80 bg-white px-2.5 py-2"
                >
                  <div className="truncate text-xs font-semibold text-slate-700">
                    {act.num} {act.label}
                  </div>
                  <div className="mt-0.5 flex items-baseline justify-between gap-1 font-mono tabular-nums">
                    <span className="text-xs font-bold text-slate-950 sm:text-sm">
                      {act.pct.toFixed(1)}%
                    </span>
                    <span className="text-[11px] font-medium text-slate-500">
                      ({act.count})
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Card 5: Chỉ số tái phạm */}
          <div className="flex flex-col justify-between rounded-xl border border-rose-200 bg-rose-50/35 p-4.5 sm:col-span-2 lg:col-span-1">
            <div>
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold tracking-wide text-rose-800 uppercase">
                  5. CHỈ SỐ TÁI PHẠM
                </p>
                <span className="font-mono text-xs font-bold text-rose-700 tabular-nums whitespace-nowrap">
                  {recidivismStats.repeatOffenderCount}/{recidivismStats.uniquePeopleCount} người
                </span>
              </div>
              <div className="mt-2.5 flex items-baseline gap-2">
                {isLoading ? (
                  <div className="h-9 w-24 animate-pulse rounded bg-rose-100" />
                ) : (
                  <span
                    className={`font-mono text-3xl font-bold tracking-tight tabular-nums sm:text-4xl ${
                      recidivismStats.repeatOffenderCount > 0
                        ? 'text-rose-600'
                        : 'text-emerald-700'
                    }`}
                  >
                    {recidivismStats.repeatPersonRate.toFixed(1)}%
                  </span>
                )}
                <span className="text-xs font-semibold text-slate-600">
                  ({recidivismStats.repeatDossierCount} lần tái)
                </span>
              </div>
            </div>

            <div className="mt-4 space-y-2">
              <div className="h-2 w-full overflow-hidden rounded-full bg-rose-100">
                <div
                  className="h-full rounded-full bg-rose-600 transition-all duration-300"
                  style={{ width: `${Math.min(100, recidivismStats.repeatPersonRate)}%` }}
                />
              </div>
              <div className="flex flex-col gap-0.5 text-xs text-slate-700 tabular-nums">
                <span>
                  Người tái phạm:{' '}
                  <strong className="font-bold text-rose-700">
                    {recidivismStats.repeatOffenderCount}
                  </strong>{' '}
                  / {recidivismStats.uniquePeopleCount} nhân sự
                </span>
                <span className="text-slate-600">
                  Hồ sơ tái: {recidivismStats.repeatDossierRate.toFixed(1)}% (
                  {recidivismStats.repeatDossierCount}/{kpiStats.total} lượt)
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Multi-Dimension Summary Table */}
        <div className="overflow-hidden rounded-xl border border-slate-200/90">
          {/* Sub-header + 4 Dimension Tabs */}
          <div className="flex flex-col gap-3 border-b border-slate-200/80 bg-slate-50/75 px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-bold tracking-wide text-slate-800 uppercase">
                TỔNG HỢP THEO CHIỀU DỮ LIỆU
              </span>
              <span className="text-slate-600 tabular-nums">
                (
                {isFilterModified
                  ? `Đang lọc ${filteredRows.length.toLocaleString('vi-VN')} / ${allRows.length.toLocaleString('vi-VN')} hồ sơ thực tế`
                  : `Tất cả ${allRows.length.toLocaleString('vi-VN')} hồ sơ thực tế từ sheet`}
                )
              </span>
            </div>

            <div
              role="tablist"
              aria-label="Chiều tổng hợp dữ liệu xử lý"
              className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeDimension === 'week'}
                onClick={() => {
                  setActiveDimension('week');
                  setExpandedGroupKey(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeDimension === 'week'
                    ? 'bg-[#165193] text-white'
                    : 'text-slate-700 hover:bg-slate-50 hover:text-slate-950'
                }`}
              >
                <CalendarDays className="h-4 w-4" aria-hidden="true" />
                <span>Theo Tuần ({weekGroups.length})</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeDimension === 'action'}
                onClick={() => {
                  setActiveDimension('action');
                  setExpandedGroupKey(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeDimension === 'action'
                    ? 'bg-[#165193] text-white'
                    : 'text-slate-700 hover:bg-slate-50 hover:text-slate-950'
                }`}
              >
                <ListChecks className="h-4 w-4" aria-hidden="true" />
                <span>Theo Phương án xử lý (5)</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeDimension === 'status'}
                onClick={() => {
                  setActiveDimension('status');
                  setExpandedGroupKey(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeDimension === 'status'
                    ? 'bg-[#165193] text-white'
                    : 'text-slate-700 hover:bg-slate-50 hover:text-slate-950'
                }`}
              >
                <Clock className="h-4 w-4" aria-hidden="true" />
                <span>Theo Trạng thái</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeDimension === 'repeat'}
                onClick={() => {
                  setActiveDimension('repeat');
                  setExpandedGroupKey(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeDimension === 'repeat'
                    ? 'bg-[#165193] text-white'
                    : 'text-slate-700 hover:bg-slate-50 hover:text-slate-950'
                }`}
              >
                <Repeat className="h-4 w-4" aria-hidden="true" />
                <span>Theo Người tái phạm ({repeatGroups.length})</span>
              </button>
            </div>
          </div>

          {/* Summary Table */}
          <div className="overflow-x-auto bg-white">
            <table className="w-full border-collapse text-left text-[15px]">
              <thead>
                {activeDimension === 'week' && (
                  <tr className="border-b border-slate-200/80 bg-white text-xs font-bold tracking-wide text-slate-700 uppercase">
                    <th className="py-3.5 pr-3 pl-5">TUẦN</th>
                    <th className="px-3 py-3.5 text-center whitespace-nowrap">TỔNG HỒ SƠ</th>
                    <th className="px-3 py-3.5 text-center text-rose-600 whitespace-nowrap">
                      CHƯA XỬ LÝ
                    </th>
                    <th className="px-3 py-3.5 text-center text-emerald-700 whitespace-nowrap">
                      ĐÃ ĐÓNG
                    </th>
                    <th className="px-3 py-3.5 text-center text-sky-700 whitespace-nowrap">
                      SỐ CƠ SỞ
                    </th>
                    <th className="px-3 py-3.5 text-center whitespace-nowrap">ĐÃ NHẮC NHỞ</th>
                    <th className="py-3.5 pr-5 pl-3 text-center whitespace-nowrap">GOOGLE SHEET</th>
                  </tr>
                )}

                {activeDimension === 'action' && (
                  <tr className="border-b border-slate-200/80 bg-white text-xs font-bold tracking-wide text-slate-700 uppercase">
                    <th className="py-3.5 pr-3 pl-5">PHƯƠNG ÁN XỬ LÝ</th>
                    <th className="px-3 py-3.5 text-center whitespace-nowrap">TỔNG HỒ SƠ</th>
                    <th className="px-3 py-3.5 text-center text-rose-600 whitespace-nowrap">
                      CHƯA XỬ LÝ
                    </th>
                    <th className="py-3.5 pr-5 pl-3 text-center text-emerald-700 whitespace-nowrap">
                      ĐÃ ĐÓNG
                    </th>
                  </tr>
                )}

                {activeDimension === 'status' && (
                  <tr className="border-b border-slate-200/80 bg-white text-xs font-bold tracking-wide text-slate-700 uppercase">
                    <th className="py-3.5 pr-3 pl-5">TRẠNG THÁI XỬ LÝ</th>
                    <th className="px-3 py-3.5 text-center whitespace-nowrap">SỐ HỒ SƠ</th>
                    <th className="py-3.5 pr-5 pl-3 text-center whitespace-nowrap">TỶ LỆ %</th>
                  </tr>
                )}

                {activeDimension === 'repeat' && (
                  <tr className="border-b border-slate-200/80 bg-white text-xs font-bold tracking-wide text-slate-700 uppercase">
                    <th className="py-3.5 pr-3 pl-5">NHÂN SỰ TÁI PHẠM</th>
                    <th className="px-3 py-3.5 text-center whitespace-nowrap">TỔNG HỒ SƠ</th>
                    <th className="px-3 py-3.5 text-center text-rose-600 whitespace-nowrap">
                      SỐ LẦN TÁI
                    </th>
                    <th className="px-3 py-3.5 text-center text-rose-700 whitespace-nowrap">
                      TỶ LỆ TÁI PHẠM
                    </th>
                    <th className="px-3 py-3.5 text-center whitespace-nowrap">ĐÃ NHẮC NHỞ</th>
                    <th className="px-3 py-3.5 text-center text-rose-600 whitespace-nowrap">
                      CHƯA XỬ LÝ
                    </th>
                    <th className="py-3.5 pr-5 pl-3 text-center text-emerald-700 whitespace-nowrap">
                      ĐÃ ĐÓNG
                    </th>
                  </tr>
                )}
              </thead>

              <tbody className="divide-y divide-slate-100">
                {isLoading ? (
                  Array.from({ length: 3 }).map((_, idx) => (
                    <tr key={idx} className="animate-pulse">
                      <td className="py-4 pr-3 pl-5">
                        <div className="h-4.5 w-48 rounded bg-slate-100" />
                      </td>
                      {Array.from({ length: activeColSpan - 1 }).map((__, colIdx) => (
                        <td key={colIdx} className="px-3 py-4">
                          <div className="mx-auto h-4.5 w-12 rounded bg-slate-100" />
                        </td>
                      ))}
                    </tr>
                  ))
                ) : activeGroups.length === 0 ? (
                  <tr>
                    <td
                      colSpan={activeColSpan}
                      className="px-6 py-10 text-center text-sm text-slate-600"
                    >
                      {allRows.length === 0
                        ? 'Sheet “Trưởng nhóm xử lý” chưa có dữ liệu hồ sơ tuần nào. Hãy tạo báo cáo xử lý ở Phần 2 rồi bấm “Làm mới từ Sheet”.'
                        : activeDimension === 'repeat' && filteredRows.length > 0
                          ? 'Chưa có nhân sự nào tái phạm trong phạm vi đang lọc.'
                          : 'Không có hồ sơ xử lý nào khớp với bộ lọc báo cáo phía trên.'}
                    </td>
                  </tr>
                ) : (
                  activeGroups.map((group) => {
                    const isExpanded =
                      expandedGroupKey === group.key && group.records.length > 0;
                    const rowClickable = group.records.length > 0;
                    const sharePct =
                      filteredRows.length > 0 ? (group.total / filteredRows.length) * 100 : 0;

                    const statusBadgeClass =
                      group.key === 'closed'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-rose-200 bg-rose-50 text-rose-700';

                    return (
                      <Fragment key={group.key}>
                        <tr
                          onClick={() => {
                            if (rowClickable) {
                              setExpandedGroupKey(isExpanded ? null : group.key);
                            }
                          }}
                          className={`transition-colors ${
                            rowClickable ? 'hover:bg-slate-50/80 cursor-pointer' : ''
                          }`}
                        >
                          {activeDimension === 'week' && (
                            <>
                              <td className="py-4 pr-3 pl-5 font-semibold text-slate-900 whitespace-nowrap">
                                {group.label}
                              </td>
                              <td className="px-3 py-4 text-center font-mono text-base font-bold text-slate-900 tabular-nums">
                                {group.total}
                              </td>
                              <td className="px-3 py-4 text-center font-mono text-base font-bold text-rose-600 tabular-nums">
                                {group.unprocessed}
                              </td>
                              <td className="px-3 py-4 text-center font-mono text-base font-bold text-emerald-700 tabular-nums">
                                {group.closed}
                              </td>
                              <td className="px-3 py-4 text-center font-mono text-base font-semibold text-sky-700 tabular-nums">
                                {group.secondaryEntityCount}
                              </td>
                              <td className="px-3 py-4 text-center font-mono font-semibold text-slate-800 tabular-nums">
                                {group.remindedSum} lượt
                              </td>
                              <td
                                className="py-4 pr-5 pl-3 text-center whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <a
                                  href={data?.meta.sourceUrl || HANDLING_SHEET_URL}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1.5 font-semibold text-[#165193] hover:underline"
                                >
                                  <span>Mở tab</span>
                                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                </a>
                              </td>
                            </>
                          )}

                          {activeDimension === 'action' && (
                            <>
                              <td className="py-4 pr-3 pl-5 font-semibold text-slate-900 whitespace-nowrap">
                                {group.label}
                              </td>
                              <td className="px-3 py-4 text-center font-mono text-base font-bold text-slate-900 tabular-nums">
                                {group.total}
                              </td>
                              <td className="px-3 py-4 text-center font-mono text-base font-bold text-rose-600 tabular-nums">
                                {group.unprocessed}
                              </td>
                              <td className="py-4 pr-5 pl-3 text-center font-mono text-base font-bold text-emerald-700 tabular-nums">
                                {group.closed}
                              </td>
                            </>
                          )}

                          {activeDimension === 'status' && (
                            <>
                              <td className="py-4 pr-3 pl-5 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center rounded-md border px-3 py-1 text-sm font-semibold ${statusBadgeClass}`}
                                >
                                  {group.label}
                                </span>
                              </td>
                              <td className="px-3 py-4 text-center font-mono text-base font-bold text-slate-950 tabular-nums">
                                {group.total}
                              </td>
                              <td className="py-4 pr-5 pl-3 text-center font-mono text-base font-semibold text-slate-700 tabular-nums">
                                {sharePct.toFixed(1)}%
                              </td>
                            </>
                          )}

                          {activeDimension === 'repeat' && (
                            <>
                              <td className="py-4 pr-3 pl-5 whitespace-nowrap">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-slate-900">
                                    {group.label}
                                  </span>
                                  <span
                                    className={`inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-semibold leading-none ${
                                      isCtvOrAcademicLevel(group.adminLevel || 'Admin')
                                        ? 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200/80'
                                        : 'bg-blue-50 text-[#165193] ring-1 ring-inset ring-blue-200/80'
                                    }`}
                                  >
                                    {group.adminLevel || 'Admin'}
                                  </span>
                                </div>
                              </td>
                              <td className="px-3 py-4 text-center font-mono text-base font-bold text-slate-900 tabular-nums">
                                {group.total}
                              </td>
                              <td className="px-3 py-4 text-center font-mono text-base font-bold text-rose-600 tabular-nums">
                                {group.repeatCount ?? 0} lần
                              </td>
                              <td className="px-3 py-4 text-center font-mono text-base font-bold text-rose-700 tabular-nums">
                                {(group.repeatRate ?? 0).toFixed(1)}%{' '}
                                <span className="text-xs font-medium text-slate-500">
                                  ({group.repeatCount ?? 0}/{group.total})
                                </span>
                              </td>
                              <td className="px-3 py-4 text-center font-mono font-semibold text-slate-800 tabular-nums">
                                {group.remindedSum} lượt
                              </td>
                              <td className="px-3 py-4 text-center font-mono text-base font-bold text-rose-600 tabular-nums">
                                {group.unprocessed}
                              </td>
                              <td className="py-4 pr-5 pl-3 text-center font-mono text-base font-bold text-emerald-700 tabular-nums">
                                {group.closed}
                              </td>
                            </>
                          )}
                        </tr>

                        {isExpanded && (
                          <tr className="bg-slate-50/70">
                            <td colSpan={activeColSpan} className="px-5 py-3.5">
                              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                                <table className="w-full border-collapse text-left text-sm">
                                  <thead>
                                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-700">
                                      <th className="py-2.5 pr-2 pl-3.5">Cơ sở</th>
                                      <th className="px-2.5 py-2.5">Họ và tên</th>
                                      <th className="px-2.5 py-2.5 text-center">Đã nhắc nhở</th>
                                      <th className="px-2.5 py-2.5">Chi tiết vi phạm</th>
                                      <th className="px-2.5 py-2.5">Link minh chứng</th>
                                      <th className="px-2.5 py-2.5">Phương án</th>
                                      <th className="py-2.5 pr-3.5 pl-2.5">Trạng thái</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {group.records.map((rec) => {
                                      const evidenceLinks = extractNumberedEvidenceLinks(
                                        rec.evidenceUrl
                                      );
                                      const approvalTimeText = rec.leaderApproved
                                        ? rec.updatedAt.trim() ||
                                          approvalTimestamps[makeRowApprovalKey(rec)] ||
                                          formatTodayDmy(data?.meta.fetchedAt)
                                        : '';
                                      return (
                                        <tr key={rec.id}>
                                          <td className="py-2.5 pr-2 pl-3.5 whitespace-nowrap">
                                            <div className="font-semibold text-slate-900">
                                              {rec.campus}
                                            </div>
                                            {activeDimension !== 'week' && (
                                              <div className="mt-0.5 text-xs font-medium text-slate-500 tabular-nums">
                                                {rec.week}
                                                {rec.month ? ` · ${rec.month}` : ''}
                                              </div>
                                            )}
                                          </td>
                                          <td className="px-2.5 py-2.5 text-slate-800 whitespace-nowrap">
                                            {rec.adminName} ({rec.adminLevel || 'Admin'})
                                          </td>
                                          <td className="px-2.5 py-2.5 text-center font-mono text-base font-bold text-slate-900 tabular-nums">
                                            {rec.remindedCount}
                                          </td>
                                          <td className="px-2.5 py-2.5 text-slate-700 whitespace-pre-line">
                                            {rec.violationDetails !== rec.evidenceUrl
                                              ? rec.violationDetails
                                              : formatViolationSummaryFromEvidence(
                                                  rec.evidenceUrl
                                                ) ||
                                                rec.cutoffDate ||
                                                rec.dateRange ||
                                                '—'}
                                            {rec.notes && (
                                              <div className="mt-1 text-xs text-slate-500">
                                                Ghi chú: {rec.notes}
                                              </div>
                                            )}
                                          </td>
                                          <td className="px-2.5 py-2.5 align-top">
                                            <EvidencePreview
                                              urls={evidenceLinks.map((item) => item.url)}
                                              align="left"
                                              compact
                                              emptyText="—"
                                            />
                                          </td>
                                          <td className="px-2.5 py-2.5 text-slate-800 whitespace-nowrap">
                                            <div>{rec.handlingAction || '—'}</div>
                                            {approvalTimeText && (
                                              <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                                                Duyệt: {approvalTimeText}
                                              </div>
                                            )}
                                          </td>
                                          <td className="py-2.5 pr-3.5 pl-2.5 whitespace-nowrap">
                                            <span
                                              className={`font-semibold ${
                                                rec.leaderApproved
                                                  ? 'text-emerald-700'
                                                  : 'text-rose-600'
                                              }`}
                                            >
                                              {rec.processingStatus}
                                            </span>
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Explicit Confirmation Modal: Write approval dates into column N ("Thời gian cập nhật") */}
      {isStampModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="stamp-col-n-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          onClick={() => !isStamping && setIsStampModalOpen(false)}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 bg-[#165193] px-5 py-4 text-white">
              <div>
                <h3 id="stamp-col-n-title" className="text-base font-bold text-white">
                  Xác nhận ghi ngày duyệt vào cột “Thời gian cập nhật” (Cột N)
                </h3>
                <p className="mt-1 text-sm text-blue-100">
                  Các dòng đã tích ô “Trưởng nhóm đã duyệt” (cột K) nhưng cột N đang trống sẽ được
                  ghi ngày duyệt thực tế (dd/MM/yyyy).
                </p>
              </div>
              <button
                type="button"
                disabled={isStamping}
                onClick={() => setIsStampModalOpen(false)}
                aria-label="Đóng hộp thoại"
                className="rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white disabled:opacity-40 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-5 text-sm">
              {stampSuccessCount !== null ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
                  <div className="flex items-center gap-2 font-bold">
                    <CheckCircle2 className="h-4.5 w-4.5 text-emerald-600" aria-hidden="true" />
                    <span>
                      Đã ghi ngày duyệt vào cột N cho {stampSuccessCount} dòng trong sheet “Trưởng
                      nhóm xử lý”.
                    </span>
                  </div>
                  <div className="mt-3 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setIsStampModalOpen(false)}
                      className="rounded-lg bg-[#059669] px-4 py-2 text-sm font-semibold text-white hover:bg-[#047857] cursor-pointer"
                    >
                      Hoàn tất
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="max-h-60 overflow-y-auto rounded-xl border border-slate-200">
                    <table className="w-full border-collapse text-left text-sm">
                      <thead>
                        <tr className="sticky top-0 border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-700">
                          <th className="py-2.5 pr-2 pl-3">Hàng</th>
                          <th className="px-2 py-2.5">Cơ sở</th>
                          <th className="px-2 py-2.5">Họ và tên</th>
                          <th className="py-2.5 pr-3 pl-2 text-center">Ngày ghi cột N</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {rowsNeedingSheetDate.map((row) => {
                          const dateText =
                            approvalTimestamps[makeRowApprovalKey(row)] || formatTodayDmy();
                          return (
                            <tr key={row.id}>
                              <td className="py-2.5 pr-2 pl-3 font-mono text-slate-600 tabular-nums">
                                #{row.id}
                              </td>
                              <td className="px-2 py-2.5 font-semibold text-slate-900">{row.campus}</td>
                              <td className="px-2 py-2.5 text-slate-800">
                                {row.adminName} ({row.adminLevel || 'Admin'})
                              </td>
                              <td className="py-2.5 pr-3 pl-2 text-center font-mono font-semibold text-emerald-700 tabular-nums">
                                {dateText}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {stampError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-800"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                      <span>{stampError}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                    <div className="text-slate-700">
                      {isStampLinked && signedInUser ? (
                        <span>
                          Đã liên kết tài khoản:{' '}
                          <strong className="text-slate-950">
                            {signedInUser.email || signedInUser.displayName}
                          </strong>
                        </span>
                      ) : (
                        <span>Đăng nhập Google để ghi ngày duyệt vào cột N.</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isStamping}
                        onClick={() => setIsStampModalOpen(false)}
                        className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Hủy
                      </button>
                      {!isStampLinked ? (
                        <GoogleSignInButton
                          onClick={handleStampSignIn}
                          isLoading={isSigningIn}
                          label="Sign in with Google"
                        />
                      ) : (
                        <button
                          type="button"
                          disabled={isStamping || rowsNeedingSheetDate.length === 0}
                          onClick={handleConfirmStampDates}
                          className="inline-flex items-center gap-2 rounded-lg bg-[#059669] px-4 py-2 text-sm font-semibold text-white hover:bg-[#047857] disabled:opacity-60 cursor-pointer"
                        >
                          {isStamping ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                              <span>Đang ghi cột N...</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                              <span>Xác nhận ghi ngày vào cột N</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Apps Script Auto-Stamp Modal */}
      {isScriptModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="apps-script-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          onClick={() => setIsScriptModalOpen(false)}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 bg-[#165193] px-5 py-4 text-white">
              <div>
                <h3 id="apps-script-modal-title" className="text-base font-bold text-white">
                  Tự động điền ngày vào cột “Thời gian cập nhật” khi tích duyệt trên Google Sheet
                </h3>
                <p className="mt-1 text-sm text-blue-100">
                  Cài 1 lần duy nhất để mỗi khi trưởng nhóm tích cột K trực tiếp trên Sheet, cột N
                  lập tức hiện ngày hôm đó (cố định, không bị nhảy ngày).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsScriptModalOpen(false)}
                aria-label="Đóng hộp thoại"
                className="rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-5 text-sm text-slate-800">
              <ol className="list-decimal space-y-1.5 pl-4 leading-relaxed">
                <li>
                  Mở file Google Sheet{' '}
                  <a
                    href={HANDLING_SHEET_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-[#165193] hover:underline"
                  >
                    XỬ LÝ VI PHẠM ADMIN
                  </a>
                  , chọn menu <strong>Tiện ích mở rộng</strong> → <strong>Apps Script</strong>.
                </li>
                <li>
                  Xóa đoạn code mặc định, dán đoạn script bên dưới vào và bấm{' '}
                  <strong>Lưu (Ctrl + S)</strong>.
                </li>
                <li>
                  Quay lại tab <strong>“Trưởng nhóm xử lý”</strong>: khi tích ô cột <strong>K</strong>,
                  cột <strong>N (Thời gian cập nhật)</strong> sẽ hiện ngay ngày <code>dd/MM/yyyy</code>{' '}
                  (bỏ tích sẽ tự xóa).
                </li>
              </ol>

              <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-900 text-slate-100">
                <div className="flex items-center justify-between border-b border-slate-700/80 bg-slate-800/90 px-3.5 py-2.5">
                  <span className="font-mono text-xs text-slate-200">Code.gs (onEdit)</span>
                  <button
                    type="button"
                    onClick={handleCopyAppsScript}
                    className="inline-flex items-center gap-1.5 rounded-md bg-white/15 px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-white/25 cursor-pointer"
                  >
                    {copiedScript ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                        <span>Đã sao chép</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Sao chép Apps Script</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="max-h-60 overflow-auto p-3.5 font-mono text-xs leading-relaxed">
                  {ON_EDIT_APPS_SCRIPT}
                </pre>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setIsScriptModalOpen(false)}
                  className="rounded-lg bg-[#165193] px-4 py-2 text-sm font-semibold text-white hover:bg-[#124278] cursor-pointer"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
