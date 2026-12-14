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
import { getCurrentUserProfile, googleSignIn } from '../../services/workspaceAuth';
import {
  CTV_PROCESSING_SHEET_NAME,
  DEFAULT_WEEKLY_SPREADSHEET_ID,
  ExistingWeekCheckResult,
  MASTER_WEEKLY_SHEET_TITLE,
  Part2WarningRowInput,
  SelectedWeekMeta,
  TEAM_LEADER_SHEET_NAME,
  WeeklySheetSyncResult,
  WeeklyTrackingSheetConfig,
  checkExistingWeekReportsBothRoles,
  extractWeeklySourceRowsByRoleFromPart2,
  formatIsoShortDmy,
  saveWeeklySheetConfig,
  syncWeekReportToGoogleSheet,
} from '../../services/weeklyWarningSheetService';
import { AdminOffScheduleItem } from './AdminOffScheduleModal';
import { APPS_SCRIPT_TEMPLATE } from './hygieneAppsScriptTemplate';

interface WeeklyWarningSheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedWeek: SelectedWeekMeta | null;
  availableWeeks: SelectedWeekMeta[];
  onSelectWeekKey?: (weekKey: string) => void;
  part2Rows: Part2WarningRowInput[];
  cutoffDisplay: string;
  adminSchedule?: AdminOffScheduleItem[];
  config: WeeklyTrackingSheetConfig;
  onConfigUpdated: (nextConfig: WeeklyTrackingSheetConfig) => void;
  onSyncCompleted: (result: WeeklySheetSyncResult) => void;
}

const isSafeSpreadsheetUrl = (url: string): boolean =>
  typeof url === 'string' && url.startsWith('https://docs.google.com/spreadsheets/');

const extractSpreadsheetIdFromInput = (raw: string): string => {
  const trimmed = (raw || '').trim();
  if (!trimmed) return DEFAULT_WEEKLY_SPREADSHEET_ID;
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,120})/);
  if (match && match[1]) return match[1];
  return trimmed;
};

const extractOptionalSpreadsheetIdFromInput = (raw: string): string => {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,120})/);
  if (match && match[1]) return match[1];
  return trimmed;
};

export const WeeklyWarningSheetModal: React.FC<WeeklyWarningSheetModalProps> = ({
  isOpen,
  onClose,
  selectedWeek,
  availableWeeks,
  onSelectWeekKey,
  part2Rows,
  cutoffDisplay,
  adminSchedule,
  config,
  onConfigUpdated,
  onSyncCompleted,
}) => {
  const [isChecking, setIsChecking] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSigningInFallback, setIsSigningInFallback] = useState(false);
  const [needsScriptUpdate, setNeedsScriptUpdate] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [userLabel, setUserLabel] = useState('');

  const [checkAdmin, setCheckAdmin] = useState<ExistingWeekCheckResult | null>(null);
  const [checkCtv, setCheckCtv] = useState<ExistingWeekCheckResult | null>(null);
  const [syncResults, setSyncResults] = useState<{
    admin?: WeeklySheetSyncResult;
    ctv?: WeeklySheetSyncResult;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const [showPreviewRows, setShowPreviewRows] = useState(false);
  const [previewTab, setPreviewTab] = useState<'Admin' | 'CTV'>('Admin');
  const [showSheetConfig, setShowSheetConfig] = useState(false);

  const [sheetIdDraft, setSheetIdDraft] = useState(
    config.spreadsheetId || DEFAULT_WEEKLY_SPREADSHEET_ID,
  );
  const [adminSheetNameDraft, setAdminSheetNameDraft] = useState(
    config.adminSheetName || TEAM_LEADER_SHEET_NAME,
  );
  const [scriptUrlDraft, setScriptUrlDraft] = useState(config.appsScriptUrl || '');

  const [ctvSheetNameDraft, setCtvSheetNameDraft] = useState(
    config.ctvSheetName || CTV_PROCESSING_SHEET_NAME,
  );
  const [ctvSheetIdDraft, setCtvSheetIdDraft] = useState(config.ctvSpreadsheetId || '');
  const [ctvScriptUrlDraft, setCtvScriptUrlDraft] = useState(config.ctvAppsScriptUrl || '');
  const [savingConfig, setSavingConfig] = useState(false);

  const checkSeqRef = useRef(0);

  useEffect(() => {
    setSheetIdDraft(config.spreadsheetId || DEFAULT_WEEKLY_SPREADSHEET_ID);
    setAdminSheetNameDraft(config.adminSheetName || TEAM_LEADER_SHEET_NAME);
    setScriptUrlDraft(config.appsScriptUrl || '');
    setCtvSheetNameDraft(config.ctvSheetName || CTV_PROCESSING_SHEET_NAME);
    setCtvSheetIdDraft(config.ctvSpreadsheetId || '');
    setCtvScriptUrlDraft(config.ctvAppsScriptUrl || '');
  }, [config]);

  const { adminRows, ctvRows } = useMemo(() => {
    if (!selectedWeek) return { adminRows: [], ctvRows: [] };
    return extractWeeklySourceRowsByRoleFromPart2(
      part2Rows,
      selectedWeek,
      cutoffDisplay,
      config.teamLeadersByFacility,
      adminSchedule,
    );
  }, [part2Rows, selectedWeek, cutoffDisplay, config.teamLeadersByFacility, adminSchedule]);

  useEffect(() => {
    if (adminRows.length === 0 && ctvRows.length > 0) {
      setPreviewTab('CTV');
    } else if (adminRows.length > 0) {
      setPreviewTab('Admin');
    }
  }, [adminRows.length, ctvRows.length]);

  const adminTotals = useMemo(
    () => ({
      facilitiesCount: adminRows.length,
      noCheckoutDays: adminRows.reduce((s, r) => s + r.noCheckoutDays, 0),
      missingImages: adminRows.reduce((s, r) => s + r.missingImages, 0),
    }),
    [adminRows],
  );

  const ctvTotals = useMemo(
    () => ({
      facilitiesCount: ctvRows.length,
      noCheckoutDays: ctvRows.reduce((s, r) => s + r.noCheckoutDays, 0),
      missingImages: ctvRows.reduce((s, r) => s + r.missingImages, 0),
    }),
    [ctvRows],
  );

  const persistCurrentConfigDraft = async (
    configOverride?: WeeklyTrackingSheetConfig,
  ): Promise<WeeklyTrackingSheetConfig> => {
    const cleanId = extractSpreadsheetIdFromInput(
      configOverride?.spreadsheetId || sheetIdDraft,
    );
    const cleanAdminTab =
      (configOverride?.adminSheetName ?? adminSheetNameDraft).trim() || TEAM_LEADER_SHEET_NAME;
    const cleanScriptUrl =
      configOverride?.appsScriptUrl !== undefined
        ? configOverride.appsScriptUrl
        : scriptUrlDraft.trim();

    const cleanCtvId = extractOptionalSpreadsheetIdFromInput(
      configOverride?.ctvSpreadsheetId !== undefined
        ? configOverride.ctvSpreadsheetId
        : ctvSheetIdDraft,
    );
    const cleanCtvTab =
      (configOverride?.ctvSheetName ?? ctvSheetNameDraft).trim() || CTV_PROCESSING_SHEET_NAME;
    const cleanCtvScriptUrl =
      configOverride?.ctvAppsScriptUrl !== undefined
        ? configOverride.ctvAppsScriptUrl
        : ctvScriptUrlDraft.trim();

    const savedCfg = await saveWeeklySheetConfig({
      spreadsheetId: cleanId,
      spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${cleanId}/edit`,
      adminSheetName: cleanAdminTab,
      appsScriptUrl: cleanScriptUrl,
      ctvSpreadsheetId: cleanCtvId,
      ctvSpreadsheetUrl: cleanCtvId
        ? `https://docs.google.com/spreadsheets/d/${cleanCtvId}/edit`
        : '',
      ctvSheetName: cleanCtvTab,
      ctvAppsScriptUrl: cleanCtvScriptUrl,
      teamLeadersByFacility: config.teamLeadersByFacility,
    });
    onConfigUpdated(savedCfg);
    return savedCfg;
  };

  const handleExecuteSync = async (
    mode: 'create' | 'update',
    preferOAuth = false,
    configOverride?: WeeklyTrackingSheetConfig,
    scope: 'both' | 'Admin' | 'CTV' = 'both',
    overrideChecks?: { admin: ExistingWeekCheckResult | null; ctv: ExistingWeekCheckResult | null },
  ) => {
    const targetWeek = selectedWeek;
    if (!targetWeek) return;
    setIsSyncing(true);
    setErrorMsg('');
    if (preferOAuth) {
      setNeedsScriptUpdate(false);
    }

    try {
      const savedCfg = await persistCurrentConfigDraft(configOverride);

      const { adminRows: latestAdminRows, ctvRows: latestCtvRows } =
        extractWeeklySourceRowsByRoleFromPart2(
          part2Rows,
          targetWeek,
          cutoffDisplay,
          savedCfg.teamLeadersByFacility,
          adminSchedule,
        );

      const effCheckAdmin = overrideChecks ? overrideChecks.admin : checkAdmin;
      const effCheckCtv = overrideChecks ? overrideChecks.ctv : checkCtv;

      const shouldSyncAdmin =
        (scope === 'both' || scope === 'Admin') &&
        (latestAdminRows.length > 0 || (mode === 'update' && Boolean(effCheckAdmin?.weekExists)));
      const shouldSyncCtv =
        (scope === 'both' || scope === 'CTV') &&
        (latestCtvRows.length > 0 || (mode === 'update' && Boolean(effCheckCtv?.weekExists)));

      if (!shouldSyncAdmin && !shouldSyncCtv) {
        setErrorMsg('Tuần này không có cơ sở vi phạm nào ở cả ca Admin lẫn ca CTV.');
        return;
      }

      const nextSyncResults: { admin?: WeeklySheetSyncResult; ctv?: WeeklySheetSyncResult } = {};
      const errors: string[] = [];
      let scriptUpdateNeeded = false;
      let lastSuccessResult: WeeklySheetSyncResult | null = null;

      if (shouldSyncAdmin) {
        const adminMode: 'create' | 'update' = effCheckAdmin?.weekExists ? 'update' : mode;
        const adminRes = await syncWeekReportToGoogleSheet({
          selectedWeek: targetWeek,
          sourceRows: latestAdminRows,
          mode: adminMode,
          preferOAuth,
          role: 'Admin',
          targetSheetName: savedCfg.adminSheetName || TEAM_LEADER_SHEET_NAME,
          spreadsheetIdOverride: savedCfg.spreadsheetId,
          scriptUrlOverride: savedCfg.appsScriptUrl,
        });
        if (adminRes.success) {
          nextSyncResults.admin = adminRes;
          lastSuccessResult = adminRes;
          setCheckAdmin({
            spreadsheetFound: true,
            spreadsheetId: adminRes.spreadsheetId,
            spreadsheetUrl: adminRes.spreadsheetUrl,
            weekExists: true,
            weekCode: adminRes.weekCode,
            sheetId: adminRes.sheetId,
            sheetTitle: adminRes.sheetTitle,
            existingRowCount: adminRes.totalRowsVerified,
            tabUrl: adminRes.tabUrl,
          });
        } else {
          if (adminRes.needsScriptUpdate) scriptUpdateNeeded = true;
          errors.push(`Sheet Admin (${savedCfg.adminSheetName || TEAM_LEADER_SHEET_NAME}): ${adminRes.message}`);
        }
      }

      if (shouldSyncCtv) {
        const ctvMode: 'create' | 'update' = effCheckCtv?.weekExists ? 'update' : mode;
        const ctvRes = await syncWeekReportToGoogleSheet({
          selectedWeek: targetWeek,
          sourceRows: latestCtvRows,
          mode: ctvMode,
          preferOAuth,
          role: 'CTV',
          targetSheetName: savedCfg.ctvSheetName || CTV_PROCESSING_SHEET_NAME,
          spreadsheetIdOverride: savedCfg.ctvSpreadsheetId || savedCfg.spreadsheetId,
          scriptUrlOverride: savedCfg.ctvAppsScriptUrl || savedCfg.appsScriptUrl,
        });
        if (ctvRes.success) {
          nextSyncResults.ctv = ctvRes;
          lastSuccessResult = ctvRes;
          setCheckCtv({
            spreadsheetFound: true,
            spreadsheetId: ctvRes.spreadsheetId,
            spreadsheetUrl: ctvRes.spreadsheetUrl,
            weekExists: true,
            weekCode: ctvRes.weekCode,
            sheetId: ctvRes.sheetId,
            sheetTitle: ctvRes.sheetTitle,
            existingRowCount: ctvRes.totalRowsVerified,
            tabUrl: ctvRes.tabUrl,
          });
        } else {
          if (ctvRes.needsScriptUpdate) scriptUpdateNeeded = true;
          errors.push(`Sheet CTV (${savedCfg.ctvSheetName || CTV_PROCESSING_SHEET_NAME}): ${ctvRes.message}`);
        }
      }

      if (nextSyncResults.admin || nextSyncResults.ctv) {
        setSyncResults(nextSyncResults);
      }
      setNeedsScriptUpdate(scriptUpdateNeeded);

      if (errors.length > 0) {
        setErrorMsg(errors.join(' | '));
      }

      if (lastSuccessResult) {
        onSyncCompleted(lastSuccessResult);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Đồng bộ Google Sheet thất bại. Dữ liệu chưa được ghi.');
    } finally {
      setIsSyncing(false);
    }
  };

  const runLiveCheck = async (week: SelectedWeekMeta | null) => {
    if (!week) return;
    const reqId = ++checkSeqRef.current;
    setIsChecking(true);
    setErrorMsg('');
    setSyncResults(null);
    setCheckAdmin(null);
    setCheckCtv(null);
    setNeedsScriptUpdate(false);

    try {
      const profile = getCurrentUserProfile();
      setUserLabel(profile.label);

      const { admin, ctv } = await checkExistingWeekReportsBothRoles(week);
      if (reqId !== checkSeqRef.current) return;

      const errParts: string[] = [];
      if (admin.error) errParts.push(`Admin: ${admin.error}`);
      if (ctv.error) errParts.push(`CTV: ${ctv.error}`);
      if (errParts.length > 0 && !admin.result && !ctv.result) {
        setErrorMsg(errParts.join(' | '));
        return;
      }

      const nextAdminCheck = admin.result || null;
      const nextCtvCheck = ctv.result || null;
      setCheckAdmin(nextAdminCheck);
      setCheckCtv(nextCtvCheck);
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
    setSyncResults(null);
    setCheckAdmin(null);
    setCheckCtv(null);
    setErrorMsg('');
    setNeedsScriptUpdate(false);
    if (selectedWeek) {
      void runLiveCheck(selectedWeek);
    }
  }, [isOpen, selectedWeek?.key, selectedWeek?.startIso, selectedWeek?.endIso]);

  if (!isOpen) return null;

  const handleCopyAppsScript = async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_TEMPLATE);
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 3000);
    } catch {
      setErrorMsg('Trình duyệt không cho sao chép tự động. Vui lòng thử lại.');
    }
  };

  const handleSaveConfig = async (retrySyncMode?: 'create' | 'update') => {
    setSavingConfig(true);
    setErrorMsg('');
    try {
      const updated = await persistCurrentConfigDraft();
      if (!retrySyncMode) {
        setShowSheetConfig(false);
      }
      if (retrySyncMode && selectedWeek) {
        await handleExecuteSync(retrySyncMode, false, updated, 'both');
      } else if (selectedWeek) {
        await runLiveCheck(selectedWeek);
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

  const weekStartDmy = selectedWeek ? formatIsoShortDmy(selectedWeek.startIso) : '';
  const weekEndDmy = selectedWeek ? formatIsoShortDmy(selectedWeek.endIso) : '';

  const adminSheetTitle = (config.adminSheetName || TEAM_LEADER_SHEET_NAME).trim();
  const ctvSheetTitle = (config.ctvSheetName || CTV_PROCESSING_SHEET_NAME).trim();
  const activeAdminSpreadsheetId =
    checkAdmin?.spreadsheetId || config.spreadsheetId || DEFAULT_WEEKLY_SPREADSHEET_ID;
  const activeCtvSpreadsheetId =
    checkCtv?.spreadsheetId || config.ctvSpreadsheetId || activeAdminSpreadsheetId;

  const adminTabUrl =
    checkAdmin?.tabUrl ||
    checkAdmin?.spreadsheetUrl ||
    `https://docs.google.com/spreadsheets/d/${activeAdminSpreadsheetId}/edit`;
  const ctvTabUrl =
    checkCtv?.tabUrl ||
    checkCtv?.spreadsheetUrl ||
    `https://docs.google.com/spreadsheets/d/${activeCtvSpreadsheetId}/edit`;

  const anyWeekExists = Boolean(checkAdmin?.weekExists || checkCtv?.weekExists);
  const currentSyncMode: 'create' | 'update' = anyWeekExists ? 'update' : 'create';

  const hasSyncSuccess = Boolean(syncResults?.admin?.success || syncResults?.ctv?.success);
  const activePreviewRows = previewTab === 'Admin' ? adminRows : ctvRows;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="weekly-gsheet-modal-title"
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-gradient-to-r from-[#1A3A5C] to-[#1B5EA6] text-white flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0 mt-0.5">
              <FileSpreadsheet className="w-5 h-5 text-emerald-300" />
            </div>
            <div>
              <h3 id="weekly-gsheet-modal-title" className="text-sm sm:text-base font-bold">
                Đồng Bộ Báo Cáo Xử Lý Tuần Tách Riêng Sheet Admin &amp; Sheet CTV
              </h3>
              <div className="text-xs text-sky-100 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>
                  Admin: <strong className="text-white">{adminSheetTitle}</strong>
                </span>
                <span>•</span>
                <span>
                  CTV: <strong className="text-white">{ctvSheetTitle}</strong>
                </span>
                {isSafeSpreadsheetUrl(adminTabUrl) && (
                  <a
                    href={adminTabUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/15 hover:bg-white/25 text-white font-semibold transition-colors"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Mở Sheet Admin</span>
                  </a>
                )}
                {isSafeSpreadsheetUrl(ctvTabUrl) && (
                  <a
                    href={ctvTabUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-400/25 hover:bg-purple-400/40 text-white font-semibold transition-colors"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Mở Sheet CTV</span>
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
          {/* Selected week header */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                Tuần đang chọn tại Phần 2 (Tự động chia lỗi theo Lịch nghỉ Admin)
              </span>
              {selectedWeek ? (
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-[#1A3A5C]">
                    Tuần {selectedWeek.weekNumber}: {weekStartDmy} – {weekEndDmy}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-sky-100 text-[#1B5EA6] font-mono text-[11px] font-semibold">
                    Chốt: {cutoffDisplay}
                  </span>
                </div>
              ) : (
                <p className="text-amber-700 font-semibold mt-1">
                  Bạn đang chọn chế độ “Cả tháng”. Vui lòng chọn một tuần cụ thể bên dưới để tạo báo cáo tuần:
                </p>
              )}
            </div>

            {availableWeeks.length > 0 && onSelectWeekKey && (
              <div className="flex flex-wrap items-center gap-1">
                {availableWeeks.map(w => {
                  const active = selectedWeek?.key === w.key;
                  return (
                    <button
                      key={w.key}
                      type="button"
                      disabled={isSyncing}
                      onClick={() => onSelectWeekKey(w.key)}
                      className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                        active
                          ? 'bg-[#1B5EA6] text-white border-[#1B5EA6]'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-[#1B5EA6]'
                      }`}
                    >
                      T{w.weekNumber} ({w.shortRange})
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {selectedWeek && (
            <>
              {/* Split Summary Cards: Admin Sheet vs CTV Sheet */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Admin card */}
                <div className="p-3.5 rounded-xl border border-sky-200 bg-sky-50/60 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-[#1A3A5C]">
                      <span className="px-1.5 py-0.5 rounded bg-[#1B5EA6] text-white text-[10px]">
                        Admin làm
                      </span>
                      <span className="truncate">{adminSheetTitle}</span>
                    </span>
                    <span className="font-mono text-[11px] font-bold text-[#1B5EA6]">
                      {adminTotals.facilitiesCount} cơ sở
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-700">
                    <span>
                      Không CO:{' '}
                      <strong className="font-mono text-rose-700">
                        {adminTotals.noCheckoutDays} ngày
                      </strong>
                    </span>
                    <span>•</span>
                    <span>
                      Thiếu ảnh:{' '}
                      <strong className="font-mono text-amber-700">
                        {adminTotals.missingImages} ảnh
                      </strong>
                    </span>
                    <span>•</span>
                    <span className="text-slate-500">
                      {checkAdmin?.weekExists
                        ? `Đã có ${checkAdmin.existingRowCount} dòng`
                        : 'Chưa có tuần này'}
                    </span>
                  </div>
                </div>

                {/* CTV card */}
                <div className="p-3.5 rounded-xl border border-purple-200 bg-purple-50/60 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-purple-950">
                      <span className="px-1.5 py-0.5 rounded bg-purple-700 text-white text-[10px]">
                        CTV làm (Admin nghỉ)
                      </span>
                      <span className="truncate">{ctvSheetTitle}</span>
                    </span>
                    <span className="font-mono text-[11px] font-bold text-purple-800">
                      {ctvTotals.facilitiesCount} cơ sở
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-700">
                    <span>
                      Không CO:{' '}
                      <strong className="font-mono text-rose-700">
                        {ctvTotals.noCheckoutDays} ngày
                      </strong>
                    </span>
                    <span>•</span>
                    <span>
                      Thiếu ảnh:{' '}
                      <strong className="font-mono text-amber-700">
                        {ctvTotals.missingImages} ảnh
                      </strong>
                    </span>
                    <span>•</span>
                    <span className="text-slate-500">
                      {checkCtv?.weekExists
                        ? `Đã có ${checkCtv.existingRowCount} dòng`
                        : 'Chưa có tuần này'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Action bar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPreviewRows(v => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5 text-slate-500" />
                    <span>
                      {showPreviewRows
                        ? 'Ẩn danh sách tách 2 sheet'
                        : `Xem trước tách dòng (Admin: ${adminRows.length} | CTV: ${ctvRows.length})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSheetConfig(v => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
                  >
                    <Settings2 className="w-3.5 h-3.5 text-slate-500" />
                    <span>Cấu hình Sheet Admin, CTV &amp; Apps Script</span>
                  </button>
                </div>

                <span className="text-[11px] font-mono text-slate-500">
                  Tổng Phần 2: {adminTotals.noCheckoutDays + ctvTotals.noCheckoutDays} ngày KCO •{' '}
                  {adminTotals.missingImages + ctvTotals.missingImages} ảnh thiếu
                </span>
              </div>

              {/* Collapsible Config */}
              {showSheetConfig && (
                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {/* Admin Config */}
                    <div className="p-3 rounded-lg border border-sky-200 bg-white space-y-2">
                      <span className="block font-bold text-[#1A3A5C]">
                        1. Cấu hình Sheet Admin
                      </span>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600">
                          Link hoặc ID Google Sheet chính ({MASTER_WEEKLY_SHEET_TITLE})
                        </label>
                        <input
                          type="text"
                          value={sheetIdDraft}
                          onChange={e => setSheetIdDraft(e.target.value)}
                          placeholder={DEFAULT_WEEKLY_SPREADSHEET_ID}
                          className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-[11px] text-slate-800 focus:outline-none focus:border-[#1B5EA6]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600">
                          Tên tab Sheet Admin
                        </label>
                        <input
                          type="text"
                          value={adminSheetNameDraft}
                          onChange={e => setAdminSheetNameDraft(e.target.value)}
                          placeholder={TEAM_LEADER_SHEET_NAME}
                          className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] text-slate-800 focus:outline-none focus:border-[#1B5EA6]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600">
                          URL Apps Script (<span className="font-mono">/exec</span>)
                        </label>
                        <input
                          type="text"
                          value={scriptUrlDraft}
                          onChange={e => setScriptUrlDraft(e.target.value)}
                          placeholder="https://script.google.com/macros/s/.../exec"
                          className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-[11px] text-slate-800 focus:outline-none focus:border-[#1B5EA6]"
                        />
                      </div>
                    </div>

                    {/* CTV Config */}
                    <div className="p-3 rounded-lg border border-purple-200 bg-white space-y-2">
                      <span className="block font-bold text-purple-950">
                        2. Cấu hình Sheet CTV
                      </span>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600">
                          Tên tab Sheet CTV (mặc định tạo trong cùng file Google Sheet)
                        </label>
                        <input
                          type="text"
                          value={ctvSheetNameDraft}
                          onChange={e => setCtvSheetNameDraft(e.target.value)}
                          placeholder={CTV_PROCESSING_SHEET_NAME}
                          className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] text-slate-800 focus:outline-none focus:border-purple-600"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600">
                          Link / ID file Sheet CTV riêng (để trống nếu dùng chung file với Admin)
                        </label>
                        <input
                          type="text"
                          value={ctvSheetIdDraft}
                          onChange={e => setCtvSheetIdDraft(e.target.value)}
                          placeholder="(Dùng chung file Google Sheet với Admin)"
                          className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-[11px] text-slate-800 focus:outline-none focus:border-purple-600"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600">
                          URL Apps Script riêng cho file CTV (để trống nếu dùng chung Apps Script)
                        </label>
                        <input
                          type="text"
                          value={ctvScriptUrlDraft}
                          onChange={e => setCtvScriptUrlDraft(e.target.value)}
                          placeholder="(Dùng chung Apps Script với Admin)"
                          className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-[11px] text-slate-800 focus:outline-none focus:border-purple-600"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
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
                        {copiedScript ? 'Đã sao chép mã Apps Script v9' : 'Sao chép mã Apps Script mới (v9)'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleSaveConfig()}
                      disabled={savingConfig}
                      className="px-3.5 py-1.5 rounded-lg bg-[#1B5EA6] hover:bg-[#154b86] text-white font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {savingConfig ? 'Đang lưu...' : 'Lưu cấu hình & Kiểm tra lại'}
                    </button>
                  </div>
                </div>
              )}

              {/* Collapsible Preview Table with Admin / CTV Tabs */}
              {showPreviewRows && (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-3 py-2 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex rounded-lg bg-white p-0.5 border border-slate-200 gap-1">
                      <button
                        type="button"
                        onClick={() => setPreviewTab('Admin')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer transition-colors ${
                          previewTab === 'Admin'
                            ? 'bg-[#1B5EA6] text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Sheet Admin: {adminSheetTitle} ({adminRows.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewTab('CTV')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer transition-colors ${
                          previewTab === 'CTV'
                            ? 'bg-purple-700 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Sheet CTV: {ctvSheetTitle} ({ctvRows.length})
                      </button>
                    </div>
                    <span className="text-[11px] text-slate-500">
                      {previewTab === 'Admin'
                        ? 'Chỉ gồm lỗi các ngày Admin làm việc'
                        : 'Chỉ gồm lỗi các ngày Admin nghỉ (CTV làm thay)'}
                    </span>
                  </div>
                  <div className="max-h-56 overflow-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-50 text-slate-600 uppercase font-bold sticky top-0 border-b border-slate-200">
                        <tr>
                          <th className="p-2">Mã hồ sơ</th>
                          <th className="p-2">Thời gian</th>
                          <th className="p-2 text-center">Tuần</th>
                          <th className="p-2">Cơ sở</th>
                          <th className="p-2 text-center">KCO</th>
                          <th className="p-2 text-center">Thiếu ảnh</th>
                          <th className="p-2">Chi tiết ngày vi phạm ({previewTab})</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activePreviewRows.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="p-4 text-center text-slate-500">
                              Tuần này không có vi phạm nào thuộc ca {previewTab}.
                            </td>
                          </tr>
                        ) : (
                          activePreviewRows.map(row => (
                            <tr key={row.recordCode} className="hover:bg-slate-50">
                              <td className="p-2 font-mono text-[10px] text-slate-600 whitespace-nowrap font-semibold">
                                {row.recordCode}
                              </td>
                              <td className="p-2 font-mono text-[10.5px] text-slate-700 whitespace-nowrap">
                                {row.weekDateRange}
                              </td>
                              <td className="p-2 text-center font-mono font-semibold text-[#1B5EA6] whitespace-nowrap">
                                {row.weekOnlyLabel}
                              </td>
                              <td className="p-2 font-semibold text-slate-800 whitespace-nowrap">
                                {row.coSo}
                              </td>
                              <td className="p-2 text-center font-mono font-bold text-rose-700">
                                {row.noCheckoutDays}
                              </td>
                              <td className="p-2 text-center font-mono font-bold text-amber-700">
                                {row.missingImages}
                              </td>
                              <td className="p-2 text-slate-600">{row.violationDetails}</td>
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
                    <p className="font-bold">Có lỗi khi đồng bộ Google Sheet</p>
                    <p className="mt-0.5">{errorMsg}</p>
                  </div>
                </div>
              )}

              {/* One-Time Apps Script v9 Update Card */}
              {needsScriptUpdate && (
                <div className="p-4 rounded-xl border-2 border-amber-300 bg-amber-50 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <Code2 className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1.5">
                      <h4 className="font-bold text-amber-950 text-xs sm:text-sm">
                        Cập nhật Apps Script phiên bản mới (v9): Tự tách sheet Admin &amp; sheet CTV
                      </h4>
                      <p className="text-amber-900 leading-relaxed">
                        {errorMsg ||
                          `Apps Script hiện tại trên Google Sheet (${activeAdminSpreadsheetId}) cần được cập nhật lên phiên bản v9 để tự động ghi đúng tách biệt 2 sheet "${adminSheetTitle}" và "${ctvSheetTitle}" cũng như kích hoạt onEdit tự động trên cả 2 tab.`}
                      </p>
                      <ol className="list-decimal pl-4 space-y-1 text-amber-950 text-[11.5px]">
                        <li>
                          Mở Google Sheet → vào menu{' '}
                          <strong>Tiện ích mở rộng &gt; Apps Script</strong>.
                        </li>
                        <li>
                          Bấm <strong>1. Sao chép mã Apps Script mới (v9)</strong> bên dưới, thay thế toàn bộ mã trong{' '}
                          <span className="font-mono">Code.gs</span> và nhấn Lưu (Ctrl+S).
                        </li>
                        <li>
                          <strong>Quan trọng:</strong> Nhấn{' '}
                          <strong>Triển khai &gt; Quản lý các mục đã triển khai &gt; biểu tượng bút (Chỉnh sửa) &gt; Phiên bản: Phiên bản mới &gt; Triển khai</strong>{' '}
                          (giữ nguyên URL <span className="font-mono">/exec</span> cũ), rồi bấm{' '}
                          <strong>Lưu URL &amp; Đồng bộ ngay</strong>.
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
                      {copiedScript ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {copiedScript ? 'Đã sao chép mã Code.gs v9!' : '1. Sao chép mã Apps Script mới (v9)'}
                      </span>
                    </button>
                    {isSafeSpreadsheetUrl(adminTabUrl) && (
                      <a
                        href={adminTabUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 bg-white hover:bg-amber-100/60 text-amber-950 font-semibold transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Mở Google Sheet</span>
                      </a>
                    )}
                  </div>

                  <div className="pt-1 space-y-1.5">
                    <label className="block font-bold text-amber-950 text-[11px]">
                      2. URL Web App Apps Script (/exec):
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={scriptUrlDraft}
                        onChange={e => setScriptUrlDraft(e.target.value)}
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
                          {savingConfig || isSyncing ? 'Đang ghi & kiểm tra...' : 'Lưu URL & Đồng bộ ngay'}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-amber-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-900">
                    <span>
                      Hoặc ghi trực tiếp bằng tài khoản Google Workspace (nếu là chủ file Sheet):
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

              {/* Checking / Syncing Loader */}
              {(isChecking || (isSyncing && !hasSyncSuccess)) && !needsScriptUpdate && (
                <div className="p-4 rounded-xl border border-sky-200 bg-sky-50 text-sky-900 flex items-center gap-2.5">
                  <RefreshCw className="w-4 h-4 animate-spin text-[#1B5EA6]" />
                  <span>
                    {isSyncing
                      ? `Đang đồng bộ tách riêng Sheet Admin (${adminRows.length} CS) & Sheet CTV (${ctvRows.length} CS) và đọc kiểm tra lại...`
                      : `Đang kiểm tra Sheet Admin & Sheet CTV cho tuần ${weekStartDmy}–${weekEndDmy}...`}
                  </span>
                </div>
              )}

              {/* Verified Success Result (shows results for whichever sheets synced) */}
              {hasSyncSuccess && (
                <div className="p-4 rounded-xl border border-emerald-300 bg-emerald-50 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                    <div className="space-y-2 flex-1">
                      <h4 className="font-bold text-emerald-950 text-xs sm:text-sm">
                        Đã đồng bộ dữ liệu tuần {weekStartDmy}–{weekEndDmy} &amp; xác minh đọc lại
                      </h4>

                      {syncResults?.admin?.success && (
                        <div className="p-2.5 rounded-lg bg-white border border-emerald-200 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-[#1A3A5C]">
                              Sheet Admin: “{syncResults.admin.sheetTitle}”
                            </span>
                            {isSafeSpreadsheetUrl(syncResults.admin.tabUrl) && (
                              <a
                                href={syncResults.admin.tabUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#1B5EA6] hover:underline font-bold"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>Mở Sheet Admin</span>
                              </a>
                            )}
                          </div>
                          <p className="text-emerald-900">{syncResults.admin.message}</p>
                        </div>
                      )}

                      {syncResults?.ctv?.success && (
                        <div className="p-2.5 rounded-lg bg-white border border-purple-200 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-purple-950">
                              Sheet CTV: “{syncResults.ctv.sheetTitle}”
                            </span>
                            {isSafeSpreadsheetUrl(syncResults.ctv.tabUrl) && (
                              <a
                                href={syncResults.ctv.tabUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-purple-800 hover:underline font-bold"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>Mở Sheet CTV</span>
                              </a>
                            )}
                          </div>
                          <p className="text-purple-950">{syncResults.ctv.message}</p>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    {!syncResults?.ctv?.success && ctvRows.length > 0 && !needsScriptUpdate && (
                      <button
                        type="button"
                        onClick={() => void handleExecuteSync(currentSyncMode, false, undefined, 'CTV')}
                        disabled={isSyncing}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white font-bold cursor-pointer disabled:opacity-60"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                        <span>Đồng bộ Sheet CTV ({ctvRows.length} CS)</span>
                      </button>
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

              {/* Confirmation when either sheet already has the week */}
              {!isChecking && !isSyncing && !hasSyncSuccess && anyWeekExists && (
                <div className="p-4 rounded-xl border-2 border-amber-300 bg-amber-50 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-1.5">
                      <p className="font-bold text-amber-950 text-xs sm:text-sm leading-relaxed">
                        Báo cáo tuần [{weekStartDmy}–{weekEndDmy}] đã tồn tại trên Google Sheet. Bạn muốn mở báo cáo hay cập nhật lại tách riêng cho cả Admin &amp; CTV?
                      </p>
                      <p className="text-[11px] text-amber-900 leading-relaxed">
                        Hiện trạng tuần này —{' '}
                        <strong>Admin ({adminSheetTitle})</strong>:{' '}
                        {checkAdmin?.weekExists ? `${checkAdmin.existingRowCount} hồ sơ` : 'chưa có'} •{' '}
                        <strong>CTV ({ctvSheetTitle})</strong>:{' '}
                        {checkCtv?.weekExists ? `${checkCtv.existingRowCount} hồ sơ` : 'chưa có'}. Khi chọn{' '}
                        <strong>“Cập nhật cả 2 sheet”</strong>, hệ thống giữ nguyên các ô đã duyệt/xử lý và chỉ cập nhật số liệu Phần 2 theo đúng ngày Admin / CTV trực.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    {isSafeSpreadsheetUrl(adminTabUrl) && checkAdmin?.weekExists && (
                      <a
                        href={adminTabUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-2xs transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Mở Sheet Admin</span>
                      </a>
                    )}
                    {isSafeSpreadsheetUrl(ctvTabUrl) && checkCtv?.weekExists && (
                      <a
                        href={ctvTabUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white font-bold shadow-2xs transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Mở Sheet CTV</span>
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
                      onClick={() => void handleExecuteSync('update', false, undefined, 'both')}
                      disabled={isSyncing}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1B5EA6] hover:bg-[#154b86] text-white font-bold shadow-2xs transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                      <span>Cập nhật cả 2 sheet (Admin &amp; CTV)</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Create button if neither sheet has the week yet */}
              {!isChecking && !isSyncing && !hasSyncSuccess && !needsScriptUpdate && !anyWeekExists && (
                <div className="p-4 rounded-xl border border-sky-200 bg-sky-50/70 space-y-3">
                  <div className="space-y-1">
                    <p className="font-bold text-[#1A3A5C] text-xs sm:text-sm">
                      Tạo báo cáo tuần {weekStartDmy}–{weekEndDmy} vào 2 sheet Admin &amp; CTV
                    </p>
                    <p className="text-slate-600 leading-relaxed">
                      Lỗi ngày Admin làm (<strong>{adminRows.length} CS</strong>) sẽ ghi vào{' '}
                      <strong className="text-[#1A3A5C]">“{adminSheetTitle}”</strong>; lỗi ngày Admin nghỉ / CTV làm (
                      <strong>{ctvRows.length} CS</strong>) sẽ ghi vào{' '}
                      <strong className="text-purple-800">“{ctvSheetTitle}”</strong>.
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
                      onClick={() => void handleExecuteSync('create', false, undefined, 'both')}
                      disabled={isSyncing || (adminRows.length === 0 && ctvRows.length === 0)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold shadow-2xs transition-colors cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>
                        {adminRows.length === 0 && ctvRows.length === 0
                          ? 'Tuần này không có cơ sở vi phạm'
                          : `Đồng bộ Sheet Admin (${adminRows.length}) & CTV (${ctvRows.length})`}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
