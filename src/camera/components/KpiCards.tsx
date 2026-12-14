import React from 'react';
import { KPIData } from '../types/camera';
import { formatNumberVN } from '../data/cameraDataService';
import { CheckSquare, AlertOctagon, Camera, Wrench, Image as ImageIcon } from 'lucide-react';

interface KpiCardsProps {
  kpis: KPIData;
}

export const KpiCards: React.FC<KpiCardsProps> = ({ kpis }) => {
  return (
    <section
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5"
      aria-label="Chỉ số hiệu suất chính"
    >
      {/* 1. Lượt kiểm tra */}
      <article className="bg-slate-50/70 rounded-xl p-4 border border-slate-200/80 shadow-2xs flex flex-col justify-between">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
            Lượt kiểm tra
          </span>
          <CheckSquare className="w-4 h-4 text-[#1B5EA6] shrink-0" />
        </div>
        <div className="mt-2.5">
          <div className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#1A3A5C] font-mono tabular-nums">
            {formatNumberVN(kpis.totalChecks)}
          </div>
          <p className="text-xs text-slate-500 mt-1 m-0 truncate font-mono tabular-nums">
            {formatNumberVN(kpis.recordedCameras)} camera được ghi nhận
          </p>
        </div>
      </article>

      {/* 2. Lượt bất ổn */}
      <article className="bg-slate-50/70 rounded-xl p-4 border border-slate-200/80 shadow-2xs flex flex-col justify-between">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
            Lượt bất ổn
          </span>
          <AlertOctagon className="w-4 h-4 text-rose-600 shrink-0" />
        </div>
        <div className="mt-2.5">
          <div className="text-2xl sm:text-3xl font-extrabold tracking-tight text-rose-700 font-mono tabular-nums">
            {formatNumberVN(kpis.totalIssues)}
          </div>
          <p className="text-xs text-slate-500 mt-1 m-0 truncate font-mono tabular-nums">
            <span className="text-rose-700 font-semibold">
              {kpis.issueRate.toFixed(1).replace('.', ',')}%
            </span>{' '}
            trên tổng lượt kiểm tra
          </p>
        </div>
      </article>

      {/* 3. Camera bị ảnh hưởng */}
      <article className="bg-slate-50/70 rounded-xl p-4 border border-slate-200/80 shadow-2xs flex flex-col justify-between">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
            Camera bị ảnh hưởng
          </span>
          <Camera className="w-4 h-4 text-amber-600 shrink-0" />
        </div>
        <div className="mt-2.5">
          <div className="text-2xl sm:text-3xl font-extrabold tracking-tight text-amber-800 font-mono tabular-nums">
            {formatNumberVN(kpis.affectedCameras)}
          </div>
          <p className="text-xs text-slate-500 mt-1 m-0 truncate">
            Tính theo camera duy nhất
          </p>
        </div>
      </article>

      {/* 4. Đã xác nhận khắc phục */}
      <article className="bg-slate-50/70 rounded-xl p-4 border border-slate-200/80 shadow-2xs flex flex-col justify-between">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
            Đã khắc phục
          </span>
          <Wrench className="w-4 h-4 text-emerald-600 shrink-0" />
        </div>
        <div className="mt-2.5">
          <div className="text-2xl sm:text-3xl font-extrabold tracking-tight text-emerald-700 font-mono tabular-nums">
            {formatNumberVN(kpis.fixedCount)}
          </div>
          <p className="text-xs text-slate-500 mt-1 m-0 truncate font-mono tabular-nums">
            <span className="text-emerald-700 font-semibold">
              {kpis.fixedRate.toFixed(1).replace('.', ',')}%
            </span>{' '}
            lượt bất ổn
          </p>
        </div>
      </article>

      {/* 5. Có hình ảnh minh chứng */}
      <article className="sm:col-span-2 lg:col-span-1 bg-slate-50/70 rounded-xl p-4 border border-slate-200/80 shadow-2xs flex flex-col justify-between">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
            Hình ảnh minh chứng
          </span>
          <ImageIcon className="w-4 h-4 text-[#1B5EA6] shrink-0" />
        </div>
        <div className="mt-2.5">
          <div className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#1B5EA6] font-mono tabular-nums">
            {kpis.evidenceRate.toFixed(1).replace('.', ',')}%
          </div>
          <p className="text-xs text-slate-500 mt-1 m-0 truncate font-mono tabular-nums">
            {formatNumberVN(kpis.evidenceCount)}/{formatNumberVN(kpis.totalIssues)} lượt bất ổn
          </p>
        </div>
      </article>
    </section>
  );
};
