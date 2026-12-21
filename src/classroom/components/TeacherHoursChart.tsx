import React, { useState, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { TimeSlotData, CampusTeacherSlot } from '../utils/dayDataProcessor';
import { BarChart3, Layers, GraduationCap, Palette, Clock, Filter, X } from 'lucide-react';
import { getCampusColor, CAMPUS_COLORS, normalizeCampus } from '../utils/campusColors';

interface Props {
  timeSlotsData: TimeSlotData[];
  dayName: string;
  allCampuses: string[];
}

export const TeacherHoursChart: React.FC<Props> = ({
  timeSlotsData,
  dayName,
  allCampuses
}) => {
  // Campus filter state: 'ALL' or campus name
  const [selectedCampus, setSelectedCampus] = useState<string>('ALL');

  const [hoveredData, setHoveredData] = useState<{
    slot: string;
    campusItem: CampusTeacherSlot;
    slotTotal: number;
  } | null>(null);
  const [mousePos, setMousePos] = useState<{ x: number; y: number } | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  // Filtered slots data according to selectedCampus
  const processedSlotsData = useMemo(() => {
    if (selectedCampus === 'ALL') {
      return timeSlotsData;
    }
    return timeSlotsData.map(slot => {
      const matchCampus = slot.campuses.find(c => c.campus === selectedCampus);
      return {
        ...slot,
        totalTeachers: matchCampus ? matchCampus.total : 0,
        campuses: matchCampus ? [matchCampus] : []
      };
    });
  }, [timeSlotsData, selectedCampus]);

  // Active slots with classes or teachers
  const activeSlots = useMemo(() => {
    return processedSlotsData.filter(s => s.totalTeachers > 0 || s.campuses.length > 0);
  }, [processedSlotsData]);

  // Max teachers for horizontal scaling
  const maxTeachers = useMemo(() => {
    const max = Math.max(...activeSlots.map(s => s.totalTeachers), 5);
    return Math.ceil(max / (selectedCampus === 'ALL' ? 10 : 2)) * (selectedCampus === 'ALL' ? 10 : 2);
  }, [activeSlots, selectedCampus]);

  // Campuses list for the legend
  const campusLegendList = useMemo(() => {
    const set = new Set<string>();
    // Always include all predefined campuses with unique colors
    Object.keys(CAMPUS_COLORS).forEach(c => set.add(c));
    allCampuses.forEach(c => {
      const norm = normalizeCampus(c);
      if (norm) set.add(norm);
    });
    timeSlotsData.forEach(slot => {
      slot.campuses.forEach(c => {
        if (c.total > 0) {
          const norm = normalizeCampus(c.campus);
          if (norm) set.add(norm);
        }
      });
    });

    return Array.from(set)
      .sort((a, b) => a.localeCompare(b, 'vi'))
      .map(name => ({
        name,
        hex: getCampusColor(name).hex
      }));
  }, [timeSlotsData, allCampuses]);

  // All available campuses for filter dropdown
  const filterOptions = useMemo(() => {
    const all = Array.from(new Set([...allCampuses, ...campusLegendList.map(c => c.name)]));
    return all.sort((a, b) => a.localeCompare(b, 'vi'));
  }, [allCampuses, campusLegendList]);

  // Horizontal grid steps
  const gridSteps = useMemo(() => {
    const step = maxTeachers <= 10 ? 2 : maxTeachers <= 30 ? 5 : maxTeachers <= 60 ? 10 : 20;
    const steps = [];
    for (let i = 0; i <= maxTeachers; i += step) {
      steps.push(i);
    }
    return steps;
  }, [maxTeachers]);

  // Compute smart floating coordinates immediately beside cursor
  const tooltipStyle = useMemo(() => {
    if (!mousePos) return { display: 'none' };
    const width = 520;
    const height = tooltipRef.current?.offsetHeight || 300;
    const spacing = 16;

    // Position horizontally next to the pointer
    let left = mousePos.x + spacing;

    if (typeof window !== 'undefined') {
      // If overflowing on the right, show immediately to the left of pointer
      if (left + width > window.innerWidth - 16) {
        left = mousePos.x - width - spacing;
      }
      // Ensure it stays on screen
      if (left < 16) left = 16;
    }

    // Position vertically: center right beside the pointer
    let top = mousePos.y - height / 2;
    if (typeof window !== 'undefined') {
      if (top + height > window.innerHeight - 16) {
        top = window.innerHeight - height - 16;
      }
      if (top < 16) top = 16;
    }

    return {
      left: `${Math.round(left)}px`,
      top: `${Math.round(top)}px`,
      maxWidth: 'calc(100vw - 32px)',
      maxHeight: 'calc(100vh - 32px)'
    };
  }, [mousePos, hoveredData]);

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl p-5 md:p-6 shadow-xs space-y-6 relative">
      {/* Header & Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-sky-50 text-[#1B5EA6] border border-sky-200">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base md:text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <span>Biểu đồ Phân bổ Giáo viên theo Khung giờ</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {dayName} • Trục dọc: Khung giờ dạy • Trục ngang: Số lượng giáo viên có tên (Cờ + Vẽ) • Rê chuột để xem chi tiết
            </p>
          </div>
        </div>

        {/* BỘ LỌC THEO CƠ SỞ (CAMPUS FILTER) */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
            <Filter className="w-4 h-4 text-[#1B5EA6] shrink-0" />
            <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">Lọc cơ sở:</span>
            <select
              value={selectedCampus}
              onChange={(e) => setSelectedCampus(e.target.value)}
              className="bg-transparent text-xs font-bold text-[#1B5EA6] focus:outline-none cursor-pointer pr-2"
            >
              <option value="ALL" className="bg-white text-slate-900 font-bold">
                Tất cả cơ sở ({filterOptions.length})
              </option>
              {filterOptions.map((campus) => (
                <option key={campus} value={campus} className="bg-white text-slate-800">
                  {campus}
                </option>
              ))}
            </select>
          </div>

          {selectedCampus !== 'ALL' && (
            <button
              onClick={() => setSelectedCampus('ALL')}
              className="inline-flex items-center gap-1.5 text-xs bg-[#1B5EA6] hover:bg-[#1A3A5C] text-white px-3 py-1.5 rounded-xl transition-colors font-semibold cursor-pointer shadow-xs"
              title="Xem tất cả cơ sở"
            >
              <X className="w-3.5 h-3.5" />
              <span>Bỏ lọc ({selectedCampus})</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Horizontal Bar Chart */}
      {activeSlots.length === 0 ? (
        <div className="py-16 text-center text-slate-500 space-y-2">
          <p className="text-sm">Không có dữ liệu ca dạy cho cơ sở đã chọn trong ngày này.</p>
          {selectedCampus !== 'ALL' && (
            <button
              onClick={() => setSelectedCampus('ALL')}
              className="text-xs font-semibold text-[#1B5EA6] hover:underline cursor-pointer"
            >
              Bấm vào đây để xem tất cả cơ sở
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Top Axis Scale Markers */}
          <div className="flex items-center gap-3 pl-32 sm:pl-40 pr-16 sm:pr-20 text-xs font-mono text-slate-500 border-b border-slate-100 pb-2">
            <div className="flex-1 flex justify-between text-[11px] sm:text-xs font-semibold">
              {gridSteps.map((step) => (
                <span key={step} className="transform -translate-x-1/2">
                  {step} GV
                </span>
              ))}
            </div>
          </div>

          {/* Bar Rows */}
          <div className="space-y-2.5">
            {activeSlots.map((slotData) => {
              const slotTotal = slotData.totalTeachers;
              const barWidthPct = maxTeachers > 0 ? (slotTotal / maxTeachers) * 100 : 0;
              const isSlotActive = hoveredData?.slot === slotData.timeSlot;

              return (
                <div
                  key={slotData.timeSlot}
                  className={`flex items-center gap-3 p-2 rounded-xl transition-all ${
                    isSlotActive ? 'bg-sky-50/80 ring-1 ring-sky-200' : 'hover:bg-slate-50/80'
                  }`}
                >
                  {/* Time slot label (Left Axis) */}
                  <div className="w-32 sm:w-40 text-right font-mono shrink-0">
                    <span className={`inline-block px-2.5 py-1 rounded-lg text-sm font-bold tracking-tight transition-all ${
                      isSlotActive
                        ? 'text-[#1B5EA6] font-extrabold bg-white border border-sky-200 shadow-xs'
                        : 'text-slate-700 font-bold'
                    }`}>
                      {slotData.timeSlot}
                    </span>
                  </div>

                  {/* Horizontal Bar Track */}
                  <div className="flex-1 bg-slate-100 rounded-xl h-8 border border-slate-200/80 relative overflow-hidden flex items-center p-0.5">
                    {/* Vertical guideline markers */}
                    <div className="absolute inset-0 flex justify-between pointer-events-none px-0.5">
                      {gridSteps.map((step) => (
                        <div key={step} className="h-full border-r border-slate-200/70" />
                      ))}
                    </div>

                    {/* Stacked bar segments container */}
                    <div
                      className="h-full flex rounded-lg overflow-hidden transition-all duration-300 shadow-xs relative z-10"
                      style={{ width: `${Math.max(barWidthPct, slotTotal > 0 ? 3 : 0)}%` }}
                    >
                      {slotData.campuses
                        .filter(c => c.total > 0)
                        .map((c) => {
                          const segWidthPct = slotTotal > 0 ? (c.total / slotTotal) * 100 : 0;
                          const isHovered = hoveredData?.slot === slotData.timeSlot && hoveredData.campusItem.campus === c.campus;

                          return (
                            <div
                              key={c.campus}
                              className={`h-full transition-all duration-150 cursor-pointer relative border-r border-white last:border-r-0 opacity-100 hover:brightness-105 ${
                                isHovered ? 'ring-2 ring-[#1A3A5C] z-20 brightness-105' : ''
                              }`}
                              style={{
                                width: `${segWidthPct}%`,
                                backgroundColor: c.hex
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedCampus(selectedCampus === c.campus ? 'ALL' : c.campus);
                              }}
                              onMouseMove={(e) => {
                                setMousePos({ x: e.clientX, y: e.clientY });
                              }}
                              onMouseEnter={(e) => {
                                setMousePos({ x: e.clientX, y: e.clientY });
                                setHoveredData({
                                  slot: slotData.timeSlot,
                                  campusItem: c,
                                  slotTotal
                                });
                              }}
                              onMouseLeave={() => {
                                setHoveredData(null);
                                setMousePos(null);
                              }}
                            />
                          );
                        })}
                    </div>

                    {slotTotal === 0 && (
                      <span className="text-[11px] text-slate-400 pl-3 italic">
                        Chưa có ca giảng dạy
                      </span>
                    )}
                  </div>

                  {/* Total Count Badge (Right Axis) */}
                  <div className="w-16 sm:w-20 text-left font-mono text-xs font-bold shrink-0">
                    {slotTotal > 0 ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-sky-50 text-[#1B5EA6] border border-sky-200">
                        {slotTotal} GV
                      </span>
                    ) : (
                      <span className="text-slate-400 text-[11px]">0</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* BẢNG HIỆN KẾ BÊN MŨI TÊN CHUỘT (FLOATING TOOLTIP VIA PORTAL TO BODY) */}
      {hoveredData && mousePos && typeof document !== 'undefined' && createPortal(
        <div
          ref={tooltipRef}
          className="fixed z-[999999] pointer-events-none w-[480px] sm:w-[540px] max-w-[calc(100vw-32px)] max-h-[calc(100vh-32px)] overflow-y-auto bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-2xl animate-in fade-in duration-75 space-y-3.5"
          style={tooltipStyle}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="w-3.5 h-3.5 rounded-full shrink-0 shadow-xs ring-2 ring-slate-100"
                style={{ backgroundColor: hoveredData.campusItem.hex }}
              />
              <div className="text-sm sm:text-base font-bold text-slate-900 tracking-tight truncate">
                <span>{hoveredData.campusItem.campus}: </span>
                <span className="text-[#1B5EA6] font-black text-base sm:text-lg">
                  {hoveredData.campusItem.total} GV
                </span>
                <span className="text-slate-500 font-medium ml-1.5 text-xs">
                  ({hoveredData.campusItem.chess} cờ; {hoveredData.campusItem.art} vẽ)
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 text-xs font-mono text-slate-700 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-200 shrink-0">
              <Clock className="w-3.5 h-3.5 text-[#1B5EA6]" />
              <span><strong className="text-slate-900 font-bold">{hoveredData.slot}</strong></span>
            </div>
          </div>

          {/* 2 Cột thông tin: Thông tin GV cờ & Thông tin GV vẽ */}
          <div className="grid grid-cols-2 gap-3">
            {/* THÔNG TIN GV CỜ */}
            <div className="bg-amber-50/40 border border-amber-200 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between pb-1.5 border-b border-amber-200/70">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-800 uppercase tracking-wide">
                  <GraduationCap className="w-3.5 h-3.5 text-amber-600" />
                  <span>GV Cờ</span>
                </div>
                <span className="text-[11px] font-bold font-mono text-amber-800 bg-white px-2 py-0.5 rounded-md border border-amber-200">
                  {hoveredData.campusItem.chess} GV
                </span>
              </div>

              {Array.from(new Set(hoveredData.campusItem.chessTeachers)).length > 0 ? (
                <ul className="space-y-1.5 text-xs">
                  {Array.from(new Set(hoveredData.campusItem.chessTeachers)).map((teacher, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2 text-slate-800 bg-white px-2.5 py-1.5 rounded-lg border border-amber-100 leading-snug font-medium"
                    >
                      <span className="text-amber-500 font-bold shrink-0 mt-0.5">•</span>
                      <span>{teacher}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="text-xs text-slate-400 italic py-1">
                  Không có
                </div>
              )}
            </div>

            {/* THÔNG TIN GV VẼ */}
            <div className="bg-violet-50/40 border border-violet-200 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between pb-1.5 border-b border-violet-200/70">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-violet-800 uppercase tracking-wide">
                  <Palette className="w-3.5 h-3.5 text-violet-600" />
                  <span>GV Vẽ</span>
                </div>
                <span className="text-[11px] font-bold font-mono text-violet-800 bg-white px-2 py-0.5 rounded-md border border-violet-200">
                  {hoveredData.campusItem.art} GV
                </span>
              </div>

              {Array.from(new Set(hoveredData.campusItem.artTeachers)).length > 0 ? (
                <ul className="space-y-1.5 text-xs">
                  {Array.from(new Set(hoveredData.campusItem.artTeachers)).map((teacher, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2 text-slate-800 bg-white px-2.5 py-1.5 rounded-lg border border-violet-100 leading-snug font-medium"
                    >
                      <span className="text-violet-500 font-bold shrink-0 mt-0.5">•</span>
                      <span>{teacher}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="text-xs text-slate-400 italic py-1">
                  Không có
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* CHÚ THÍCH MÀU CƠ SỞ */}
      <div className="pt-4 border-t border-slate-100 space-y-2.5">
        <div className="flex items-center justify-between text-xs text-slate-600">
          <div className="flex items-center gap-1.5 font-semibold text-slate-700">
            <Layers className="w-3.5 h-3.5 text-[#1B5EA6]" />
            <span>Chú thích màu cơ sở (Bấm vào cơ sở để lọc nhanh):</span>
          </div>
        </div>

        {/* Legend Chips */}
        <div className="flex flex-wrap gap-2 pt-1">
          {campusLegendList.map((c) => {
            const isSelected = selectedCampus === c.name;

            return (
              <button
                key={c.name}
                onClick={() => setSelectedCampus(isSelected ? 'ALL' : c.name)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium transition-all border cursor-pointer ${
                  isSelected
                    ? 'ring-2 ring-sky-200 border-[#1B5EA6] bg-sky-50 text-[#1B5EA6] font-bold shadow-xs'
                    : selectedCampus !== 'ALL'
                    ? 'opacity-45 bg-slate-50 border-slate-200 text-slate-500 hover:opacity-90'
                    : 'bg-slate-50 hover:bg-white border-slate-200 hover:border-slate-300 text-slate-700 hover:text-slate-900'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0 shadow-xs"
                  style={{ backgroundColor: c.hex }}
                />
                <span>{c.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
