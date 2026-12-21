import React, { useState } from 'react';
import { SheetDetail } from '../types/sheet';
import { 
  ShieldCheck, 
  UserCheck, 
  Phone, 
  Calendar, 
  AlertCircle, 
  Building, 
  Download,
  Search
} from 'lucide-react';

interface Props {
  sheet: SheetDetail;
}

export const DutyWeeklyView: React.FC<Props> = ({ sheet }) => {
  const [searchTerm, setSearchTerm] = useState('');

  const exportCurrentCsv = () => {
    const csvContent = "data:text/csv;charset=utf-8,\uFEFF" + 
      sheet.rows.map(e => e.map(cell => `"${(cell || '').replace(/"/g, '""')}"`).join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `${sheet.name}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // 1. Trực ca có lớp
  if (sheet.gid === '1382031587') {
    const rows = sheet.rows.slice(1).filter(r => r.some(c => c.trim()));
    const filteredRows = rows.filter(r => {
      if (!searchTerm) return true;
      return r.join(' ').toLowerCase().includes(searchTerm.toLowerCase());
    });

    return (
      <div className="space-y-5">
        {/* Banner */}
        <div className="bg-white border border-sky-200 rounded-2xl p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-sky-50 text-[#1B5EA6] rounded-xl border border-sky-200">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900">Đầu mối trực ca có lớp &amp; Hotline hỗ trợ</h3>
              <p className="text-xs sm:text-sm text-slate-500">
                Nhân sự trực chính tiếp nhận xử lý sự cố lớp học, liên hệ zalo và số trực tiếp khẩn cấp
              </p>
            </div>
          </div>
          <button
            onClick={exportCurrentCsv}
            className="flex items-center gap-1.5 bg-[#1B5EA6] hover:bg-[#1A3A5C] text-white px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer shadow-xs"
          >
            <Download className="w-4 h-4 text-white" />
            <span>Tải CSV</span>
          </button>
        </div>

        {/* Filter */}
        <div className="relative max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Tìm kiếm theo thứ, ca trực, tên người trực..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#1B5EA6] focus:ring-2 focus:ring-sky-100 shadow-xs"
          />
        </div>

        {/* Table */}
        <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold text-xs tracking-wider uppercase">
                  <th className="py-3 px-4 min-w-[100px]">Thứ</th>
                  <th className="py-3 px-4 min-w-[130px]">Ca trực</th>
                  <th className="py-3 px-4 min-w-[150px]">Người trực</th>
                  <th className="py-3 px-4 min-w-[180px]">SĐT Zalo</th>
                  <th className="py-3 px-4 min-w-[150px]">SĐT Trực tiếp</th>
                  <th className="py-3 px-4 min-w-[180px]">Hỗ trợ dự phòng</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((r, i) => (
                  <tr key={i} className="hover:bg-sky-50/40 transition-colors">
                    <td className="py-3 px-4 font-semibold text-slate-900">{r[0] || '-'}</td>
                    <td className="py-3 px-4 font-mono text-xs text-[#1B5EA6]">
                      <span className="bg-sky-50 px-2 py-1 rounded-md border border-sky-200 font-semibold">{r[1] || '-'}</span>
                    </td>
                    <td className="py-3 px-4 font-medium text-emerald-700 flex items-center gap-1.5">
                      <UserCheck className="w-4 h-4 text-emerald-600" />
                      <span>{r[2] || '-'}</span>
                    </td>
                    <td className="py-3 px-4 text-slate-700 font-mono text-xs">{r[3] || '-'}</td>
                    <td className="py-3 px-4 font-mono text-xs">
                      {r[4] ? (
                        <a href={`tel:${r[4]}`} className="inline-flex items-center gap-1 text-[#1B5EA6] hover:underline font-semibold">
                          <Phone className="w-3 h-3" />
                          <span>{r[4]}</span>
                        </a>
                      ) : '-'}
                    </td>
                    <td className="py-3 px-4 text-amber-800 text-xs">{r[5] || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // 2. Ca bổ sung nhân sự
  if (sheet.gid === '1078244780') {
    const dataRows = sheet.rows.slice(3).filter(r => r.some(c => c.trim()));
    const filteredRows = dataRows.filter(r => {
      if (!searchTerm) return true;
      return r.join(' ').toLowerCase().includes(searchTerm.toLowerCase());
    });

    return (
      <div className="space-y-5">
        <div className="bg-white border border-rose-200 rounded-2xl p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-rose-50 text-rose-600 rounded-xl border border-rose-200">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900">Tổng hợp nhu cầu bổ sung Cộng tác viên (CTV)</h3>
              <p className="text-xs sm:text-sm text-slate-500">
                Theo dõi các cơ sở đông học viên, ca phát sinh bé test cần điều động thêm nhân sự hỗ trợ
              </p>
            </div>
          </div>
          <button
            onClick={exportCurrentCsv}
            className="flex items-center gap-1.5 bg-[#1B5EA6] hover:bg-[#1A3A5C] text-white px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer shadow-xs"
          >
            <Download className="w-4 h-4 text-white" />
            <span>Tải CSV</span>
          </button>
        </div>

        {/* Filter */}
        <div className="relative max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Tìm theo cơ sở, ghi chú lớp..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#1B5EA6] focus:ring-2 focus:ring-sky-100 shadow-xs"
          />
        </div>

        {/* Table */}
        <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold text-xs tracking-wider uppercase">
                  <th className="py-3 px-3">Trạng thái</th>
                  <th className="py-3 px-4">Cơ sở</th>
                  <th className="py-3 px-3">Phân loại</th>
                  <th className="py-3 px-3">SL HV / ca</th>
                  <th className="py-3 px-3">Ca cần thêm</th>
                  <th className="py-3 px-4 min-w-[200px]">Ghi chú tình trạng</th>
                  <th className="py-3 px-3">Ngày cần</th>
                  <th className="py-3 px-3">TPKD tiếp nhận</th>
                  <th className="py-3 px-3">HCNS tiếp nhận</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((r, i) => (
                  <tr key={i} className="hover:bg-sky-50/40 transition-colors">
                    <td className="py-3 px-3">
                      <span className="px-2 py-0.5 rounded-md text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {r[0] || 'Chờ duyệt'}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-900 flex items-center gap-1.5">
                      <Building className="w-3.5 h-3.5 text-violet-600" />
                      <span>{r[1] || '-'}</span>
                    </td>
                    <td className="py-3 px-3 text-slate-600">{r[2] || '-'}</td>
                    <td className="py-3 px-3 font-semibold text-[#1B5EA6]">{r[3] || '-'}</td>
                    <td className="py-3 px-3 text-amber-800 font-medium">{r[4] || '-'}</td>
                    <td className="py-3 px-4 text-slate-700 text-xs max-w-xs">{r[5] || '-'}</td>
                    <td className="py-3 px-3 text-slate-500 font-mono text-xs">{r[6] || '-'}</td>
                    <td className="py-3 px-3 text-center">
                      <span className={`px-2 py-0.5 rounded-md text-xs font-semibold ${r[7] === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'text-slate-400'}`}>
                        {r[7] || '-'}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span className={`px-2 py-0.5 rounded-md text-xs font-semibold ${r[8] === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'text-slate-400'}`}>
                        {r[8] || '-'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // 3. NS trực theo tuần (gid: 467135540)
  const dateHeaders = sheet.rows[0] || [];
  const dutyRows = sheet.rows.slice(2).filter(r => r.some(c => c.trim()));

  const filteredDutyRows = dutyRows.filter(r => {
    if (!searchTerm) return true;
    return r.join(' ').toLowerCase().includes(searchTerm.toLowerCase());
  });

  return (
    <div className="space-y-5">
      <div className="bg-white border border-violet-200 rounded-2xl p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-violet-50 text-violet-600 rounded-xl border border-violet-200">
            <Calendar className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900">Lịch phân công Nhân sự &amp; Admin trực tuần</h3>
            <p className="text-xs sm:text-sm text-slate-500">
              Chi tiết lịch trực cơ sở theo từng ca từ Thứ 2 đến Chủ Nhật ({dateHeaders[0]} → {dateHeaders[6] || ''})
            </p>
          </div>
        </div>
        <button
          onClick={exportCurrentCsv}
          className="flex items-center gap-1.5 bg-[#1B5EA6] hover:bg-[#1A3A5C] text-white px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer shadow-xs"
        >
          <Download className="w-4 h-4 text-white" />
          <span>Tải CSV</span>
        </button>
      </div>

      {/* Filter */}
      <div className="relative max-w-md">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          placeholder="Tìm theo tên Admin, CTV, cơ sở..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#1B5EA6] focus:ring-2 focus:ring-sky-100 shadow-xs"
        />
      </div>

      {/* Duty Grid */}
      <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto max-h-[650px] overflow-y-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="py-3 px-3 min-w-[120px] text-slate-600 uppercase font-bold">Cơ sở</th>
                <th className="py-3 px-3 min-w-[110px] text-slate-600 uppercase font-bold">Ca trực</th>
                <th className="py-3 px-3 min-w-[180px] text-[#1B5EA6] uppercase font-bold">Thứ 2 ({dateHeaders[0] || ''})</th>
                <th className="py-3 px-3 min-w-[180px] text-[#1B5EA6] uppercase font-bold">Thứ 3 ({dateHeaders[1] || ''})</th>
                <th className="py-3 px-3 min-w-[180px] text-[#1B5EA6] uppercase font-bold">Thứ 4 ({dateHeaders[2] || ''})</th>
                <th className="py-3 px-3 min-w-[180px] text-[#1B5EA6] uppercase font-bold">Thứ 5 ({dateHeaders[3] || ''})</th>
                <th className="py-3 px-3 min-w-[180px] text-[#1B5EA6] uppercase font-bold">Thứ 6 ({dateHeaders[4] || ''})</th>
                <th className="py-3 px-3 min-w-[180px] text-emerald-700 uppercase font-bold">Thứ 7 ({dateHeaders[5] || ''})</th>
                <th className="py-3 px-3 min-w-[180px] text-emerald-700 uppercase font-bold">Chủ Nhật ({dateHeaders[6] || ''})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredDutyRows.map((r, i) => {
                const campus = r[0] || '';
                const shift = r[1] || '';

                return (
                  <tr key={i} className="hover:bg-sky-50/40 transition-colors">
                    <td className="py-2.5 px-3 font-semibold text-slate-900 bg-slate-50/70">
                      {campus}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-700">
                      <span className="bg-sky-50 px-2 py-0.5 rounded-md border border-sky-200 text-[#1B5EA6] font-semibold">
                        {shift}
                      </span>
                    </td>
                    {/* T2 to CN are r[2] to r[8] */}
                    {[2, 3, 4, 5, 6, 7, 8].map((colIdx) => {
                      const val = r[colIdx]?.trim();
                      const isAlert = val?.toLowerCase().includes('thiếu') || val?.toLowerCase().includes('gấp');

                      return (
                        <td
                          key={colIdx}
                          className={`py-2 px-2.5 align-top ${
                            isAlert ? 'bg-rose-50 text-rose-700 font-semibold' : 'text-slate-700'
                          }`}
                        >
                          {val ? (
                            <div className="line-clamp-3 hover:line-clamp-none transition-all">
                              {val}
                            </div>
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
