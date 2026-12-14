import React, { useState, useMemo } from 'react';
import { CameraAggregate } from '../types/camera';
import {
  CheckCircle,
  AlertCircle,
  ChevronRight,
  ArrowUpDown,
  Search,
  Camera,
  MapPin,
} from 'lucide-react';

interface CameraTableProps {
  cameras: CameraAggregate[];
  onSelectCamera: (cam: CameraAggregate) => void;
  onViewLocation?: (data: { camera: string; site?: string; url: string }) => void;
}

export const CameraTable: React.FC<CameraTableProps> = ({
  cameras,
  onSelectCamera,
  onViewLocation,
}) => {
  const [priorityFilter, setPriorityFilter] = useState<'all' | 'P1' | 'P2' | 'noEvidence'>('all');
  const [tableSearch, setTableSearch] = useState('');
  const [sortField, setSortField] = useState<'count' | 'priority' | 'camera' | 'site'>('priority');
  const [sortAsc, setSortAsc] = useState(false);
  const [pageSize] = useState<number>(20);
  const [currentPage, setCurrentPage] = useState<number>(1);

  const filteredCameras = useMemo(() => {
    return cameras.filter((c) => {
      if (priorityFilter === 'P1' && c.priority !== 'P1') return false;
      if (priorityFilter === 'P2' && c.priority !== 'P2') return false;
      if (priorityFilter === 'noEvidence' && c.evidence) return false;

      if (tableSearch.trim()) {
        const q = tableSearch.toLowerCase().trim();
        const matchCam = c.camera.toLowerCase().includes(q);
        const matchSite = c.site.toLowerCase().includes(q);
        const matchOwner = c.owner.toLowerCase().includes(q);
        if (!matchCam && !matchSite && !matchOwner) return false;
      }
      return true;
    });
  }, [cameras, priorityFilter, tableSearch]);

  const sortedCameras = useMemo(() => {
    return [...filteredCameras].sort((a, b) => {
      let diff = 0;
      if (sortField === 'count') {
        diff = a.count - b.count;
      } else if (sortField === 'priority') {
        const pA = a.priority === 'P1' ? 2 : 1;
        const pB = b.priority === 'P1' ? 2 : 1;
        diff = pA - pB;
        if (diff === 0) diff = a.count - b.count;
      } else if (sortField === 'camera') {
        diff = a.camera.localeCompare(b.camera, 'vi');
      } else if (sortField === 'site') {
        diff = a.site.localeCompare(b.site, 'vi');
      }
      return sortAsc ? diff : -diff;
    });
  }, [filteredCameras, sortField, sortAsc]);

  const maxRecurrence = Math.max(...cameras.map((c) => c.count), 1);

  const totalItems = sortedCameras.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const pageItems = sortedCameras.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const toggleSort = (field: 'count' | 'priority' | 'camera' | 'site') => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(false);
    }
  };

  return (
    <article className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
      {/* Header Toolbar */}
      <header className="px-4 py-3.5 bg-slate-50/70 border-b border-slate-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <Camera className="w-4 h-4 text-[#1B5EA6]" />
            <h4 className="text-xs sm:text-sm font-bold text-[#1A3A5C] m-0">
              Danh sách camera cần theo dõi &amp; xử lý
            </h4>
            <span className="text-xs font-mono font-semibold text-[#1B5EA6] bg-sky-50 border border-sky-200 px-2 py-0.5 rounded-md tabular-nums">
              {cameras.length.toLocaleString('vi-VN')} camera
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5 m-0">
            Ưu tiên theo số lần bất ổn và mức độ nghiêm trọng
          </p>
        </div>

        {/* Filter tabs & search */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/80 text-xs font-medium gap-0.5">
            <button
              type="button"
              onClick={() => {
                setPriorityFilter('all');
                setCurrentPage(1);
              }}
              className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                priorityFilter === 'all'
                  ? 'bg-white text-[#1B5EA6] font-bold shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tất cả
            </button>
            <button
              type="button"
              onClick={() => {
                setPriorityFilter('P1');
                setCurrentPage(1);
              }}
              className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                priorityFilter === 'P1'
                  ? 'bg-white text-rose-700 font-bold shadow-2xs'
                  : 'text-slate-600 hover:text-rose-700'
              }`}
            >
              P1 (Khẩn)
            </button>
            <button
              type="button"
              onClick={() => {
                setPriorityFilter('P2');
                setCurrentPage(1);
              }}
              className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                priorityFilter === 'P2'
                  ? 'bg-white text-amber-800 font-bold shadow-2xs'
                  : 'text-slate-600 hover:text-amber-800'
              }`}
            >
              P2 (Theo dõi)
            </button>
            <button
              type="button"
              onClick={() => {
                setPriorityFilter('noEvidence');
                setCurrentPage(1);
              }}
              className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                priorityFilter === 'noEvidence'
                  ? 'bg-white text-rose-700 font-bold shadow-2xs'
                  : 'text-slate-600 hover:text-rose-700'
              }`}
            >
              Thiếu minh chứng
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Lọc camera, cơ sở..."
              value={tableSearch}
              onChange={(e) => {
                setTableSearch(e.target.value);
                setCurrentPage(1);
              }}
              className="h-8 pl-8 pr-2.5 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-[#1B5EA6] transition-all w-[160px] sm:w-[200px]"
            />
          </div>
        </div>
      </header>

      {/* Main Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="bg-slate-50 text-slate-600 border-b border-slate-200 select-none font-bold uppercase tracking-wider text-[11px]">
              <th
                onClick={() => toggleSort('priority')}
                className="py-3 px-4 cursor-pointer hover:text-[#1A3A5C] transition-colors"
              >
                <div className="flex items-center gap-1.5">
                  <span>Mức ưu tiên</span>
                  <ArrowUpDown className="w-3 h-3 text-slate-400" />
                </div>
              </th>
              <th
                onClick={() => toggleSort('site')}
                className="py-3 px-4 cursor-pointer hover:text-[#1A3A5C] transition-colors"
              >
                <div className="flex items-center gap-1.5">
                  <span>Cơ sở</span>
                  <ArrowUpDown className="w-3 h-3 text-slate-400" />
                </div>
              </th>
              <th
                onClick={() => toggleSort('camera')}
                className="py-3 px-4 cursor-pointer hover:text-[#1A3A5C] transition-colors"
              >
                <div className="flex items-center gap-1.5">
                  <span>Mã Camera</span>
                  <ArrowUpDown className="w-3 h-3 text-slate-400" />
                </div>
              </th>
              <th className="py-3 px-4">Tình trạng gần nhất</th>
              <th
                onClick={() => toggleSort('count')}
                className="py-3 px-4 cursor-pointer hover:text-[#1A3A5C] transition-colors"
              >
                <div className="flex items-center gap-1.5">
                  <span>Số lần tái diễn</span>
                  <ArrowUpDown className="w-3 h-3 text-slate-400" />
                </div>
              </th>
              <th className="py-3 px-4">Ngày gần nhất</th>
              <th className="py-3 px-4 text-center">Minh chứng</th>
              <th className="py-3 px-4 text-center">Vị trí</th>
              <th className="py-3 px-4 text-right">Chi tiết</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {pageItems.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-10 text-center text-slate-500">
                  <Camera className="w-8 h-8 mx-auto text-slate-300 mb-2" />
                  <p className="font-semibold text-sm text-slate-700 mb-1">
                    Không tìm thấy camera phù hợp
                  </p>
                  <p className="text-xs">
                    Hãy thử thay đổi từ khóa tìm kiếm hoặc bỏ bớt tiêu chí lọc.
                  </p>
                </td>
              </tr>
            ) : (
              pageItems.map((cam) => {
                const isP1 = cam.priority === 'P1';
                const isLost = cam.status === 'Mất kết nối';

                return (
                  <tr
                    key={cam.camera}
                    onClick={() => onSelectCamera(cam)}
                    className="hover:bg-slate-50/90 transition-colors cursor-pointer group"
                  >
                    <td className="py-3 px-4 whitespace-nowrap">
                      {isP1 ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                          P1 (Khẩn)
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                          P2 (Theo dõi)
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-4 font-semibold text-slate-800 whitespace-nowrap">
                      {cam.site}
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="font-mono font-bold text-xs text-[#1A3A5C] bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                        {cam.camera}
                      </span>
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md font-semibold text-[11px] border ${
                          isLost
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {cam.status}
                      </span>
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <strong className="text-sm font-bold text-[#1A3A5C] font-mono tabular-nums min-w-[24px]">
                          {cam.count}
                        </strong>
                        <span className="text-slate-500 text-[11px]">lần</span>
                        <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden hidden sm:block">
                          <div
                            className={`h-full rounded-full ${
                              isP1 ? 'bg-rose-500' : 'bg-amber-500'
                            }`}
                            style={{
                              width: `${Math.min(100, (cam.count / maxRecurrence) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap font-mono tabular-nums">
                      {cam.last}
                    </td>

                    <td className="py-3 px-4 text-center whitespace-nowrap">
                      {cam.evidence ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <CheckCircle className="w-3 h-3 text-emerald-600" />
                          Có
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                          <AlertCircle className="w-3 h-3 text-rose-600" />
                          Thiếu
                        </span>
                      )}
                    </td>

                    <td
                      className="py-3 px-4 text-center whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {cam.locationLink ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (onViewLocation) {
                              onViewLocation({
                                camera: cam.camera,
                                site: cam.site,
                                url: cam.locationLink!,
                              });
                            } else {
                              window.open(cam.locationLink, '_blank', 'noopener,noreferrer');
                            }
                          }}
                          title="Bấm để xem trực tiếp ảnh vị trí camera"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-sky-50 text-[#1B5EA6] hover:bg-[#1B5EA6] hover:text-white border border-sky-200 transition-colors cursor-pointer"
                        >
                          <MapPin className="w-3 h-3" />
                          <span>Vị trí</span>
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">—</span>
                      )}
                    </td>

                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        className="p-1 rounded-lg text-slate-400 group-hover:text-[#1B5EA6] group-hover:bg-sky-50 transition-colors cursor-pointer"
                        title="Xem nhật ký kiểm tra"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <footer className="px-4 py-3 border-t border-slate-200/80 bg-slate-50/70 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
          <div className="font-mono tabular-nums">
            Hiển thị <strong className="text-slate-900">{(currentPage - 1) * pageSize + 1}</strong> –{' '}
            <strong className="text-slate-900">{Math.min(currentPage * pageSize, totalItems)}</strong> /{' '}
            <strong className="text-slate-900">{totalItems}</strong> camera
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100 transition-colors cursor-pointer font-medium"
            >
              Trước
            </button>

            {Array.from({ length: totalPages }, (_, i) => i + 1).map((pg) => (
              <button
                key={pg}
                type="button"
                onClick={() => setCurrentPage(pg)}
                className={`w-7 h-7 rounded-lg text-xs font-bold font-mono tabular-nums transition-colors cursor-pointer ${
                  currentPage === pg
                    ? 'bg-[#1B5EA6] text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {pg}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100 transition-colors cursor-pointer font-medium"
            >
              Sau
            </button>
          </div>
        </footer>
      )}
    </article>
  );
};
