import React, { useMemo, useState } from 'react';
import Papa from 'papaparse';
import {
  Check,
  Download,
  FileSpreadsheet,
  Plus,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { OFFICIAL_FACILITIES, normalizeFacilityName } from '../../utils/facilityUtils';

export interface StaffViolationRecord {
  id: string;
  name: string;
  role: 'Admin' | 'CTV';
  coSo: string;
  weekday?: string; // 'T2' | 'T3' | 'T4' | 'T5' | 'T6' | 'T7' | 'CN'
  monthKey: string;
  noCheckoutCount: number;
  missingImageCount: number;
  note?: string;
}

const STORAGE_KEY = 'facility_admin_ctv_violations_v1';

export function loadLocalStaffViolations(): StaffViolationRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StaffViolationRecord =>
        Boolean(item && typeof item.name === 'string' && item.name.trim() && (item.role === 'Admin' || item.role === 'CTV')),
    );
  } catch {
    return [];
  }
}

export function saveLocalStaffViolations(records: StaffViolationRecord[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('staff-violations-updated'));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function normalizeRole(raw: string): 'Admin' | 'CTV' {
  const s = (raw || '').trim().toLowerCase();
  if (s.includes('ctv') || s.includes('cộng tác')) return 'CTV';
  return 'Admin';
}

function normalizeCount(raw: string | number | undefined): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
  const cleaned = String(raw || '').replace(/[^0-9.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
}

function normalizeMonthKeyInput(raw: string): string {
  const s = (raw || '').trim();
  if (!s) return '';
  const mDmy = /(\d{1,2})[\/\-](\d{4})/.exec(s);
  if (mDmy) return `${mDmy[1].padStart(2, '0')}/${mDmy[2]}`;
  const mYmd = /(\d{4})-(\d{1,2})/.exec(s);
  if (mYmd) return `${mYmd[2].padStart(2, '0')}/${mYmd[1]}`;
  return '';
}

export const WEEKDAY_OPTIONS: Array<{ code: string; label: string }> = [
  { code: 'T2', label: 'Thứ 2' },
  { code: 'T3', label: 'Thứ 3' },
  { code: 'T4', label: 'Thứ 4' },
  { code: 'T5', label: 'Thứ 5' },
  { code: 'T6', label: 'Thứ 6' },
  { code: 'T7', label: 'Thứ 7' },
  { code: 'CN', label: 'Chủ nhật' },
];

export function normalizeWeekdayCode(raw?: string): string {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return '';
  if (s === 'cn' || s.includes('chủ nhật') || s.includes('chu nhat') || s === 'sunday') return 'CN';
  const mT = /^(?:thứ|thu|t)?\s*([2-7])$/.exec(s);
  if (mT) return `T${mT[1]}`;
  if (s.includes('thứ 2') || s.includes('thu 2')) return 'T2';
  if (s.includes('thứ 3') || s.includes('thu 3')) return 'T3';
  if (s.includes('thứ 4') || s.includes('thu 4')) return 'T4';
  if (s.includes('thứ 5') || s.includes('thu 5')) return 'T5';
  if (s.includes('thứ 6') || s.includes('thu 6')) return 'T6';
  if (s.includes('thứ 7') || s.includes('thu 7')) return 'T7';
  const mIso = /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/.exec(s);
  if (mIso) {
    const d = new Date(Date.UTC(Number(mIso[1]), Number(mIso[2]) - 1, Number(mIso[3]))).getUTCDay();
    return d === 0 ? 'CN' : `T${d + 1}`;
  }
  const mDmy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/.exec(s);
  if (mDmy) {
    const d = new Date(Date.UTC(Number(mDmy[3]), Number(mDmy[2]) - 1, Number(mDmy[1]))).getUTCDay();
    return d === 0 ? 'CN' : `T${d + 1}`;
  }
  return '';
}

export function formatWeekdayLabel(code?: string): string {
  const found = WEEKDAY_OPTIONS.find(w => w.code === code);
  return found ? found.label : code || '';
}

function findColumnValue(row: Record<string, any>, aliases: string[]): string {
  const keys = Object.keys(row || {});
  for (const alias of aliases) {
    const target = alias.toLowerCase().trim();
    const matchedKey = keys.find(k => k.toLowerCase().trim() === target);
    if (matchedKey && row[matchedKey] !== undefined && row[matchedKey] !== null) {
      return String(row[matchedKey]).trim();
    }
  }
  for (const alias of aliases) {
    const target = alias.toLowerCase().trim();
    const matchedKey = keys.find(k => k.toLowerCase().includes(target));
    if (matchedKey && row[matchedKey] !== undefined && row[matchedKey] !== null) {
      return String(row[matchedKey]).trim();
    }
  }
  return '';
}

export function parseStaffViolationSpreadsheetText(
  rawText: string,
  defaultMonthKey = '',
): StaffViolationRecord[] {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return [];

  const headerFirstLine = trimmed.split(/\r?\n/, 1)[0].toLowerCase();
  const looksLikeHeader =
    headerFirstLine.includes('tên') ||
    headerFirstLine.includes('nhân') ||
    headerFirstLine.includes('admin') ||
    headerFirstLine.includes('ctv') ||
    headerFirstLine.includes('vai trò') ||
    headerFirstLine.includes('check out') ||
    headerFirstLine.includes('checkout') ||
    headerFirstLine.includes('thiếu ảnh') ||
    headerFirstLine.includes('name');

  const timestamp = Date.now();

  if (looksLikeHeader) {
    const parsed = Papa.parse<Record<string, any>>(trimmed, {
      header: true,
      skipEmptyLines: true,
    });
    const out: StaffViolationRecord[] = [];
    (parsed.data || []).forEach((row, idx) => {
      const name = findColumnValue(row, [
        'Tên nhân sự',
        'Họ tên',
        'Nhân sự',
        'Tên',
        'Admin / CTV',
        'Name',
      ]);
      if (!name) return;

      const rawRole = findColumnValue(row, ['Vai trò', 'Chức vụ', 'Loại', 'Role', 'Nhóm']);
      const rawFac = findColumnValue(row, ['Cơ sở', 'Chi nhánh', 'Facility']);
      const rawWeekday = findColumnValue(row, ['Thứ', 'Ngày trong tuần', 'Weekday', 'Day']);
      const rawKco = findColumnValue(row, [
        'Không check out',
        'Số lượt KCO',
        'KCO',
        'Số ngày không check out',
        'No checkout',
      ]);
      const rawMissing = findColumnValue(row, [
        'Thiếu ảnh',
        'Số ảnh thiếu',
        'Số lượt thiếu ảnh',
        'Missing images',
      ]);
      const rawMonth = findColumnValue(row, ['Tháng', 'Kỳ', 'Month']);
      const note = findColumnValue(row, ['Ghi chú', 'Chi tiết', 'Note']);

      const coSo = rawFac ? normalizeFacilityName(rawFac) || rawFac : '';
      const weekday = normalizeWeekdayCode(rawWeekday);
      const monthKey = normalizeMonthKeyInput(rawMonth) || defaultMonthKey;
      const role = rawRole ? normalizeRole(rawRole) : normalizeRole(name);

      out.push({
        id: `sv-${timestamp}-${idx}`,
        name,
        role,
        coSo,
        weekday: weekday || undefined,
        monthKey,
        noCheckoutCount: normalizeCount(rawKco),
        missingImageCount: normalizeCount(rawMissing),
        note: note || undefined,
      });
    });
    return out;
  }

  // Headerless fallback: Tên | Vai trò | Cơ sở | KCO | Thiếu ảnh | Tháng
  const parsedRows = Papa.parse<string[]>(trimmed, {
    header: false,
    skipEmptyLines: true,
  });
  const out: StaffViolationRecord[] = [];
  (parsedRows.data || []).forEach((cols, idx) => {
    const name = String(cols[0] || '').trim();
    if (!name) return;
    const role = normalizeRole(String(cols[1] || name));
    const rawFac = String(cols[2] || '').trim();
    const coSo = rawFac ? normalizeFacilityName(rawFac) || rawFac : '';
    const noCheckoutCount = normalizeCount(cols[3]);
    const missingImageCount = normalizeCount(cols[4]);
    const monthKey = normalizeMonthKeyInput(String(cols[5] || '')) || defaultMonthKey;
    out.push({
      id: `sv-${timestamp}-${idx}`,
      name,
      role,
      coSo,
      monthKey,
      noCheckoutCount,
      missingImageCount,
    });
  });
  return out;
}

interface StaffViolationImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  records: StaffViolationRecord[];
  onSaveRecords: (records: StaffViolationRecord[]) => void;
  defaultMonthKey?: string;
}

export const StaffViolationImportModal: React.FC<StaffViolationImportModalProps> = ({
  isOpen,
  onClose,
  records,
  onSaveRecords,
  defaultMonthKey = '',
}) => {
  const [pasteText, setPasteText] = useState('');
  const [importMode, setImportMode] = useState<'append' | 'replace'>('replace');
  const [feedback, setFeedback] = useState('');

  // Quick manual entry fields
  const [manualName, setManualName] = useState('');
  const [manualRole, setManualRole] = useState<'Admin' | 'CTV'>('Admin');
  const [manualFacility, setManualFacility] = useState('');
  const [manualWeekday, setManualWeekday] = useState('');
  const [manualNoCheckout, setManualNoCheckout] = useState('0');
  const [manualMissingImages, setManualMissingImages] = useState('0');
  const [manualMonth, setManualMonth] = useState(defaultMonthKey);

  const previewParsed = useMemo(
    () => parseStaffViolationSpreadsheetText(pasteText, defaultMonthKey),
    [pasteText, defaultMonthKey],
  );

  if (!isOpen) return null;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      const content = typeof ev.target?.result === 'string' ? ev.target.result : '';
      setPasteText(content);
      setFeedback('');
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleApplyPaste = () => {
    if (previewParsed.length === 0) {
      setFeedback('Chưa nhận diện được dòng dữ liệu hợp lệ. Vui lòng kiểm tra định dạng.');
      return;
    }
    const next = importMode === 'replace' ? previewParsed : [...records, ...previewParsed];
    onSaveRecords(next);
    setPasteText('');
    setFeedback(`Đã nạp thành công ${previewParsed.length} dòng dữ liệu Admin & CTV.`);
  };

  const handleAddManual = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = manualName.trim();
    if (!cleanName) return;
    const newRecord: StaffViolationRecord = {
      id: `sv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      role: manualRole,
      coSo: manualFacility ? normalizeFacilityName(manualFacility) || manualFacility : '',
      weekday: manualWeekday || undefined,
      monthKey: normalizeMonthKeyInput(manualMonth) || defaultMonthKey,
      noCheckoutCount: normalizeCount(manualNoCheckout),
      missingImageCount: normalizeCount(manualMissingImages),
    };
    onSaveRecords([...records, newRecord]);
    setManualName('');
    setManualNoCheckout('0');
    setManualMissingImages('0');
    setFeedback(`Đã thêm ${cleanName} (${manualRole}).`);
  };

  const handleDownloadTemplate = () => {
    const header = 'Tên nhân sự,Vai trò,Cơ sở,Thứ,Không check out,Thiếu ảnh,Tháng\n';
    const example =
      `Nguyễn Văn A,Admin,Cơ sở Gò Vấp,Thứ 6,0,0,${defaultMonthKey || '11/2026'}\n` +
      `Trần Thị B,CTV,Cơ sở An Phú,Thứ 6,0,0,${defaultMonthKey || '11/2026'}\n`;
    const blob = new Blob(['\uFEFF' + header + example], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'mau_vi_pham_admin_ctv.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#1B5EA6]/10 border border-[#1B5EA6]/20 flex items-center justify-center text-[#1B5EA6]">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#1A3A5C]">
                Nạp Dữ Liệu Lượt Vi Phạm Admin &amp; CTV
              </h3>
              <p className="text-[11px] text-slate-500">
                Thống kê Top 1 &amp; Top 2 Không check out và Thiếu ảnh theo Admin / CTV trong Phần 3
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 text-xs">
          {feedback && (
            <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-semibold">
                <Check className="w-4 h-4 text-emerald-600" />
                {feedback}
              </span>
              <button
                type="button"
                onClick={() => setFeedback('')}
                className="text-emerald-700 hover:underline text-[11px] cursor-pointer"
              >
                Ẩn
              </button>
            </div>
          )}

          {/* Section 1: Upload CSV or Paste from Excel / Google Sheets */}
          <div className="rounded-xl border border-slate-200 p-4 bg-slate-50/50 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-bold text-slate-800 flex items-center gap-1.5">
                  <FileSpreadsheet className="w-4 h-4 text-[#1B5EA6]" />
                  <span>Cách 1: Dán từ Excel / Google Sheet hoặc tải file CSV</span>
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Cột hỗ trợ: <strong>Tên nhân sự</strong>, <strong>Vai trò</strong> (Admin / CTV),{' '}
                  <strong>Cơ sở</strong>, <strong>Thứ</strong> (Thứ 2..CN), <strong>Không check out</strong>,{' '}
                  <strong>Thiếu ảnh</strong>, <strong>Tháng</strong> (vd: 11/2026)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-semibold text-[11px] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Tải file mẫu CSV</span>
                </button>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1B5EA6] hover:bg-[#154b86] text-white font-semibold text-[11px] cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Chọn file CSV</span>
                  <input
                    type="file"
                    accept=".csv,.tsv,.txt"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <textarea
              value={pasteText}
              onChange={e => setPasteText(e.target.value)}
              rows={4}
              placeholder={
                'Dán bảng từ Excel / Google Sheet vào đây...\nVí dụ:\nTên nhân sự\tVai trò\tCơ sở\tKhông check out\tThiếu ảnh\tTháng\nLinh\tAdmin\tCơ sở An Phú\t2\t12\t11/2026'
              }
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1B5EA6]/30 focus:border-[#1B5EA6]"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3 text-[11px] text-slate-600">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="staffImportMode"
                    checked={importMode === 'replace'}
                    onChange={() => setImportMode('replace')}
                  />
                  <span>Thay thế danh sách hiện tại</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="staffImportMode"
                    checked={importMode === 'append'}
                    onChange={() => setImportMode('append')}
                  />
                  <span>Nạp thêm vào danh sách</span>
                </label>
              </div>

              <button
                type="button"
                onClick={handleApplyPaste}
                disabled={previewParsed.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#4CAF8A] hover:bg-emerald-600 disabled:opacity-45 text-white font-bold text-xs cursor-pointer transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Nạp {previewParsed.length > 0 ? `${previewParsed.length} dòng` : 'dữ liệu'}</span>
              </button>
            </div>
          </div>

          {/* Section 2: Quick manual add */}
          <form onSubmit={handleAddManual} className="rounded-xl border border-slate-200 p-4 space-y-3">
            <h4 className="font-bold text-slate-800 flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-[#1B5EA6]" />
              <span>Cách 2: Nhập nhanh từng Admin / CTV</span>
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-7 gap-2">
              <input
                type="text"
                value={manualName}
                onChange={e => setManualName(e.target.value)}
                placeholder="Tên Admin / CTV *"
                className="sm:col-span-2 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#1B5EA6]"
                required
              />
              <select
                value={manualRole}
                onChange={e => setManualRole(e.target.value as 'Admin' | 'CTV')}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs bg-white focus:outline-none focus:border-[#1B5EA6]"
              >
                <option value="Admin">Admin</option>
                <option value="CTV">CTV</option>
              </select>
              <select
                value={manualFacility}
                onChange={e => setManualFacility(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs bg-white focus:outline-none focus:border-[#1B5EA6]"
              >
                <option value="">Tất cả cơ sở</option>
                {OFFICIAL_FACILITIES.map(f => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
              <select
                value={manualWeekday}
                onChange={e => setManualWeekday(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs bg-white focus:outline-none focus:border-[#1B5EA6]"
              >
                <option value="">Tất cả thứ</option>
                {WEEKDAY_OPTIONS.map(w => (
                  <option key={w.code} value={w.code}>
                    {w.label}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  min={0}
                  value={manualNoCheckout}
                  onChange={e => setManualNoCheckout(e.target.value)}
                  placeholder="KCO"
                  title="Số lượt không check out"
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-mono focus:outline-none focus:border-[#1B5EA6]"
                />
                <input
                  type="number"
                  min={0}
                  value={manualMissingImages}
                  onChange={e => setManualMissingImages(e.target.value)}
                  placeholder="Thiếu ảnh"
                  title="Số lượt thiếu ảnh"
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-mono focus:outline-none focus:border-[#1B5EA6]"
                />
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={manualMonth}
                  onChange={e => setManualMonth(e.target.value)}
                  placeholder="Tháng (11/2026)"
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-mono focus:outline-none focus:border-[#1B5EA6]"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-[#1B5EA6] hover:bg-[#154b86] text-white font-semibold shrink-0 cursor-pointer"
                >
                  Thêm
                </button>
              </div>
            </div>
          </form>

          {/* Section 3: Currently loaded list */}
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="font-bold text-slate-700">
                Dữ liệu Admin &amp; CTV đã nạp ({records.length} dòng)
              </span>
              {records.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onSaveRecords([]);
                    setFeedback('Đã xóa toàn bộ dữ liệu Admin & CTV đã nạp.');
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Xóa tất cả</span>
                </button>
              )}
            </div>

            {records.length === 0 ? (
              <div className="p-6 text-center text-slate-500">
                Chưa có dữ liệu Admin &amp; CTV nào được nạp. Hãy tải file CSV, dán bảng Excel hoặc nhập nhanh ở trên.
              </div>
            ) : (
              <div className="max-h-56 overflow-y-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-slate-50 text-slate-600 uppercase font-semibold border-b border-slate-200">
                    <tr>
                      <th className="p-2.5">Nhân sự</th>
                      <th className="p-2.5">Vai trò</th>
                      <th className="p-2.5">Cơ sở</th>
                      <th className="p-2.5">Thứ</th>
                      <th className="p-2.5 text-center">KCO</th>
                      <th className="p-2.5 text-center">Thiếu ảnh</th>
                      <th className="p-2.5 text-center">Tổng</th>
                      <th className="p-2.5 text-center">Tháng</th>
                      <th className="p-2.5 text-center">Xóa</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {records.map(item => (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="p-2.5 font-semibold text-slate-800">{item.name}</td>
                        <td className="p-2.5">
                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
                              item.role === 'Admin'
                                ? 'bg-sky-50 text-[#1B5EA6] border-sky-200'
                                : 'bg-purple-50 text-purple-700 border-purple-200'
                            }`}
                          >
                            {item.role}
                          </span>
                        </td>
                        <td className="p-2.5 text-slate-600">{item.coSo || 'Tất cả'}</td>
                        <td className="p-2.5 font-semibold text-slate-700">
                          {item.weekday ? formatWeekdayLabel(item.weekday) : 'Tất cả'}
                        </td>
                        <td className="p-2.5 text-center font-mono font-semibold text-rose-700">
                          {item.noCheckoutCount}
                        </td>
                        <td className="p-2.5 text-center font-mono font-semibold text-amber-700">
                          {item.missingImageCount}
                        </td>
                        <td className="p-2.5 text-center font-mono font-bold text-[#1A3A5C]">
                          {item.noCheckoutCount + item.missingImageCount}
                        </td>
                        <td className="p-2.5 text-center font-mono text-slate-500">
                          {item.monthKey || 'Tất cả'}
                        </td>
                        <td className="p-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => onSaveRecords(records.filter(r => r.id !== item.id))}
                            className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Xóa dòng này"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-[#1B5EA6] hover:bg-[#154b86] text-white font-semibold text-xs cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
};
