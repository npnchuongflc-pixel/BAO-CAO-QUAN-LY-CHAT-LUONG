import React, { useState, useMemo } from 'react';
import { TeacherChangeRecord, isValidChangeAlertForDay } from '../utils/teacherChangeTracker';
import { 
  AlertTriangle, 
  ArrowRight, 
  Clock, 
  CheckCircle2, 
  ChevronDown, 
  ChevronUp, 
  Check, 
  Trash2
} from 'lucide-react';

interface Props {
  changes: TeacherChangeRecord[];
  selectedDayId: string;
  selectedDayName: string;
  selectedDayDate: string;
  selectedDayFullDate?: string;
  onClearDayChanges?: (dayId: string) => void;
  onClearSingleChange?: (changeId: string) => void;
}

export const TeacherChangeAlertBox: React.FC<Props> = ({
  changes,
  selectedDayId,
  selectedDayName,
  selectedDayDate,
  selectedDayFullDate,
  onClearDayChanges,
  onClearSingleChange
}) => {
  const [isExpanded, setIsExpanded] = useState(true);

  // CHỈ CẢNH BÁO KHI NGÀY SỬA TRÙNG VỚI NGÀY THỰC TẾ
  const dayChanges = useMemo(() => {
    return changes.filter(c => isValidChangeAlertForDay(c, selectedDayId, selectedDayDate, selectedDayFullDate));
  }, [changes, selectedDayId, selectedDayDate, selectedDayFullDate]);

  return (
    <div className="pt-3 border-t border-slate-100">
      {dayChanges.length > 0 ? (
        /* Ô CẢNH BÁO KHI CÓ THAY ĐỔI NGƯỜI THỰC TẾ */
        <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-3.5 transition-all">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <div className="p-1.5 rounded-lg bg-rose-100 text-rose-600 border border-rose-200 shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <span className="text-xs font-bold text-rose-700 uppercase tracking-wide">
                Cảnh báo thay đổi ({selectedDayName}):
              </span>
              <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-700 border border-rose-200 font-mono">
                {dayChanges.length} lượt đổi thực tế
              </span>
              <span className="hidden sm:inline text-xs text-slate-600">
                • Chỉ cảnh báo khi ngày sửa trùng với ngày thực tế
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {onClearDayChanges && (
                <button
                  type="button"
                  onClick={() => onClearDayChanges(selectedDayId)}
                  className="flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 bg-white border border-emerald-200 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                  title="Đã xem và xác nhận các thay đổi này"
                >
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Đã duyệt</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsExpanded(!isExpanded)}
                className="p-1 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-rose-100/70 transition-colors cursor-pointer"
                title={isExpanded ? 'Thu gọn' : 'Mở rộng'}
              >
                {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Danh sách các lượt đổi người */}
          {isExpanded && (
            <div className="mt-2.5 space-y-2">
              {dayChanges.map((change) => (
                <div
                  key={change.id}
                  className="bg-white border border-rose-200/80 hover:border-rose-300 rounded-xl p-3 transition-all text-xs shadow-xs"
                >
                  {/* Hàng 1: Đổi ai thành ai & Thời gian đổi */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-bold text-amber-700 uppercase tracking-wide">
                        Đổi:
                      </span>
                      <span className="bg-rose-50 text-rose-700 line-through px-2 py-0.5 rounded-lg text-xs font-medium border border-rose-200">
                        {change.oldTeacher}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-lg text-xs font-bold border border-emerald-200">
                        {change.newTeacher}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                      <div className="flex items-center gap-1 text-[11px] text-amber-800 font-mono bg-amber-50 px-2 py-0.5 rounded-lg border border-amber-200">
                        <Clock className="w-3 h-3 text-amber-600" />
                        <span>{change.changeTime}</span>
                      </div>
                      {onClearSingleChange && (
                        <button
                          type="button"
                          onClick={() => onClearSingleChange(change.id)}
                          className="text-slate-400 hover:text-rose-600 p-1 transition-colors rounded hover:bg-rose-50 cursor-pointer"
                          title="Xóa lượt đổi này"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Hàng 2: Cơ sở, Ca dạy & Bộ môn */}
                  <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-slate-600 pt-2 mt-2 border-t border-slate-100 font-medium">
                    <span className="text-[#1B5EA6] font-semibold">📍 {change.campus}</span>
                    <span>Ca: <strong className="text-slate-900 font-mono">{change.timeSlot}</strong> ({change.subject})</span>
                    <span>Vị trí: <strong className="text-slate-900">{change.role}</strong></span>
                    {change.note && (
                      <span className="text-slate-500 italic">({change.note})</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* Ô TRẠNG THÁI GỌN GÀNG KHI CHƯA CÓ THAY ĐỔI */
        <div className="flex items-center justify-between gap-2 bg-emerald-50/70 border border-emerald-200 rounded-xl px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-slate-700 truncate">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="truncate">
              <strong className="text-emerald-700">Cảnh báo ({selectedDayName}):</strong> Chưa có thay đổi nhân sự trong ngày thực tế • Toàn bộ GV đúng theo link Google Sheet
            </span>
          </div>

          <div className="flex items-center gap-1.5 text-xs text-emerald-700 shrink-0 font-medium">
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
            <span className="hidden sm:inline font-semibold">Tự động đồng bộ</span>
          </div>
        </div>
      )}
    </div>
  );
};
