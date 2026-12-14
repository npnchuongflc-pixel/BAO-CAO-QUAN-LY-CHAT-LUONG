import React, { useMemo } from 'react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';
import { SiteStats, DailyTrendPoint, KPIData } from '../types/camera';
import { formatNumberVN } from '../data/cameraDataService';
import { BarChart3, TrendingUp, PieChart as PieChartIcon } from 'lucide-react';

interface ChartsSectionProps {
  siteStatsList: SiteStats[];
  dailyTrends: DailyTrendPoint[];
  kpis: KPIData;
  periodLabel: string;
  onSelectSite?: (site: string) => void;
}

const NAVY_SLATE_PALETTE = [
  '#1B5EA6',
  '#3EA8E0',
  '#0D9488',
  '#D97706',
  '#DC2626',
  '#7C3AED',
  '#475569',
];

export const ChartsSection: React.FC<ChartsSectionProps> = ({
  siteStatsList,
  dailyTrends,
  kpis,
  periodLabel,
  onSelectSite,
}) => {
  const pieData = useMemo(() => {
    const top = siteStatsList.slice(0, 6);
    const rest = siteStatsList.slice(6);
    const items = top.map((s, idx) => ({
      name: s.site,
      value: s.count,
      percentage: s.percentage,
      color: s.color || NAVY_SLATE_PALETTE[idx % NAVY_SLATE_PALETTE.length],
    }));
    if (rest.length > 0) {
      const restCount = rest.reduce((sum, r) => sum + r.count, 0);
      const restPct = rest.reduce((sum, r) => sum + r.percentage, 0);
      items.push({
        name: `Cơ sở khác (${rest.length})`,
        value: restCount,
        percentage: restPct,
        color: '#64748B',
      });
    }
    return items;
  }, [siteStatsList]);

  const maxSiteCount = Math.max(...siteStatsList.map((s) => s.count), 1);

  return (
    <div className="space-y-4">
      {/* Top 2 Panels: Site Donut Breakdown & Site Ranking */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Panel 1: Recharts Donut breakdown */}
        <article className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden flex flex-col">
          <header className="px-4 py-3 bg-slate-50/70 border-b border-slate-200/80 flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs sm:text-sm font-bold text-[#1A3A5C] flex items-center gap-1.5 m-0">
                <PieChartIcon className="w-4 h-4 text-[#1B5EA6]" />
                Phân bổ bất ổn theo cơ sở
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5 m-0">
                Tỷ trọng lượt chập chờn và mất kết nối (bấm để lọc cơ sở)
              </p>
            </div>
            <span className="text-xs font-mono font-semibold text-[#1B5EA6] bg-sky-50 border border-sky-200 px-2.5 py-0.5 rounded-md tabular-nums">
              {formatNumberVN(kpis.totalIssues)} lượt
            </span>
          </header>

          <div className="p-4 flex-1 grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-4 items-center">
            <div className="h-[175px] w-full relative">
              {pieData.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  Chưa có lượt bất ổn
                </div>
              ) : (
                <>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={pieData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={72}
                        paddingAngle={2}
                        onClick={(entry) => {
                          if (entry?.name && !String(entry.name).startsWith('Cơ sở khác') && onSelectSite) {
                            onSelectSite(String(entry.name));
                          }
                        }}
                        className="cursor-pointer outline-none"
                      >
                        {pieData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} stroke="none" />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value, name) => [
                          `${formatNumberVN(Number(value ?? 0))} lượt`,
                          String(name ?? ''),
                        ]}
                        contentStyle={{
                          borderRadius: '10px',
                          border: '1px solid #e2e8f0',
                          fontSize: '12px',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <strong className="text-xl font-extrabold tracking-tight text-[#1A3A5C] font-mono tabular-nums leading-none">
                      {formatNumberVN(kpis.totalIssues)}
                    </strong>
                    <span className="text-[10px] font-medium text-slate-500 mt-0.5">
                      lượt
                    </span>
                  </div>
                </>
              )}
            </div>

            <div className="space-y-1.5 max-h-[190px] overflow-y-auto pr-1">
              {siteStatsList.map((s) => (
                <button
                  key={s.site}
                  type="button"
                  onClick={() => onSelectSite && onSelectSite(s.site)}
                  className="w-full flex items-center justify-between text-xs py-1 px-2 rounded-lg hover:bg-slate-50 cursor-pointer transition-colors text-left"
                >
                  <div className="flex items-center gap-2 min-w-0 pr-2">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: s.color }}
                    />
                    <span className="text-slate-700 font-medium truncate">{s.site}</span>
                  </div>
                  <span className="text-[#1A3A5C] font-mono font-bold whitespace-nowrap tabular-nums">
                    {formatNumberVN(s.count)} · {s.percentage.toFixed(1).replace('.', ',')}%
                  </span>
                </button>
              ))}
            </div>
          </div>
        </article>

        {/* Panel 2: Site Ranking & Status Breakdown */}
        <article className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden flex flex-col">
          <header className="px-4 py-3 bg-slate-50/70 border-b border-slate-200/80 flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs sm:text-sm font-bold text-[#1A3A5C] flex items-center gap-1.5 m-0">
                <BarChart3 className="w-4 h-4 text-emerald-600" />
                Cơ sở có số lượt bất ổn cao
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5 m-0">
                So sánh số lần ghi nhận trong khoảng thời gian đã chọn
              </p>
            </div>
            <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-md">
              Top cơ sở
            </span>
          </header>

          <div className="p-4 flex-1 flex flex-col justify-between gap-4">
            <div className="space-y-2.5 max-h-[165px] overflow-y-auto pr-1">
              {siteStatsList.length === 0 ? (
                <div className="text-xs text-slate-400 text-center py-8">
                  Không có dữ liệu bất ổn theo bộ lọc hiện tại
                </div>
              ) : (
                siteStatsList.slice(0, 6).map((s) => (
                  <button
                    key={s.site}
                    type="button"
                    onClick={() => onSelectSite && onSelectSite(s.site)}
                    className="w-full grid grid-cols-[110px_1fr_40px] items-center gap-2.5 text-xs text-left hover:bg-slate-50 rounded-md px-1 py-0.5 transition-colors cursor-pointer"
                  >
                    <span className="text-slate-700 font-medium truncate" title={s.site}>
                      {s.site}
                    </span>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.max(5, (s.count / maxSiteCount) * 100)}%`,
                          backgroundColor: s.color || '#1B5EA6',
                        }}
                      />
                    </div>
                    <span className="text-right text-[#1A3A5C] font-mono font-bold tabular-nums">
                      {formatNumberVN(s.count)}
                    </span>
                  </button>
                ))
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100">
              <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-200/80 flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-amber-900 block">Chập chờn</span>
                  <span className="text-[11px] text-amber-700">Giảm chất lượng</span>
                </div>
                <strong className="text-xl font-extrabold text-amber-800 font-mono tabular-nums">
                  {formatNumberVN(kpis.unstableTotal)}
                </strong>
              </div>

              <div className="p-3 rounded-xl bg-rose-50/60 border border-rose-200/80 flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-rose-900 block">Mất kết nối</span>
                  <span className="text-[11px] text-rose-700">Mất tín hiệu</span>
                </div>
                <strong className="text-xl font-extrabold text-rose-700 font-mono tabular-nums">
                  {formatNumberVN(kpis.lostTotal)}
                </strong>
              </div>
            </div>
          </div>
        </article>
      </div>

      {/* Bottom 2 Panels: Recharts Daily Trend & Stacked Status Composition */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Daily Area Chart */}
        <article className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
          <header className="px-4 py-3 bg-slate-50/70 border-b border-slate-200/80 flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs sm:text-sm font-bold text-[#1A3A5C] flex items-center gap-1.5 m-0">
                <TrendingUp className="w-4 h-4 text-[#1B5EA6]" />
                Diễn biến bất ổn theo ngày
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5 m-0">{periodLabel}</p>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-600">
              <span className="inline-block w-3 h-1 rounded-full bg-[#1B5EA6]" />
              <span className="font-semibold">Số lượt</span>
            </div>
          </header>

          <div className="p-4 h-[230px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailyTrends} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="cameraTrendArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#1B5EA6" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#1B5EA6" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="dayLabel"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  formatter={(value) => [
                    `${formatNumberVN(Number(value ?? 0))} lượt bất ổn`,
                    'Tổng lượt',
                  ]}
                  contentStyle={{
                    borderRadius: '10px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="totalIssues"
                  stroke="#1B5EA6"
                  strokeWidth={2.5}
                  fill="url(#cameraTrendArea)"
                  activeDot={{ r: 5, fill: '#1B5EA6' }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </article>

        {/* Stacked Status Composition Bar Chart */}
        <article className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
          <header className="px-4 py-3 bg-slate-50/70 border-b border-slate-200/80 flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h4 className="text-xs sm:text-sm font-bold text-[#1A3A5C] flex items-center gap-1.5 m-0">
                <BarChart3 className="w-4 h-4 text-amber-600" />
                Cơ cấu tình trạng theo ngày
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5 m-0">
                So sánh chập chờn và mất kết nối từng ngày
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-600 font-medium">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#D97706]" />
                Chập chờn
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#DC2626]" />
                Mất kết nối
              </span>
            </div>
          </header>

          <div className="p-4 h-[230px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailyTrends} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="dayLabel"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '10px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="unstable" name="Chập chờn" stackId="status" fill="#D97706" radius={[0, 0, 0, 0]} />
                <Bar dataKey="lost" name="Mất kết nối" stackId="status" fill="#DC2626" radius={[0, 0, 0, 0]} />
                <Bar dataKey="other" name="Khác" stackId="status" fill="#64748B" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </article>
      </div>
    </div>
  );
};
