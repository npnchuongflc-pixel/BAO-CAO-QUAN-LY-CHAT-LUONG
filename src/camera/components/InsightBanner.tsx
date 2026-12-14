import React from 'react';
import { AlertCircle } from 'lucide-react';

interface InsightBannerProps {
  title: string;
  text: string;
  tag: string;
}

export const InsightBanner: React.FC<InsightBannerProps> = ({ title, text, tag }) => {
  return (
    <section className="bg-sky-50/70 border border-sky-200/80 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
      <div className="flex items-start sm:items-center gap-3">
        <div className="w-8 h-8 rounded-lg bg-[#1B5EA6]/10 text-[#1B5EA6] flex items-center justify-center shrink-0">
          <AlertCircle className="w-4 h-4" />
        </div>
        <div>
          <h4 className="text-xs sm:text-sm font-bold text-[#1A3A5C] m-0 leading-snug">
            {title}
          </h4>
          <p className="text-xs text-slate-600 m-0 mt-0.5 leading-relaxed">
            {text}
          </p>
        </div>
      </div>
      <div className="shrink-0 self-end sm:self-center">
        <span className="inline-flex items-center bg-white border border-sky-200 text-[#1B5EA6] text-xs font-semibold px-3 py-1 rounded-lg whitespace-nowrap">
          {tag}
        </span>
      </div>
    </section>
  );
};
