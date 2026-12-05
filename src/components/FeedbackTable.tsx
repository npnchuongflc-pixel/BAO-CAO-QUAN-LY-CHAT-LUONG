import React, { useState, useMemo, useEffect } from 'react';
import { flushSync } from 'react-dom';
import { SheetRowItem } from '../types';
import { formatDate } from '../services/sheetService';
import { hasActionableFeedbackText } from '../services/zaloPart1Service';
import { EmailReminderModal, DEPARTMENTS, getDefaultDepartmentId } from './EmailReminderModal';
import { ParentFeedbackSyncModal } from './ParentFeedbackSyncModal';
import {
  TARGET_SENDER_EMAIL,
  getAccessToken,
  getCurrentUser,
  initAuth
} from '../services/workspaceAuth';
import { User } from 'firebase/auth';
import {
  sendGmailReminder,
  generateUrgentFeedbackHtml,
  buildUrgentEmailSubject,
  SYSTEM_SENDER_NAME
} from '../services/gmailService';
import {
  Send,
  CheckCircle2,
  AlertOctagon,
  Loader2,
  Eye,
  AlertTriangle,
  AlertCircle,
  Clock,
  RefreshCw,
  FileSpreadsheet,
  ExternalLink
} from 'lucide-react';
import {
  buildParentFeedbackPeriodCode,
  getParentFeedbackMonthWeeks,
  getWeekNumberInMonth,
  loadParentFeedbackSyncConfig,
  ParentFeedbackSyncConfig,
  ParentFeedbackSyncResult
} from '../services/parentFeedbackSheetService';

interface FeedbackTableProps {
  feedback: SheetRowItem[];
  periodKey?: string;
  periodLabel?: string;
  selectedMonthKey?: string;
  filterSummary?: string;
  onExportCsv?: () => void;
  onRefresh?: () => void;
}

export const FeedbackTable: React.FC<FeedbackTableProps> = ({
  feedback,
  periodKey,
  periodLabel,
  selectedMonthKey,
  filterSummary,
  onRefresh,
}) => {
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const [isPrinting, setIsPrinting] = useState(false);
  useEffect(() => {
    const beforePrint = () => flushSync(() => setIsPrinting(true));
    const afterPrint = () => setIsPrinting(false);
    window.addEventListener('beforeprint', beforePrint);
    window.addEventListener('afterprint', afterPrint);
    return () => {
      window.removeEventListener('beforeprint', beforePrint);
      window.removeEventListener('afterprint', afterPrint);
    };
  }, []);

  // Selected department per row key: rowKey -> departmentId
  const [rowDepartments, setRowDepartments] = useState<Record<string, string>>({});

  // Sent records history: rowKey -> { departmentName, toEmail, sentAt }
  const [sentRecords, setSentRecords] = useState<Record<string, { departmentName: string; toEmail: string; sentAt: string }>>(() => {
    try {
      const saved = localStorage.getItem('urgent_feedback_sent_emails');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  // Active email modal item
  const [activeModalItem, setActiveModalItem] = useState<{
    item: SheetRowItem;
    rowKey: string;
    departmentId: string;
  } | null>(null);

  // Success toast
  const [toastMessage, setToastMessage] = useState<string>('');
  const [sendingRowKey, setSendingRowKey] = useState<string | null>(null);
  const [showSheetSyncModal, setShowSheetSyncModal] = useState(false);
  const [syncConfig, setSyncConfig] = useState<ParentFeedbackSyncConfig>(() =>
    loadParentFeedbackSyncConfig()
  );

  const [selectedWeek, setSelectedWeek] = useState<'all' | '1' | '2' | '3' | '4'>('all');
  const effectiveMonthKey = selectedMonthKey || periodKey || 'all';

  useEffect(() => {
    setSelectedWeek('all');
  }, [effectiveMonthKey]);

  const monthWeeks = useMemo(
    () => getParentFeedbackMonthWeeks(effectiveMonthKey),
    [effectiveMonthKey]
  );

  const effectivePeriodCode = buildParentFeedbackPeriodCode(effectiveMonthKey, selectedWeek);
  const selectedWeekInfo =
    selectedWeek !== 'all'
      ? monthWeeks.find((w) => String(w.weekNumber) === selectedWeek)
      : undefined;
  const baseMonthLabel =
    periodLabel || (effectiveMonthKey === 'all' ? 'Toàn bộ thời gian' : effectiveMonthKey || 'Kỳ đang chọn');
  const effectivePeriodLabel = selectedWeekInfo
    ? `${selectedWeekInfo.label}${selectedWeekInfo.shortRange ? ` (${selectedWeekInfo.shortRange})` : ''} · ${baseMonthLabel}`
    : baseMonthLabel;
  const currentSyncMeta = syncConfig.periodSyncHistory?.[effectivePeriodCode];

  // Google Auth State (used silently by direct email send)
  const [currentUser, setCurrentUser] = useState<User | null>(getCurrentUser());

  useEffect(() => {
    const unsub = initAuth(
      (user) => {
        setCurrentUser(user);
      },
      () => {
        setCurrentUser(null);
      }
    );
    return () => unsub();
  }, []);

  // Deterministic row key independent of index or sorting
  const getRowKey = (item: SheetRowItem): string => {
    const student = (item.student || '').trim().toLowerCase();
    const customer = (item.customer || '').trim().toLowerCase();
    const facility = (item.facility || '').trim().toLowerCase();
    const course = (item.course || '').trim().toLowerCase();
    const subject = (item.subject || '').trim().toLowerCase();
    const time = item.responseAt
      ? item.responseAt.toISOString()
      : (item.sentAt ? item.sentAt.toISOString() : '');
    const detailSnippet = (item.detail || '').slice(0, 30).trim().toLowerCase();
    return `${student}|${customer}|${facility}|${course}|${subject}|${time}|${detailSnippet}`;
  };

  const actionableFeedback = useMemo(() => {
    return feedback.filter(
      (item) => (item.rating != null && item.rating <= 3) || hasActionableFeedbackText(item)
    );
  }, [feedback]);

  // Enforce month filter strictly on "Xử lý phản hồi phụ huynh"
  const monthFilteredFeedback = useMemo(() => {
    if (!effectiveMonthKey || effectiveMonthKey === 'all') return actionableFeedback;
    const m = /^(\d{4})-(\d{2})$/.exec(effectiveMonthKey);
    if (!m) return actionableFeedback;
    const targetY = Number(m[1]);
    const targetM = Number(m[2]) - 1;
    return actionableFeedback.filter((item) => {
      const d = item.responseAt || item.sentAt;
      return d != null && d.getFullYear() === targetY && d.getMonth() === targetM;
    });
  }, [actionableFeedback, effectiveMonthKey]);

  // Week counts across the 4 weeks of the selected month
  const weekCounts = useMemo(() => {
    const counts: Record<'1' | '2' | '3' | '4', number> = { '1': 0, '2': 0, '3': 0, '4': 0 };
    for (const item of monthFilteredFeedback) {
      const w = String(getWeekNumberInMonth(item.responseAt || item.sentAt)) as '1' | '2' | '3' | '4';
      counts[w] = (counts[w] || 0) + 1;
    }
    return counts;
  }, [monthFilteredFeedback]);

  // Apply 4-week filter inside "Xử lý phản hồi phụ huynh"
  const displayedFeedback = useMemo(() => {
    if (selectedWeek === 'all') return monthFilteredFeedback;
    const targetW = Number(selectedWeek);
    return monthFilteredFeedback.filter(
      (item) => getWeekNumberInMonth(item.responseAt || item.sentAt) === targetW
    );
  }, [monthFilteredFeedback, selectedWeek]);

  useEffect(() => { setPage(1); }, [displayedFeedback]);
  const totalPages = Math.max(1, Math.ceil(displayedFeedback.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageFeedback = isPrinting ? displayedFeedback : displayedFeedback.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const handleDepartmentChange = (rowKey: string, deptId: string) => {
    setRowDepartments((prev) => ({
      ...prev,
      [rowKey]: deptId,
    }));
  };

  const handleOpenEmailModal = (item: SheetRowItem, rowKey: string) => {
    const defaultDeptId = getDefaultDepartmentId(item.subject);
    const deptId = rowDepartments[rowKey] || defaultDeptId;
    setActiveModalItem({
      item,
      rowKey,
      departmentId: deptId,
    });
  };

  const handleSendSuccess = (sentInfo: { departmentName: string; toEmail: string; sentAt: Date }) => {
    if (!activeModalItem) return;
    const { rowKey, item } = activeModalItem;

    const newSent = {
      ...sentRecords,
      [rowKey]: {
        departmentName: sentInfo.departmentName,
        toEmail: sentInfo.toEmail,
        sentAt: sentInfo.sentAt.toISOString(),
      },
    };

    setSentRecords(newSent);
    try {
      localStorage.setItem('urgent_feedback_sent_emails', JSON.stringify(newSent));
    } catch (e) {
      console.error(e);
    }

    setToastMessage(`✓ Đã gửi email thành công qua Gmail API đến "${sentInfo.departmentName}" (${sentInfo.toEmail})!`);
    setTimeout(() => {
      setToastMessage('');
    }, 5000);
  };

  // Direct Send button handler from table row
  const handleDirectSend = async (item: SheetRowItem, rowKey: string) => {
    const defaultDeptId = getDefaultDepartmentId(item.subject);
    const deptId = rowDepartments[rowKey] || defaultDeptId;
    const dept = DEPARTMENTS.find((d) => d.id === deptId) || DEPARTMENTS[0];

    // If not authenticated, open the modal so the user can easily review and sign in
    const token = await getAccessToken();
    if (!token) {
      handleOpenEmailModal(item, rowKey);
      return;
    }

    setSendingRowKey(rowKey);
    try {
      const subject = buildUrgentEmailSubject({ item, departmentName: dept.name });
      const htmlBody = generateUrgentFeedbackHtml({
        item,
        departmentName: dept.name,
        roleDescription: dept.roleDescription,
        senderIdentity: currentUser?.email || TARGET_SENDER_EMAIL,
      });

      await sendGmailReminder({
        to: dept.defaultEmail,
        subject,
        htmlBody,
        fromEmail: currentUser?.email || TARGET_SENDER_EMAIL,
        fromName: SYSTEM_SENDER_NAME,
      });

      const newSent = {
        ...sentRecords,
        [rowKey]: {
          departmentName: dept.name,
          toEmail: dept.defaultEmail,
          sentAt: new Date().toISOString(),
        },
      };

      setSentRecords(newSent);
      try {
        localStorage.setItem('urgent_feedback_sent_emails', JSON.stringify(newSent));
      } catch (e) {}

      setToastMessage(`✓ Đã gửi email thành công qua Gmail API đến "${dept.name}" (${dept.defaultEmail})!`);
      setTimeout(() => {
        setToastMessage('');
      }, 5000);
    } catch (err: any) {
      console.error('Lỗi gửi email:', err);
      // Open modal so user can authenticate or review error
      handleOpenEmailModal(item, rowKey);
    } finally {
      setSendingRowKey(null);
    }
  };

  return (
    <section className="panel table-panel feedback-panel bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden relative">
      {/* Toast Notification */}
      {toastMessage && (
        <div className={`mb-4 p-3.5 rounded-xl shadow-lg flex items-center justify-between text-xs font-bold animate-in fade-in slide-in-from-top-2 duration-200 ${
          toastMessage.toLowerCase().includes('thất bại') || toastMessage.toLowerCase().includes('lỗi')
            ? 'bg-rose-600 text-white'
            : 'bg-emerald-600 text-white'
        }`}>
          <div className="flex items-center gap-2">
            {toastMessage.toLowerCase().includes('thất bại') || toastMessage.toLowerCase().includes('lỗi') ? (
              <AlertTriangle className="w-4 h-4 text-rose-200 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-200 shrink-0" />
            )}
            <span>{toastMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setToastMessage('')}
            className="text-white/80 hover:text-white text-xs px-2 py-0.5 rounded cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* CLEAN PANEL HEADER */}
      <div className="p-4 sm:p-5 border-b border-slate-100 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
              <AlertOctagon className="w-4 h-4 text-rose-600 shrink-0" />
              <span>Xử lý phản hồi phụ huynh</span>
            </h2>
            <p className="text-[11.5px] text-slate-500 mt-0.5 truncate">
              Theo bộ lọc: <span className="font-semibold text-slate-700">{filterSummary || baseMonthLabel}</span>
              {selectedWeekInfo ? ` · ${selectedWeekInfo.label} (${selectedWeekInfo.shortRange})` : ''} ({displayedFeedback.length} phản hồi)
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              disabled={displayedFeedback.length === 0}
              onClick={() => setShowSheetSyncModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors cursor-pointer shadow-2xs shrink-0"
              title='Tạo hoặc cập nhật báo cáo xử lý phản hồi phụ huynh sang file "Xử lý vi phạm" → tab "Xử lý Phản hồi của phụ huynh"'
            >
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
              <span>Tạo báo cáo xử lý trên Google Sheet</span>
            </button>

            {currentSyncMeta?.syncedAt && syncConfig.spreadsheetId && (() => {
              const tabUrl =
                currentSyncMeta.sheetId !== undefined && currentSyncMeta.sheetId > 0
                  ? `https://docs.google.com/spreadsheets/d/${syncConfig.spreadsheetId}/edit#gid=${currentSyncMeta.sheetId}`
                  : `https://docs.google.com/spreadsheets/d/${syncConfig.spreadsheetId}/edit`;
              return (
                <div className="inline-flex flex-wrap items-center gap-2">
                  <a
                    href={tabUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 text-xs font-bold transition-colors shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span>Mở Google Sheet kỳ này</span>
                  </a>
                  <span className="text-[11px] font-mono text-emerald-700 bg-emerald-50/70 px-2 py-1 rounded-md border border-emerald-200 whitespace-nowrap">
                    Đồng bộ: {currentSyncMeta.syncedAt}
                  </span>
                </div>
              );
            })()}

            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold transition-colors cursor-pointer shadow-2xs shrink-0"
                title="Tải lại ngay lập tức dữ liệu mới nhất từ Google Sheets"
              >
                <RefreshCw className="w-3.5 h-3.5 text-slate-600" />
                <span>Làm mới</span>
              </button>
            )}
          </div>
        </div>

        {/* Bộ lọc 4 Tuần trong tháng (theo tháng đang chọn ở bộ lọc trên) */}
        <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Bộ lọc theo tuần trong tháng">
              <span className="font-bold text-slate-500 uppercase text-[10.5px] tracking-wider mr-0.5">
                Tuần:
              </span>
              <button
                type="button"
                onClick={() => setSelectedWeek('all')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                  selectedWeek === 'all'
                    ? 'bg-[#1A3A5C] text-white border-[#1A3A5C]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Cả tháng ({monthFilteredFeedback.length})
              </button>
              {monthWeeks.map((w) => {
                const wKey = String(w.weekNumber) as '1' | '2' | '3' | '4';
                const active = selectedWeek === wKey;
                const count = weekCounts[wKey] || 0;
                return (
                  <button
                    key={w.weekNumber}
                    type="button"
                    onClick={() => setSelectedWeek(wKey)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1B5EA6] text-white border-[#1B5EA6] shadow-2xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                    title={w.shortRange ? `${w.label}: ${w.shortRange}` : w.label}
                  >
                    <span>{w.label}</span>
                    {w.shortRange && (
                      <span className={`ml-1 text-[10.5px] ${active ? 'text-sky-100' : 'text-slate-400'}`}>
                        ({w.shortRange})
                      </span>
                    )}
                    <span className={`ml-1 font-mono text-[11px] ${active ? 'text-white font-bold' : 'text-slate-600 font-bold'}`}>
                      · {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Bảng phản hồi */}
      <div className="p-4 sm:p-5">
      {displayedFeedback.length > 0 ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th className="col-date w-[8%] text-center">Ngày</th>
                <th className="col-customer w-[12%] text-left">Học viên</th>
                <th className="col-facility w-[9%] text-center">Cơ sở</th>
                <th className="col-subject w-[5%] text-center">Môn</th>
                <th className="col-rating w-[6%] text-center">Rating</th>
                <th className="col-detail w-[19%] text-left">Nội dung phản hồi</th>
                <th className="col-solution w-[13%] text-left">Phương án xử lý</th>
                <th className="col-status w-[12%] text-left">Tình trạng xử lý</th>
                <th className="col-action w-[16%] text-left">
                  Bộ phận &amp; Gửi Email
                </th>
              </tr>
            </thead>
            <tbody>
              {pageFeedback.map((item, idx) => {
                const rowKey = getRowKey(item);
                const reactKey = `${effectiveMonthKey}|w${selectedWeek}|p${currentPage}|${idx}|${rowKey}`;
                const isUrgent = item.rating === 1 || item.rating === 2;
                const sentInfo = sentRecords[rowKey];
                const defaultDeptId = getDefaultDepartmentId(item.subject);
                const currentDeptId = rowDepartments[rowKey] || defaultDeptId;

                return (
                  <tr
                    key={reactKey}
                    className={`transition-colors ${
                      sentInfo
                        ? 'bg-emerald-50/50 hover:bg-emerald-50/80 border-l-4 border-l-emerald-500'
                        : isUrgent
                          ? 'bg-rose-50/30 hover:bg-rose-50/60'
                          : 'hover:bg-slate-50/50'
                    }`}
                  >
                    <td className="col-date text-slate-600 font-medium text-[11.5px] whitespace-nowrap">
                      {formatDate(item.responseAt || item.sentAt, false)}
                    </td>

                    <td className="col-customer">
                      <div className="font-extrabold text-slate-900 text-xs">
                        {item.student || item.customer}
                      </div>
                      {sentInfo && (
                        <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-emerald-700 bg-emerald-100/80 border border-emerald-300 px-1.5 py-0.2 rounded-md mt-1">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                          Đã gửi mail
                        </span>
                      )}
                    </td>

                    <td className="col-facility font-medium text-slate-800">
                      {item.facility}
                    </td>

                    <td className="col-subject text-slate-700">
                      {item.subject}
                    </td>

                    <td className="col-rating text-center">
                      <span className={`rating-pill rating-${item.rating} ${
                        isUrgent ? 'font-black ring-2 ring-rose-400/50' : ''
                      }`}>
                        {item.rating} ★
                      </span>
                    </td>

                    <td className="feedback-text col-detail text-slate-800">
                      {item.detail ? (
                        <span>{item.detail}</span>
                      ) : (
                        <span className="text-slate-400 italic">
                          Phụ huynh chỉ gửi rating, chưa có nội dung chi tiết.
                        </span>
                      )}
                    </td>

                    {/* CỘT 1: PHƯƠNG ÁN XỬ LÝ (TỪ SHEET GID 206722729) */}
                    <td className="col-solution text-xs py-3 px-3">
                      {item.solutionPlan ? (
                        <div className="space-y-1.5">
                          <div className="font-bold text-slate-800 leading-snug">
                            {item.solutionPlan}
                          </div>
                          {item.assignedPerson && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                              Người nhận: {item.assignedPerson}
                            </span>
                          )}
                        </div>
                      ) : (
                        item.rating && item.rating <= 3 ? (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                              <AlertCircle className="w-3 h-3 text-amber-500 shrink-0" />
                              <span>Chờ đề xuất phương án</span>
                            </span>
                            {item.assignedPerson && (
                              <div className="text-[10.5px] text-slate-500 font-medium">
                                {item.assignedPerson} tiếp nhận
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 text-xs">—</span>
                        )
                      )}
                    </td>

                    {/* CỘT 2: TÌNH TRẠNG XỬ LÝ (TỪ SHEET GID 206722729) */}
                    <td className="col-status text-xs py-3 px-3">
                      {item.processStatus === 'Đã xử lý' ? (
                        <div className="space-y-1">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>Đã xử lý</span>
                          </span>
                          {item.processResult ? (
                            <p className="text-[11px] text-slate-700 leading-tight line-clamp-2" title={item.processResult}>
                              {item.processResult}
                            </p>
                          ) : item.solutionPlan ? (
                            <p className="text-[10.5px] text-emerald-800 font-medium leading-tight">
                              ✓ {item.solutionPlan}
                            </p>
                          ) : null}
                          {item.completedDate && (
                            <div className="text-[10px] text-emerald-700 font-mono">
                              Hoàn thành: {item.completedDate}
                            </div>
                          )}
                        </div>
                      ) : item.processStatus === 'Đang xử lý' ? (
                        <div className="space-y-1">
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-blue-100 text-blue-800 border border-blue-300">
                            <Clock className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            <span>Đang xử lý</span>
                          </span>
                          {item.processResult ? (
                            <p className="text-[11px] text-slate-700 leading-tight">
                              {item.processResult}
                            </p>
                          ) : (
                            <div className="text-[10px] text-blue-600 italic">
                              Đang phối hợp thực hiện
                            </div>
                          )}
                        </div>
                      ) : (
                        item.rating && item.rating <= 3 ? (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-rose-100 text-rose-800 border border-rose-300">
                              <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                              <span>Chưa xử lý</span>
                            </span>
                            <div className="text-[10px] text-rose-600 font-medium">
                              Cần xử lý &amp; ghi nhận
                            </div>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                            Góp ý cần lưu ý
                          </span>
                        )
                      )}
                    </td>

                    {/* Column: Bộ phận xử lý & Nút gửi email */}
                    <td className="col-action py-2.5 px-2">
                      {sentInfo ? (
                        <div className="space-y-1.5 select-none">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <div
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600 text-white font-extrabold text-[11px] shadow-xs"
                              title={`Email đã được gửi đến ${sentInfo.departmentName} (${sentInfo.toEmail}) lúc ${formatDate(new Date(sentInfo.sentAt), true)}.`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 text-white shrink-0" />
                              <span>ĐÃ GỬI ({sentInfo.departmentName})</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleOpenEmailModal(item, rowKey)}
                              className="px-2 py-0.5 text-[10.5px] font-bold text-slate-500 hover:text-rose-600 hover:bg-slate-100 rounded-md border border-slate-200 transition-colors cursor-pointer"
                              title="Bấm để gửi lại hoặc gửi thêm cho bộ phận khác"
                            >
                              Gửi lại
                            </button>
                          </div>
                          <div className="text-[10.5px] text-emerald-800 font-medium leading-tight">
                            <span className="font-bold">✓ {formatDate(new Date(sentInfo.sentAt), true)}</span>{' '}
                            <span className="font-mono text-[10px] text-slate-500 break-all">({sentInfo.toEmail})</span>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-col gap-1.5">
                          <select
                            value={currentDeptId}
                            onChange={(e) => handleDepartmentChange(rowKey, e.target.value)}
                            className="w-full text-[11px] bg-white border border-slate-300 rounded-lg px-2 py-1 text-slate-900 font-bold focus:outline-none focus:ring-2 focus:ring-rose-500"
                            title="Chọn bộ phận phụ trách"
                          >
                            {DEPARTMENTS.map((dept) => (
                              <option key={dept.id} value={dept.id}>
                                {dept.name}
                              </option>
                            ))}
                          </select>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={sendingRowKey === rowKey}
                              onClick={() => handleDirectSend(item, rowKey)}
                              className={`flex-1 px-2.5 py-1 text-[11px] font-black text-white rounded-lg shadow-2xs hover:shadow-xs transition-all flex items-center justify-center gap-1 cursor-pointer ${
                                sendingRowKey === rowKey
                                  ? 'bg-rose-400 opacity-80 cursor-wait'
                                  : isUrgent
                                    ? 'bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-700 hover:to-red-700'
                                    : 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700'
                              }`}
                              title="Nhấn để tự động gửi email ngay đến bộ phận phụ trách"
                            >
                              {sendingRowKey === rowKey ? (
                                <>
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                  <span>Đang gửi…</span>
                                </>
                              ) : (
                                <>
                                  <Send className="w-3 h-3" />
                                  <span>Gửi Email</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => handleOpenEmailModal(item, rowKey)}
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg border border-slate-200 transition-colors cursor-pointer shrink-0"
                              title="Xem trước nội dung email hoặc tùy chỉnh ghi chú trước khi gửi"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty-state">
          <span>Không có đánh giá phù hợp trong khoảng đã chọn.</span>
        </div>
      )}

      {displayedFeedback.length > pageSize && <nav className="feedback-pagination" aria-label="Phân trang phản hồi">
        <span>Hiển thị {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, displayedFeedback.length)} / {displayedFeedback.length} phản hồi</span>
        <div>
          <button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Trước</button>
          <span aria-live="polite">Trang {currentPage} / {totalPages}</span>
          <button type="button" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)}>Sau</button>
        </div>
      </nav>}
      </div>

      {/* Confirmation & Email Sending Modal */}
      {activeModalItem && (
        <EmailReminderModal
          item={activeModalItem.item}
          initialDepartmentId={activeModalItem.departmentId}
          onClose={() => setActiveModalItem(null)}
          onSuccess={handleSendSuccess}
        />
      )}

      {/* Sync to Google Sheet ("Xử lý vi phạm" -> "Xử lý Phản hồi của phụ huynh") */}
      <ParentFeedbackSyncModal
        isOpen={showSheetSyncModal}
        onClose={() => setShowSheetSyncModal(false)}
        items={displayedFeedback}
        periodCode={effectivePeriodCode}
        periodLabel={effectivePeriodLabel}
        filterSummary={
          selectedWeekInfo
            ? `${filterSummary || baseMonthLabel} · ${selectedWeekInfo.label} (${selectedWeekInfo.shortRange})`
            : filterSummary
        }
        resolveDepartmentName={(item) => {
          const rKey = getRowKey(item);
          const deptId = rowDepartments[rKey] || getDefaultDepartmentId(item.subject);
          return DEPARTMENTS.find((d) => d.id === deptId)?.name || DEPARTMENTS[0].name;
        }}
        config={syncConfig}
        onConfigUpdated={(nextCfg) => setSyncConfig(nextCfg)}
        onSyncCompleted={(_res: ParentFeedbackSyncResult) => {
          setSyncConfig(loadParentFeedbackSyncConfig());
        }}
      />
    </section>
  );
};
