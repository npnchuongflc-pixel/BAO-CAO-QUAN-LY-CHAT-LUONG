export interface EvaluationRecord {
  id: number;
  dayOfWeek: string;
  evaluator: string;
  campus: string;
  cameraOrClass: string;
  adminName: string;
  evaluationDate: string; // DD/MM/YYYY
  isoDate: string; // YYYY-MM-DD
  adminLevel: string;
  startTime: string;
  endTime: string;
  shifts: string;
  uniform: string;
  punctuality: string;
  conduct: string;
  safetyOrder: string;
  phoneLaptopUsage: string;
  result: string; // 'Tốt' | 'Vi phạm' | ...
  isViolation: boolean;
  violationError: string;
  violationCategory: string;
  status: string;
  processedDate: string;
  month: string; // MM/YYYY
  evidenceUrl: string;
  evidenceLabel?: string;
  isSevere: boolean;
  detailError: string;
}

export interface EvaluationsResponse {
  records: EvaluationRecord[];
  meta: {
    spreadsheetId: string;
    gid: string;
    sheetTitle: string;
    sourceUrl: string;
    fetchedAt: string;
    totalRecords: number;
    months: string[];
    campuses: string[];
  };
}

export interface HandlingSheetRecord {
  id: number;
  sheetName?: string;
  rowNumber?: number;
  dateRange: string; // A: Thời gian (Từ ngày - Đến ngày)
  month: string; // B: Tháng
  week: string; // C: Tuần
  cutoffDate: string; // D: Ngày chốt dữ liệu
  cutoffIsoDate: string;
  campus: string; // Extracted from Link minh chứng (or Cơ sở column if present)
  adminName: string; // E: Họ và tên
  adminLevel: string; // F: Bậc admin
  remindedCount: number; // G: Số lần đã nhắc nhở
  violationDetails: string;
  evidenceUrl: string; // H: Link minh chứng (Ngày vi phạm · Cơ sở · Link)
  leaderApproved: boolean; // I: Trưởng nhóm xử lý
  handlingAction: string; // J: Phương án xử lý
  notes: string; // K: Ghi chú
  updatedAt: string;
  updatedBy: string;
  qlclConfirmed: boolean;
  processingStatus: string; // L: Trạng thái xử lý
  syncHistory: string; // M: Lịch sử đồng bộ
}

export interface HandlingSheetResponse {
  records: HandlingSheetRecord[];
  meta: {
    spreadsheetId: string;
    gid: string;
    sheetTitle: string;
    sourceUrl: string;
    fetchedAt: string;
    totalRecords: number;
    hasUpdatedAtColumn?: boolean;
    hasQlclColumn?: boolean;
  };
}

