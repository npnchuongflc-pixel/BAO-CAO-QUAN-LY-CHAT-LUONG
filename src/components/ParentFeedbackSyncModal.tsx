import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  Lock,
  RefreshCw,
  Settings2,
  X,
} from 'lucide-react';
import { SheetRowItem } from '../types';
import { getCurrentUserProfile, googleSignIn } from '../services/workspaceAuth';
import {
  APPS_SCRIPT_TEMPLATE,
  PARENT_FEEDBACK_STANDALONE_APPS_SCRIPT,
} from './facility/hygieneAppsScriptTemplate';
import {
  ExistingParentFeedbackCheckResult,
  PARENT_FEEDBACK_SHEET_NAME,
  PARENT_FEEDBACK_SPREADSHEET_ID,
  PARENT_FEEDBACK_SPREADSHEET_NAME,
  PARENT_FEEDBACK_SPREADSHEET_URL,
  ParentFeedbackSyncConfig,
  ParentFeedbackSyncResult,
  buildParentFeedbackSourceRows,
  checkExistingParentFeedbackReport,
  extractSpreadsheetIdFromInput,
  loadParentFeedbackSyncConfig,
  saveParentFeedbackSyncConfig,
  syncParentFeedbackToSheet,
} from '../services/parentFeedbackSheetService';

interface ParentFeedbackSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: SheetRowItem[];
  periodCode: string;
  periodLabel: string;
  filterSummary?: string;
  resolveDepartmentName?: (item: SheetRowItem) => string;
  config: ParentFeedbackSyncConfig;
  onConfigUpdated: (nextConfig: ParentFeedbackSyncConfig) => void;
  onSyncCompleted: (result: ParentFeedbackSyncResult) => void;
}

const isSafeSpreadsheetUrl = (url?: string): boolean =>
  typeof url === 'string' && url.startsWith('https://docs.google.com/spreadsheets/');

export const ParentFeedbackSyncModal: React.FC<ParentFeedbackSyncModalProps> = ({
  isOpen,
  onClose,
  items,
  periodCode,
  periodLabel,
  filterSummary,
  resolveDepartmentName,
  config,
  onConfigUpdated,
  onSyncCompleted,
}) => {
  const [isChecking, setIsChecking] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSigningInFallback, setIsSigningInFallback] = useState(false);
  const [needsScriptUpdate, setNeedsScriptUpdate] = useState(false);
  const [copiedScript, setCopiedScript] = useState<'standalone' | 'merged' | null>(null);
  const [userLabel, setUserLabel] = useState('');
  const [checkResult, setCheckResult] = useState<ExistingParentFeedbackCheckResult | null>(null);
  const [syncResult, setSyncResult] = useState<ParentFeedbackSyncResult | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const [showPreviewRows, setShowPreviewRows] = useState(false);
  const [showSheetConfig, setShowSheetConfig] = useState(false);

  const [sheetIdDraft, setSheetIdDraft] = useState(
    config.spreadsheetId || PARENT_FEEDBACK_SPREADSHEET_ID,
  );
  const [scriptUrlDraft, setScriptUrlDraft] = useState(config.appsScriptUrl || '');
  const [savingConfig, setSavingConfig] = useState(false);

  const hasAutoTriggeredOnOpenRef = useRef(false);

  useEffect(() => {
    setSheetIdDraft(config.spreadsheetId || PARENT_FEEDBACK_SPREADSHEET_ID);
    setScriptUrlDraft(config.appsScriptUrl || '');
  }, [config]);

  const sourceRows = useMemo(
    () => buildParentFeedbackSourceRows(items, periodCode, periodLabel, resolveDepartmentName),
    [items, periodCode, periodLabel, resolveDepartmentName],
  );

  const summaryTotals = useMemo(() => {
    const urgentCount = items.filter((item) => item.rating != null && item.rating <= 2).length;
    const pendingCount = items.filter((item) => item.processStatus !== 'Đã xử lý').length;
    return {
      totalCount: items.length,
      urgentCount,
      pendingCount,
    };
  }, [items]);

  const handleExecuteSync = async (
    mode: 'create' | 'update',
    preferOAuth = false,
    configOverride?: ParentFeedbackSyncConfig,
  ) => {
    if (sourceRows.length === 0) return;
    setIsSyncing(true);
    setErrorMsg('');
    if (preferOAuth) {
      setNeedsScriptUpdate(false);
    }

    try {
      const cleanId = extractSpreadsheetIdFromInput(
        configOverride?.spreadsheetId || sheetIdDraft,
      );
      const cleanScriptUrl =
        configOverride?.appsScriptUrl !== undefined
          ? configOverride.appsScriptUrl
          : scriptUrlDraft.trim();

      const savedCfg = saveParentFeedbackSyncConfig({
        spreadsheetId: cleanId,
        appsScriptUrl: cleanScriptUrl,
      });
      onConfigUpdated(savedCfg);

      const res = await syncParentFeedbackToSheet({
        periodCode,
        periodLabel,
        sourceRows,
        mode,
        preferOAuth,
        spreadsheetId: cleanId,
        scriptUrl: cleanScriptUrl,
      });

      if (res.needsScriptUpdate) {
        setNeedsScriptUpdate(true);
        setErrorMsg(res.message);
        return;
      }

      if (res.alreadyExists) {
        setCheckResult({
          spreadsheetFound: true,
          spreadsheetId: res.spreadsheetId,
          spreadsheetUrl: res.spreadsheetUrl,
          periodExists: true,
          periodCode,
          sheetId: res.sheetId,
          sheetTitle: res.sheetTitle || PARENT_FEEDBACK_SHEET_NAME,
          existingRowCount: res.existingRowCount || sourceRows.length,
          tabUrl: res.tabUrl || res.spreadsheetUrl,
        });
        return;
      }

      if (!res.success) {
        setErrorMsg(res.message);
        return;
      }

      setNeedsScriptUpdate(false);
      setShowSheetConfig(false);
      setSyncResult(res);
      setCheckResult({
        spreadsheetFound: true,
        spreadsheetId: res.spreadsheetId,
        spreadsheetUrl: res.spreadsheetUrl,
        periodExists: true,
        periodCode,
        sheetId: res.sheetId,
        sheetTitle: res.sheetTitle || PARENT_FEEDBACK_SHEET_NAME,
        existingRowCount: res.totalRowsVerified,
        tabUrl: res.tabUrl || res.spreadsheetUrl,
      });
      onConfigUpdated(loadParentFeedbackSyncConfig());
      onSyncCompleted(res);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Đồng bộ Google Sheet thất bại. Dữ liệu chưa được ghi.');
    } finally {
      setIsSyncing(false);
    }
  };

  const runLiveCheck = async (allowAutoCreate = false) => {
    setIsChecking(true);
    setErrorMsg('');
    setSyncResult(null);
    setCheckResult(null);
    setNeedsScriptUpdate(false);

    try {
      const profile = getCurrentUserProfile();
      setUserLabel(profile.label);

      const cleanId = extractSpreadsheetIdFromInput(sheetIdDraft || config.spreadsheetId);
      const res = await checkExistingParentFeedbackReport(periodCode, periodLabel, cleanId);
      if (res.error) {
        if (allowAutoCreate && sourceRows.length > 0) {
          setIsChecking(false);
          await handleExecuteSync('create', false);
          return;
        }
        setErrorMsg(res.error);
        return;
      }
      if (res.result) {
        setCheckResult(res.result);
        // Behavior matching Phần 2: if this period doesn't exist yet on Google Sheet, immediately create it!
        if (allowAutoCreate && !res.result.periodExists && sourceRows.length > 0) {
          setIsChecking(false);
          await handleExecuteSync('create', false);
          return;
        }
      }
    } catch (err: any) {
      if (allowAutoCreate && sourceRows.length > 0) {
        setIsChecking(false);
        await handleExecuteSync('create', false);
        return;
      }
      setErrorMsg(err?.message || 'Không thể kiểm tra trạng thái Google Sheet.');
    } finally {
      setIsChecking(false);
    }
  };

  useEffect(() => {
    if (!isOpen) {
      hasAutoTriggeredOnOpenRef.current = false;
      return;
    }
    setSyncResult(null);
    setErrorMsg('');
    setNeedsScriptUpdate(false);
    const shouldAutoCreate = !hasAutoTriggeredOnOpenRef.current;
    hasAutoTriggeredOnOpenRef.current = true;
    void runLiveCheck(shouldAutoCreate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, periodCode]);

  if (!isOpen) return null;

  const handleCopyAppsScript = async (variant: 'standalone' | 'merged' = 'standalone') => {
    try {
      const codeToCopy =
        variant === 'standalone' ? PARENT_FEEDBACK_STANDALONE_APPS_SCRIPT : APPS_SCRIPT_TEMPLATE;
      await navigator.clipboard.writeText(codeToCopy);
      setCopiedScript(variant);
      setTimeout(() => setCopiedScript(null), 3000);
    } catch {
      setErrorMsg('Trình duyệt không cho sao chép tự động. Vui lòng thử lại.');
    }
  };

  const handleSaveConfig = async (retrySyncMode?: 'create' | 'update') => {
    setSavingConfig(true);
    setErrorMsg('');
    try {
      const cleanId = extractSpreadsheetIdFromInput(sheetIdDraft);
      const cleanScriptUrl = scriptUrlDraft.trim();
      setScriptUrlDraft(cleanScriptUrl);
      const updated = saveParentFeedbackSyncConfig({
        spreadsheetId: cleanId,
        appsScriptUrl: cleanScriptUrl,
      });
      onConfigUpdated(updated);
      if (!retrySyncMode) {
        setShowSheetConfig(false);
      }
      if (retrySyncMode) {
        await handleExecuteSync(retrySyncMode, false, updated);
      } else if (sourceRows.length > 0 && !syncResult?.success) {
        await handleExecuteSync(checkResult?.periodExists ? 'update' : 'create', false, updated);
      } else {
        await runLiveCheck(false);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Không thể lưu cấu hình Google Sheet / Apps Script.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleOAuthFallbackSync = async (mode: 'create' | 'update') => {
    setIsSigningInFallback(true);
    setErrorMsg('');
    try {
      const signedIn = await googleSignIn();
      if (!signedIn) {
        setErrorMsg('Bạn đã đóng cửa sổ đăng nhập Google trước khi hoàn tất.');
        return;
      }
      const profile = getCurrentUserProfile();
      setUserLabel(profile.label);
      await handleExecuteSync(mode, true);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Đăng nhập Google Workspace thất bại.');
    } finally {
      setIsSigningInFallback(false);
    }
  };

  const activeSpreadsheetId =
    checkResult?.spreadsheetId || config.spreadsheetId || PARENT_FEEDBACK_SPREADSHEET_ID;
  const activeSpreadsheetUrl = `https://docs.google.com/spreadsheets/d/${activeSpreadsheetId}/edit`;
  const existingTabUrl =
    checkResult?.tabUrl || checkResult?.spreadsheetUrl || activeSpreadsheetUrl || PARENT_FEEDBACK_SPREADSHEET_URL;
  const currentSyncMode: 'create' | 'update' = checkResult?.periodExists ? 'update' : 'create';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="parent-feedback-gsheet-modal-title"
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header (identical gradient style to Phần 2 WeeklyWarningSheetModal) */}
        <div className="px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-[#1A3A5C] to-[#1B5EA6] text-white flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0 mt-0.5">
              <FileSpreadsheet className="w-5 h-5 text-emerald-300" />
            </div>
            <div>
              <h3 id="parent-feedback-gsheet-modal-title" className="text-sm sm:text-base font-bold">
                Ghi Báo Cáo Xử Lý Phản Hồi Vào Sheet “{PARENT_FEEDBACK_SHEET_NAME}”
              </h3>
              <div className="text-xs text-sky-100 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>
                  File: <strong className="text-white">{PARENT_FEEDBACK_SPREADSHEET_NAME}</strong> • Tab:{' '}
                  <strong className="text-white">{PARENT_FEEDBACK_SHEET_NAME}</strong> • ID:{' '}
                  <strong className="text-white font-mono">{activeSpreadsheetId}</strong>
                </span>
                {isSafeSpreadsheetUrl(existingTabUrl) && (
                  <a
                    href={existingTabUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/15 hover:bg-white/25 text-white font-semibold transition-colors"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Mở Google Sheet</span>
                  </a>
                )}
                {userLabel && <span className="text-emerald-200">• Google: {userLabel}</span>}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
            aria-label="Đóng hộp thoại"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs text-slate-700">
          {/* Selected period + filter scope header */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                Kỳ &amp; phạm vi lọc đang chọn tại Xử lý phản hồi phụ huynh
              </span>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-[#1A3A5C]">{periodLabel}</span>
                {filterSummary && (
                  <span className="px-2 py-0.5 rounded bg-sky-100 text-[#1B5EA6] text-[11px] font-semibold">
                    {filterSummary}
                  </span>
                )}
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-mono text-[11px] font-semibold text-slate-700 self-start sm:self-center">
              Mã kỳ: {periodCode}
            </span>
          </div>

          {/* 3 KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="p-3 rounded-xl border border-rose-200 bg-rose-50/70">
              <span className="text-[11px] font-semibold text-rose-700 block">
                Phản hồi cần xử lý
              </span>
              <span className="text-lg font-extrabold text-rose-800 font-mono tabular-nums">
                {summaryTotals.totalCount} phản hồi
              </span>
              <span className="block text-[10.5px] text-rose-600 mt-0.5">
                Khớp 100% danh sách sau bộ lọc hiện tại
              </span>
            </div>
            <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/70">
              <span className="text-[11px] font-semibold text-amber-800 block">
                Phản hồi khẩn cấp (1–2 ★)
              </span>
              <span className="text-lg font-extrabold text-amber-900 font-mono tabular-nums">
                {summaryTotals.urgentCount} phản hồi
              </span>
              <span className="block text-[10.5px] text-amber-700 mt-0.5">
                Ưu tiên phân công bộ phận xử lý ngay
              </span>
            </div>
            <div className="p-3 rounded-xl border border-sky-200 bg-sky-50/70">
              <span className="text-[11px] font-semibold text-[#1B5EA6] block">
                Chưa đóng / Đang theo dõi
              </span>
              <span className="text-lg font-extrabold text-[#1A3A5C] font-mono tabular-nums">
                {summaryTotals.pendingCount} phản hồi
              </span>
              <span className="block text-[10.5px] text-sky-700 mt-0.5">
                Gồm checkbox tiếp nhận, phương án &amp; QLCL xác nhận
              </span>
            </div>
          </div>

          {/* Action bar */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPreviewRows((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5 text-slate-500" />
              <span>
                {showPreviewRows
                  ? 'Ẩn danh sách dòng nguồn'
                  : `Xem trước ${sourceRows.length} dòng ghi vào "${PARENT_FEEDBACK_SHEET_NAME}"`}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowSheetConfig((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5 text-slate-500" />
              <span>Cấu hình Link Sheet &amp; Apps Script</span>
            </button>
          </div>

          {/* Collapsible Sheet ID & Apps Script URL Config */}
          {showSheetConfig && (
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
              <div>
                <label className="block font-bold text-slate-700">
                  Link hoặc ID file Google Sheet cố định ({PARENT_FEEDBACK_SPREADSHEET_NAME})
                </label>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Mặc định trỏ vào file <span className="font-mono">{PARENT_FEEDBACK_SPREADSHEET_ID}</span> và ghi vào tab{' '}
                  <strong>“{PARENT_FEEDBACK_SHEET_NAME}”</strong>.
                </p>
                <input
                  type="text"
                  value={sheetIdDraft}
                  onChange={(e) => setSheetIdDraft(e.target.value)}
                  placeholder={PARENT_FEEDBACK_SPREADSHEET_ID}
                  className="mt-1.5 w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-800 focus:outline-none focus:border-[#1B5EA6]"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700">
                  URL Web App Google Apps Script (<span className="font-mono">/exec</span>) — ghi không cần đăng nhập
                </label>
                <input
                  type="text"
                  value={scriptUrlDraft}
                  onChange={(e) => setScriptUrlDraft(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec (để trống nếu dùng URL mặc định hệ thống)"
                  className="mt-1.5 w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-800 focus:outline-none focus:border-[#1B5EA6]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyAppsScript('standalone')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                  >
                    {copiedScript === 'standalone' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-500" />
                    )}
                    <span>
                      {copiedScript === 'standalone' ? 'Đã sao chép mã riêng!' : 'Sao chép mã Apps Script riêng (script.new)'}
                    </span>
                  </button>
                  <a
                    href="https://script.new"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[#1B5EA6] font-semibold"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Mở script.new</span>
                  </a>
                </div>

                <button
                  type="button"
                  onClick={() => void handleSaveConfig()}
                  disabled={savingConfig || isSyncing}
                  className="px-3.5 py-1.5 rounded-lg bg-[#1B5EA6] hover:bg-[#154b86] text-white font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingConfig || isSyncing
                    ? 'Đang lưu & đồng bộ...'
                    : sourceRows.length > 0 && !syncResult?.success
                      ? 'Lưu cấu hình & Đồng bộ ngay'
                      : 'Lưu cấu hình & Kiểm tra lại'}
                </button>
              </div>
            </div>
          )}

          {/* Collapsible Preview Table */}
          {showPreviewRows && (
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="max-h-56 overflow-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-slate-100 text-slate-600 uppercase font-bold sticky top-0">
                    <tr>
                      <th className="p-2">Mã hồ sơ</th>
                      <th className="p-2 text-center">Ngày</th>
                      <th className="p-2">Học viên</th>
                      <th className="p-2 text-center">Cơ sở</th>
                      <th className="p-2 text-center">Môn</th>
                      <th className="p-2 text-center">Rating</th>
                      <th className="p-2">Bộ phận phụ trách</th>
                      <th className="p-2">Nội dung phản hồi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sourceRows.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="p-4 text-center text-slate-500">
                          Không có phản hồi nào phù hợp với bộ lọc hiện tại.
                        </td>
                      </tr>
                    ) : (
                      sourceRows.map((row, idx) => (
                        <tr key={`${row.recordCode}_${row.date}_${row.student}_${idx}`} className="hover:bg-slate-50">
                          <td className="p-2 font-mono text-[10px] text-slate-600 whitespace-nowrap font-semibold">
                            {row.recordCode}
                          </td>
                          <td className="p-2 text-center font-mono text-[10.5px] text-slate-700 whitespace-nowrap">
                            {row.date}
                          </td>
                          <td className="p-2 font-semibold text-slate-800 whitespace-nowrap">
                            {row.student}
                          </td>
                          <td className="p-2 text-center text-slate-700 whitespace-nowrap">
                            {row.facility}
                          </td>
                          <td className="p-2 text-center text-slate-700 whitespace-nowrap">
                            {row.subject}
                          </td>
                          <td className="p-2 text-center font-bold text-rose-700 whitespace-nowrap">
                            {row.rating}
                          </td>
                          <td className="p-2 font-semibold text-[#1B5EA6] whitespace-nowrap">
                            {row.departmentName}
                          </td>
                          <td className="p-2 text-slate-600 max-w-xs truncate" title={row.detail}>
                            {row.detail}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Error Banner */}
          {errorMsg && !needsScriptUpdate && (
            <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <div>
                <p className="font-bold">Chưa ghi được lên tab “{PARENT_FEEDBACK_SHEET_NAME}”</p>
                <p className="mt-0.5">{errorMsg}</p>
              </div>
            </div>
          )}

          {/* One-Time Apps Script Update Card (matching Phần 2) */}
          {needsScriptUpdate && (
            <div className="p-4 rounded-xl border-2 border-amber-300 bg-amber-50 space-y-3">
              {errorMsg && (
                <div className="p-3 rounded-lg border border-rose-300 bg-rose-50 text-rose-900 flex items-start gap-2 text-[11.5px]">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Chi tiết lỗi khi gọi link Apps Script vừa thử: </span>
                    <span>{errorMsg}</span>
                  </div>
                </div>
              )}

              <div className="flex items-start gap-2.5">
                <Code2 className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-1.5">
                  <h4 className="font-bold text-amber-950 text-xs sm:text-sm">
                    Tạo 1 Apps Script riêng (~30 giây) để không bị xung đột hay mất script cũ trên file “{PARENT_FEEDBACK_SPREADSHEET_NAME}”
                  </h4>
                  <p className="text-amber-900 leading-relaxed">
                    Thay vì sửa file <span className="font-mono">Mã.gs / Code.gs</span> đang có trên Sheet (dễ bị hàm <span className="font-mono">doPost</span> cũ ghi đè), bạn chỉ cần tạo 1 dự án script mới hoàn toàn (chỉ làm 1 lần, không ảnh hưởng bất kỳ báo cáo nào khác):
                  </p>
                  <ol className="list-decimal pl-4 space-y-1 text-amber-950 text-[11.5px]">
                    <li>
                      Nếu <strong>đã tạo script riêng</strong> trước đó, hãy mở lại dự án script đó (hoặc bấm <strong>Mở script.new</strong> để tạo mới).
                    </li>
                    <li>
                      Bấm <strong>1. Sao chép mã Apps Script riêng</strong> bên dưới → dán đè toàn bộ (<strong>Ctrl+A → Ctrl+V</strong>) → nhấn <strong>Lưu (Ctrl+S)</strong>.
                    </li>
                    <li>
                      Nếu cập nhật dự án cũ: chọn <strong>Triển khai &gt; Quản lý các mục đã triển khai &gt; Chỉnh sửa &gt; Phiên bản: chọn “Phiên bản mới”</strong> &gt; <strong>Triển khai</strong> (nếu tạo mới: <strong>Triển khai mới &gt; Ứng dụng web &gt; Bất kỳ ai</strong>). Bấm <strong>Cho phép truy cập</strong> nếu Google hỏi quyền tự động ghi cột M khi tick cột J, rồi dán link <span className="font-mono">/exec</span> (nếu tạo link mới) và bấm <strong>Lưu URL &amp; Ghi ngay</strong>.
                    </li>
                  </ol>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyAppsScript('standalone')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold shadow-2xs transition-colors cursor-pointer"
                >
                  {copiedScript === 'standalone' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {copiedScript === 'standalone' ? 'Đã sao chép mã riêng!' : '1. Sao chép mã Apps Script riêng'}
                  </span>
                </button>
                <a
                  href="https://script.new"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1A3A5C] hover:bg-[#142e4a] text-white font-bold shadow-2xs transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Mở script.new (tạo script mới)</span>
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopyAppsScript('merged')}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-amber-300 bg-white hover:bg-amber-100/60 text-amber-900 text-[11px] font-semibold transition-colors cursor-pointer"
                >
                  {copiedScript === 'merged' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                  <span>
                    {copiedScript === 'merged' ? 'Đã chép bản gộp!' : 'Hoặc chép bản gộp đầy đủ'}
                  </span>
                </button>
              </div>

              <div className="pt-1 space-y-1.5">
                <label className="block font-bold text-amber-950 text-[11px]">
                  2. Dán URL Web App Apps Script (/exec) sau khi triển khai (hoặc để trống nếu giữ URL mặc định của hệ thống):
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={scriptUrlDraft}
                    onChange={(e) => setScriptUrlDraft(e.target.value)}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    className="flex-1 px-3 py-1.5 rounded-lg border border-amber-300 bg-white font-mono text-xs text-slate-800 focus:outline-none focus:border-[#1B5EA6]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveConfig(currentSyncMode)}
                    disabled={savingConfig || isSyncing}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${(savingConfig || isSyncing) ? 'animate-spin' : ''}`} />
                    <span>
                      {savingConfig || isSyncing ? 'Đang ghi & kiểm tra...' : 'Lưu URL & Ghi ngay'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="pt-2 border-t border-amber-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-900">
                <span>
                  Hoặc nếu bạn muốn ghi ngay lập tức bằng tài khoản Google (không cần cập nhật Apps Script ngay):
                </span>
                <button
                  type="button"
                  onClick={() => void handleOAuthFallbackSync(currentSyncMode)}
                  disabled={isSigningInFallback || isSyncing}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold cursor-pointer disabled:opacity-60"
                >
                  <span>
                    {isSigningInFallback ? 'Đang kết nối Google...' : 'Ghi trực tiếp bằng tài khoản Google'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Checking / Auto-writing Loader */}
          {(isChecking || (isSyncing && !syncResult)) && !needsScriptUpdate && (
            <div className="p-4 rounded-xl border border-sky-200 bg-sky-50 text-sky-900 flex items-center gap-2.5">
              <RefreshCw className="w-4 h-4 animate-spin text-[#1B5EA6]" />
              <span>
                {isSyncing
                  ? `Đang ghi ${sourceRows.length} phản hồi (đủ 17 cột theo dõi) vào tab "${PARENT_FEEDBACK_SHEET_NAME}" và đọc kiểm tra lại...`
                  : `Đang kiểm tra tab "${PARENT_FEEDBACK_SHEET_NAME}" xem kỳ [${periodLabel}] đã có dữ liệu chưa...`}
              </span>
            </div>
          )}

          {/* Verified Success Result */}
          {syncResult && syncResult.success && (
            <div className="p-4 rounded-xl border border-emerald-300 bg-emerald-50 space-y-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h4 className="font-bold text-emerald-950 text-xs sm:text-sm">
                    {syncResult.mode === 'create'
                      ? `Đã ghi thành công vào tab “${PARENT_FEEDBACK_SHEET_NAME}” & xác minh dữ liệu`
                      : `Đã cập nhật thành công tab “${PARENT_FEEDBACK_SHEET_NAME}” & xác minh dữ liệu`}
                  </h4>
                  <p className="text-emerald-900">{syncResult.message}</p>
                  <div className="flex flex-wrap gap-2 pt-1 text-[11px] font-mono">
                    {syncResult.syncedAt && (
                      <span className="px-2 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800">
                        Đồng bộ lúc: {syncResult.syncedAt}
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800">
                      Cập nhật: {syncResult.updatedCount}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800">
                      Thêm mới: {syncResult.addedCount}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800">
                      Tổng dòng kỳ này: {syncResult.totalRowsVerified}
                    </span>
                  </div>
                  {syncResult.editTriggerActive === false && (
                    <div className="mt-2 p-2.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-[11px] leading-relaxed">
                      <strong>Lưu ý kích hoạt tự ghi cột M khi tick cột J:</strong> Google chưa cấp quyền tạo trigger tự động cho Apps Script{syncResult.editTriggerError ? ` (${syncResult.editTriggerError})` : ''}. Hãy mở dự án Apps Script → trên thanh công cụ chọn hàm <code className="font-mono font-bold">caiDatTuDongGhiThoiGian</code> → bấm <strong>Chạy (Run)</strong> và bấm Cho phép 1 lần là cột M sẽ tự điền mỗi khi tick.
                    </div>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {isSafeSpreadsheetUrl(syncResult.tabUrl || syncResult.spreadsheetUrl) && (
                  <a
                    href={syncResult.tabUrl || syncResult.spreadsheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-2xs transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Mở Google Sheet kỳ này</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-100/50 text-emerald-900 font-semibold cursor-pointer"
                >
                  Hoàn tất
                </button>
              </div>
            </div>
          )}

          {/* Second-Click Confirmation Dialog when period already exists (exact Phần 2 workflow) */}
          {!isChecking && !isSyncing && !syncResult?.success && !needsScriptUpdate && checkResult?.periodExists && (
            <div className="p-4 rounded-xl border-2 border-amber-300 bg-amber-50 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1.5">
                  <p className="font-bold text-amber-950 text-xs sm:text-sm leading-relaxed">
                    Báo cáo phản hồi [{periodLabel}] đã được tạo. Bạn muốn mở báo cáo hiện có hay cập nhật lại dữ liệu?
                  </p>
                  <p className="text-[11px] text-amber-900 leading-relaxed">
                    Dữ liệu kỳ này đang có trong tab <strong className="font-mono">{checkResult.sheetTitle}</strong> ({checkResult.existingRowCount} hồ sơ). Khi chọn <strong>“Cập nhật lại”</strong>, hệ thống chỉ làm mới các cột nguồn (Mã hồ sơ, Kỳ báo cáo, Ngày, Học viên, Cơ sở, Môn, Rating, Nội dung phản hồi), thêm phản hồi mới phát sinh và <strong>giữ nguyên toàn bộ cột Bộ phận phụ trách, Đã tiếp nhận / duyệt, Phương án xử lý, Ghi chú &amp; xác nhận của QLCL</strong> (dữ liệu các kỳ khác giữ nguyên 100%).
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {isSafeSpreadsheetUrl(existingTabUrl) && (
                  <a
                    href={existingTabUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-2xs transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Mở báo cáo hiện có</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSyncing}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={() => void handleExecuteSync('update')}
                  disabled={isSyncing || sourceRows.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1B5EA6] hover:bg-[#154b86] text-white font-bold shadow-2xs transition-colors cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span>Cập nhật lại</span>
                </button>
              </div>
            </div>
          )}

          {/* Manual Create Box when period does not exist yet & retry after config */}
          {!isChecking && !isSyncing && !syncResult?.success && !needsScriptUpdate && (!checkResult || !checkResult.periodExists) && (
            <div className="p-4 rounded-xl border border-sky-200 bg-sky-50/70 space-y-3">
              <div className="space-y-1">
                <p className="font-bold text-[#1A3A5C] text-xs sm:text-sm">
                  Ghi dữ liệu [{periodLabel}] vào tab “{PARENT_FEEDBACK_SHEET_NAME}”
                </p>
                <p className="text-slate-600 leading-relaxed">
                  Dữ liệu gồm <strong>{sourceRows.length} phản hồi</strong> sẽ được ghi vào file{' '}
                  <strong>“{PARENT_FEEDBACK_SPREADSHEET_NAME}”</strong> → tab{' '}
                  <strong className="text-[#1A3A5C]">“{PARENT_FEEDBACK_SHEET_NAME}”</strong> với đầy đủ thông tin phản hồi + cột{' '}
                  <strong>Bộ phận phụ trách</strong>, <strong>Đã tiếp nhận / duyệt</strong>, <strong>Phương án xử lý</strong> &amp; <strong>QLCL xác nhận</strong>.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSyncing}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={() => void handleExecuteSync('create')}
                  disabled={isSyncing || sourceRows.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold shadow-2xs transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>
                    {sourceRows.length === 0
                      ? 'Không có phản hồi trong kỳ lọc'
                      : `Ghi vào tab "${PARENT_FEEDBACK_SHEET_NAME}" (${sourceRows.length} dòng)`}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
