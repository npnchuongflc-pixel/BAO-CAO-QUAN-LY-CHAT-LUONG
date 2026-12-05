import React, { useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import {
  ImprovementCategoryKey,
  Part1Metrics
} from '../types';
import { BRAND_COLORS } from '../services/zaloPart1Service';
import { formatNumber } from '../services/sheetService';
import { ChevronRight } from 'lucide-react';

interface DashboardGridProps {
  metrics: Part1Metrics;
  onSelectStar: (stars: 5 | 4 | 3 | 2 | 1) => void;
  onSelectIssue: (categoryKey: ImprovementCategoryKey) => void;
}

const EmptyChartState: React.FC<{ text?: string }> = ({
  text = 'Chưa có dữ liệu'
}) => (
  <div className="h-[280px] rounded-xl border border-dashed border-[#DCE6ED] bg-[#F8FBFD] flex items-center justify-center text-sm font-semibold text-[#647D90]">
    {text}
  </div>
);

export const DashboardGrid: React.FC<DashboardGridProps> = ({
  metrics,
  onSelectStar,
  onSelectIssue
}) => {
  const [granularity, setGranularity] = useState<'day' | 'month'>('day');

  // Dữ liệu Biểu đồ 1 theo ngày / tháng
  const efficiencyChartData = useMemo(() => {
    const raw = metrics.efficiencySeries[granularity] ?? [];
    return raw.map((p) => ({
      ...p,
      ratePct: p.responseRate != null ? Math.round(p.responseRate * 1000) / 10 : null
    }));
  }, [metrics.efficiencySeries, granularity]);

  const maxRateAxis = useMemo(() => {
    const maxObserved = Math.max(25, ...efficiencyChartData.map((d) => d.ratePct ?? 0));
    return Math.ceil(Math.max(40, maxObserved + 5) / 10) * 10;
  }, [efficiencyChartData]);

  // Dữ liệu Biểu đồ 2: 5 sao -> 1 sao
  const totalRatings = metrics.replyItems.length;
  const maxTierCount = Math.max(1, ...metrics.ratingTiers.map((t) => t.count));

  const satisfiedSumPct = useMemo(() => {
    if (!totalRatings) return null;
    const count = metrics.satisfiedItems.length;
    return (count / totalRatings) * 100;
  }, [metrics.satisfiedItems.length, totalRatings]);

  const neutralSumPct = useMemo(() => {
    if (!totalRatings) return null;
    const count = metrics.ratingTiers.find((t) => t.stars === 3)?.count ?? 0;
    return (count / totalRatings) * 100;
  }, [metrics.ratingTiers, totalRatings]);

  const dissatisfiedSumPct = useMemo(() => {
    if (!totalRatings) return null;
    const c1 = metrics.ratingTiers.find((t) => t.stars === 1)?.count ?? 0;
    const c2 = metrics.ratingTiers.find((t) => t.stars === 2)?.count ?? 0;
    return ((c1 + c2) / totalRatings) * 100;
  }, [metrics.ratingTiers, totalRatings]);

  // Dữ liệu Biểu đồ 3: Các nhóm vấn đề cần cải thiện
  const paretoData = useMemo(
    () =>
      metrics.paretoIssues.map((p) => ({
        ...p,
        pctRounded: Math.round(p.pctOfComments * 10) / 10
      })),
    [metrics.paretoIssues]
  );

  const maxIssueCount = Math.max(1, ...paretoData.map((p) => p.count));

  const periodLabel = useMemo(() => {
    if (metrics.isAllTime) return 'toàn bộ thời gian';
    const s = metrics.start;
    const e = metrics.end;
    if (
      s.getFullYear() === e.getFullYear() &&
      s.getMonth() === e.getMonth()
    ) {
      const mm = String(s.getMonth() + 1).padStart(2, '0');
      return `tháng ${mm}/${s.getFullYear()}`;
    }
    return 'trong kỳ';
  }, [metrics.isAllTime, metrics.start, metrics.end]);

  return (
    <section aria-label="Phân tích trực quan Phần 1">
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* ============================================================
            BIỂU ĐỒ 1. HIỆU QUẢ THU THẬP PHẢN HỒI
            ============================================================ */}
        <article className="bg-white border border-[#DCE6ED] rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3.5 border-b border-[#EDF2F7]">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#1B5EA6] block">
                  BIỂU ĐỒ 1 · CÙNG LÔ KHẢO SÁT
                </span>
                <h3 className="text-lg font-extrabold text-[#1A3A5C] tracking-tight mt-0.5">
                  Hiệu quả thu thập phản hồi
                </h3>
                <p className="text-xs text-[#526B82] mt-0.5">
                  Lượt gửi &amp; phản hồi cùng lô khảo sát
                </p>
              </div>

              <div
                className="inline-flex items-center rounded-lg border border-[#DCE6ED] bg-[#F4F8FB] p-0.5 shrink-0 self-start"
                role="tablist"
                aria-label="Chế độ xem thời gian"
              >
                {(
                  [
                    { id: 'day', label: 'Ngày' },
                    { id: 'month', label: 'Tháng' }
                  ] as const
                ).map((tab) => {
                  const active = granularity === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setGranularity(tab.id)}
                      className={`px-3 py-1 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#1B5EA6] text-white'
                          : 'text-[#526B82] hover:text-[#1A3A5C]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Legend */}
            <div className="mt-3 mb-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-semibold text-[#334E68]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs inline-block bg-[#1B5EA6]" />
                Lượt gửi
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs inline-block bg-[#3EA8E0]" />
                Phản hồi cùng lô
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 h-0.5 inline-block bg-[#4CAF8A]" />
                Tỷ lệ phản hồi (%)
              </span>
            </div>
          </div>

          {efficiencyChartData.length === 0 ? (
            <EmptyChartState text="Chưa có dữ liệu gửi khảo sát trong khoảng thời gian đã chọn" />
          ) : (
            <div className="h-[290px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={efficiencyChartData}
                  margin={{ top: 14, right: 10, left: -12, bottom: 4 }}
                >
                  <CartesianGrid stroke="#EDF2F7" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#526B82', fontSize: 11, fontWeight: 600 }}
                    axisLine={{ stroke: '#DCE6ED' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="count"
                    tick={{ fill: '#1A3A5C', fontSize: 11, fontWeight: 600 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="rate"
                    orientation="right"
                    domain={[0, maxRateAxis]}
                    tickFormatter={(v) => `${v}%`}
                    tick={{ fill: '#2A7E60', fontSize: 11, fontWeight: 600 }}
                    axisLine={false}
                    tickLine={false}
                  />

                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0]?.payload as (typeof efficiencyChartData)[number];
                      return (
                        <div className="rounded-xl border border-[#1A3A5C] bg-white px-3.5 py-2.5 text-xs shadow-lg tabular-nums">
                          <div className="font-extrabold text-[#1A3A5C] mb-1">
                            {pt.fullLabel}
                          </div>
                          <div className="space-y-0.5 text-[#334E68]">
                            <div>
                              Lượt gửi:{' '}
                              <strong className="text-[#1B5EA6]">
                                {formatNumber(pt.sentCount)}
                              </strong>
                            </div>
                            <div>
                              Phản hồi cùng lô:{' '}
                              <strong className="text-[#3EA8E0]">
                                {formatNumber(pt.cohortReplyWithinWaitCount)}
                              </strong>
                            </div>
                            <div>
                              Tỷ lệ phản hồi:{' '}
                              <strong
                                style={{
                                  color:
                                    (pt.ratePct ?? 0) >= 25
                                      ? BRAND_COLORS.green
                                      : BRAND_COLORS.coral
                                }}
                              >
                                {pt.ratePct == null
                                  ? 'Chưa có dữ liệu'
                                  : `${pt.ratePct.toFixed(1).replace('.', ',')}%`}
                              </strong>
                            </div>
                          </div>
                        </div>
                      );
                    }}
                  />

                  <Bar
                    yAxisId="count"
                    dataKey="sentCount"
                    name="Lượt gửi"
                    fill={BRAND_COLORS.blue}
                    barSize={18}
                    radius={[4, 4, 0, 0]}
                  />

                  <Bar
                    yAxisId="count"
                    dataKey="cohortReplyWithinWaitCount"
                    name="Phản hồi cùng lô"
                    fill={BRAND_COLORS.sky}
                    barSize={18}
                    radius={[4, 4, 0, 0]}
                  />

                  <Line
                    yAxisId="rate"
                    type="monotone"
                    dataKey="ratePct"
                    name="Tỷ lệ phản hồi (%)"
                    stroke={BRAND_COLORS.green}
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: BRAND_COLORS.green, stroke: '#FFFFFF', strokeWidth: 1.5 }}
                    activeDot={{ r: 6, fill: BRAND_COLORS.green, stroke: '#FFFFFF', strokeWidth: 2 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </article>

        {/* ============================================================
            BIỂU ĐỒ 2. PHÂN BỐ ĐÁNH GIÁ SAO (5 SAO ĐẾN 1 SAO)
            ============================================================ */}
        <article className="bg-white border border-[#DCE6ED] rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 pb-3.5 border-b border-[#EDF2F7]">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#1B5EA6] block">
                  BIỂU ĐỒ 2 · MỨC ĐỘ HÀI LÒNG
                </span>
                <h3 className="text-lg font-extrabold text-[#1A3A5C] tracking-tight mt-0.5">
                  Phân bố đánh giá sao
                </h3>
                <p className="text-xs text-[#526B82] mt-0.5">
                  Nhấn vào từng mức sao (5★ → 1★) để xem danh sách phản hồi tương ứng
                </p>
              </div>
              <span className="text-xs font-extrabold text-[#1A3A5C] bg-[#F4F8FB] border border-[#DCE6ED] rounded-lg px-2.5 py-1.5 tabular-nums self-start">
                {totalRatings === 0
                  ? 'Chưa có dữ liệu'
                  : `${formatNumber(totalRatings)} đánh giá`}
              </span>
            </div>
          </div>

          {totalRatings === 0 ? (
            <EmptyChartState text="Chưa có dữ liệu đánh giá sao trong kỳ đã chọn" />
          ) : (
            <div className="my-3 space-y-2.5 flex-1 flex flex-col justify-center">
              {metrics.ratingTiers.map((tier) => {
                const barWidthPct = Math.max(
                  tier.count > 0 ? 4 : 0,
                  (tier.count / maxTierCount) * 100
                );
                const levelText =
                  tier.stars === 5
                    ? 'Rất hài lòng'
                    : tier.stars === 4
                    ? 'Hài lòng'
                    : tier.stars === 3
                    ? 'Cần quan tâm'
                    : 'Không hài lòng';

                return (
                  <button
                    key={tier.stars}
                    type="button"
                    onClick={() => onSelectStar(tier.stars)}
                    className="group w-full text-left rounded-xl border border-transparent hover:border-[#DCE6ED] hover:bg-[#F8FBFD] px-2.5 py-2 transition-colors cursor-pointer"
                    title={`Nhấn để xem ${formatNumber(tier.count)} phản hồi ${tier.stars} sao`}
                  >
                    <div className="grid grid-cols-[64px_92px_1fr_54px_56px_18px] sm:grid-cols-[68px_108px_1fr_60px_62px_18px] items-center gap-2.5">
                      <span className="text-sm font-extrabold text-[#1A3A5C] tabular-nums flex items-center gap-1">
                        <span>{tier.stars} sao</span>
                        <span style={{ color: BRAND_COLORS.yellow }}>★</span>
                      </span>

                      <span className="text-[11px] font-semibold text-[#526B82] truncate">
                        {levelText}
                      </span>

                      <div className="h-3.5 rounded-full bg-[#EDF2F7] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${barWidthPct}%`,
                            backgroundColor: tier.color
                          }}
                        />
                      </div>

                      <span className="text-right text-sm font-extrabold text-[#1A3A5C] tabular-nums">
                        {formatNumber(tier.count)}
                      </span>

                      <span className="text-right text-xs font-bold text-[#526B82] tabular-nums">
                        {tier.pct.toFixed(1).replace('.', ',')}%
                      </span>

                      <ChevronRight className="w-4 h-4 text-[#94A8B8] group-hover:text-[#1B5EA6] transition-colors" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Summary band matching satisfaction colors */}
          <div className="pt-3 border-t border-[#EDF2F7] grid grid-cols-3 gap-2 text-center text-xs tabular-nums">
            <div className="rounded-lg bg-[#F8FBFD] border border-[#DCE6ED] py-2 px-2">
              <div className="font-bold text-[#526B82] text-[11px]">4–5★ Hài lòng</div>
              <div className="font-extrabold mt-0.5" style={{ color: BRAND_COLORS.green }}>
                {satisfiedSumPct == null
                  ? 'Chưa có dữ liệu'
                  : `${satisfiedSumPct.toFixed(1).replace('.', ',')}%`}
              </div>
            </div>
            <div className="rounded-lg bg-[#F8FBFD] border border-[#DCE6ED] py-2 px-2">
              <div className="font-bold text-[#526B82] text-[11px]">3★ Cần quan tâm</div>
              <div className="font-extrabold mt-0.5 text-[#9A7208]">
                {neutralSumPct == null
                  ? 'Chưa có dữ liệu'
                  : `${neutralSumPct.toFixed(1).replace('.', ',')}%`}
              </div>
            </div>
            <div className="rounded-lg bg-[#F8FBFD] border border-[#DCE6ED] py-2 px-2">
              <div className="font-bold text-[#526B82] text-[11px]">1–2★ Không hài lòng</div>
              <div className="font-extrabold mt-0.5" style={{ color: BRAND_COLORS.coral }}>
                {dissatisfiedSumPct == null
                  ? 'Chưa có dữ liệu'
                  : `${dissatisfiedSumPct.toFixed(1).replace('.', ',')}%`}
              </div>
            </div>
          </div>
        </article>

        {/* ============================================================
            BIỂU ĐỒ 3. THỐNG KÊ CÁC NHÓM VẤN ĐỀ CẦN CẢI THIỆN
            ============================================================ */}
        <article className="xl:col-span-2 bg-white border border-[#DCE6ED] rounded-2xl p-4 flex flex-col justify-between">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-[#EDF2F7]">
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#1B5EA6] block">
                BIỂU ĐỒ 3 · TIÊU CHÍ CẦN CẢI THIỆN (8 NHÓM)
              </span>
              <h3 className="text-base font-extrabold text-[#1A3A5C] tracking-tight mt-0.5">
                Thống kê các nhóm vấn đề cần cải thiện
              </h3>
            </div>

            {metrics.duplicateReplyCount > 0 && (
              <div className="flex items-center self-start sm:self-center tabular-nums">
                <span
                  className="text-[11px] font-bold text-[#9A7208] bg-[#FFFBEB] border border-[#F9C846] rounded-lg px-2.5 py-1 whitespace-nowrap"
                  title={`Tổng gốc: ${formatNumber(totalRatings)} lượt đánh giá · Góp ý gốc: ${formatNumber(metrics.rawFeedbackAnalyzedCount)} lượt (đã loại ${formatNumber(metrics.duplicateFeedbackFilteredCount)} góp ý trùng)`}
                >
                  Đã loại {formatNumber(metrics.duplicateReplyCount)} lượt trùng
                </span>
              </div>
            )}
          </div>

          {metrics.uniqueFeedbackAnalyzedCount === 0 ? (
            <div className="h-[160px] mt-2.5 rounded-xl border border-dashed border-[#DCE6ED] bg-[#F8FBFD] flex items-center justify-center text-xs font-semibold text-[#647D90]">
              Chưa có nhận xét góp ý chi tiết trong {periodLabel}
            </div>
          ) : (
            <div className="mt-2 space-y-0.5">
              {paretoData.map((issue, idx) => {
                const barWidthPct =
                  issue.count > 0
                    ? Math.max(4, (issue.count / maxIssueCount) * 100)
                    : 0;
                const isZero = issue.count === 0;

                return (
                  <button
                    key={issue.key}
                    type="button"
                    onClick={() => onSelectIssue(issue.key)}
                    className={`group w-full text-left rounded-lg border border-transparent hover:border-[#DCE6ED] hover:bg-[#F8FBFD] px-2.5 py-1.5 transition-colors cursor-pointer ${
                      isZero ? 'opacity-65' : ''
                    }`}
                    title={`Nhấn để xem chi tiết: ${issue.label}`}
                  >
                    <div className="grid grid-cols-1 md:grid-cols-[minmax(240px,330px)_1fr_118px] items-center gap-1.5 md:gap-3">
                      {/* Tên tiêu chí đầy đủ */}
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[11px] font-bold text-[#647D90] w-3.5 tabular-nums shrink-0">
                          {idx + 1}.
                        </span>
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: issue.color }}
                        />
                        <span className="text-xs font-bold text-[#1A3A5C] leading-snug">
                          {issue.label}
                        </span>
                      </div>

                      {/* Thanh ngang biểu thị tỷ trọng */}
                      <div className="h-2 rounded-full bg-[#EDF2F7] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${barWidthPct}%`,
                            backgroundColor: issue.color
                          }}
                        />
                      </div>

                      {/* Số lượt & tỷ lệ */}
                      <div className="flex items-center justify-end gap-2 tabular-nums">
                        <span className="text-xs font-extrabold text-[#1A3A5C]">
                          {formatNumber(issue.count)} lượt
                        </span>
                        <span className="text-[11px] font-bold text-[#526B82] w-11 text-right">
                          {issue.pctRounded.toFixed(1).replace('.', ',')}%
                        </span>
                        <ChevronRight className="w-3.5 h-3.5 text-[#94A8B8] group-hover:text-[#1B5EA6] transition-colors shrink-0" />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </article>
      </div>
    </section>
  );
};
