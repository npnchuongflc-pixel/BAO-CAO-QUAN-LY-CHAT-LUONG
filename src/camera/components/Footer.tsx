import React from 'react';
import { ShieldCheck, Info } from 'lucide-react';

export const Footer: React.FC = () => {
  return (
    <footer className="mt-6 py-4 border-t border-slate-200/80 text-center text-xs text-slate-500">
      <div className="flex flex-col sm:flex-row items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-slate-600">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="font-semibold text-[#1A3A5C]">Hệ thống quản trị camera cơ sở</span>
          <span>·</span>
          <span>Đồng bộ dữ liệu quản lý camera</span>
        </div>
        <div className="flex items-center gap-1.5 text-slate-500">
          <Info className="w-3.5 h-3.5 shrink-0" />
          <span>Dữ liệu chuẩn hóa định kỳ</span>
        </div>
      </div>
    </footer>
  );
};
