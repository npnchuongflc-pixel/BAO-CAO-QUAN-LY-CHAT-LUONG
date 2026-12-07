export interface SheetRowItem {
  student: string;
  customer: string;
  facilityRaw: string;
  sentAt: Date | null;
  course: string;
  responseAt: Date | null;
  rating: number | null;
  detail: string;
  facility: string;
  subject: string;
  // Dữ liệu từ Sheet xử lý phản hồi ít sao (GID 206722729)
  solutionPlan?: string;     // Đề xuất hướng giải quyết / Phương án xử lý
  processResult?: string;    // Kết quả xử lý
  processStatus?: 'Đã xử lý' | 'Đang xử lý' | 'Chưa xử lý'; // Tình trạng xử lý
  assignedPerson?: string;   // Người / bộ phận tiếp nhận (PKD, Trưởng nhóm cờ, Trưởng nhóm Vẽ)
  completedDate?: string;    // Ngày hoàn thành
}

export interface FilterState {
  start: string;
  end: string;
  facility: string;
  subject: string;
  course: string;
}

export interface DayPoint {
  key: string;
  label: string;
  sent: number;
  replies: number;
}

export interface MonthPoint {
  label: string;
  sent: number;
  replies: number;
  rate: number | null;
}

export interface FacilityMetrics {
  facility: string;
  sent: number;
  replies: number;
  cohort: number;
  rate: number | null;
  cohortRate: number | null;
  score: number | null;
  dist: number[];
  low: number;
  status: 'Tốt' | 'Theo dõi' | 'Cần xử lý';
  rankEligible: boolean;
  rankReplies: number;
  rankRate: number | null;
  rankScore: number | null;
  rankDist: number[];
  rankLow: number;
  performanceScore?: number | null;
  responseEffectiveness?: number;
  adjustedStarRates?: number[];
  rank?: number | null;
}

export interface PeriodReportData {
  start: Date;
  end: Date;
  sent: SheetRowItem[];
  replies: SheetRowItem[];
  cohortReplies: SheetRowItem[];
  low: SheetRowItem[];
  avg: number | null;
  legacyRate: number | null;
  cohortRate: number | null;
  fiveStar: number;
  ratingCounts: number[];
  dayPoints: DayPoint[];
  facilities: FacilityMetrics[];
  months: MonthPoint[];
  feedback: SheetRowItem[];
  medianDelay: number | null;
  within24: number | null;
  midTermRepliesCount: number;
  finalTermRepliesCount: number;
  delta: {
    sent: number | null;
    replies: number | null;
    rate: number | null;
    avg: number | null;
  };
}

// -------------------------------------------------------------
// ZALO OA PHẦN 1 – CHỈ SỐ TỔNG QUAN TYPES
// -------------------------------------------------------------

export type Part1Granularity = 'day' | 'week' | 'month';

export type Part1KpiId =
  | 'rate'
  | 'replySplit'
  | 'avg'
  | 'attention';

export type ImprovementCategoryKey =
  | 'student_safety'
  | 'teacher_pedagogy'
  | 'learning_progress'
  | 'curriculum'
  | 'customer_care'
  | 'class_operations'
  | 'facilities'
  | 'other';

export interface BatchEfficiencyPoint {
  key: string;
  label: string;
  fullLabel: string;
  sentCount: number;
  cohortReplyCount: number;
  cohortReplyWithinWaitCount: number;
  maturedSentCount: number;
  pendingSentCount: number;
  isPendingWait: boolean;
  responseRate: number | null; // 0..1 based on unified wait window
  rawCohortRate: number | null;
}

export interface MonthlyQualityPoint {
  monthKey: string;
  label: string;
  total: number;
  satisfiedCount: number; // 4-5★
  attentionCount: number; // 3★
  dissatisfiedCount: number; // 1-2★
  satisfiedPct: number; // 0..100
  attentionPct: number; // 0..100
  dissatisfiedPct: number; // 0..100
  isSelectedPeriod: boolean;
}

export interface CategorizedCommentRecord {
  item: SheetRowItem;
  categories: ImprovementCategoryKey[];
}

export interface ParetoIssueItem {
  key: ImprovementCategoryKey;
  label: string;
  shortLabel: string;
  description: string;
  color: string;
  count: number;
  pctOfComments: number; // % trên tổng số nhận xét góp ý (không tính trùng phản hồi)
  pctOfMentions: number; // % trên tổng lượt gắn nhóm
  cumulativePct: number; // 0..100 đường Pareto
  comments: CategorizedCommentRecord[];
}

export interface Part1Metrics {
  start: Date;
  end: Date;
  prevStart: Date;
  prevEnd: Date;
  isAllTime?: boolean;
  waitWindowDays: number;
  kpiTargetRate: number;
  hasAnyScopeData: boolean;
  sentItems: SheetRowItem[];
  maturedSentItems: SheetRowItem[];
  pendingSentItems: SheetRowItem[];
  maturedCohortRepliesWithinWait: SheetRowItem[];
  replyItems: SheetRowItem[];
  satisfiedItems: SheetRowItem[]; // 4-5★
  attentionItems: SheetRowItem[]; // 1-3★
  ratingTiers: Array<{
    stars: 5 | 4 | 3 | 2 | 1;
    count: number;
    pct: number;
    color: string;
    items: SheetRowItem[];
  }>;
  surveyTypeBreakdown: {
    sentMidTerm: number;
    sentFinalTerm: number;
    replyMidTerm: number;
    replyFinalTerm: number;
    sentMidTermPrev: number;
    sentFinalTermPrev: number;
    replyMidTermPrev: number;
    replyFinalTermPrev: number;
  };
  kpis: {
    sentCount: number | null;
    sentPrevCount: number | null;
    sentDeltaPct: number | null;

    replyCount: number | null;
    replyPrevCount: number | null;
    replyDeltaPct: number | null;
    replyWithCommentCount: number;

    cohortRate: number | null; // 0..1
    cohortPrevRate: number | null;
    cohortRateDeltaPts: number | null; // percentage points (-100..+100)
    cohortRateIsProvisional: boolean;

    overallReplyRate: number | null; // replyCount / sentCount
    overallPrevReplyRate: number | null;
    overallReplyRateDeltaPts: number | null;
    monthlyAvgReplyRate: number | null; // trung bình tỷ lệ phản hồi theo tháng trên scopedRows
    monthlyAvgMonthsCount: number;

    avgRating: number | null;
    avgPrevRating: number | null;
    avgDeltaPts: number | null;

    satisfactionCount: number | null;
    satisfactionRate: number | null; // 0..1
    satisfactionPrevRate: number | null;
    satisfactionDeltaPts: number | null; // percentage points

    attentionCount: number | null;
    attentionRate: number | null; // 0..1
    attentionPrevRate: number | null;
    attentionDeltaPts: number | null; // percentage points
  };
  efficiencySeries: {
    day: BatchEfficiencyPoint[];
    week: BatchEfficiencyPoint[];
    month: BatchEfficiencyPoint[];
  };
  monthlyQualityTrend: MonthlyQualityPoint[];
  paretoIssues: ParetoIssueItem[];
  uniqueFeedbackAnalyzedCount: number;
  rawFeedbackAnalyzedCount: number;
  duplicateFeedbackFilteredCount: number;
  uniqueReplyCount: number;
  duplicateReplyCount: number;
  totalIssueMentions: number;
}

export type Part1DrilldownState =
  | { kind: 'kpi'; kpiId: Part1KpiId }
  | { kind: 'star'; stars: 5 | 4 | 3 | 2 | 1 }
  | { kind: 'issue'; categoryKey: ImprovementCategoryKey }
  | null;

// -------------------------------------------------------------
// TEACHING QUALITY MONITORING TYPES (Google Sheet gid=282336280 - 25 columns A..Y)
// -------------------------------------------------------------

export type TeachingViolationHandlingStatus = 'Chưa xử lý' | 'Đang xử lý' | 'Đã xử lý';

export interface TeachingViolationResolutionRecord {
  recordKey: string;
  dateStr: string;
  month: string;
  facility: string;
  teacherName: string;
  subject: string;
  violationName: string;
  violationCategory: string;
  isSevere: boolean;
  status: TeachingViolationHandlingStatus;
  handlingMethod: string;
  note: string;
  resolvedAt: string; // dd/MM/yyyy HH:mm or ISO string
  resolvedBy: string;
  updatedAt: string;
}

export interface TeachingAuditItem {
  id: string;
  recordKey: string; // Khóa định danh ổn định để lưu tiến độ xử lý vi phạm
  dayOfWeek: string; // Thứ (suy ra từ Ngày đánh giá)
  evaluator: string; // A (0): Người thực hiện đánh giá
  facility: string; // B (1): Cơ sở đánh giá
  plannedStudents: number | null; // C (2): SL HV
  actualStudents: number | null; // D (3): Số lượng HV thực tế
  cameraOrClass: string; // E (4): TÊN CAMERA
  teacherName: string; // F (5): Họ và tên GV
  date: Date | null; // G (6): Ngày đánh giá
  dateStr: string; // Chuỗi ngày dd/MM/yyyy
  teacherRank: string; // H (7): Bậc GV
  startTime: string; // I (8): Thời gian bắt đầu
  endTime: string; // J (9): Thời gian kết thúc
  shiftCount: number; // K (10): Số ca
  uniform: string; // L (11): Đồng phục/ Tác Phong
  first15m: string; // M (12): 15p đầu giờ
  classMgmt: string; // N (13): Quản lớp - đảm bảo trật tự lớp học
  handover: string; // O (14): Giao ca
  deviceUsage: string; // P (15): Sử dụng điện thoại/laptop
  endShift: string; // Q (16): Kết ca
  result: 'Tốt' | 'Vi phạm'; // R (17): Kết quả
  violationName: string; // S (18): Lỗi vi phạm
  violationCategory: string; // T (19): Phân loại lỗi vi phạm
  status: string; // Trạng thái xử lý (Không vi phạm | Chưa xử lý | Đang xử lý | Đã xử lý)
  resolutionDate: Date | null; // Ngày cập nhật xử lý (nếu đã lưu)
  resolutionDateStr: string;
  month: string; // U (20): Tháng (01/2026..12/2026, tự suy từ ngày nếu trống)
  resolutionDuration: string;
  evidenceImage: string; // V (21): Link ảnh vi phạm
  isSevere: boolean; // W (22): Tình huống nghiêm trọng
  subject: 'Cờ' | 'Vẽ' | 'Khác'; // X (23): Môn học (suy từ Cơ sở/Camera nếu trống)
  evaluatorNote: string; // Y (24): Ghi chú
  detailedViolation: string; // Chi tiết lỗi bổ sung
  emailSent: string; // Nhắc nhở / gửi thông báo (nếu có)
}

export interface TeachingFilterState {
  month: string; // 'all' or '01/2026', '02/2026'..., or 'current' for current month
  week?: 'all' | '1' | '2' | '3' | '4'; // Lọc theo tuần 1..4 trong tháng
  selectedDate?: string; // YYYY-MM-DD (lọc theo 1 ngày cụ thể)
  dateMode?: 'all' | 'current-month' | 'custom-range'; // date filter mode
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  subject: string; // 'all' | 'Cờ' | 'Vẽ'
  facility: string; // 'all' | facility name
  teacherRank: string; // 'all' | 'Bậc 01' | 'Bậc 02' | 'Bậc 03'...
  result: string; // 'all' | 'Tốt' | 'Vi phạm'
  status: string; // 'all' | 'Đã xử lý' | 'Đang xử lý' | 'Chưa xử lý' | 'Không vi phạm'
  evaluator: string; // 'all' | evaluator name
  searchTeacher: string;
  searchFacility: string;
  onlySevere: boolean;
  onlyViolations: boolean;
}

export interface CriteriaBreakdown {
  name: string;
  key: string;
  iconName: string;
  totalAudits: number;
  goodCount: number;
  mediumCount: number;
  weakCount: number;
  violationCount: number;
  complianceRate: number;
  description: string;
  topIssues: Array<{ label: string; count: number }>;
}

export interface ViolationCategoryStat {
  category: string;
  count: number;
  percentage: number;
  severeCount: number;
  subjectBreakdown: { chess: number; art: number };
}

export interface FacilityTeachingRank {
  facility: string;
  totalAudits: number;
  totalShifts: number;
  goodShifts: number;
  violationShifts: number;
  violationAudits: number;
  complianceRate: number;
  violationRate: number;
  severeCount: number;
  pendingCount: number;
  handledCount: number;
  uniqueTeachersCount: number;
  violatingTeachersCount: number;
  plannedStudentsTotal: number;
  actualStudentsTotal: number;
  topCategories: string[];
  status: 'Tốt' | 'Cần cải thiện' | 'Cảnh báo';
  rank: number;
}

export interface TeacherTeachingRank {
  teacherName: string;
  teacherRank: string;
  subject: string;
  totalAudits: number;
  totalShifts: number;
  goodShifts: number;
  violationShifts: number;
  violationAudits: number;
  complianceRate: number;
  severeCount: number;
  facilities: string[];
  violationCategories: string[];
  status: 'Tiêu biểu' | 'Đạt chuẩn' | 'Cần lưu ý' | 'Tái đào tạo';
}

export interface MonthlyTeachingTrend {
  month: string;
  audits: number;
  shifts: number;
  good: number;
  violations: number;
  complianceRate: number;
  violationRate: number;
  severe: number;
}

export interface DailyAuditTrend {
  dayKey: string; // e.g. '2026-12-01'
  dayLabel: string; // e.g. '1 thg 12'
  dayNum: number;
  good: number; // Không vi phạm
  handled: number; // Đã xử lý
  pending: number; // Chưa xử lý
  nullCount: number; // Đang xử lý / khác
  total: number;
}

export interface MonthlySubjectViolation {
  month: string; // '01/2026', '02/2026'...
  chess: number; // Cờ
  art: number; // Vẽ
  total: number;
}

export interface TeacherViolationRow {
  rank: number;
  teacherName: string;
  teacherRank: string;
  subject: string;
  facilities: string[];
  violations: number;
  severeCount: number;
  handledCount: number;
  pendingCount: number;
  totalAudits: number;
  totalShifts: number;
  violationRate: number;
  reViolationCount: number;
  topCategory: string;
  lastViolationDate: string;
  percentScore: number;
  diff: string;
}

export interface FacilityViolationComboItem {
  facility: string;
  totalAudits: number;
  totalShifts: number;
  violations: number;
  violationRate: number;
  severeCount: number;
  handledCount: number;
  pendingCount: number;
  violatingTeachersCount: number;
  topCategory: string;
}

export interface StatusDistributionItem {
  name: string;
  count: number;
  percentage: number;
  color: string;
}

export interface TeachingQualitySummary {
  totalAudits: number;
  totalShifts: number;
  goodAudits: number;
  goodShifts: number;
  violationAudits: number;
  violationShifts: number;
  complianceRate: number;
  violationRate: number;
  severeCount: number;
  unwarnedCount: number;
  remindedCount: number;
  handledCount: number;
  inProgressCount: number;
  pendingCount: number;
  handledRate: number;
  uniqueTeachers: number;
  uniqueFacilities: number;
  uniqueEvaluators: number;
  plannedStudentsTotal: number;
  actualStudentsTotal: number;
  attendancePairedCount: number;
  attendancePairedPlannedTotal: number;
  attendancePairedActualTotal: number;
  attendanceRate: number | null;
  avgPlannedPerShift: number | null;
  avgActualPerShift: number | null;
  criteria: CriteriaBreakdown[];
  topViolations: ViolationCategoryStat[];
  facilityRanks: FacilityTeachingRank[];
  teacherRanks: TeacherTeachingRank[];
  monthlyTrends: MonthlyTeachingTrend[];
  dailyTrends: DailyAuditTrend[];
  monthlySubjectViolations: MonthlySubjectViolation[];
  teacherViolationsList: TeacherViolationRow[];
  facilityViolationsCombo: FacilityViolationComboItem[];
  statusDistribution: StatusDistributionItem[];
  evaluatorStats: Array<{
    evaluator: string;
    audits: number;
    shifts: number;
    violations: number;
    severeCount: number;
    complianceRate: number;
  }>;
  weekdayStats: Array<{
    code: string;
    label: string;
    order: number;
    audits: number;
    violations: number;
    violationRate: number;
  }>;
  rankStats: Array<{
    rank: string;
    audits: number;
    violations: number;
    violationRate: number;
  }>;
  delta: {
    shiftsDelta: number;
    violationsDelta: number;
    complianceDelta: number;
  };
  subjectStats: {
    chess: { audits: number; shifts: number; complianceRate: number; violations: number };
    art: { audits: number; shifts: number; complianceRate: number; violations: number };
  };
}

// -------------------------------------------------------------
// FACILITY QUALITY & HYGIENE MONITORING TYPES
// -------------------------------------------------------------

export type ReportMode = 'hygiene' | 'quality';

export interface HygieneReport {
  id: string;
  ngay: string;
  gio: string;
  nguoiKiemTra: string;
  coSo: string;
  khuVuc: string;
  trangThai: string;
  diemSo: number;
  diemSoMax?: number;
  chiTiet: string;
  phanHoi: string;
  feedbackNguoiDung: string;
  linkAnh: string;
  daDuyet?: string;
  khongDat?: string;
  rowIndex?: number;
}

export interface FacilityQualityReport {
  id: string;
  ngay: string;
  gio: string;
  ten: string;
  coSo: string;
  khuVuc: string;
  mucDo: string;
  trangThaiGhiNhan: string;
  deXuat: string;
  linkAnh: string;
}

export interface FacilityFilterState {
  thang: string;
  tuNgay: string;
  denNgay: string;
  coSo: string;
  khuVuc: string;
  trangThai: string;
  searchQuery: string;
}

export interface FacilitySummary {
  coSo: string;
  soLanThucHien: number;
  tyLeDat: number;
  tyLeDaXuLy: number;
  diemTrungBinh: number;
  soSuCo: number;
  lanCuoiKiemTra: string;
}


