import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Crown,
  ExternalLink,
  FileSpreadsheet,
  Lock,
  Palette,
  RefreshCw,
  Settings2,
  X,
} from 'lucide-react';
import {
  TeachingAuditItem,
  TeachingFilterState,
  TeachingViolationResolutionRecord,
} from '../../types';
import { getWeekOfMonthFromDate } from '../../services/teachingSheetService';
import { getCurrentUserProfile, googleSignIn } from '../../services/workspaceAuth';
import { TEACHER_VIOLATION_APPS_SCRIPT_TEMPLATE } from './teacherViolationAppsScriptTemplate';
import {
  CHESS_VIOLATION_SHEET_NAME,
  DRAW_VIOLATION_SHEET_NAME,
  ExistingTeacherViolationCheckResult,
  TEACHER_VIOLATION_SPREADSHEET_ID,
  TEACHER_VIOLATION_SPREADSHEET_NAME,
  TEACHER_VIOLATION_SPREADSHEET_URL,
  TeacherViolationSyncConfig,
  TeacherViolationSyncResult,
  buildTeacherViolationSourceRows,
  checkExistingTeacherViolationReport,
  deriveTeacherViolationPeriod,
  extractTeacherViolationSpreadsheetId,
  fetchServerTeacherViolationConfig,
  loadTeacherViolationSyncConfig,
  saveServerTeacherViolationConfig,
  syncTeacherViolationsToSheet,
} from '../../services/teacherViolationSheetService';

interface TeacherViolationSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  baseItems: TeachingAuditItem[];
  filters: TeachingFilterState;
  initialWeekFilter: 'all' | '1' | '2' | '3' | '4';
  currentMonthKey: string;
  resolutions: Map<string, TeachingViolationResolutionRecord>;
  onSyncCompleted?: (result: TeacherViolationSyncResult) => void;
}

const isSafeSpreadsheetUrl = (url?: string): boolean =>
  typeof url === 'string' && url.startsWith('https://docs.google.com/spreadsheets/');

export const TeacherViolationSyncModal: React.FC<TeacherViolationSyncModalProps> = ({
  isOpen,
  onClose,
  baseItems,
  filters,
  initialWeekFilter,
  currentMonthKey,
  resolutions,
  onSyncCompleted,
}) => {
  const [modalWeek, setModalWeek] = useState<'all' | '1' | '2' | '3' | '4'>(initialWeekFilter);
  const [config, setConfig] = useState<TeacherViolationSyncConfig>(() => loadTeacherViolationSyncConfig());
  const [sheetIdDraft, setSheetIdDraft] = useState(
    config.spreadsheetId || TEACHER_VIOLATION_SPREADSHEET_ID,
  );
  const [scriptUrlDraft, setScriptUrlDraft] = useState(config.appsScriptUrl || '');

  const [isChecking, setIsChecking] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSigningInFallback, setIsSigningInFallback] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [needsScriptUpdate, setNeedsScriptUpdate] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [userLabel, setUserLabel] = useState('');
  const [checkResult, setCheckResult] = useState<ExistingTeacherViolationCheckResult | null>(null);
  const [syncResult, setSyncResult] = useState<TeacherViolationSyncResult | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const [showPreviewRows, setShowPreviewRows] = useState(false);
  const [previewTab, setPreviewTab] = useState<'chess' | 'draw'>('chess');
  const [showSheetConfig, setShowSheetConfig] = useState(false);

  const checkSeqRef = useRef(0);

  const isSingleMonthMode = Boolean(
    !filters.startDate &&
      !filters.endDate &&
      !filters.selectedDate &&
      (!filters.week || filters.week === 'all') &&
      filters.month &&
      filters.month !== 'all'
  );

  // Sync modalWeek whenever dialog opens
  useEffect(() => {
    if (isOpen) {
      setModalWeek(initialWeekFilter);
    }
  }, [isOpen, initialWeekFilter]);

  // Load persisted server config on open
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void fetchServerTeacherViolationConfig().then((cfg) => {
      if (cancelled) return;
      setConfig(cfg);
      setSheetIdDraft(cfg.spreadsheetId || TEACHER_VIOLATION_SPREADSHEET_ID);
      setScriptUrlDraft(cfg.appsScriptUrl || '');
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const weekViolationCounts = useMemo(() => {
    const counts: Record<'all' | '1' | '2' | '3' | '4', number> = {
      all: 0,
      '1': 0,
      '2': 0,
      '3': 0,
      '4': 0,
    };
    baseItems.forEach((item) => {
      if (item.result !== 'Vi phạm') return;
      counts.all += 1;
      const w = String(getWeekOfMonthFromDate(item.date)) as '1' | '2' | '3' | '4';
      counts[w] += 1;
    });
    return counts;
  }, [baseItems]);

  const scopedItems = useMemo(() => {
    if (!isSingleMonthMode || modalWeek === 'all') return baseItems;
    const targetWeek = Number(modalWeek);
    return baseItems.filter((item) => getWeekOfMonthFromDate(item.date) === targetWeek);
  }, [baseItems, isSingleMonthMode, modalWeek]);

  const { periodCode, periodLabel } = useMemo(
    () => deriveTeacherViolationPeriod(filters, modalWeek, currentMonthKey),
    [filters, modalWeek, currentMonthKey],
  );

  const { chessRows, drawRows, allRows, totalOccurrences } = useMemo(
    () => buildTeacherViolationSourceRows(scopedItems, resolutions),
    [scopedItems, resolutions],
  );

  const occurrenceTotals = useMemo(() => {
    const chessOccurrences = chessRows.reduce((s, r) => s + r.violationCount, 0);
    const drawOccurrences = drawRows.reduce((s, r) => s + r.violationCount, 0);
    return { chessOccurrences, drawOccurrences };
  }, [chessRows, drawRows]);

  useEffect(() => {
    if (previewTab === 'chess' && chessRows.length === 0 && drawRows.length > 0) {
      setPreviewTab('draw');
    } else if (previewTab === 'draw' && drawRows.length === 0 && chessRows.length > 0) {
      setPreviewTab('chess');
    }
  }, [chessRows.length, drawRows.length, previewTab]);

  const runLiveCheck = async (overrideSpreadsheetId?: string) => {
    const reqId = ++checkSeqRef.current;
    setIsChecking(true);
    setErrorMsg('');
    setSyncResult(null);
    setCheckResult(null);
    setNeedsScriptUpdate(false);

    try {
      const profile = getCurrentUserProfile();
      setUserLabel(profile.label);
      const cleanId = extractTeacherViolationSpreadsheetId(
        overrideSpreadsheetId || sheetIdDraft || config.spreadsheetId,
      );
      const res = await checkExistingTeacherViolationReport(periodCode, periodLabel, cleanId);
      if (reqId !== checkSeqRef.current) return;
      if (res.error) {
        setErrorMsg(res.error);
        return;
      }
      if (res.result) {
        setCheckResult(res.result);
      }
    } catch (err: any) {
      if (reqId !== checkSeqRef.current) return;
      setErrorMsg(err?.message || 'Không thể kiểm tra trạng thái Google Sheet.');
    } finally {
      if (reqId === checkSeqRef.current) {
        setIsChecking(false);
      }
    }
  };

  useEffect(() => {
    checkSeqRef.current += 1;
    if (!isOpen) {
      setIsChecking(false);
      return;
    }
    void runLiveCheck();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, periodCode]);

  if (!isOpen) return null;

  const handleCopyAppsScript = async () => {
    try {
      await navigator.clipboard.writeText(TEACHER_VIOLATION_APPS_SCRIPT_TEMPLATE);
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 3000);
    } catch {
      setErrorMsg('Trình duyệt không cho sao chép tự động. Vui lòng thử lại.');
    }
  };

  const handleExecuteSync = async (
    mode: 'create' | 'update',
    preferOAuth = false,
    configOverride?: TeacherViolationSyncConfig,
  ) => {
    if (allRows.length === 0) return;
    setIsSyncing(true);
    setErrorMsg('');
    if (preferOAuth) setNeedsScriptUpdate(false);

    try {
      const cleanId = extractTeacherViolationSpreadsheetId(
        configOverride?.spreadsheetId || sheetIdDraft,
      );
      const cleanScriptUrl =
        configOverride?.appsScriptUrl !== undefined
          ? configOverride.appsScriptUrl.trim()
          : scriptUrlDraft.trim();

      const savedCfg = await saveServerTeacherViolationConfig({
        spreadsheetId: cleanId,
        appsScriptUrl: cleanScriptUrl,
      });
      setConfig(savedCfg);

      const res = await syncTeacherViolationsToSheet({
        periodCode,
        periodLabel,
        chessRows,
        drawRows,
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
          chessTab: {
            sheetId: res.chessTab?.sheetId,
            sheetTitle: res.chessTab?.sheetTitle || CHESS_VIOLATION_SHEET_NAME,
            existingRowCount: res.existingChessCount ?? res.chessTab?.totalRowsVerified ?? 0,
            tabUrl: res.chessTab?.tabUrl || res.spreadsheetUrl,
          },
          drawTab: {
            sheetId: res.drawTab?.sheetId,
            sheetTitle: res.drawTab?.sheetTitle || DRAW_VIOLATION_SHEET_NAME,
            existingRowCount: res.existingDrawCount ?? res.drawTab?.totalRowsVerified ?? 0,
            tabUrl: res.drawTab?.tabUrl || res.spreadsheetUrl,
          },
          existingRowCount: res.existingRowCount || 0,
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
        chessTab: {
          sheetId: res.chessTab?.sheetId,
          sheetTitle: res.chessTab?.sheetTitle || CHESS_VIOLATION_SHEET_NAME,
          existingRowCount: res.chessTab?.totalRowsVerified || chessRows.length,
          tabUrl: res.chessTab?.tabUrl || res.spreadsheetUrl,
        },
        drawTab: {
          sheetId: res.drawTab?.sheetId,
          sheetTitle: res.drawTab?.sheetTitle || DRAW_VIOLATION_SHEET_NAME,
          existingRowCount: res.drawTab?.totalRowsVerified || drawRows.length,
          tabUrl: res.drawTab?.tabUrl || res.spreadsheetUrl,
        },
        existingRowCount: res.totalRowsVerified,
      });
      setConfig(loadTeacherViolationSyncConfig());
      onSyncCompleted?.(res);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Đồng bộ Google Sheet thất bại. Dữ liệu chưa được ghi.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSaveConfig = async (retrySyncMode?: 'create' | 'update') => {
    setSavingConfig(true);
    setErrorMsg('');
    try {
      const cleanId = extractTeacherViolationSpreadsheetId(sheetIdDraft);
      const cleanScriptUrl = scriptUrlDraft.trim();
      setScriptUrlDraft(cleanScriptUrl);
      const updated = await saveServerTeacherViolationConfig({
        spreadsheetId: cleanId,
        appsScriptUrl: cleanScriptUrl,
      });
      setConfig(updated);
      if (!retrySyncMode) {
        setShowSheetConfig(false);
      }
      if (retrySyncMode) {
        await handleExecuteSync(retrySyncMode, false, updated);
      } else {
        await runLiveCheck(cleanId);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Không thể lưu cấu hình Apps Script.');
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
    checkResult?.spreadsheetId || config.spreadsheetId || TEACHER_VIOLATION_SPREADSHEET_ID;
  const activeSpreadsheetUrl =
    `https://docs.google.com/spreadsheets/d/${activeSpreadsheetId}/edit` ||
    TEACHER_VIOLATION_SPREADSHEET_URL;
  const chessTabUrl = checkResult?.chessTab.tabUrl || activeSpreadsheetUrl;
  const drawTabUrl = checkResult?.drawTab.tabUrl || activeSpreadsheetUrl;
  const currentSyncMode: 'create' | 'update' = checkResult?.periodExists ? 'update' : 'create';
  const hasScriptUrlConfigured = Boolean(scriptUrlDraft.trim() || config.appsScriptUrl.trim());
  const previewRows = previewTab === 'chess' ? chessRows : drawRows;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="teacher-violation-gsheet-modal-title"
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-[#1A3A5C] to-[#1B5EA6] text-white flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0 mt-0.5">
              <FileSpreadsheet className="w-5 h-5 text-emerald-300" />
            </div>
            <div>
              <h3 id="teacher-violation-gsheet-modal-title" className="text-sm sm:text-base font-bold">
                Đồng Bộ Vi Phạm Giáo Viên Theo Tuần Vào File “{TEACHER_VIOLATION_SPREADSHEET_NAME}”
              </h3>
              <div className="text-xs text-sky-100 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>
                  2 Tab đích riêng: <strong className="text-white">“{CHESS_VIOLATION_SHEET_NAME}”</strong> &amp;{' '}
                  <strong className="text-white">“{DRAW_VIOLATION_SHEET_NAME}”</strong>
                </span>
                {isSafeSpreadsheetUrl(activeSpreadsheetUrl) && (
                  <a
                    href={activeSpreadsheetUrl}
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
          {/* Week & Period Selector Banner */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                  Kỳ đồng bộ đang chọn (Mỗi tuần tách biệt hoàn toàn)
                </span>
                <span className="text-sm font-bold text-[#1A3A5C] mt-0.5 block">{periodLabel}</span>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-mono text-[11px] font-semibold text-slate-700 self-start sm:self-center">
                Mã kỳ: {periodCode}
              </span>
            </div>

            {isSingleMonthMode && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/80">
                <span className="text-[11px] font-semibold text-slate-500 mr-1">Chọn tuần cần đồng bộ:</span>
                {(['all', '1', '2', '3', '4'] as const).map((wk) => (
                  <button
                    key={wk}
                    type="button"
                    disabled={isSyncing}
                    onClick={() => setModalWeek(wk)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      modalWeek === wk
                        ? 'bg-[#1B5EA6] text-white'
                        : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {wk === 'all' ? `Cả tháng (${weekViolationCounts.all})` : `Tuần ${wk} (${weekViolationCounts[wk]})`}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 2 Split Subject Tab Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl border border-sky-200 bg-sky-50/70 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-[#1A3A5C]">
                  <Crown className="w-4 h-4 text-[#1B5EA6]" />
                  <span>Tab “{CHESS_VIOLATION_SHEET_NAME}”</span>
                </span>
                {isSafeSpreadsheetUrl(chessTabUrl) && (
                  <a
                    href={chessTabUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] font-semibold text-[#1B5EA6] hover:underline inline-flex items-center gap-0.5"
                  >
                    <span>Mở tab</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-lg font-extrabold text-[#1A3A5C] font-mono tabular-nums">
                  {chessRows.length} GV
                </span>
                <span className="text-[11px] font-semibold text-sky-800">
                  Tổng {occurrenceTotals.chessOccurrences} lượt vi phạm
                </span>
              </div>
              <div className="text-[11px] text-sky-700">
                {checkResult
                  ? checkResult.chessTab.existingRowCount > 0
                    ? `Đã có ${checkResult.chessTab.existingRowCount} dòng GV kỳ này trên Sheet`
                    : 'Chưa có dữ liệu kỳ này trên tab GV Cờ'
                  : 'Đang kiểm tra trạng thái tab...'}
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-orange-200 bg-orange-50/70 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-orange-950">
                  <Palette className="w-4 h-4 text-orange-600" />
                  <span>Tab “{DRAW_VIOLATION_SHEET_NAME}”</span>
                </span>
                {isSafeSpreadsheetUrl(drawTabUrl) && (
                  <a
                    href={drawTabUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] font-semibold text-orange-700 hover:underline inline-flex items-center gap-0.5"
                  >
                    <span>Mở tab</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-lg font-extrabold text-orange-950 font-mono tabular-nums">
                  {drawRows.length} GV
                </span>
                <span className="text-[11px] font-semibold text-orange-800">
                  Tổng {occurrenceTotals.drawOccurrences} lượt vi phạm
                </span>
              </div>
              <div className="text-[11px] text-orange-700">
                {checkResult
                  ? checkResult.drawTab.existingRowCount > 0
                    ? `Đã có ${checkResult.drawTab.existingRowCount} dòng GV kỳ này trên Sheet`
                    : 'Chưa có dữ liệu kỳ này trên tab GV Vẽ'
                  : 'Đang kiểm tra trạng thái tab...'}
              </div>
            </div>
          </div>

          {/* Action Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPreviewRows((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5 text-slate-500" />
              <span>
                {showPreviewRows
                  ? 'Ẩn danh sách xem trước'
                  : `Xem trước ${allRows.length} dòng GV (${totalOccurrences} lượt VP)`}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowSheetConfig((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5 text-slate-500" />
              <span>Cấu hình Link Sheet &amp; Apps Script riêng</span>
            </button>
          </div>

          {/* Collapsible Standalone Config Box */}
          {showSheetConfig && (
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
              <div>
                <label className="block font-bold text-slate-700">
                  Link hoặc ID file Google Sheet ({TEACHER_VIOLATION_SPREADSHEET_NAME})
                </label>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Mặc định trỏ vào file <span className="font-mono">{TEACHER_VIOLATION_SPREADSHEET_ID}</span> với 2 tab riêng:{' '}
                  <strong>“{CHESS_VIOLATION_SHEET_NAME}”</strong> và <strong>“{DRAW_VIOLATION_SHEET_NAME}”</strong>.
                </p>
                <input
                  type="text"
                  value={sheetIdDraft}
                  onChange={(e) => setSheetIdDraft(e.target.value)}
                  placeholder={TEACHER_VIOLATION_SPREADSHEET_ID}
                  className="mt-1.5 w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-800 focus:outline-none focus:border-[#1B5EA6]"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700">
                  URL Web App Google Apps Script Độc Lập (<span className="font-mono">/exec</span>) — chỉ dùng cho Vi phạm Giáo viên
                </label>
                <input
                  type="text"
                  value={scriptUrlDraft}
                  onChange={(e) => setScriptUrlDraft(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="mt-1.5 w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-800 focus:outline-none focus:border-[#1B5EA6]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyAppsScript()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                  >
                    {copiedScript ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-500" />
                    )}
                    <span>
                      {copiedScript ? 'Đã sao chép mã riêng!' : 'Sao chép mã Apps Script riêng'}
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
                  {savingConfig ? 'Đang lưu...' : 'Lưu cấu hình & Kiểm tra lại'}
                </button>
              </div>
            </div>
          )}

          {/* Collapsible Preview Table */}
          {showPreviewRows && (
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="bg-slate-50 px-3 py-2 border-b border-slate-200 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewTab('chess')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    previewTab === 'chess'
                      ? 'bg-[#1B5EA6] text-white'
                      : 'bg-white text-slate-600 border border-slate-200'
                  }`}
                >
                  <Crown className="w-3 h-3" />
                  <span>{CHESS_VIOLATION_SHEET_NAME} ({chessRows.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('draw')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    previewTab === 'draw'
                      ? 'bg-orange-600 text-white'
                      : 'bg-white text-slate-600 border border-slate-200'
                  }`}
                >
                  <Palette className="w-3 h-3" />
                  <span>{DRAW_VIOLATION_SHEET_NAME} ({drawRows.length})</span>
                </button>
              </div>
              <div className="max-h-64 overflow-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-slate-100 text-slate-600 uppercase font-bold sticky top-0">
                    <tr>
                      <th className="p-2">Mã hồ sơ</th>
                      <th className="p-2">Giáo viên</th>
                      <th className="p-2">Cơ sở</th>
                      <th className="p-2 text-center">Số lượt</th>
                      <th className="p-2 min-w-[240px]">Tổng hợp lỗi vi phạm</th>
                      <th className="p-2 text-center">Mức độ</th>
                      <th className="p-2 min-w-[180px]">Link minh chứng (;)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {previewRows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="p-4 text-center text-slate-500">
                          Không có giáo viên vi phạm nào cho khối này trong kỳ đang chọn.
                        </td>
                      </tr>
                    ) : (
                      previewRows.map((row, idx) => (
                        <tr key={`${row.recordCode}_${idx}`} className="hover:bg-slate-50 align-top">
                          <td className="p-2 font-mono text-[10px] text-slate-600 whitespace-nowrap font-semibold">
                            {row.recordCode}
                          </td>
                          <td className="p-2 font-semibold text-slate-800 whitespace-nowrap">
                            <div>{row.teacherName}</div>
                            {row.teacherRank && (
                              <div className="text-[10px] font-normal text-slate-500">{row.teacherRank}</div>
                            )}
                          </td>
                          <td className="p-2 text-slate-700 max-w-[130px]">{row.facilitiesSummary}</td>
                          <td className="p-2 text-center font-mono font-extrabold text-rose-700 whitespace-nowrap">
                            {row.violationCount}
                          </td>
                          <td className="p-2 text-slate-700 whitespace-pre-line max-w-xs leading-relaxed">
                            {row.violationsSummary}
                          </td>
                          <td className="p-2 text-center font-bold whitespace-nowrap">
                            <span
                              className={
                                row.severityLabel === 'Cảnh báo cao'
                                  ? 'text-rose-700'
                                  : row.severityLabel === 'Cần lưu ý'
                                    ? 'text-amber-700'
                                    : 'text-[#1B5EA6]'
                              }
                            >
                              {row.severityLabel}
                            </span>
                          </td>
                          <td className="p-2 text-[10px] font-mono text-sky-700 max-w-[200px] break-all">
                            {row.evidenceLinksJoined || '—'}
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
                <p className="font-bold">Chưa ghi được lên Google Sheet</p>
                <p className="mt-0.5">{errorMsg}</p>
              </div>
            </div>
          )}

          {/* Standalone Apps Script Setup Card (shown on first setup or script mismatch) */}
          {(needsScriptUpdate || !hasScriptUrlConfigured) && !syncResult?.success && (
            <div className="p-4 rounded-xl border-2 border-amber-300 bg-amber-50 space-y-3">
              {errorMsg && needsScriptUpdate && (
                <div className="p-3 rounded-lg border border-rose-300 bg-rose-50 text-rose-900 flex items-start gap-2 text-[11.5px]">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Chi tiết kiểm tra URL Apps Script: </span>
                    <span>{errorMsg}</span>
                  </div>
                </div>
              )}

              <div className="flex items-start gap-2.5">
                <Code2 className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-1.5">
                  <h4 className="font-bold text-amber-950 text-xs sm:text-sm">
                    Cài đặt 1 đoạn Apps Script riêng (1 lần duy nhất) cho GV Cờ &amp; GV Vẽ
                  </h4>
                  <p className="text-amber-900 leading-relaxed">
                    Script này chạy hoàn toàn độc lập, không gộp chung hay làm ảnh hưởng các script khác trên file “{TEACHER_VIOLATION_SPREADSHEET_NAME}”.
                  </p>
                  <ol className="list-decimal pl-4 space-y-1 text-amber-950 text-[11.5px]">
                    <li>
                      Bấm <strong>Sao chép mã Apps Script riêng</strong> bên dưới và mở{' '}
                      <strong>script.new</strong> → xóa hết code mẫu → dán vào (<strong>Ctrl+A → Ctrl+V</strong>) → <strong>Lưu</strong>.
                    </li>
                    <li>
                      Chọn <strong>Triển khai &gt; Triển khai mới &gt; Loại: Ứng dụng web</strong> →{' '}
                      <strong>Ai có quyền truy cập: chọn “Bất kỳ ai”</strong> → bấm <strong>Triển khai</strong> &amp; Cho phép truy cập.
                    </li>
                    <li>
                      Sao chép đường dẫn Web App (<span className="font-mono">/exec</span>), dán vào ô bên dưới rồi bấm{' '}
                      <strong>Lưu URL &amp; Chạy đồng bộ</strong> (những lần sau chỉ cần bấm chạy trực tiếp).
                    </li>
                  </ol>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyAppsScript()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold shadow-2xs transition-colors cursor-pointer"
                >
                  {copiedScript ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>
                    {copiedScript ? 'Đã sao chép mã riêng!' : '1. Sao chép mã Apps Script riêng'}
                  </span>
                </button>
                <a
                  href="https://script.new"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1A3A5C] hover:bg-[#142e4a] text-white font-bold shadow-2xs transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>2. Mở script.new (tạo dự án mới)</span>
                </a>
              </div>

              <div className="pt-1 space-y-1.5">
                <label className="block font-bold text-amber-950 text-[11px]">
                  3. Dán URL Web App Apps Script (/exec) sau khi triển khai:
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
                    onClick={() => void handleSaveConfig(allRows.length > 0 ? currentSyncMode : undefined)}
                    disabled={savingConfig || isSyncing || !scriptUrlDraft.trim()}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${(savingConfig || isSyncing) ? 'animate-spin' : ''}`} />
                    <span>
                      {savingConfig || isSyncing
                        ? 'Đang chạy...'
                        : allRows.length > 0
                          ? 'Lưu URL & Chạy đồng bộ'
                          : 'Lưu URL'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="pt-2 border-t border-amber-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-900">
                <span>Hoặc đồng bộ nhanh bằng tài khoản Google Workspace cá nhân:</span>
                <button
                  type="button"
                  onClick={() => void handleOAuthFallbackSync(currentSyncMode)}
                  disabled={isSigningInFallback || isSyncing || allRows.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold cursor-pointer disabled:opacity-60"
                >
                  <span>
                    {isSigningInFallback ? 'Đang kết nối Google...' : 'Ghi trực tiếp bằng tài khoản Google'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Loader */}
          {(isChecking || (isSyncing && !syncResult)) && !needsScriptUpdate && (
            <div className="p-4 rounded-xl border border-sky-200 bg-sky-50 text-sky-900 flex items-center gap-2.5">
              <RefreshCw className="w-4 h-4 animate-spin text-[#1B5EA6]" />
              <span>
                {isSyncing
                  ? `Đang tổng hợp & ghi ${chessRows.length} GV Cờ (${occurrenceTotals.chessOccurrences} lượt) và ${drawRows.length} GV Vẽ (${occurrenceTotals.drawOccurrences} lượt) vào Google Sheet...`
                  : `Đang kiểm tra 2 tab "${CHESS_VIOLATION_SHEET_NAME}" & "${DRAW_VIOLATION_SHEET_NAME}" cho kỳ [${periodLabel}]...`}
              </span>
            </div>
          )}

          {/* Verified Success Banner */}
          {syncResult && syncResult.success && (
            <div className="p-4 rounded-xl border border-emerald-300 bg-emerald-50 space-y-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h4 className="font-bold text-emerald-950 text-xs sm:text-sm">
                    {syncResult.mode === 'create'
                      ? `Đã ghi bảng tổng hợp vi phạm GV Cờ & GV Vẽ cho [${periodLabel}]`
                      : `Đã cập nhật bảng tổng hợp vi phạm GV Cờ & GV Vẽ cho [${periodLabel}]`}
                  </h4>
                  <p className="text-emerald-900">{syncResult.message}</p>
                  <div className="flex flex-wrap gap-2 pt-1 text-[11px] font-mono">
                    {syncResult.syncedAt && (
                      <span className="px-2 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800">
                        Lúc: {syncResult.syncedAt}
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800">
                      GV Cờ: {syncResult.chessTab?.totalRowsVerified ?? chessRows.length} GV ({occurrenceTotals.chessOccurrences} lượt)
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800">
                      GV Vẽ: {syncResult.drawTab?.totalRowsVerified ?? drawRows.length} GV ({occurrenceTotals.drawOccurrences} lượt)
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800">
                      Cập nhật: {syncResult.updatedCount} · Thêm mới: {syncResult.addedCount}
                    </span>
                  </div>
                  {syncResult.editTriggerActive === false && (
                    <div className="mt-2 p-2.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-[11px] leading-relaxed">
                      <strong>Kích hoạt tự ghi thời gian khi tick:</strong> Mở dự án Apps Script → chọn hàm{' '}
                      <code className="font-mono font-bold">caiDatTuDongGhiThoiGianViPhamGV</code> → bấm{' '}
                      <strong>Chạy (Run)</strong> 1 lần để tự động điền ngày giờ khi tick cột J.
                    </div>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {isSafeSpreadsheetUrl(syncResult.chessTab?.tabUrl || chessTabUrl) && (
                  <a
                    href={syncResult.chessTab?.tabUrl || chessTabUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1B5EA6] hover:bg-[#154b86] text-white font-bold shadow-2xs transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Mở tab GV Cờ</span>
                  </a>
                )}
                {isSafeSpreadsheetUrl(syncResult.drawTab?.tabUrl || drawTabUrl) && (
                  <a
                    href={syncResult.drawTab?.tabUrl || drawTabUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold shadow-2xs transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Mở tab GV Vẽ</span>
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

          {/* Existing Period Confirmation Dialog */}
          {!isChecking &&
            !isSyncing &&
            !syncResult?.success &&
            !needsScriptUpdate &&
            hasScriptUrlConfigured &&
            checkResult?.periodExists && (
              <div className="p-4 rounded-xl border-2 border-amber-300 bg-amber-50 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-1.5">
                    <p className="font-bold text-amber-950 text-xs sm:text-sm leading-relaxed">
                      Dữ liệu tổng hợp vi phạm [{periodLabel}] đã có trên Sheet ({checkResult.chessTab.existingRowCount} dòng GV Cờ · {checkResult.drawTab.existingRowCount} dòng GV Vẽ).
                    </p>
                    <p className="text-[11px] text-amber-900 leading-relaxed">
                      Khi chọn <strong>“Cập nhật lại”</strong>, hệ thống chỉ cập nhật lại tổng số lượt, nội dung lỗi và link minh chứng (cách nhau bởi dấu <code>;</code>) cho đúng kỳ <strong>{periodLabel}</strong>, đồng thời{' '}
                      <strong>giữ nguyên toàn bộ cột Đã xử lý, Phương án xử lý, Ghi chú &amp; QLCL xác nhận</strong> (dữ liệu các tuần khác được giữ nguyên 100%).
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  {isSafeSpreadsheetUrl(chessTabUrl) && (
                    <a
                      href={chessTabUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-sky-300 hover:bg-sky-50 text-[#1B5EA6] font-bold transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Mở tab GV Cờ</span>
                    </a>
                  )}
                  {isSafeSpreadsheetUrl(drawTabUrl) && (
                    <a
                      href={drawTabUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-orange-300 hover:bg-orange-50 text-orange-800 font-bold transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Mở tab GV Vẽ</span>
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
                    disabled={isSyncing || allRows.length === 0}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1B5EA6] hover:bg-[#154b86] text-white font-bold shadow-2xs transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                    <span>Cập nhật lại ({allRows.length} GV · {totalOccurrences} lượt)</span>
                  </button>
                </div>
              </div>
            )}

          {/* Create Box when period does not exist yet */}
          {!isChecking &&
            !isSyncing &&
            !syncResult?.success &&
            !needsScriptUpdate &&
            hasScriptUrlConfigured &&
            (!checkResult || !checkResult.periodExists) && (
              <div className="p-4 rounded-xl border border-sky-200 bg-sky-50/70 space-y-3">
                <div className="space-y-1">
                  <p className="font-bold text-[#1A3A5C] text-xs sm:text-sm">
                    Sẵn sàng đồng bộ bảng tổng hợp [{periodLabel}] sang file “{TEACHER_VIOLATION_SPREADSHEET_NAME}”
                  </p>
                  <p className="text-slate-600 leading-relaxed">
                    Mỗi giáo viên sẽ được gom thành <strong>1 dòng tổng hợp trong tuần</strong> gồm số lượt vi phạm, danh sách toàn bộ lỗi và các đường link minh chứng cách nhau bởi dấu <code className="font-mono font-bold">;</code> dễ bấm:{' '}
                    <strong>{chessRows.length} GV Cờ ({occurrenceTotals.chessOccurrences} lượt)</strong> vào tab{' '}
                    <strong>“{CHESS_VIOLATION_SHEET_NAME}”</strong> và{' '}
                    <strong>{drawRows.length} GV Vẽ ({occurrenceTotals.drawOccurrences} lượt)</strong> vào tab{' '}
                    <strong>“{DRAW_VIOLATION_SHEET_NAME}”</strong>.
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
                    disabled={isSyncing || allRows.length === 0}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold shadow-2xs transition-colors cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>
                      {allRows.length === 0
                        ? 'Không có giáo viên vi phạm nào trong kỳ'
                        : `Đồng bộ tổng hợp (${chessRows.length} GV Cờ · ${drawRows.length} GV Vẽ)`}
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
