import React, { useState, useMemo } from 'react';
import { SheetDetail } from '../types/sheet';
import { 
  Users, 
  Search, 
  Phone, 
  Mail, 
  Copy, 
  Check, 
  Award, 
  Briefcase, 
  Download,
  Filter
} from 'lucide-react';

interface Props {
  sheet: SheetDetail;
}

export const TeacherListView: React.FC<Props> = ({ sheet }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [levelFilter, setLevelFilter] = useState('all');
  const [copiedText, setCopiedText] = useState<string | null>(null);

  // Parse teachers
  const teachers = useMemo(() => {
    if (!sheet.rows || sheet.rows.length < 2) return [];

    const list = [];
    for (let i = 1; i < sheet.rows.length; i++) {
      const row = sheet.rows[i];
      if (!row || row.every(c => !c.trim())) continue;

      const stt = row[0]?.trim() || `${i}`;
      const name = row[1]?.trim() || '';
      const level = row[2]?.trim() || '';
      const role = row[3]?.trim() || '';
      const phone = row[4]?.trim() || '';
      const email = row[5]?.trim() || '';
      const tag = row[7]?.trim() || '';

      if (!name) continue;

      list.push({
        id: i,
        stt,
        name,
        level,
        role,
        phone,
        email,
        tag
      });
    }
    return list;
  }, [sheet]);

  // Unique roles & levels
  const roles = useMemo(() => {
    const set = new Set(teachers.map(t => t.role).filter(Boolean));
    return Array.from(set).sort();
  }, [teachers]);

  const levels = useMemo(() => {
    const set = new Set(teachers.map(t => t.level).filter(Boolean));
    return Array.from(set).sort();
  }, [teachers]);

  // Filtered
  const filtered = useMemo(() => {
    return teachers.filter(t => {
      if (roleFilter !== 'all' && t.role !== roleFilter) return false;
      if (levelFilter !== 'all' && t.level !== levelFilter) return false;

      if (searchTerm) {
        const q = searchTerm.toLowerCase();
        const full = `${t.name} ${t.phone} ${t.email} ${t.level} ${t.role}`.toLowerCase();
        return full.includes(q);
      }
      return true;
    });
  }, [teachers, roleFilter, levelFilter, searchTerm]);

  const handleCopy = (text: string, label: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedText(`${label}: ${text}`);
    setTimeout(() => setCopiedText(null), 2000);
  };

  const exportCurrentCsv = () => {
    const csvContent = "data:text/csv;charset=utf-8,\uFEFF" + 
      sheet.rows.map(e => e.map(cell => `"${(cell || '').replace(/"/g, '""')}"`).join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Danh_sach_giao_vien.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-5">
      {/* Toast Alert */}
      {copiedText && (
        <div className="fixed bottom-6 right-6 bg-emerald-600 text-white px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2 z-50 text-sm font-semibold animate-fade-in">
          <Check className="w-4 h-4" />
          <span>Đã sao chép: {copiedText}</span>
        </div>
      )}

      {/* Stats Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200/90 hover:border-sky-300 rounded-2xl p-4 shadow-xs transition-all">
          <div className="flex items-center justify-between text-slate-500 text-xs font-bold uppercase tracking-wider">
            <span>Tổng số giáo viên</span>
            <div className="p-2 rounded-xl bg-sky-50 text-[#1B5EA6] border border-sky-200">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-3xl font-black text-[#1A3A5C] font-mono">
            {teachers.length}
          </div>
          <div className="text-xs text-slate-500 font-medium mt-1">
            Nhân sự trong danh bạ
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 hover:border-amber-300 rounded-2xl p-4 shadow-xs transition-all">
          <div className="flex items-center justify-between text-slate-500 text-xs font-bold uppercase tracking-wider">
            <span>Giáo viên Cờ Vua</span>
            <div className="p-2 rounded-xl bg-amber-50 text-amber-600 border border-amber-200">
              <Award className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-3xl font-black text-amber-700 font-mono">
            {teachers.filter(t => t.role.toLowerCase().includes('cờ')).length}
          </div>
          <div className="text-xs text-slate-500 font-medium mt-1">
            Bộ môn Cờ Vua
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 hover:border-violet-300 rounded-2xl p-4 shadow-xs transition-all">
          <div className="flex items-center justify-between text-slate-500 text-xs font-bold uppercase tracking-wider">
            <span>Giáo viên Môn Vẽ</span>
            <div className="p-2 rounded-xl bg-violet-50 text-violet-600 border border-violet-200">
              <Award className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-3xl font-black text-violet-700 font-mono">
            {teachers.filter(t => t.role.toLowerCase().includes('vẽ')).length}
          </div>
          <div className="text-xs text-slate-500 font-medium mt-1">
            Bộ môn Mỹ thuật / Vẽ
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 hover:border-emerald-300 rounded-2xl p-4 shadow-xs transition-all">
          <div className="flex items-center justify-between text-slate-500 text-xs font-bold uppercase tracking-wider">
            <span>Bậc chuyên môn</span>
            <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200">
              <Briefcase className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-3xl font-black text-emerald-700 font-mono">
            {levels.length} bậc
          </div>
          <div className="text-xs text-slate-500 font-medium mt-1">
            Từ Bậc 01 đến Bậc 3,5+
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          {/* Search Input */}
          <div className="relative min-w-[240px] flex-1 max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Tìm theo tên giáo viên, số điện thoại, email..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#1B5EA6] focus:ring-2 focus:ring-sky-100 transition-colors"
            />
          </div>

          {/* Role Filter */}
          <div className="flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-[#1B5EA6]" />
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="bg-white border border-slate-200 text-slate-700 text-sm rounded-xl px-2.5 py-1.5 focus:outline-none focus:border-[#1B5EA6] focus:ring-2 focus:ring-sky-100"
            >
              <option value="all">Tất cả phân loại ({roles.length})</option>
              {roles.map(r => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>

          {/* Level Filter */}
          <div className="flex items-center gap-1.5">
            <Award className="w-3.5 h-3.5 text-emerald-600" />
            <select
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value)}
              className="bg-white border border-slate-200 text-slate-700 text-sm rounded-xl px-2.5 py-1.5 focus:outline-none focus:border-[#1B5EA6] focus:ring-2 focus:ring-sky-100"
            >
              <option value="all">Tất cả bậc GV ({levels.length})</option>
              {levels.map(l => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Export Button */}
        <button
          onClick={exportCurrentCsv}
          className="flex items-center gap-1.5 bg-[#1B5EA6] hover:bg-[#1A3A5C] text-white px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors shrink-0 shadow-xs cursor-pointer"
        >
          <Download className="w-4 h-4 text-white" />
          <span>Tải danh sách CSV</span>
        </button>
      </div>

      {/* Teachers Table */}
      <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto max-h-[650px] overflow-y-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead className="sticky top-0 z-10">
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold text-xs tracking-wider uppercase">
                <th className="py-3 px-3 text-center w-16">STT</th>
                <th className="py-3 px-4 min-w-[200px]">Họ và Tên GV</th>
                <th className="py-3 px-3 text-center min-w-[100px]">Bậc GV</th>
                <th className="py-3 px-3 min-w-[140px]">Phân loại</th>
                <th className="py-3 px-4 min-w-[160px]">Số điện thoại</th>
                <th className="py-3 px-4 min-w-[220px]">Email làm việc</th>
                <th className="py-3 px-3 text-center w-24">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-12 text-slate-400">
                    Không tìm thấy giáo viên nào phù hợp với bộ lọc.
                  </td>
                </tr>
              ) : (
                filtered.map((t) => (
                  <tr key={t.id} className="hover:bg-sky-50/40 transition-colors">
                    {/* STT */}
                    <td className="py-3 px-3 text-center text-slate-400 font-mono text-xs">
                      {t.stt}
                    </td>

                    {/* Họ tên */}
                    <td className="py-3 px-4 font-semibold text-slate-900 flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-full bg-sky-100 text-[#1B5EA6] font-bold flex items-center justify-center text-xs shrink-0 border border-sky-200">
                        {t.name.split(' ').pop()?.charAt(0) || 'G'}
                      </div>
                      <span>{t.name}</span>
                    </td>

                    {/* Bậc */}
                    <td className="py-3 px-3 text-center">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-sky-50 text-[#1B5EA6] border border-sky-200">
                        {t.level || 'Chưa xếp'}
                      </span>
                    </td>

                    {/* Phân loại */}
                    <td className="py-3 px-3">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border ${
                        t.role.toLowerCase().includes('vẽ')
                          ? 'bg-violet-50 text-violet-700 border-violet-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}>
                        {t.role || 'Chưa phân'}
                      </span>
                    </td>

                    {/* SĐT */}
                    <td className="py-3 px-4">
                      {t.phone ? (
                        <div className="flex items-center gap-2 group">
                          <Phone className="w-3.5 h-3.5 text-[#1B5EA6] shrink-0" />
                          <span className="font-mono text-slate-700">{t.phone}</span>
                          <button
                            onClick={() => handleCopy(t.phone, 'Số điện thoại')}
                            className="opacity-0 group-hover:opacity-100 hover:text-[#1B5EA6] text-slate-400 transition-opacity p-0.5 rounded cursor-pointer"
                            title="Sao chép SĐT"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-slate-400 italic text-xs">Chưa có</span>
                      )}
                    </td>

                    {/* Mail */}
                    <td className="py-3 px-4">
                      {t.email ? (
                        <div className="flex items-center gap-2 group">
                          <Mail className="w-3.5 h-3.5 text-[#1B5EA6] shrink-0" />
                          <span className="text-slate-600 text-xs truncate max-w-[180px]">{t.email}</span>
                          <button
                            onClick={() => handleCopy(t.email, 'Email')}
                            className="opacity-0 group-hover:opacity-100 hover:text-[#1B5EA6] text-slate-400 transition-opacity p-0.5 rounded cursor-pointer"
                            title="Sao chép Email"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-slate-400 italic text-xs">Chưa có</span>
                      )}
                    </td>

                    {/* Thao tác */}
                    <td className="py-3 px-3 text-center">
                      {t.phone && (
                        <a
                          href={`tel:${t.phone}`}
                          className="inline-flex items-center justify-center p-1.5 bg-sky-50 hover:bg-[#1B5EA6] text-[#1B5EA6] hover:text-white rounded-lg transition-colors border border-sky-200"
                          title="Gọi điện"
                        >
                          <Phone className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="p-3 bg-slate-50 border-t border-slate-200 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
          <span>Đang hiển thị <strong className="text-slate-800">{filtered.length}</strong> / {teachers.length} giáo viên</span>
          <span>Click vào biểu tượng copy để sao chép thông tin nhanh</span>
        </div>
      </div>
    </div>
  );
};
