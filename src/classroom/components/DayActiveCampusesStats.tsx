import React, { useMemo, useState } from 'react';
import { SpreadsheetData } from '../types/sheet';
import { DayConfig, computeDayCampusStats, processDayData } from '../utils/dayDataProcessor';
import { Building2, Users, Crown, Palette, Award, X, ChevronRight } from 'lucide-react';

interface Props {
  data: SpreadsheetData;
  daysConfig: DayConfig[];
  selectedDayId: string;
}

export const DayActiveCampusesStats: React.FC<Props> = ({
  data,
  daysConfig,
  selectedDayId
}) => {
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Cấu hình của ngày hiện tại
  const currentDayConfig = useMemo(() => {
    return daysConfig.find(d => d.id === selectedDayId) || daysConfig[0];
  }, [daysConfig, selectedDayId]);

  // Thống kê số cơ sở hoạt động cho đúng ngày đang chọn
  const dayStats = useMemo(() => {
    return computeDayCampusStats(data, currentDayConfig);
  }, [data, currentDayConfig]);

  // Thống kê tổng số giáo viên cho đúng ngày đang chọn
  const teacherStats = useMemo(() => {
    return processDayData(data, currentDayConfig);
  }, [data, currentDayConfig]);

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* CARD 1: SỐ CƠ SỞ HOẠT ĐỘNG */}
        <div className="bg-white border border-slate-200/90 hover:border-sky-300 rounded-2xl p-5 shadow-xs hover:shadow-sm transition-all duration-200 flex flex-col justify-between group">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Cơ sở hoạt động
              </span>
              <div className="p-2 rounded-xl bg-sky-50 text-[#1B5EA6] border border-sky-200 group-hover:scale-105 transition-transform">
                <Building2 className="w-4 h-4" />
              </div>
            </div>

            <div className="flex items-baseline gap-2 font-mono">
              <span className="text-3xl font-black text-[#1A3A5C] tracking-tight">
                {dayStats.activeCount}
              </span>
              <span className="text-sm font-semibold text-slate-400">
                / {dayStats.totalCount} CS
              </span>
              <span className={`ml-auto px-2.5 py-0.5 rounded-full text-xs font-bold border font-mono ${
                dayStats.percentage >= 100
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}>
                {dayStats.percentage}%
              </span>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100">
            <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#1B5EA6] rounded-full transition-all duration-500"
                style={{ width: `${dayStats.percentage}%` }}
              />
            </div>
            <p className="text-[11px] text-slate-500 mt-2 truncate font-medium">
              {dayStats.dayName} • {dayStats.activeCount === dayStats.totalCount ? `Toàn bộ ${dayStats.totalCount} cơ sở mở lớp` : 'Có cơ sở nghỉ'}
            </p>
          </div>
        </div>

        {/* CARD 2: TỔNG SỐ GIÁO VIÊN - CÓ NÚT XEM PHÂN BỐ BẬC */}
        <div
          onClick={() => setIsModalOpen(true)}
          className="bg-white border border-slate-200/90 hover:border-emerald-300 rounded-2xl p-5 shadow-xs hover:shadow-sm transition-all duration-200 flex flex-col justify-between cursor-pointer group"
        >
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Tổng số Giáo viên
              </span>
              <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200 group-hover:scale-105 transition-transform">
                <Users className="w-4 h-4" />
              </div>
            </div>

            <div className="flex items-baseline gap-2 font-mono">
              <span className="text-3xl font-black text-emerald-700 tracking-tight">
                {teacherStats.totalTeacherCount}
              </span>
              <span className="text-sm font-semibold text-slate-400">
                giáo viên
              </span>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500 font-medium font-mono truncate">
              {teacherStats.chessTeacherCount} Cờ + {teacherStats.artTeacherCount} Vẽ
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 rounded-lg border border-emerald-200 shrink-0 transition-colors">
              <Award className="w-3.5 h-3.5" />
              <span>Phân bố bậc</span>
              <ChevronRight className="w-3 h-3" />
            </span>
          </div>
        </div>

        {/* CARD 3: TỔNG SỐ GV CỜ */}
        <div className="bg-white border border-slate-200/90 hover:border-amber-300 rounded-2xl p-5 shadow-xs hover:shadow-sm transition-all duration-200 flex flex-col justify-between group">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Tổng số GV Cờ
              </span>
              <div className="p-2 rounded-xl bg-amber-50 text-amber-600 border border-amber-200 group-hover:scale-105 transition-transform">
                <Crown className="w-4 h-4" />
              </div>
            </div>

            <div className="flex items-baseline gap-2 font-mono">
              <span className="text-3xl font-black text-amber-700 tracking-tight">
                {teacherStats.chessTeacherCount}
              </span>
              <span className="text-sm font-semibold text-slate-400">
                giáo viên
              </span>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px]">
            <span className="text-slate-500 font-medium">{dayStats.dayName}</span>
            <span className="font-mono text-amber-800 font-semibold bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
              {teacherStats.chessAssignmentsCount || 0} ca dạy
            </span>
          </div>
        </div>

        {/* CARD 4: TỔNG SỐ GV VẼ */}
        <div className="bg-white border border-slate-200/90 hover:border-violet-300 rounded-2xl p-5 shadow-xs hover:shadow-sm transition-all duration-200 flex flex-col justify-between group">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Tổng số GV Vẽ
              </span>
              <div className="p-2 rounded-xl bg-violet-50 text-violet-600 border border-violet-200 group-hover:scale-105 transition-transform">
                <Palette className="w-4 h-4" />
              </div>
            </div>

            <div className="flex items-baseline gap-2 font-mono">
              <span className="text-3xl font-black text-violet-700 tracking-tight">
                {teacherStats.artTeacherCount}
              </span>
              <span className="text-sm font-semibold text-slate-400">
                giáo viên
              </span>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px]">
            <span className="text-slate-500 font-medium">{dayStats.dayName}</span>
            <span className="font-mono text-violet-700 font-semibold bg-violet-50 px-2 py-0.5 rounded-md border border-violet-200">
              {teacherStats.artAssignmentsCount || 0} ca dạy
            </span>
          </div>
        </div>
      </div>

      {/* MODAL DIALOG: BẢNG PHÂN BỐ BẬC CHUYÊN MÔN TOÀN DIỆN */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full p-6 shadow-2xl relative max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200">
                  <Award className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                    Phân bố Giáo viên theo Bậc ({dayStats.dayName})
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Dữ liệu thực tế từ Google Sheets • Mỗi giáo viên chỉ tính 1 lần dù dạy nhiều tiết/ca
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                title="Đóng bảng"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Sub-banner */}
            <div className="py-3 px-4 my-4 bg-sky-50 border border-sky-200 rounded-xl flex items-center justify-between flex-wrap gap-2 text-xs shrink-0">
              <span className="text-slate-700">
                Tổng cộng: <strong className="text-[#1B5EA6] font-bold text-sm font-mono">{teacherStats.totalTeacherCount} Giáo viên</strong> ({teacherStats.chessTeacherCount} Cờ + {teacherStats.artTeacherCount} Vẽ)
              </span>
              <span className="font-mono text-slate-600">
                {teacherStats.totalAssignmentsCount || 0} ca dạy thực tế (1 GV dạy nhiều ca tính 1)
              </span>
            </div>

            {/* Modal Body: 2 Columns */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 overflow-y-auto pr-1 flex-1">
              {/* CỘT CỜ VUA */}
              <div className="bg-slate-50/70 border border-amber-200/80 rounded-xl p-4 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between pb-2.5 border-b border-amber-200/60 mb-3">
                    <div className="flex items-center gap-2 text-amber-800 font-bold text-xs uppercase tracking-wide">
                      <Crown className="w-4 h-4 text-amber-600" />
                      <span>Giáo viên Cờ Vua</span>
                    </div>
                    <span className="text-xs font-mono font-bold text-amber-800 bg-amber-50 px-2.5 py-0.5 rounded-full border border-amber-200">
                      {teacherStats.chessTeacherCount} GV ({teacherStats.chessAssignmentsCount || 0} ca)
                    </span>
                  </div>

                  <div className="space-y-2">
                    {teacherStats.chessRankBreakdown.map((item) => (
                      <div
                        key={item.rank}
                        className="bg-white rounded-xl p-2.5 border border-slate-200/80"
                      >
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${item.bgClass} ${item.textClass} ${item.borderClass}`}>
                            {item.label}
                          </span>
                          <div className="flex items-baseline gap-1 font-mono">
                            <span className="font-bold text-xs text-slate-900">{item.uniqueTeachersCount} GV</span>
                            <span className="text-[10px] text-slate-500 font-sans">({item.totalAssignmentsCount} ca)</span>
                          </div>
                        </div>
                        <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden flex">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${item.barClass}`}
                            style={{ width: `${Math.max(item.percentage, 4)}%` }}
                          />
                        </div>
                      </div>
                    ))}

                    {teacherStats.chessRankBreakdown.length === 0 && (
                      <div className="text-center py-6 text-xs text-slate-400">Không có dữ liệu GV cờ</div>
                    )}
                  </div>
                </div>
              </div>

              {/* CỘT LỚP VẼ */}
              <div className="bg-slate-50/70 border border-violet-200/80 rounded-xl p-4 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between pb-2.5 border-b border-violet-200/60 mb-3">
                    <div className="flex items-center gap-2 text-violet-800 font-bold text-xs uppercase tracking-wide">
                      <Palette className="w-4 h-4 text-violet-600" />
                      <span>Giáo viên Lớp Vẽ</span>
                    </div>
                    <span className="text-xs font-mono font-bold text-violet-800 bg-violet-50 px-2.5 py-0.5 rounded-full border border-violet-200">
                      {teacherStats.artTeacherCount} GV ({teacherStats.artAssignmentsCount || 0} ca)
                    </span>
                  </div>

                  <div className="space-y-2">
                    {teacherStats.artRankBreakdown.map((item) => (
                      <div
                        key={item.rank}
                        className="bg-white rounded-xl p-2.5 border border-slate-200/80"
                      >
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${item.bgClass} ${item.textClass} ${item.borderClass}`}>
                            {item.label}
                          </span>
                          <div className="flex items-baseline gap-1 font-mono">
                            <span className="font-bold text-xs text-slate-900">{item.uniqueTeachersCount} GV</span>
                            <span className="text-[10px] text-slate-500 font-sans">({item.totalAssignmentsCount} ca)</span>
                          </div>
                        </div>
                        <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden flex">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${item.barClass}`}
                            style={{ width: `${Math.max(item.percentage, 4)}%` }}
                          />
                        </div>
                      </div>
                    ))}

                    {teacherStats.artRankBreakdown.length === 0 && (
                      <div className="text-center py-6 text-xs text-slate-400">Không có dữ liệu GV vẽ</div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-end shrink-0">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="bg-[#1B5EA6] hover:bg-[#1A3A5C] text-white px-5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer shadow-xs"
              >
                Đóng bảng
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
