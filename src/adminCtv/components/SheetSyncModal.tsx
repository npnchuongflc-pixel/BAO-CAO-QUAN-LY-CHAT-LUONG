import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Loader2,
  LogOut,
  SlidersHorizontal,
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
  logout,
} from '../lib/firebaseAuth';
import {
  computeRemindedCountsFromRecords,
  fetchRemindedCountsFromSheet,
  HANDLING_SHEET_URL,
  HANDLING_SPREADSHEET_ID,
  isCtvOrAcademicLevel,
  makePersonIdentityKey,
  syncHandlingReportToSheet,
  type HandlingReportItem,
  type SyncSheetResult,
} from '../lib/googleSheetsSync';
import type { HandlingSheetRecord } from '../types/evaluation';
import type { ReportWeekKey } from './CampusWarningSection';
import { GoogleSignInButton } from './GoogleSignInButton';

interface SheetSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  dateRangeText: string;
  month: string;
  daysInMonth: number;
  weekFilter: ReportWeekKey;
  onWeekFilterChange: (week: ReportWeekKey) => void;
  weekLabel: ReportWeekKey;
  cutoffDateText: string;
  items: HandlingReportItem[];
  handlingRecords?: HandlingSheetRecord[];
  onSyncComplete?: () => void;
}

function formatSyncTimestamp(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}:${ss}`;
}

export function SheetSyncModal({
  isOpen,
  onClose,
  dateRangeText,
  month,
  daysInMonth,
  weekFilter,
  onWeekFilterChange,
  weekLabel,
  cutoffDateText,
  items,
  handlingRecords = [],
  onSyncComplete,
}: SheetSyncModalProps) {
  const [user, setUser] = useState<User | null>(() => getCurrentUser());
  const [hasToken, setHasToken] = useState<boolean>(() => Boolean(getAccessToken()));
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncResult, setSyncResult] = useState<SyncSheetResult | null>(null);
  const [syncedAtText, setSyncedAtText] = useState<string>('');
  const [showPreview, setShowPreview] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [remindedCounts, setRemindedCounts] = useState<Map<string, number>>(
    () => new Map()
  );

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, token) => {
        setUser(signedInUser);
        setHasToken(Boolean(token));
      },
      (persistedUser) => {
        setUser(persistedUser ?? getCurrentUser());
        setHasToken(Boolean(getAccessToken()));
      }
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSyncResult(null);
    setSyncedAtText('');
    setShowPreview(false);
    setShowRules(false);

    const currentUser = getCurrentUser();
    setUser(currentUser);
    const token = getAccessToken();
    setHasToken(Boolean(token));
  }, [isOpen, month, weekLabel]);

  useEffect(() => {
    if (!isOpen) return;
    const token = getAccessToken();
    if (token) {
      fetchRemindedCountsFromSheet(token, month, weekLabel)
        .then(setRemindedCounts)
        .catch(() => {
          setRemindedCounts(
            computeRemindedCountsFromRecords(handlingRecords, month, weekLabel)
          );
        });
    } else {
      setRemindedCounts(
        computeRemindedCountsFromRecords(handlingRecords, month, weekLabel)
      );
    }
  }, [isOpen, month, weekLabel, handlingRecords]);

  if (!isOpen) return null;

  const isLinked = Boolean(hasToken || user);

  const violatingCampusesCount = new Set(
    items.flatMap((i) => i.campuses)
  ).size;
  const uniquePeopleCount = new Set(
    items.map((item, idx) =>
      item.adminName === 'Chưa cập nhật tên'
        ? `__unnamed_${idx}`
        : makePersonIdentityKey(item.adminName, item.adminLevel)
    )
  ).size;
  const totalViolationsCount = items.reduce(
    (sum, item) => sum + item.violationCount,
    0
  );
  const adminItemsCount = items.filter(
    (item) => !isCtvOrAcademicLevel(item.adminLevel)
  ).length;
  const ctvItemsCount = items.length - adminItemsCount;

  const weekDisplayPrefix = `Tuần ${weekFilter.replace('T', '')}`;

  const weekButtons: { key: ReportWeekKey; label: string }[] = [
    { key: 'T1', label: 'T1 (01–06)' },
    { key: 'T2', label: 'T2 (07–13)' },
    { key: 'T3', label: 'T3 (14–20)' },
    { key: 'T4', label: `T4 (21–${daysInMonth})` },
  ];

  const handleSignIn = async () => {
    setError(null);
    setIsSigningIn(true);
    try {
      const res = await googleSignIn();
      setUser(res.user);
      setHasToken(Boolean(res.accessToken));
      if (res.accessToken) {
        fetchRemindedCountsFromSheet(res.accessToken, month, weekLabel)
          .then(setRemindedCounts)
          .catch(() => {});
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Không thể đăng nhập tài khoản Google.';
      setError(msg);
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSwitchAccount = async () => {
    setError(null);
    await logout();
    setUser(null);
    setHasToken(false);
    setRemindedCounts(
      computeRemindedCountsFromRecords(handlingRecords, month, weekLabel)
    );
  };

  const handleConfirmSync = async () => {
    setError(null);
    setIsSyncing(true);
    try {
      const token = await ensureAccessToken();
      setHasToken(Boolean(token));
      setUser(getCurrentUser());

      const result = await syncHandlingReportToSheet({
        accessToken: token,
        dateRangeText,
        month,
        weekLabel,
        cutoffDateText,
        items,
      });
      setSyncResult(result);
      setSyncedAtText(formatSyncTimestamp());
      onSyncComplete?.();
      const updatedCounts = await fetchRemindedCountsFromSheet(
        token,
        month,
        weekLabel
      ).catch(() => null);
      if (updatedCounts) {
        setRemindedCounts(updatedCounts);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Không thể cập nhật dữ liệu lên Google Sheet.';
      if (msg.includes('hết hạn')) {
        clearCachedToken();
        setHasToken(false);
      }
      setError(msg);
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sheet-sync-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      onClick={() => !isSyncing && onClose()}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Navy Header Banner matching reference */}
        <div className="flex shrink-0 items-start justify-between gap-4 bg-[#165193] px-6 py-4 text-white">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15 text-white">
              <FileSpreadsheet className="h-5.5 w-5.5" aria-hidden="true" />
            </div>
            <div>
              <h3
                id="sheet-sync-title"
                className="text-lg font-bold leading-snug text-white"
              >
                Ghi Báo Cáo Xử Lý Tuần Vào Sheet “ADMIN” &amp; “CTV”
              </h3>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-blue-100">
                <span>
                  Sheet đích: <strong className="font-semibold text-white">ADMIN</strong> ({adminItemsCount}) ·{' '}
                  <strong className="font-semibold text-white">CTV</strong> ({ctvItemsCount})
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-xs text-blue-100/95">
                  ID: {HANDLING_SPREADSHEET_ID}
                </span>
                <a
                  href={HANDLING_SHEET_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md bg-white/15 px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-white/25 whitespace-nowrap"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Mở Google Sheet</span>
                </a>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={isSyncing}
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="rounded-lg p-1.5 text-white/80 transition-colors hover:bg-white/15 hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-6">
          {/* Period Selection Card matching reference */}
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200/90 bg-white px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <div className="text-xs font-bold tracking-wide text-slate-500 uppercase">
                TUẦN BÁO CÁO ĐANG CHỌN
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="text-base font-bold text-slate-900 tabular-nums whitespace-nowrap">
                  {weekDisplayPrefix}: {dateRangeText.replace(' - ', ' – ')}
                </span>
                <span className="inline-flex items-center rounded-md border border-blue-200/80 bg-blue-50 px-2.5 py-0.5 font-mono text-sm font-semibold text-blue-700 tabular-nums whitespace-nowrap">
                  Chốt: {cutoffDateText}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-nowrap sm:items-center shrink-0">
              {weekButtons.map((btn) => {
                const isActive = weekFilter === btn.key;
                return (
                  <button
                    key={btn.key}
                    type="button"
                    disabled={isSyncing}
                    onClick={() => {
                      onWeekFilterChange(btn.key);
                      setSyncResult(null);
                    }}
                    className={`rounded-lg border px-2.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                      isActive
                        ? 'border-[#165193] bg-[#165193] text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-950'
                    }`}
                  >
                    {btn.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3 Colored Summary Metric Cards matching reference */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4">
              <p className="text-sm font-semibold text-rose-800">
                Cơ sở có vi phạm (Từ Phần 2)
              </p>
              <p className="mt-1.5 font-mono text-3xl font-bold text-rose-800 tabular-nums">
                {violatingCampusesCount} cơ sở
              </p>
              <p className="mt-1.5 text-xs font-medium text-rose-700">
                Chỉ gồm các cơ sở phát sinh lỗi trong kỳ
              </p>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
              <p className="text-sm font-semibold text-amber-900">
                Tổng nhân sự vi phạm
              </p>
              <p className="mt-1.5 font-mono text-3xl font-bold text-amber-950 tabular-nums">
                {uniquePeopleCount} người
              </p>
              <p className="mt-1.5 text-xs font-medium text-amber-800">
                Tổng {totalViolationsCount} lỗi vi phạm ({weekLabel})
              </p>
            </div>

            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4">
              <p className="text-sm font-semibold text-sky-900">
                Số dòng ghi lên Sheet
              </p>
              <p className="mt-1.5 font-mono text-3xl font-bold text-sky-950 tabular-nums">
                {items.length} dòng
              </p>
              <p className="mt-1.5 text-xs font-medium text-sky-800">
                Sheet ADMIN: {adminItemsCount} · Sheet CTV:{' '}
                {ctvItemsCount > 0 ? ctvItemsCount : '0 (nếu có)'}
              </p>
            </div>
          </div>

          {/* Secondary Utility Toggle Buttons matching reference */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-slate-50/80 px-4 py-2 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100 whitespace-nowrap cursor-pointer"
            >
              <Eye className="h-4 w-4 text-slate-600" aria-hidden="true" />
              <span>Xem trước {items.length} dòng ghi vào sheet ADMIN &amp; CTV</span>
              {showPreview ? (
                <ChevronUp className="h-4 w-4 text-slate-500" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowRules((v) => !v)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <SlidersHorizontal className="h-4 w-4 text-slate-600" aria-hidden="true" />
              <span>Quy tắc cột trên Google Sheet</span>
              {showRules ? (
                <ChevronUp className="h-4 w-4 text-slate-500" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
              )}
            </button>
          </div>

          {/* Collapsible Rules & Connected Account */}
          {showRules && (
            <div className="space-y-3 rounded-xl border border-slate-200/90 bg-slate-50/70 px-4 py-4 text-sm text-slate-800 leading-relaxed">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2.5">
                <div>
                  {isLinked && user ? (
                    <span>
                      Tài khoản Google đã liên kết:{' '}
                      <strong className="font-semibold text-slate-950">
                        {user.email || user.displayName}
                      </strong>
                    </span>
                  ) : (
                    <span>Chưa liên kết tài khoản Google Sheets.</span>
                  )}
                </div>
                {isLinked && (
                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={handleSwitchAccount}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1 text-sm font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Đổi tài khoản</span>
                  </button>
                )}
              </div>
              <ul className="list-disc space-y-1 pl-4">
                <li>
                  Nhân sự bậc <strong>Admin</strong> được ghi vào sheet <strong>ADMIN</strong>; nhân
                  sự bậc <strong>CTV &amp; Học vụ</strong> được ghi vào sheet <strong>CTV</strong>.
                  Nội dung ghi khớp đúng 13 cột (<strong>A → M</strong>); mỗi nhân sự chỉ hiện trên{' '}
                  <strong>1 dòng</strong> kèm ô tích ở cột <strong>Trưởng nhóm xử lý</strong> (cột I).
                </li>
                <li>
                  Cột <strong>Link minh chứng</strong> (cột H) trình bày theo mẫu:{' '}
                  <strong>Ngày vi phạm - Cơ sở - Lỗi : link minh chứng</strong>; nếu vi phạm nhiều
                  lỗi sẽ đánh số thứ tự <strong>1., 2., 3...</strong> tương ứng từng lỗi và link.
                </li>
                <li>
                  Cột <strong>Số lần đã nhắc nhở</strong> (cột G): ban đầu có tên trên Sheet là{' '}
                  <strong>0</strong>; nếu kỳ trước <strong>Trưởng nhóm xử lý</strong> (cột I) chưa
                  tích thì lần sau vẫn là <strong>0</strong>, chỉ khi trưởng nhóm đã tích ở các kỳ
                  trước (trùng cả <strong>Họ và tên</strong> và <strong>Bậc admin</strong>) thì lần
                  sau tự động tăng lên <strong>1, 2, 3...</strong> theo đúng số lần đã tích.
                </li>
                <li>
                  Cột <strong>Phương án xử lý</strong> (cột J) gắn sẵn 4 lựa chọn:{' '}
                  <strong>Nhắc nhở</strong>, <strong>Cảnh cáo</strong>, <strong>Kỷ luật</strong>,{' '}
                  <strong>Sa thải</strong>.
                </li>
                <li>
                  Cột <strong>Trạng thái xử lý</strong> (cột L) ban đầu là{' '}
                  <strong>&ldquo;Chưa xử lý&rdquo;</strong> và tự chuyển sang{' '}
                  <strong>&ldquo;Đã xử lý&rdquo;</strong> khi tích ô{' '}
                  <strong>Trưởng nhóm xử lý</strong>.
                </li>
              </ul>
            </div>
          )}

          {/* Collapsible Preview Table */}
          {showPreview && (
            items.length === 0 ? (
              <div className="rounded-xl border border-slate-200/90 bg-slate-50/50 py-8 text-center text-sm text-slate-600">
                Không có trường hợp vi phạm nào trong kỳ đang chọn.
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-slate-200/90">
                <div className="max-h-72 overflow-x-auto overflow-y-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="sticky top-0 border-b border-slate-200/80 bg-slate-50 text-xs font-bold text-slate-700 uppercase">
                        <th className="py-3 pr-2 pl-4">Họ và tên</th>
                        <th className="px-3 py-3">Bậc &amp; Sheet</th>
                        <th className="px-3 py-3 text-center">Số lần đã nhắc nhở</th>
                        <th className="px-3 py-3">
                          Link minh chứng (Ngày vi phạm - Cơ sở - Lỗi : link minh chứng)
                        </th>
                        <th className="px-3 py-3 text-center">Trưởng nhóm xử lý</th>
                        <th className="py-3 pr-4 pl-3 text-center">Trạng thái xử lý</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {items.map((item, idx) => {
                        const remindedCount =
                          item.adminName === 'Chưa cập nhật tên'
                            ? 0
                            : remindedCounts.get(
                                makePersonIdentityKey(item.adminName, item.adminLevel)
                              ) ?? 0;
                        const hasMultiple = item.violations.length > 1;
                        const targetTab = isCtvOrAcademicLevel(item.adminLevel) ? 'CTV' : 'ADMIN';

                        return (
                          <tr key={`${item.adminName}-${item.adminLevel}-${idx}`}>
                            <td className="py-3 pr-2 pl-4 align-top whitespace-nowrap">
                              <div className="font-semibold text-slate-900">
                                {item.adminName}
                              </div>
                              {hasMultiple && (
                                <div className="mt-0.5 text-xs font-semibold text-rose-600 tabular-nums">
                                  {item.violationCount} lỗi trong tuần
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-3 align-top text-slate-700 whitespace-nowrap">
                              <div>{item.adminLevel}</div>
                              <div
                                className={`mt-0.5 text-[11px] font-bold uppercase ${
                                  targetTab === 'ADMIN' ? 'text-[#165193]' : 'text-amber-700'
                                }`}
                              >
                                → Sheet {targetTab}
                              </div>
                            </td>
                            <td className="px-3 py-3 align-top text-center font-mono text-base font-bold tabular-nums">
                              <span
                                className={
                                  remindedCount > 0 ? 'text-amber-600' : 'text-slate-800'
                                }
                              >
                                {remindedCount}
                              </span>
                            </td>
                            <td className="px-3 py-3 align-top text-slate-700">
                              <div className="space-y-1.5">
                                {item.violations.map((v, vIdx) => (
                                  <div
                                    key={`${v.isoDate}-${v.campus}-${vIdx}`}
                                    className="text-xs leading-relaxed"
                                  >
                                    <span className="font-mono font-semibold text-slate-900">
                                      {hasMultiple ? `${vIdx + 1}. ` : ''}
                                      {v.violationDate}
                                    </span>
                                    <span className="text-slate-600"> - </span>
                                    <span className="font-semibold text-slate-800">
                                      {v.campus}
                                    </span>
                                    <span className="text-slate-600"> - </span>
                                    <span className="text-slate-700">{v.errorLabel}</span>
                                    <span className="text-slate-600"> : </span>
                                    {v.evidenceLinks.length > 0 ? (
                                      <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                        {v.evidenceLinks.map((url, linkIdx) => (
                                          <a
                                            key={`${url}-${linkIdx}`}
                                            href={url}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline whitespace-nowrap"
                                          >
                                            <span>
                                              {v.evidenceLinks.length > 1
                                                ? `Xem minh chứng ${linkIdx + 1}`
                                                : 'Xem minh chứng'}
                                            </span>
                                            <ExternalLink
                                              className="h-3 w-3 shrink-0"
                                              aria-hidden="true"
                                            />
                                          </a>
                                        ))}
                                      </span>
                                    ) : (
                                      <span className="text-slate-400">Chưa có link</span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </td>
                            <td className="px-3 py-3 align-top text-center whitespace-nowrap">
                              <span className="inline-flex items-center rounded border border-slate-300 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-600">
                                ☐ Ô tích
                              </span>
                            </td>
                            <td className="py-3 pr-4 pl-3 align-top text-center whitespace-nowrap">
                              <span className="text-xs font-semibold text-rose-600">
                                Chưa xử lý
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          )}

          {/* Error Banner */}
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-rose-600"
                aria-hidden="true"
              />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Pinned Success Status + Confirmation / Auth Footer */}
        <div className="shrink-0 space-y-3 border-t border-slate-200 bg-slate-50/90 px-6 py-4">
          {syncResult && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/90 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2
                    className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600"
                    aria-hidden="true"
                  />
                  <div>
                    <h4 className="text-sm font-bold text-emerald-900">
                      Đã ghi thành công vào sheet “{syncResult.sheetTitle}” &amp; xác minh dữ liệu
                    </h4>
                    <p className="mt-0.5 text-xs text-emerald-800 tabular-nums">
                      Đã đồng bộ {syncResult.totalSyncedRows} dòng nhân sự (1 dòng/người/tuần, tự
                      động gắn ô tích cột I và 4 lựa chọn phương án cột J)
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
                      <span className="rounded-md border border-emerald-200 bg-white px-2.5 py-1 font-medium text-emerald-800">
                        Đồng bộ lúc: {syncedAtText}
                      </span>
                      <span className="rounded-md border border-emerald-200 bg-white px-2.5 py-1 font-medium text-emerald-800">
                        Sheet ADMIN: {syncResult.adminTotalRows} dòng (cập nhật{' '}
                        {syncResult.adminUpdatedCount}, thêm mới {syncResult.adminCreatedCount})
                      </span>
                      <span className="rounded-md border border-emerald-200 bg-white px-2.5 py-1 font-medium text-emerald-800">
                        Sheet CTV: {syncResult.ctvTotalRows} dòng (cập nhật{' '}
                        {syncResult.ctvUpdatedCount}, thêm mới {syncResult.ctvCreatedCount})
                      </span>
                      <a
                        href={syncResult.spreadsheetUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-md bg-[#059669] px-2.5 py-1 font-semibold text-white transition-colors hover:bg-[#047857] whitespace-nowrap"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Mở Google Sheet kỳ này</span>
                      </a>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSyncResult(null)}
                  aria-label="Ẩn thông báo thành công"
                  className="rounded-md p-1 text-emerald-700/80 transition-colors hover:bg-emerald-100 hover:text-emerald-900 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-slate-700">
              {items.length === 0 ? (
                <span>Không có nhân sự vi phạm trong kỳ đang chọn để ghi báo cáo.</span>
              ) : isLinked && user ? (
                <span>
                  Đã liên kết sẵn tài khoản{' '}
                  <strong className="font-semibold text-slate-950">
                    {user.email || user.displayName}
                  </strong>{' '}
                  — sẵn sàng ghi {items.length} hồ sơ.
                </span>
              ) : (
                <span>
                  Đăng nhập Google 1 lần để liên kết quyền ghi vào sheet &ldquo;ADMIN&rdquo; &amp; &ldquo;CTV&rdquo;.
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={isSyncing}
                onClick={onClose}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {syncResult ? 'Đóng' : 'Hủy'}
              </button>

              {!isLinked ? (
                <GoogleSignInButton
                  onClick={handleSignIn}
                  isLoading={isSigningIn}
                  label="Sign in with Google"
                />
              ) : (
                <button
                  type="button"
                  disabled={isSyncing || items.length === 0}
                  onClick={handleConfirmSync}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#059669] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#047857] disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap cursor-pointer"
                >
                  {isSyncing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Đang ghi vào “ADMIN” &amp; “CTV”...</span>
                    </>
                  ) : (
                    <>
                      <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                      <span>Xác nhận ghi vào “ADMIN” &amp; “CTV”</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
