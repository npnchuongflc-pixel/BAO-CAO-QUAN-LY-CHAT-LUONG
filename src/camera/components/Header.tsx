import React from 'react';
import { ArrowLeft, Video, AlertCircle, RefreshCw, Download } from 'lucide-react';

interface HeaderProps {
  dateFrom?: string;
  dateTo?: string;
  onReset?: () => void;
  onExportCSV?: () => void;
  isSyncing?: boolean;
  lastSyncTime?: string | null;
  onRefreshData?: () => void;
  totalLiveRecords?: number;
  syncError?: string | null;
  onBack?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  onBack,
  syncError,
  onRefreshData,
  isSyncing,
  onExportCSV,
}) => {
  return (
    <header className="bg-white border-b border-slate-200/90 sticky top-0 z-30 shadow-2xs">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 sm:py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              onClick={onBack}
              type="button"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition-colors cursor-pointer whitespace-nowrap"
              title="Quay lại Báo Cáo Giám Sát Giảng Dạy"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Quay lại</span>
            </button>
          )}

          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#1B5EA6] to-[#0D3866] text-white flex items-center justify-center shadow-xs shrink-0 ring-1 ring-black/5">
              <Video className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight leading-tight">
                Hiện Trạng &amp; Sự Cố Camera
              </h1>
              <p className="text-xs text-slate-500 hidden sm:block mt-0.5">
                Theo dõi tình trạng thiết bị, xử lý sự cố &amp; lưu trữ thẻ nhớ cơ sở
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onRefreshData && (
            <button
              type="button"
              onClick={onRefreshData}
              disabled={isSyncing}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors cursor-pointer disabled:opacity-50"
              title="Đồng bộ dữ liệu mới nhất"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-[#1B5EA6]' : ''}`} />
              <span>Đồng bộ</span>
            </button>
          )}
          {onExportCSV && (
            <button
              type="button"
              onClick={onExportCSV}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl bg-[#1B5EA6] hover:bg-[#154b86] text-white transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Xuất CSV</span>
            </button>
          )}
        </div>
      </div>

      {syncError && (
        <div className="bg-amber-50 border-t border-amber-200 text-amber-900 text-xs px-4 py-1.5 text-center font-medium flex items-center justify-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
          <span>{syncError} (Đang dùng dữ liệu lưu tạm)</span>
        </div>
      )}
    </header>
  );
};
