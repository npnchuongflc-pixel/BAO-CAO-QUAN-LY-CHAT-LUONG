import React, { useState, useEffect, useMemo } from 'react';
import { SpreadsheetData } from './types/sheet';
import { DAYS_CONFIG, processDayData, DayConfig, getDynamicDaysConfig } from './utils/dayDataProcessor';
import { syncLiveSheetsFromLink } from './utils/googleSheetsSync';
import { 
  getStoredTeacherChanges, 
  saveTeacherChanges, 
  detectRealTeacherChangesFromLiveSync,
  updateBaselineSnapshot,
  TeacherChangeRecord 
} from './utils/teacherChangeTracker';
import { CalendarDatePicker } from './components/CalendarDatePicker';
import { TeacherChangeAlertBox } from './components/TeacherChangeAlertBox';
import { DayActiveCampusesStats } from './components/DayActiveCampusesStats';
import { TeacherHoursChart } from './components/TeacherHoursChart';
import { TeacherListView } from './components/TeacherListView';
import { DutyWeeklyView } from './components/DutyWeeklyView';
import { 
  FileSpreadsheet, 
  ExternalLink, 
  Calendar,
  RefreshCw,
  ArrowLeft,
  Github,
  BookOpen,
  Users,
  Clock,
  Sparkles
} from 'lucide-react';

export const GITHUB_REPO_URL = 'https://github.com/ctvgiamsatcvsg-cmyk/BAO-CAO-LOP-HOC.git';
export const GOOGLE_SHEET_SOURCE_URL = 'https://docs.google.com/spreadsheets/d/1wmBYcZCjOCWWvcv2mxeATVxphawbpkUaPIRICj3XgsE/edit?usp=sharing';

interface ClassroomReportModuleProps {
  onBack?: () => void;
}

export const ClassroomReportModule: React.FC<ClassroomReportModuleProps> = ({ onBack }) => {
  const [data, setData] = useState<SpreadsheetData | null>(null);
  const [selectedDayId, setSelectedDayId] = useState<string>(() => {
    // Tự động mở đúng ngày thực tế hôm nay (Thứ 7 / CN / ngày trong tuần)
    const now = new Date();
    const dayOfWeek = now.getDay(); // 0: CN, 1: T2, 2: T3, 3: T4, 4: T5, 5: T6, 6: T7
    const dayMap: Record<number, string> = {
      0: 'cn',
      1: 'thu2',
      2: 'thu3',
      3: 'thu4',
      4: 'thu5',
      5: 'thu6',
      6: 'thu7',
    };
    return dayMap[dayOfWeek] || 'thu7';
  });

  const [extraView, setExtraView] = useState<'schedule' | 'teachers' | 'duty'>('schedule');
  const [loading, setLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<string>('Ban đầu');
  const [teacherChanges, setTeacherChanges] = useState<TeacherChangeRecord[]>(() => getStoredTeacherChanges());

  useEffect(() => {
    let isMounted = true;

    const loadData = async () => {
      let loadedData: SpreadsheetData | null = null;

      // Tier 1: Thử gọi API proxy nội bộ /api/all-sheets
      try {
        const res = await fetch(`/api/all-sheets?t=${Date.now()}`);
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const json = await res.json();
          if (json && json.sheets && Object.keys(json.sheets).length > 0) {
            loadedData = json as SpreadsheetData;
          }
        }
      } catch (e) {
        // Tiếp tục thử các nguồn dự phòng tiếp theo
      }

      // Tier 2: Thử tải file tĩnh /data/all_sheets.json
      if (!loadedData) {
        try {
          const res = await fetch(`/data/all_sheets.json?t=${Date.now()}`);
          const contentType = res.headers.get('content-type') || '';
          if (res.ok && contentType.includes('application/json')) {
            const json = await res.json();
            if (json && json.sheets && Object.keys(json.sheets).length > 0) {
              loadedData = json as SpreadsheetData;
            }
          }
        } catch (e) {
          // Tiếp tục thử bundled module
        }
      }

      // Tier 3: Nhập dữ liệu đóng gói tĩnh sẵn trong bundle (chạy hoàn hảo 100% trên Cloudflare Workers/Pages)
      if (!loadedData) {
        try {
          const bundledModule = await import('./data/defaultSheetsData.json');
          const defaultData = (bundledModule.default || bundledModule) as unknown as SpreadsheetData;
          if (defaultData && defaultData.sheets && Object.keys(defaultData.sheets).length > 0) {
            loadedData = defaultData;
          }
        } catch (bundleErr) {
          console.warn('Lỗi tải bundled fallback data:', bundleErr);
        }
      }

      // Tier 4: Nếu cả 3 nguồn trên đều không có, tự động đồng bộ trực tiếp từ Google Sheets công khai
      if (!loadedData) {
        try {
          const initialSkeleton: SpreadsheetData = {
            spreadsheetId: '1wmBYcZCjOCWWvcv2mxeATVxphawbpkUaPIRICj3XgsE',
            sheets: {},
            sheetList: []
          };
          const { updatedData } = await syncLiveSheetsFromLink(initialSkeleton, DAYS_CONFIG);
          if (updatedData && Object.keys(updatedData.sheets).length > 0) {
            loadedData = updatedData;
          }
        } catch (syncErr) {
          console.error('Lỗi tự động fetch Google Sheets live:', syncErr);
        }
      }

      if (isMounted) {
        if (loadedData) {
          setData(loadedData);
          setLastSyncTime(new Date().toLocaleTimeString('vi-VN'));
        }
        setLoading(false);
      }
    };

    loadData();

    return () => {
      isMounted = false;
    };
  }, []);

  // Tính toán dynamic ngày tháng theo từng sheet thực tế
  const daysConfig: DayConfig[] = useMemo(() => {
    if (!data) return DAYS_CONFIG;
    return getDynamicDaysConfig(data);
  }, [data]);

  // Cấu hình của ngày đang chọn
  const selectedDayConfig = useMemo(() => {
    return daysConfig.find((d) => d.id === selectedDayId) || daysConfig[0];
  }, [daysConfig, selectedDayId]);

  // Dữ liệu tính toán của ngày đang chọn
  const processedStats = useMemo(() => {
    if (!data) {
      return {
        timeSlotsData: [],
        campusSummary: [],
        subjectSummary: { chess: { count: 0, hours: 0 }, art: { count: 0, hours: 0 } },
        totalClasses: 0,
        totalHours: 0,
        allCampusesInDay: []
      };
    }
    return processDayData(data, selectedDayConfig);
  }, [data, selectedDayConfig]);

  // Hàm đồng bộ trực tiếp song song từ Google Sheets
  const handleLiveSync = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      const baseData: SpreadsheetData = data || {
        spreadsheetId: '1wmBYcZCjOCWWvcv2mxeATVxphawbpkUaPIRICj3XgsE',
        sheets: {},
        sheetList: []
      };
      const { updatedData, syncedCount } = await syncLiveSheetsFromLink(baseData, daysConfig, selectedDayConfig);
      if (syncedCount > 0) {
        setData(updatedData);
        setLastSyncTime(new Date().toLocaleTimeString('vi-VN'));
        try {
          const { changes: newChanges, newBaseline } = detectRealTeacherChangesFromLiveSync(updatedData, daysConfig);
          if (newChanges.length > 0) {
            setTeacherChanges((prev) => {
              const combined = [...newChanges, ...prev];
              saveTeacherChanges(combined);
              return combined;
            });
            updateBaselineSnapshot(newBaseline);
          }
        } catch (changeErr) {
          console.warn('Lỗi kiểm tra thay đổi giáo viên:', changeErr);
        }
      }
    } catch (err) {
      console.error('Lỗi sync live:', err);
    } finally {
      setIsSyncing(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[420px] bg-white text-slate-900 rounded-2xl border border-slate-200/90 p-8 space-y-3 shadow-xs">
        <div className="w-12 h-12 rounded-2xl bg-sky-50 border border-sky-200 flex items-center justify-center">
          <RefreshCw className="w-6 h-6 animate-spin text-[#1B5EA6]" />
        </div>
        <h3 className="text-base font-bold text-slate-900">Đang tải Báo Cáo Lớp Học &amp; Điều Phối Ca Dạy...</h3>
        <p className="text-sm text-slate-500">Đang khởi tạo 20 Sheet điều phối CLB Cờ Vua Sài Gòn</p>
      </div>
    );
  }

  if (!data || Object.keys(data.sheets || {}).length === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[420px] bg-white text-slate-900 rounded-2xl p-8 space-y-4 shadow-xs text-center border border-slate-200/90">
        <div className="w-12 h-12 rounded-2xl bg-sky-50 border border-sky-200 flex items-center justify-center">
          <RefreshCw className="w-6 h-6 text-[#1B5EA6]" />
        </div>
        <h3 className="text-base font-bold text-slate-900">Đang chuẩn bị dữ liệu lớp học</h3>
        <p className="text-sm text-slate-500 max-w-md">
          Chưa nhận được phản hồi dữ liệu ban đầu. Vui lòng nhấn nút bên dưới để tải trực tiếp từ Google Sheets.
        </p>
        <button
          type="button"
          onClick={handleLiveSync}
          disabled={isSyncing}
          className="px-5 py-2.5 bg-[#1B5EA6] hover:bg-[#1A3A5C] text-white font-semibold text-sm rounded-xl transition-all shadow-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
          <span>{isSyncing ? 'Đang tải dữ liệu...' : 'Tải lại dữ liệu Google Sheets'}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="w-full space-y-5 font-sans text-slate-900">
      {/* Sub-Navigation Card Header */}
      <header className="bg-white border border-slate-200/90 rounded-2xl px-4 sm:px-5 py-4 flex flex-wrap items-center justify-between gap-3.5 shadow-xs">
        <div className="flex items-center gap-3 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="px-2.5 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 hover:text-slate-900 border border-slate-200 transition-all flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
              title="Quay lại Báo Cáo Camera & Chất Lượng Giảng Dạy"
            >
              <ArrowLeft className="w-4 h-4 text-[#1B5EA6]" />
              <span className="hidden sm:inline">Quay lại</span>
            </button>
          )}

          <div className="w-10 h-10 rounded-xl bg-[#1B5EA6] flex items-center justify-center shadow-xs shrink-0">
            <BookOpen className="w-5 h-5 text-white" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-bold text-sm sm:text-base text-slate-900 tracking-tight">
                Báo cáo lớp học &amp; điều phối ca dạy
              </h1>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                20 Sheets • Live Sync
              </span>
            </div>
            <p className="text-xs text-slate-500 hidden sm:block truncate mt-0.5">
              Hệ thống điều phối lịch ca dạy, trực ban &amp; danh bạ giáo viên CLB Cờ Vua Sài Gòn
            </p>
          </div>
        </div>

        {/* View Switcher Tabs & Links */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Main Views Tabs */}
          <div className="bg-slate-100 p-1 rounded-xl border border-slate-200/80 flex items-center gap-1">
            <button
              type="button"
              onClick={() => setExtraView('schedule')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                extraView === 'schedule'
                  ? 'bg-white text-[#1B5EA6] shadow-xs border border-slate-200/80 font-bold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Biểu Đồ Ca Dạy</span>
            </button>

            <button
              type="button"
              onClick={() => setExtraView('teachers')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                extraView === 'teachers'
                  ? 'bg-white text-[#1B5EA6] shadow-xs border border-slate-200/80 font-bold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Danh Bạ 466 GV</span>
            </button>

            <button
              type="button"
              onClick={() => setExtraView('duty')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                extraView === 'duty'
                  ? 'bg-white text-[#1B5EA6] shadow-xs border border-slate-200/80 font-bold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Trực Ban Tuần</span>
            </button>
          </div>

          {/* Sync Button */}
          <button
            type="button"
            onClick={handleLiveSync}
            disabled={isSyncing}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#1B5EA6] hover:bg-[#1A3A5C] active:scale-[0.98] text-white text-xs font-semibold rounded-xl transition-all shadow-xs cursor-pointer disabled:opacity-50"
            title="Đồng bộ lại dữ liệu tức thì từ Google Sheets"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Đang tải...' : 'Đồng bộ'}</span>
          </button>

          {/* Direct Link to GitHub */}
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 text-xs font-semibold rounded-xl border border-slate-200 transition-all shadow-xs cursor-pointer"
            title="Mở kho mã nguồn báo cáo trên GitHub"
          >
            <Github className="w-3.5 h-3.5 text-slate-600" />
            <span className="hidden md:inline">GitHub</span>
            <ExternalLink className="w-3 h-3 text-slate-400" />
          </a>

          {/* Direct Link to Google Sheets Source */}
          <a
            href={GOOGLE_SHEET_SOURCE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-emerald-50 text-emerald-700 text-xs font-semibold rounded-xl border border-emerald-200 transition-all shadow-xs cursor-pointer"
            title="Mở Google Sheet gốc chứa 20 Tab điều phối"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            <span className="hidden md:inline">Google Sheet</span>
            <ExternalLink className="w-3 h-3 text-emerald-500" />
          </a>
        </div>
      </header>

      {/* 1. THANH LỌC CHỌN NGÀY */}
      <section className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#1B5EA6]" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                Bộ lọc thứ ngày
              </h3>
            </div>
            <p className="text-xs text-slate-500">
              Chọn nhanh các ngày trong tuần hoặc mở lịch tra cứu (ngày tự động đồng bộ theo link Google Sheet)
            </p>
          </div>

          {/* Calendar Date Picker Dropdown & Fast Stepper */}
          <div className="flex flex-wrap items-center gap-2.5">
            <CalendarDatePicker
              selectedDayId={selectedDayId}
              onSelectDayId={(id) => {
                setSelectedDayId(id);
                if (extraView !== 'schedule') setExtraView('schedule');
              }}
              daysConfig={daysConfig}
            />

            {/* Prev / Next buttons */}
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => {
                  const idx = daysConfig.findIndex((d) => d.id === selectedDayId);
                  if (idx > 0) setSelectedDayId(daysConfig[idx - 1].id);
                }}
                disabled={selectedDayId === daysConfig[0].id}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-white text-slate-700 hover:text-[#1B5EA6] disabled:opacity-35 disabled:cursor-not-allowed transition-all cursor-pointer"
                title="Ngày trước"
              >
                ‹ Trước
              </button>
              <button
                type="button"
                onClick={() => {
                  const idx = daysConfig.findIndex((d) => d.id === selectedDayId);
                  if (idx < daysConfig.length - 1) setSelectedDayId(daysConfig[idx + 1].id);
                }}
                disabled={selectedDayId === daysConfig[daysConfig.length - 1].id}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-white text-slate-700 hover:text-[#1B5EA6] disabled:opacity-35 disabled:cursor-not-allowed transition-all cursor-pointer"
                title="Ngày kế tiếp"
              >
                Sau ›
              </button>
            </div>
          </div>
        </div>

        {/* Quick-day chips */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-500 mr-1">Chọn nhanh:</span>
            {daysConfig.map((day) => {
              const isSelected = selectedDayId === day.id;
              return (
                <button
                  key={day.id}
                  type="button"
                  onClick={() => {
                    setSelectedDayId(day.id);
                    if (extraView !== 'schedule') setExtraView('schedule');
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs transition-all font-semibold border cursor-pointer ${
                    isSelected
                      ? 'bg-[#1B5EA6] text-white font-bold border-[#1B5EA6] shadow-xs'
                      : 'bg-slate-50 hover:bg-sky-50 text-slate-700 hover:text-[#1B5EA6] border-slate-200 hover:border-sky-200'
                  }`}
                >
                  <span>{day.name}</span>
                  <span className={`ml-1 text-[11px] font-mono ${isSelected ? 'text-sky-100' : 'text-slate-400'}`}>
                    ({day.date})
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 text-xs text-slate-600 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200/80">
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
            <span>Cập nhật lúc {lastSyncTime}</span>
          </div>
        </div>

        {/* Ô CẢNH BÁO THAY ĐỔI NGƯỜI THEO NGÀY */}
        <TeacherChangeAlertBox
          changes={teacherChanges}
          selectedDayId={selectedDayId}
          selectedDayName={selectedDayConfig.name}
          selectedDayDate={selectedDayConfig.date}
          selectedDayFullDate={selectedDayConfig.fullDateStr}
          onClearDayChanges={(dayId) => {
            const filtered = teacherChanges.filter((c) => c.dayId !== dayId);
            setTeacherChanges(filtered);
            saveTeacherChanges(filtered);
          }}
          onClearSingleChange={(changeId) => {
            const filtered = teacherChanges.filter((c) => c.id !== changeId);
            setTeacherChanges(filtered);
            saveTeacherChanges(filtered);
          }}
        />
      </section>

      {/* THỐNG KÊ SỐ CƠ SỞ HOẠT ĐỘNG TRÊN TỔNG SỐ CƠ SỞ THEO NGÀY */}
      {data && (
        <DayActiveCampusesStats
          data={data}
          daysConfig={daysConfig}
          selectedDayId={selectedDayId}
        />
      )}

      {extraView === 'schedule' ? (
        /* BIỂU ĐỒ PHÂN BỔ GIÁO VIÊN THEO KHUNG GIỜ */
        <section>
          <TeacherHoursChart
            timeSlotsData={processedStats.timeSlotsData}
            dayName={`${selectedDayConfig.name} (${selectedDayConfig.date})`}
            allCampuses={processedStats.allCampusesInDay}
          />
        </section>
      ) : extraView === 'teachers' ? (
        /* Danh bạ 466 Giáo viên */
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200/90 rounded-2xl px-5 py-4 shadow-xs">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">Danh bạ Giáo viên Toàn Hệ Thống</h2>
              <p className="text-xs text-slate-500">Tra cứu nhanh họ tên, bậc chuyên môn, phân loại môn Cờ / Vẽ, SĐT và Email</p>
            </div>
            <button
              type="button"
              onClick={() => setExtraView('schedule')}
              className="text-xs font-semibold bg-sky-50 hover:bg-sky-100 text-[#1B5EA6] px-3.5 py-2 rounded-xl border border-sky-200 transition-colors cursor-pointer"
            >
              Quay lại Biểu đồ
            </button>
          </div>
          {data && <TeacherListView sheet={data.sheets['492309054']} />}
        </section>
      ) : (
        /* Trực ban theo tuần */
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200/90 rounded-2xl px-5 py-4 shadow-xs">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">Lịch Trực Ban Tuần &amp; Bổ Sung Nhân Sự</h2>
              <p className="text-xs text-slate-500">Thông tin ca trực ban toàn bộ các cơ sở trong tuần</p>
            </div>
            <button
              type="button"
              onClick={() => setExtraView('schedule')}
              className="text-xs font-semibold bg-sky-50 hover:bg-sky-100 text-[#1B5EA6] px-3.5 py-2 rounded-xl border border-sky-200 transition-colors cursor-pointer"
            >
              Quay lại Biểu đồ
            </button>
          </div>
          {data && <DutyWeeklyView sheet={data.sheets['467135540']} />}
        </section>
      )}

      {/* Footer */}
      <footer className="bg-white border border-slate-200/90 rounded-2xl py-3.5 px-5 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <span>Hệ thống Điều phối Lớp học &amp; Giáo viên Cờ Vua Sài Gòn • Dữ liệu tự động cập nhật từ Google Sheets</span>
        <div className="flex items-center gap-3">
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-[#1B5EA6] transition-colors flex items-center gap-1 font-medium"
          >
            <Github className="w-3.5 h-3.5" />
            <span>Kho GitHub BAO-CAO-LOP-HOC</span>
          </a>
        </div>
      </footer>
    </div>
  );
};
export default ClassroomReportModule;
