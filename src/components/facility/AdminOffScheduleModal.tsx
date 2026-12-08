import React, { useEffect, useState } from 'react';
import { Calendar, Check, RotateCcw, Users, X } from 'lucide-react';
import { normalizeFacilityName } from '../../utils/facilityUtils';
import { WEEKDAY_OPTIONS, formatWeekdayLabel, normalizeWeekdayCode } from './StaffViolationImportModal';

export interface AdminOffScheduleItem {
  coSo: string;
  shortName: string;
  adminName: string;
  offWeekday: string; // 'T2' | 'T3' | 'T4' | 'T5' | 'T6' | 'T7' | 'CN'
}

export const DEFAULT_ADMIN_OFF_SCHEDULE: AdminOffScheduleItem[] = [
  { coSo: 'Cơ sở Dream Home', shortName: 'Dreamhome', adminName: 'Đặng Thị Thanh Tâm', offWeekday: 'T6' },
  { coSo: 'Cơ sở Richstar', shortName: 'Richstar', adminName: 'Võ Thị Hoài Duy', offWeekday: 'T6' },
  { coSo: 'Cơ sở Phổ Quang', shortName: 'Phổ Quang', adminName: 'Trần Thị Thương', offWeekday: 'T6' },
  { coSo: 'Cơ sở RichMond', shortName: 'Richmond', adminName: 'Võ Huyền Trân', offWeekday: 'T6' },
  { coSo: 'Cơ sở Bình Tân', shortName: 'Bình Tân', adminName: 'Nguyễn Thị Thanh Ngọc', offWeekday: 'T2' },
  { coSo: 'Cơ sở Hà Đô', shortName: 'Hà Đô', adminName: 'Nguyễn Thị Thanh Ngưu', offWeekday: 'T6' },
  { coSo: 'Cơ sở Gò Vấp', shortName: 'Gò Vấp', adminName: 'Bùi Thị Linh', offWeekday: 'T2' },
  { coSo: 'Cơ sở Vinhomes', shortName: 'Vinhomes', adminName: 'Nguyễn Ngọc Linh', offWeekday: 'T6' },
  { coSo: 'Cơ sở Gigamall', shortName: 'Gigamall', adminName: 'Nguyễn Thị Thảo Nhi', offWeekday: 'T6' },
  { coSo: 'Cơ sở Gia Hòa', shortName: 'Gia Hòa', adminName: 'Trần Thị Như Ý', offWeekday: 'T6' },
  { coSo: 'Cơ sở Moonlight', shortName: 'Moonlight', adminName: 'Nguyễn Huỳnh Tâm Nguyên', offWeekday: 'T6' },
  { coSo: 'Cơ sở An Phú', shortName: 'An Phú', adminName: 'Ngô Thị Mỹ Quỳnh', offWeekday: 'T6' },
  { coSo: 'Cơ sở Nguyễn Duy Trinh', shortName: 'Nguyễn Duy Trinh', adminName: 'Nguyễn Quỳnh Thảo Trân', offWeekday: 'T2' },
  { coSo: 'Cơ sở Thạnh Mỹ Lợi', shortName: 'Thạnh Mỹ Lợi', adminName: 'Lương Kiều Mi', offWeekday: 'T6' },
  { coSo: 'Cơ sở Tân Bình', shortName: 'Tân Bình', adminName: 'Nguyễn Thị Mỹ Ân', offWeekday: 'T6' },
  { coSo: 'Cơ sở Phú Nhuận', shortName: 'Phú Nhuận', adminName: 'Châu Nguyễn Thanh Trúc', offWeekday: 'T6' },
  { coSo: 'Cơ sở Tân Phú', shortName: 'Tân Phú', adminName: 'Nguyễn Ngọc Thi', offWeekday: 'T6' },
  { coSo: 'Cơ sở Hiệp Thành', shortName: 'Hiệp Thành', adminName: 'Đặng Thị Thúy Hiền', offWeekday: 'T6' },
  { coSo: 'Cơ sở Bình Phú', shortName: 'Bình Phú', adminName: 'Trần Thị Kim Thúy', offWeekday: 'T6' },
];

const SCHEDULE_STORAGE_KEY = 'facility_admin_off_schedule_v1';

export function loadAdminOffSchedule(): AdminOffScheduleItem[] {
  try {
    const raw = localStorage.getItem(SCHEDULE_STORAGE_KEY);
    if (!raw) return DEFAULT_ADMIN_OFF_SCHEDULE;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_ADMIN_OFF_SCHEDULE;
    const valid = parsed
      .filter(
        (item): item is AdminOffScheduleItem =>
          Boolean(item && typeof item.coSo === 'string' && typeof item.adminName === 'string'),
      )
      .map(item => ({
        ...item,
        offWeekday: normalizeWeekdayCode(item.offWeekday) || 'T6',
      }));
    return valid.length > 0 ? valid : DEFAULT_ADMIN_OFF_SCHEDULE;
  } catch {
    return DEFAULT_ADMIN_OFF_SCHEDULE;
  }
}

export function saveAdminOffSchedule(items: AdminOffScheduleItem[]) {
  try {
    localStorage.setItem(SCHEDULE_STORAGE_KEY, JSON.stringify(items));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('admin-off-schedule-updated'));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function compactKey(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/^cơ\s*sở\s*/i, '')
    .replace(/^cs\s*/i, '')
    .replace(/\s+/g, '')
    .trim();
}

export function findAdminScheduleForFacility(
  facilityName: string,
  schedule: AdminOffScheduleItem[],
): AdminOffScheduleItem | null {
  const normalized = normalizeFacilityName(facilityName) || facilityName.trim();
  const targetCompact = compactKey(normalized);
  const direct = schedule.find(
    item =>
      item.coSo.toLowerCase() === normalized.toLowerCase() ||
      compactKey(item.coSo) === targetCompact ||
      compactKey(item.shortName) === targetCompact,
  );
  return direct || null;
}

export type FacilityDutyRole = 'Admin' | 'CTV';

export interface FacilityDutyInfo {
  role: FacilityDutyRole;
  adminName: string;
  offWeekday: string;
}

export function getFacilityDutyForWeekday(
  facilityName: string,
  weekdayCode: string,
  schedule: AdminOffScheduleItem[],
): FacilityDutyInfo {
  const sched = findAdminScheduleForFacility(facilityName, schedule);
  const offWeekday = sched?.offWeekday || '';
  const adminName = sched?.adminName || 'Admin phụ trách';
  const normalizedDay = normalizeWeekdayCode(weekdayCode) || weekdayCode;
  const isCtv = Boolean(offWeekday && normalizedDay && normalizedDay === offWeekday);
  return {
    role: isCtv ? 'CTV' : 'Admin',
    adminName,
    offWeekday,
  };
}

interface AdminOffScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  schedule: AdminOffScheduleItem[];
  onSaveSchedule: (next: AdminOffScheduleItem[]) => void;
}

export const AdminOffScheduleModal: React.FC<AdminOffScheduleModalProps> = ({
  isOpen,
  onClose,
  schedule,
  onSaveSchedule,
}) => {
  const [draft, setDraft] = useState<AdminOffScheduleItem[]>(schedule);

  useEffect(() => {
    if (isOpen) {
      setDraft(schedule);
    }
  }, [isOpen, schedule]);

  if (!isOpen) return null;

  const updateRow = (idx: number, patch: Partial<AdminOffScheduleItem>) => {
    setDraft(prev => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  };

  const handleSave = () => {
    onSaveSchedule(draft);
    onClose();
  };

  const handleResetDefault = () => {
    setDraft(DEFAULT_ADMIN_OFF_SCHEDULE);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-sky-100 border border-sky-200 flex items-center justify-center shrink-0">
              <Calendar className="w-4 h-4 text-[#1B5EA6]" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#1A3A5C]">
                Lịch Nghỉ Cố Định Của Admin (19 Cơ Sở)
              </h3>
              <p className="text-[11px] text-slate-500">
                Ngày Admin nghỉ cố định sẽ phân loại lượt vi phạm cho <strong>CTV</strong>; các ngày còn lại thuộc <strong>Admin phụ trách</strong>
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

        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-3 text-xs">
          <div className="p-3 rounded-xl bg-sky-50/70 border border-sky-200 text-slate-700 flex items-center gap-2">
            <Users className="w-4 h-4 text-[#1B5EA6] shrink-0" />
            <span>
              Quy tắc phân loại: Nếu ngày phát sinh vi phạm (không check out / thiếu ảnh) trùng <strong>Lịch nghỉ cố định</strong> của cơ sở thì tính cho <strong>CTV</strong>, ngược lại tính cho <strong>Admin phụ trách</strong>.
            </span>
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-slate-100 text-slate-600 uppercase font-semibold border-b border-slate-200">
                <tr>
                  <th className="p-2.5 text-center w-10">STT</th>
                  <th className="p-2.5">Cơ sở</th>
                  <th className="p-2.5">Admin phụ trách</th>
                  <th className="p-2.5 w-36">Lịch nghỉ cố định (CTV trực)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {draft.map((row, idx) => (
                  <tr key={row.coSo} className="hover:bg-slate-50/80">
                    <td className="p-2 text-center font-mono text-slate-500">{idx + 1}</td>
                    <td className="p-2 font-semibold text-[#1A3A5C]">{row.shortName}</td>
                    <td className="p-2">
                      <input
                        type="text"
                        value={row.adminName}
                        onChange={e => updateRow(idx, { adminName: e.target.value })}
                        className="w-full px-2 py-1 rounded border border-slate-200 bg-white text-slate-800 focus:outline-hidden focus:ring-1 focus:ring-[#1B5EA6]"
                      />
                    </td>
                    <td className="p-2">
                      <select
                        value={row.offWeekday}
                        onChange={e => updateRow(idx, { offWeekday: e.target.value })}
                        className={`w-full px-2 py-1 rounded border font-semibold focus:outline-hidden focus:ring-1 focus:ring-[#1B5EA6] ${
                          row.offWeekday === 'T2'
                            ? 'bg-purple-50 border-purple-200 text-purple-800'
                            : 'bg-amber-50 border-amber-200 text-amber-900'
                        }`}
                      >
                        {WEEKDAY_OPTIONS.map(opt => (
                          <option key={opt.code} value={opt.code}>
                            {formatWeekdayLabel(opt.code)}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="px-4 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleResetDefault}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Khôi phục lịch chuẩn</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1B5EA6] hover:bg-[#154b86] text-white text-xs font-semibold cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Lưu lịch nghỉ</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
