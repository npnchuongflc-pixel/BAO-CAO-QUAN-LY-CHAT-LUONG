import React, { useEffect, useMemo, useState } from 'react';
import { FacilityMetrics, SheetRowItem } from '../types';
import { formatDate, formatNumber, formatPercent } from '../services/sheetService';
import { hasActionableFeedbackText } from '../services/zaloPart1Service';
import {
  Building2,
  CheckCircle2,
  ChevronRight,
  MessageSquareWarning,
  X,
} from 'lucide-react';

interface FacilityTableProps {
  facilities: FacilityMetrics[];
  replies?: SheetRowItem[];
  sortField: string;
  onSortChange: (field: string) => void;
}

interface FacilityAlertSummary {
  facility: string;
  metrics: FacilityMetrics;
  lowStarCount: number;       // 1-3 sao
  oneTwoStarCount: number;    // 1-2 sao
  actionable45Count: number;  // 4-5 sao nhưng có góp ý cần cải thiện
  totalBadCount: number;
  badRate: number | null;
  severity: 'high' | 'medium' | 'good';
  badItems: SheetRowItem[];
  allItems: SheetRowItem[];
  unresolvedCount: number;
}

const STAR_SVG_W = 216;
const STAR_SVG_H = 66;
const STAR_PAD_L = 22;
const STAR_PAD_R = 8;
const STAR_PAD_T = 13;
const STAR_PAD_B = 13;
const STAR_PLOT_W = STAR_SVG_W - STAR_PAD_L - STAR_PAD_R;
const STAR_PLOT_H = STAR_SVG_H - STAR_PAD_T - STAR_PAD_B;

const STAR_CONFIG = [
  { stars: 5, distIdx: 4, label: '5★', color: '#10b981' },
  { stars: 4, distIdx: 3, label: '4★', color: '#3ea8e0' },
  { stars: 3, distIdx: 2, label: '3★', color: '#f59e0b' },
  { stars: 2, distIdx: 1, label: '2★', color: '#f97316' },
  { stars: 1, distIdx: 0, label: '1★', color: '#e11d48' },
] as const;

interface FacilityStarMiniChartProps {
  facilityName: string;
  dist: number[];
  avgScore: number | null;
}

const FacilityStarMiniChart: React.FC<FacilityStarMiniChartProps> = ({
  facilityName,
  dist,
  avgScore,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const total = STAR_CONFIG.reduce((sum, cfg) => sum + (dist[cfg.distIdx] ?? 0), 0);
  const maxCount = Math.max(...STAR_CONFIG.map((cfg) => dist[cfg.distIdx] ?? 0), 0);
  const yMax = Math.max(4, Math.ceil((maxCount + 1) / 2) * 2);
  const yMid = Math.round(yMax / 2);

  const slotW = STAR_PLOT_W / STAR_CONFIG.length;
  const barW = Math.min(20, Math.max(12, slotW * 0.54));
  const getY = (val: number) => {
    const clamped = Math.max(0, Math.min(yMax, val));
    return STAR_PAD_T + STAR_PLOT_H - (clamped / yMax) * STAR_PLOT_H;
  };
  const yZeroPx = getY(0);

  const bars = STAR_CONFIG.map((cfg, idx) => {
    const count = dist[cfg.distIdx] ?? 0;
    const pct = total > 0 ? Math.round((count / total) * 100) : 0;
    const cx = STAR_PAD_L + (idx + 0.5) * slotW;
    const barTopY = count > 0 ? getY(count) : yZeroPx - 3;
    const barHeight = count > 0 ? Math.max(4, yZeroPx - barTopY) : 3;

    return {
      ...cfg,
      idx,
      count,
      pct,
      cx,
      barX: cx - barW / 2,
      barTopY: yZeroPx - barHeight,
      barHeight,
    };
  });

  const hoveredBar = hoveredIdx !== null ? bars[hoveredIdx] ?? null : null;

  return (
    <div
      className="relative w-full min-w-[195px] select-none"
      onMouseLeave={() => setHoveredIdx(null)}
    >
      <svg
        viewBox={`0 0 ${STAR_SVG_W} ${STAR_SVG_H}`}
        className="w-full h-[64px] overflow-visible block"
        role="img"
        aria-label={`Phân bố sao 5★ đến 1★ của ${facilityName}`}
      >
        {hoveredBar && (
          <text
            x={STAR_PAD_L + 2}
            y={9}
            textAnchor="start"
            fill="#0f172a"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            {`${hoveredBar.label}: ${hoveredBar.count} lượt (${hoveredBar.pct}%)`}
          </text>
        )}

        {[
          { val: yMax, py: getY(yMax) },
          { val: yMid, py: getY(yMid) },
          { val: 0, py: yZeroPx },
        ].map((tick) => (
          <g key={tick.val}>
            <line
              x1={STAR_PAD_L}
              x2={STAR_SVG_W - STAR_PAD_R}
              y1={tick.py}
              y2={tick.py}
              stroke={tick.val === 0 ? '#cbd5e1' : '#e2e8f0'}
              strokeWidth={tick.val === 0 ? 0.9 : 0.7}
            />
            <text
              x={STAR_PAD_L - 4}
              y={tick.py + 2.8}
              textAnchor="end"
              fill="#64748b"
              fontSize="8"
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            >
              {tick.val}
            </text>
          </g>
        ))}

        <line
          x1={STAR_PAD_L}
          x2={STAR_PAD_L}
          y1={STAR_PAD_T}
          y2={yZeroPx}
          stroke="#cbd5e1"
          strokeWidth={0.8}
        />

        {avgScore != null && (
          <text
            x={STAR_SVG_W - STAR_PAD_R}
            y={9}
            textAnchor="end"
            fill="#1B5EA6"
            fontSize="8"
            fontWeight="700"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            {`ĐTB: ${avgScore.toFixed(2).replace('.', ',')}`}
          </text>
        )}

        {bars.map((b) => {
          const isHovered = hoveredIdx === b.idx;
          return (
            <g key={b.label} onMouseEnter={() => setHoveredIdx(b.idx)}>
              <title>{`${facilityName} · ${b.label}: ${b.count} lượt (${b.pct}%)`}</title>
              <rect
                x={b.barX}
                y={b.barTopY}
                width={barW}
                height={b.barHeight}
                rx={2}
                fill={b.count > 0 ? b.color : '#e2e8f0'}
                opacity={isHovered ? 1 : 0.92}
                stroke={isHovered ? '#1B5EA6' : 'none'}
                strokeWidth={isHovered ? 1.1 : 0}
              />
              {b.count > 0 && (
                <text
                  x={b.cx}
                  y={Math.max(STAR_PAD_T + 7, b.barTopY - 2.5)}
                  textAnchor="middle"
                  fill={b.stars <= 2 ? '#be123c' : b.stars === 3 ? '#b45309' : '#334155'}
                  fontSize="7.5"
                  fontWeight="700"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {b.count}
                </text>
              )}
              <rect
                x={STAR_PAD_L + b.idx * slotW}
                y={STAR_PAD_T - 2}
                width={slotW}
                height={STAR_PLOT_H + 6}
                fill="transparent"
              />
            </g>
          );
        })}

        {bars.map((b) => (
          <text
            key={`x-${b.label}`}
            x={b.cx}
            y={STAR_SVG_H - 2}
            textAnchor="middle"
            fill="#64748b"
            fontSize="7.8"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            {b.label}
          </text>
        ))}
      </svg>
    </div>
  );
};

export const FacilityTable: React.FC<FacilityTableProps> = ({
  facilities,
  replies = [],
  sortField,
  onSortChange,
}) => {
  const [filterMode, setFilterMode] = useState<'all' | 'alerts'>('all');
  const [selectedFacility, setSelectedFacility] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedFacility) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedFacility(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedFacility]);

  const { summaryByFacility, alertedCount } = useMemo(() => {
    const repliesByFacility = new Map<string, SheetRowItem[]>();
    for (const item of replies) {
      const list = repliesByFacility.get(item.facility);
      if (list) list.push(item);
      else repliesByFacility.set(item.facility, [item]);
    }

    const byFac = new Map<string, FacilityAlertSummary>();
    let alerts = 0;

    for (const fac of facilities) {
      const facReplies = (repliesByFacility.get(fac.facility) ?? []).slice().sort((a, b) => {
        const ra = a.rating ?? 5;
        const rb = b.rating ?? 5;
        if ((ra <= 3) !== (rb <= 3)) return ra <= 3 ? -1 : 1;
        if (ra !== rb) return ra - rb;
        return (b.responseAt?.getTime() ?? 0) - (a.responseAt?.getTime() ?? 0);
      });

      const badItems = facReplies.filter(
        (item) => (item.rating != null && item.rating <= 3) || hasActionableFeedbackText(item)
      );

      const lowStarFromMetrics = fac.low ?? 0;
      const lowStarFromReplies = badItems.filter((i) => i.rating != null && i.rating <= 3).length;
      const lowStarCount = Math.max(lowStarFromMetrics, lowStarFromReplies);
      const oneTwoStarCount = Math.max(
        (fac.dist?.[0] ?? 0) + (fac.dist?.[1] ?? 0),
        badItems.filter((i) => i.rating != null && i.rating <= 2).length
      );
      const actionable45Count = badItems.filter((i) => i.rating == null || i.rating >= 4).length;
      const totalBadCount = Math.max(lowStarCount + actionable45Count, badItems.length);

      const totalPeriodReplies = Math.max(fac.replies, facReplies.length);
      const badRate = totalPeriodReplies > 0 ? totalBadCount / totalPeriodReplies : null;
      const unresolvedCount = badItems.filter(
        (i) => (i.rating ?? 5) <= 3 && i.processStatus !== 'Đã xử lý'
      ).length;

      let severity: 'high' | 'medium' | 'good' = 'good';
      if (totalBadCount > 0) {
        alerts += 1;
        if (oneTwoStarCount > 0 || lowStarCount >= 2 || (badRate != null && badRate >= 0.15)) {
          severity = 'high';
        } else {
          severity = 'medium';
        }
      }

      byFac.set(fac.facility, {
        facility: fac.facility,
        metrics: fac,
        lowStarCount,
        oneTwoStarCount,
        actionable45Count,
        totalBadCount,
        badRate,
        severity,
        badItems,
        allItems: facReplies,
        unresolvedCount,
      });
    }

    return {
      summaryByFacility: byFac,
      alertedCount: alerts,
    };
  }, [facilities, replies]);

  const displayedFacilities = useMemo(() => {
    const base =
      filterMode === 'all'
        ? [...facilities]
        : facilities.filter((f) => {
            const s = summaryByFacility.get(f.facility);
            return s ? s.severity !== 'good' : false;
          });

    if (sortField === 'low') {
      base.sort((a, b) => {
        const sa = summaryByFacility.get(a.facility);
        const sb = summaryByFacility.get(b.facility);
        return (
          (sb?.totalBadCount ?? b.low ?? 0) - (sa?.totalBadCount ?? a.low ?? 0) ||
          (sb?.oneTwoStarCount ?? 0) - (sa?.oneTwoStarCount ?? 0) ||
          (sb?.lowStarCount ?? b.low ?? 0) - (sa?.lowStarCount ?? a.low ?? 0) ||
          (sb?.badRate ?? 0) - (sa?.badRate ?? 0) ||
          b.replies - a.replies ||
          a.facility.localeCompare(b.facility, 'vi')
        );
      });
    }

    return base;
  }, [facilities, filterMode, summaryByFacility, sortField]);

  const activeModalSummary = useMemo(
    () => (selectedFacility ? summaryByFacility.get(selectedFacility) ?? null : null),
    [selectedFacility, summaryByFacility]
  );

  return (
    <>
      <section className="zalo-metric-section bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
        {/* Top Header */}
        <div className="px-4 py-3 bg-white border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-[11px] font-bold text-[#1B5EA6] uppercase tracking-wider block">
              HIỆU QUẢ & CẢNH BÁO CƠ SỞ
            </span>
            <h2 className="text-base font-extrabold text-slate-900 tracking-tight mt-0.5">
              Bảng theo dõi & cảnh báo feedback theo cơ sở
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {/* Filter Tabs */}
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                  filterMode === 'all'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Tất cả ({facilities.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('alerts')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  filterMode === 'alerts'
                    ? 'bg-white text-rose-700 shadow-2xs'
                    : 'text-slate-600 hover:text-rose-700'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    alertedCount > 0 ? 'bg-rose-500' : 'bg-emerald-500'
                  }`}
                />
                <span>Có cảnh báo ({alertedCount})</span>
              </button>
            </div>

            {/* Sort Select */}
            <label className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
              <span>Sắp xếp:</span>
              <select
                value={sortField}
                onChange={(e) => onSortChange(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
              >
                <option value="low">Nhiều feedback không tốt</option>
                <option value="performance">Điểm hiệu quả</option>
              </select>
            </label>
          </div>
        </div>

        {/* Warning Table */}
        {displayedFacilities.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              {filterMode === 'alerts'
                ? 'Không có cơ sở nào ghi nhận feedback không tốt trong kỳ đang chọn.'
                : 'Chưa có dữ liệu cơ sở trong kỳ đang chọn.'}
            </span>
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-700">
              <thead className="bg-slate-50 text-slate-600 uppercase font-semibold text-[10px] leading-tight border-b border-slate-200 text-center">
                <tr>
                  <th className="py-2.5 px-2 text-center w-8">#</th>
                  <th className="py-2.5 px-2 text-left min-w-[155px]">Cơ sở</th>
                  <th className="py-2.5 px-2 text-center w-[124px]">Trạng thái</th>
                  <th className="py-2.5 px-2 text-center w-[108px]">
                    Phản hồi /
                    <span className="block">Lượt gửi</span>
                  </th>
                  <th className="py-2.5 px-2 text-center w-[108px]">
                    Feedback không tốt
                    <span className="block text-[9.5px] font-normal text-slate-400 normal-case">
                      1–3★ / góp ý
                    </span>
                  </th>
                  {sortField === 'performance' && (
                    <th
                      className="py-2.5 px-2 text-center w-[98px]"
                      title="Thang 100 = [55×Hiệu quả phản hồi (80% số lượt + 20% tỷ lệ) + 30×P5★ + 15×P4★ − 5×P3★ − 20×P2★ − 45×P1★] / 85 × 100"
                    >
                      Điểm hiệu quả
                      <span className="block text-[9.5px] font-normal text-slate-400 normal-case">
                        Thang 100 · Hạng
                      </span>
                    </th>
                  )}
                  <th className="py-2.5 px-2 text-center min-w-[205px]">
                    <span>Biểu đồ phân bố sao</span>
                    <span className="block text-[9.5px] font-mono text-slate-400 font-normal normal-case">
                      5★ → 1★ (theo cơ sở)
                    </span>
                  </th>
                  <th className="py-2.5 px-2 text-center w-[72px]">Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedFacilities.map((fac, idx) => {
                  const summary = summaryByFacility.get(fac.facility);
                  const severity = summary?.severity ?? 'good';
                  const totalBad = summary?.totalBadCount ?? fac.low ?? 0;
                  const lowStar = summary?.lowStarCount ?? fac.low ?? 0;
                  const actionable45 = summary?.actionable45Count ?? 0;

                  const statusView =
                    severity === 'high'
                      ? {
                          label: 'Cảnh báo cao',
                          dotClass: 'bg-rose-500',
                          textClass: 'text-rose-700 font-bold',
                          rowAccent: 'border-l-4 border-l-rose-500 bg-rose-50/20',
                        }
                      : severity === 'medium'
                      ? {
                          label: 'Cần lưu ý',
                          dotClass: 'bg-amber-500',
                          textClass: 'text-amber-800 font-bold',
                          rowAccent: 'border-l-4 border-l-amber-400',
                        }
                      : {
                          label: 'Ổn định',
                          dotClass: 'bg-emerald-500',
                          textClass: 'text-emerald-700 font-bold',
                          rowAccent: 'border-l-4 border-l-transparent',
                        };

                  const badSublabel =
                    totalBad === 0
                      ? '0 lượt'
                      : lowStar > 0 && actionable45 > 0
                      ? `${lowStar} 1–3★ · ${actionable45} góp ý`
                      : lowStar > 0
                      ? 'lượt 1–3★'
                      : 'lượt góp ý';

                  return (
                    <tr
                      key={fac.facility}
                      onClick={() => setSelectedFacility(fac.facility)}
                      className={`hover:bg-sky-50/40 transition-colors cursor-pointer ${statusView.rowAccent}`}
                      title={`Nhấn để xem chi tiết phản hồi tại cơ sở ${fac.facility}`}
                    >
                      {/* # */}
                      <td className="py-2 px-2 text-center font-mono tabular-nums text-slate-400 text-[11px]">
                        {idx + 1}
                      </td>

                      {/* Cơ sở */}
                      <td className="py-2 px-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Building2 className="w-3.5 h-3.5 text-[#1B5EA6] shrink-0" />
                          <span className="font-bold text-slate-900 leading-snug">
                            {fac.facility}
                          </span>
                        </div>
                        {summary && summary.unresolvedCount > 0 && (
                          <span className="text-[10px] text-rose-700 block pl-5 mt-0.5 leading-tight">
                            {summary.unresolvedCount} ca 1–3★ chưa xử lý xong
                          </span>
                        )}
                      </td>

                      {/* Trạng thái */}
                      <td className="py-2 px-2 whitespace-nowrap text-left">
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11.5px] ${statusView.textClass}`}
                        >
                          <span className={`w-2 h-2 rounded-full shrink-0 ${statusView.dotClass}`} />
                          <span>{statusView.label}</span>
                        </span>
                        {severity === 'high' && summary && summary.oneTwoStarCount > 0 && (
                          <span className="block text-[10px] text-rose-700 font-mono tabular-nums pl-3.5">
                            {summary.oneTwoStarCount} lượt 1–2★
                          </span>
                        )}
                        {severity === 'medium' && summary?.badRate != null && (
                          <span className="block text-[10px] text-amber-700 font-mono tabular-nums pl-3.5">
                            Tỷ lệ {formatPercent(summary.badRate, 1)}
                          </span>
                        )}
                      </td>

                      {/* Phản hồi / Lượt gửi */}
                      <td className="py-2 px-2 text-center font-mono tabular-nums whitespace-nowrap">
                        <div>
                          <span
                            className={`text-sm font-bold ${
                              fac.rankReplies > 0 ? 'text-emerald-700' : 'text-slate-500'
                            }`}
                          >
                            {formatNumber(fac.rankReplies)}
                          </span>
                          <span className="text-slate-400 font-semibold">
                            /{formatNumber(fac.sent)}
                          </span>
                        </div>
                        <span className="block text-[9.5px] text-slate-400 font-sans">
                          {fac.rankRate != null
                            ? `Tỷ lệ ${formatPercent(fac.rankRate, 1)}`
                            : 'Chưa có phản hồi'}
                        </span>
                      </td>

                      {/* Feedback không tốt */}
                      <td className="py-2 px-2 text-center font-mono tabular-nums whitespace-nowrap">
                        <span
                          className={`text-sm font-bold ${
                            severity === 'high'
                              ? 'text-rose-700'
                              : severity === 'medium'
                              ? 'text-amber-800'
                              : 'text-slate-500'
                          }`}
                        >
                          {formatNumber(totalBad)}
                        </span>
                        <span className="block text-[9.5px] text-slate-400 font-sans">
                          {badSublabel}
                        </span>
                      </td>

                      {sortField === 'performance' && (
                        <td className="py-2 px-2 text-center font-mono tabular-nums whitespace-nowrap">
                          <span
                            className={`text-sm font-bold ${
                              fac.performanceScore == null
                                ? 'text-slate-400'
                                : fac.performanceScore >= 90
                                ? 'text-[#1B5EA6]'
                                : fac.performanceScore >= 75
                                ? 'text-slate-800'
                                : 'text-amber-800'
                            }`}
                          >
                            {fac.performanceScore == null
                              ? '—'
                              : fac.performanceScore.toFixed(2).replace('.', ',')}
                          </span>
                          <span className="block text-[9.5px] text-slate-400 font-sans">
                            {fac.rank ? `Hạng #${fac.rank}` : 'Chưa đủ mẫu'}
                          </span>
                        </td>
                      )}

                      {/* Biểu đồ phân bố sao */}
                      <td className="py-1.5 px-2">
                        <FacilityStarMiniChart
                          facilityName={fac.facility}
                          dist={fac.dist}
                          avgScore={fac.score}
                        />
                      </td>

                      {/* Chi tiết */}
                      <td className="py-2 px-2 text-center">
                        <span className="inline-flex items-center justify-center gap-0.5 text-[11px] font-semibold text-[#1B5EA6] hover:underline">
                          <span>Xem</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal chi tiết phản hồi theo cơ sở khi bấm vào một hàng */}
      {activeModalSummary && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setSelectedFacility(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`Chi tiết phản hồi cơ sở ${activeModalSummary.facility}`}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-3xl w-full max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal header */}
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 bg-slate-50/70">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Building2 className="w-4 h-4 text-[#1B5EA6] shrink-0" />
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 m-0">
                    Cơ sở {activeModalSummary.facility}
                  </h3>
                  <span
                    className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded border ${
                      activeModalSummary.severity === 'high'
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : activeModalSummary.severity === 'medium'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        activeModalSummary.severity === 'high'
                          ? 'bg-rose-500'
                          : activeModalSummary.severity === 'medium'
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                      }`}
                    />
                    {activeModalSummary.severity === 'high'
                      ? 'Cảnh báo cao'
                      : activeModalSummary.severity === 'medium'
                      ? 'Cần lưu ý'
                      : 'Ổn định'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1 mb-0 font-mono tabular-nums">
                  {formatNumber(activeModalSummary.metrics.replies)} phản hồi /{' '}
                  {formatNumber(activeModalSummary.metrics.sent)} lượt gửi · ĐTB:{' '}
                  {activeModalSummary.metrics.score != null
                    ? activeModalSummary.metrics.score.toFixed(2).replace('.', ',')
                    : '—'}
                  /5 · {activeModalSummary.totalBadCount} feedback cần lưu ý (1–3★ / góp ý)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedFacility(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 cursor-pointer"
                aria-label="Đóng chi tiết cơ sở"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal body */}
            <div className="p-5 overflow-y-auto space-y-4">
              {/* Cảnh báo feedback không tốt */}
              {activeModalSummary.badItems.length > 0 && (
                <div>
                  <div className="flex items-center gap-2 text-xs font-extrabold text-rose-800 mb-2">
                    <MessageSquareWarning className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>
                      Feedback không tốt / cần cải thiện ({activeModalSummary.badItems.length})
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 rounded-xl border border-rose-200/80 bg-rose-50/20 px-3.5">
                    {activeModalSummary.badItems.map((item, idx) => {
                      const stars = item.rating ?? 0;
                      const isLow = stars > 0 && stars <= 3;
                      return (
                        <div key={`bad-${item.student}-${idx}`} className="py-2.5 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className={`px-1.5 py-0.5 rounded font-extrabold text-[11px] tabular-nums ${
                                  stars <= 2
                                    ? 'bg-rose-600 text-white'
                                    : stars === 3
                                    ? 'bg-amber-400 text-slate-900'
                                    : 'bg-sky-100 text-sky-800'
                                }`}
                              >
                                {item.rating != null ? `${item.rating}★` : 'Góp ý'}
                              </span>
                              <span className="font-bold text-slate-900">
                                {item.student || item.customer || 'Phụ huynh'}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span className="text-slate-600">
                                {item.subject} · {item.course}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 tabular-nums">
                              {isLow && item.processStatus && (
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                                    item.processStatus === 'Đã xử lý'
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : item.processStatus === 'Đang xử lý'
                                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                                      : 'bg-rose-50 text-rose-700 border-rose-200'
                                  }`}
                                >
                                  {item.processStatus}
                                </span>
                              )}
                              <span className="font-mono text-[11px] text-slate-500">
                                {formatDate(item.responseAt ?? item.sentAt, true)}
                              </span>
                            </div>
                          </div>
                          <p className="text-slate-700 leading-relaxed m-0">
                            {item.detail ? (
                              `“${item.detail}”`
                            ) : (
                              <span className="italic text-slate-400">Không kèm nhận xét chữ</span>
                            )}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Các phản hồi tích cực khác nếu có */}
              {(() => {
                const badSet = new Set(activeModalSummary.badItems);
                const otherItems = activeModalSummary.allItems.filter((item) => !badSet.has(item));
                if (otherItems.length === 0 && activeModalSummary.badItems.length === 0) {
                  return (
                    <p className="text-xs text-slate-500 text-center py-6">
                      Chưa ghi nhận phản hồi chi tiết tại cơ sở này trong kỳ đang chọn.
                    </p>
                  );
                }
                if (otherItems.length === 0) return null;
                return (
                  <div>
                    <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-800 mb-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Phản hồi hài lòng khác ({otherItems.length})</span>
                    </div>
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-3.5">
                      {otherItems.slice(0, 30).map((item, idx) => (
                        <div key={`ok-${item.student}-${idx}`} className="py-2 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="px-1.5 py-0.5 rounded font-bold text-[11px] bg-emerald-100 text-emerald-800 tabular-nums">
                                {item.rating != null ? `${item.rating}★` : '—'}
                              </span>
                              <span className="font-semibold text-slate-900">
                                {item.student || item.customer || 'Phụ huynh'}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span className="text-slate-500">
                                {item.subject} · {item.course}
                              </span>
                            </div>
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {formatDate(item.responseAt ?? item.sentAt, true)}
                            </span>
                          </div>
                          {item.detail && (
                            <p className="text-slate-600 leading-relaxed m-0">“{item.detail}”</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
