import type {
  Content,
  TableCell,
  TDocumentDefinitions,
  TVirtualFileSystem,
} from 'pdfmake/interfaces';
import type {
  RoleFilterKey,
  Section2ViewMode,
  WeekFilterKey,
} from '../components/CampusWarningSection';
import type { TimeFilterMode } from '../components/ReportFilterBar';
import {
  computeHandlingRecidivismStats,
  filterHandlingRecordsByReportFilter,
  makePersonIdentityKey,
  sortHandlingRecordsLikeSection2,
} from './googleSheetsSync';
import type {
  EvaluationRecord,
  HandlingSheetRecord,
  HandlingSheetResponse,
} from '../types/evaluation';

export interface ExportPdfReportParams {
  allRecords: EvaluationRecord[];
  filteredRecords: EvaluationRecord[];
  handlingData: HandlingSheetResponse | null;
  timeMode: TimeFilterMode;
  selectedMonth: string;
  activeMonth: string;
  startDate: string;
  endDate: string;
  selectedCampus: string;
  weekFilter: WeekFilterKey;
  roleFilter?: RoleFilterKey;
  viewMode?: Section2ViewMode;
}

function getDaysInMonth(monthYear: string): number {
  const [mStr, yStr] = monthYear.split('/');
  const month = Number(mStr);
  const year = Number(yStr);
  if (!month || !year) return 31;
  return new Date(year, month, 0).getDate();
}

function getWeekBounds(week: WeekFilterKey, daysInMonth: number): [number, number] {
  switch (week) {
    case 'T1':
      return [1, 6];
    case 'T2':
      return [7, 13];
    case 'T3':
      return [14, 20];
    case 'T4':
      return [21, daysInMonth];
    case 'month':
    default:
      return [1, daysInMonth];
  }
}

function getWeekBoundsForDay(day: number, daysInMonth: number): [number, number] {
  if (day <= 6) return [1, 6];
  if (day <= 13) return [7, 13];
  if (day <= 20) return [14, 20];
  return [21, daysInMonth];
}

function getDayFromRecord(record: EvaluationRecord): number | null {
  if (record.isoDate) {
    const day = Number(record.isoDate.split('-')[2]);
    if (Number.isFinite(day) && day >= 1 && day <= 31) return day;
  }
  if (record.evaluationDate) {
    const day = Number(record.evaluationDate.split('/')[0]);
    if (Number.isFinite(day) && day >= 1 && day <= 31) return day;
  }
  return null;
}

function formatPct(numerator: number, denominator: number): string {
  if (denominator <= 0) return '0.0%';
  return `${((numerator / denominator) * 100).toFixed(1)}%`;
}

function formatIsoToDmy(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function extractUrls(raw: string): string[] {
  if (!raw.trim()) return [];
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const token of raw.split(/[\n\r\s]+/)) {
    const trimmed = token.trim();
    if (
      (trimmed.startsWith('http://') || trimmed.startsWith('https://')) &&
      !seen.has(trimmed)
    ) {
      seen.add(trimmed);
      urls.push(trimmed);
    }
  }
  return urls;
}

function getErrorLabel(rec: EvaluationRecord): string {
  const cat = rec.violationCategory.trim();
  const err = rec.violationError.trim();
  const detail = rec.detailError.trim();
  const weak: string[] = [];
  if (rec.uniform.trim().toLowerCase() === 'yếu') weak.push('Đồng phục');
  if (rec.punctuality.trim().toLowerCase() === 'yếu') weak.push('Thời gian/Duy trì');
  if (rec.conduct.trim().toLowerCase() === 'yếu') weak.push('Tác phong');
  if (rec.safetyOrder.trim().toLowerCase() === 'yếu') weak.push('An toàn/Trật tự');
  if (rec.phoneLaptopUsage.trim().toLowerCase() === 'yếu') {
    weak.push('Sử dụng điện thoại/laptop');
  }

  const base = cat || err || weak.join(', ');
  const parts: string[] = [];
  if (base) parts.push(base);
  if (err && err !== base) parts.push(err);
  if (detail && detail !== base && detail !== err) parts.push(detail);
  return parts.join(', ') || 'Vi phạm quy định';
}

function isCtvLevel(adminLevel: string): boolean {
  const normalized = adminLevel
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
  return normalized.includes('ctv') || normalized.includes('hoc vu');
}

function formatViolationSummaryFromEvidence(raw: string): string {
  if (!raw.trim()) return '';
  const cleanedLines: string[] = [];
  for (const line of raw.split(/[\n\r]+/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const prefixMatch = /^(\d+\.)\s*(.*)$/.exec(trimmed);
    const prefix = prefixMatch ? prefixMatch[1] : '';
    const body = (prefixMatch ? prefixMatch[2] : trimmed)
      .replace(/\s*:\s*(?:https?:\/\/\S+.*|chưa có link)\s*$/i, '')
      .trim();
    if (!body) continue;
    cleanedLines.push(`${prefix ? `${prefix} ` : ''}${body}`);
  }
  return cleanedLines.join('\n');
}

function buildPersonWarningRows(
  allRecords: EvaluationRecord[],
  activeMonth: string,
  selectedCampus: string,
  weekFilter: WeekFilterKey,
  roleFilter: RoleFilterKey = 'ALL'
) {
  const daysInMonth = getDaysInMonth(activeMonth);
  const [weekStart, weekEnd] = getWeekBounds(weekFilter, daysInMonth);

  const monthRecords = allRecords.filter((r) => {
    if (r.month !== activeMonth) return false;
    if (selectedCampus !== 'ALL' && r.campus !== selectedCampus) return false;
    return true;
  });

  const personMap = new Map<
    string,
    {
      adminName: string;
      adminLevel: string;
      records: EvaluationRecord[];
    }
  >();

  for (const rec of monthRecords) {
    const trimmedName = rec.adminName.trim();
    const resolvedLevel = rec.adminLevel.replace(/\s+/g, ' ').trim() || 'Admin';
    const key = trimmedName
      ? makePersonIdentityKey(trimmedName, resolvedLevel)
      : `__unnamed_${rec.id}`;
    const existing = personMap.get(key);
    if (existing) {
      existing.records.push(rec);
    } else {
      personMap.set(key, {
        adminName: trimmedName || 'Chưa cập nhật tên',
        adminLevel: resolvedLevel,
        records: [rec],
      });
    }
  }

  interface PdfPersonRow {
    adminName: string;
    adminLevel: string;
    periodViolations: number;
    periodTotal: number;
    periodRate: number;
    violationRecords: EvaluationRecord[];
  }

  const rows: PdfPersonRow[] = [];

  for (const person of personMap.values()) {
    const periodRecords = person.records.filter((rec) => {
      if (weekFilter === 'month') return true;
      const dayNum = getDayFromRecord(rec);
      return dayNum !== null && dayNum >= weekStart && dayNum <= weekEnd;
    });

    const violationRecords = periodRecords
      .filter((r) => r.isViolation)
      .sort((a, b) => {
        const dateCmp = b.isoDate.localeCompare(a.isoDate);
        if (dateCmp !== 0) return dateCmp;
        return b.startTime.localeCompare(a.startTime);
      });

    if (violationRecords.length === 0) continue;

    rows.push({
      adminName: person.adminName,
      adminLevel: person.adminLevel,
      periodViolations: violationRecords.length,
      periodTotal: periodRecords.length,
      periodRate:
        periodRecords.length > 0
          ? (violationRecords.length / periodRecords.length) * 100
          : 0,
      violationRecords,
    });
  }

  rows.sort((a, b) => {
    if (b.periodViolations !== a.periodViolations) {
      return b.periodViolations - a.periodViolations;
    }
    if (b.periodRate !== a.periodRate) {
      return b.periodRate - a.periodRate;
    }
    const nameCmp = a.adminName.localeCompare(b.adminName, 'vi');
    if (nameCmp !== 0) return nameCmp;
    return a.adminLevel.localeCompare(b.adminLevel, 'vi');
  });

  const filteredRows =
    roleFilter === 'ADMIN'
      ? rows.filter((r) => !isCtvLevel(r.adminLevel))
      : roleFilter === 'CTV'
        ? rows.filter((r) => isCtvLevel(r.adminLevel))
        : rows;

  const roleLabel =
    roleFilter === 'ADMIN'
      ? 'Admin'
      : roleFilter === 'CTV'
        ? 'CTV & Học vụ'
        : 'Tất cả (Admin, CTV & Học vụ)';

  return {
    rows: filteredRows,
    roleLabel,
    periodLabel:
      weekFilter === 'month'
        ? `Cả tháng (${String(weekStart).padStart(2, '0')}/${activeMonth} – ${String(weekEnd).padStart(2, '0')}/${activeMonth})`
        : `Tuần ${weekFilter} (${String(weekStart).padStart(2, '0')}/${activeMonth} – ${String(weekEnd).padStart(2, '0')}/${activeMonth})`,
  };
}

function buildCampusWarningRows(
  allRecords: EvaluationRecord[],
  activeMonth: string,
  selectedCampus: string,
  weekFilter: WeekFilterKey,
  roleFilter: RoleFilterKey = 'ALL'
) {
  const daysInMonth = getDaysInMonth(activeMonth);
  const [weekStart, weekEnd] = getWeekBounds(weekFilter, daysInMonth);

  const monthRecords = allRecords.filter((r) => {
    if (r.month !== activeMonth) return false;
    if (selectedCampus !== 'ALL' && r.campus !== selectedCampus) return false;
    const level = r.adminLevel.trim() || 'Admin';
    if (roleFilter === 'ADMIN' && isCtvLevel(level)) return false;
    if (roleFilter === 'CTV' && !isCtvLevel(level)) return false;
    return true;
  });

  const campusMap = new Map<
    string,
    {
      campusName: string;
      records: EvaluationRecord[];
    }
  >();

  for (const rec of monthRecords) {
    const campusName = rec.campus.trim() || 'Chưa rõ cơ sở';
    const key = campusName.toLowerCase();
    const existing = campusMap.get(key);
    if (existing) {
      existing.records.push(rec);
    } else {
      campusMap.set(key, {
        campusName,
        records: [rec],
      });
    }
  }

  interface PdfCampusRow {
    campusName: string;
    violatingPersonnelCount: number;
    periodViolations: number;
    periodTotal: number;
    periodRate: number;
    violationRecords: EvaluationRecord[];
  }

  const rows: PdfCampusRow[] = [];

  for (const campus of campusMap.values()) {
    const periodRecords = campus.records.filter((rec) => {
      if (weekFilter === 'month') return true;
      const dayNum = getDayFromRecord(rec);
      return dayNum !== null && dayNum >= weekStart && dayNum <= weekEnd;
    });

    const violationRecords = periodRecords
      .filter((r) => r.isViolation)
      .sort((a, b) => {
        const dateCmp = b.isoDate.localeCompare(a.isoDate);
        if (dateCmp !== 0) return dateCmp;
        return b.startTime.localeCompare(a.startTime);
      });

    if (violationRecords.length === 0) continue;

    const violatingPeople = new Set<string>();
    for (const rec of violationRecords) {
      const trimmedName = rec.adminName.trim();
      violatingPeople.add(
        trimmedName
          ? makePersonIdentityKey(trimmedName, rec.adminLevel)
          : `__unnamed_${rec.id}`
      );
    }

    rows.push({
      campusName: campus.campusName,
      violatingPersonnelCount: violatingPeople.size,
      periodViolations: violationRecords.length,
      periodTotal: periodRecords.length,
      periodRate:
        periodRecords.length > 0
          ? (violationRecords.length / periodRecords.length) * 100
          : 0,
      violationRecords,
    });
  }

  rows.sort((a, b) => {
    if (b.periodViolations !== a.periodViolations) {
      return b.periodViolations - a.periodViolations;
    }
    if (b.periodRate !== a.periodRate) {
      return b.periodRate - a.periodRate;
    }
    return a.campusName.localeCompare(b.campusName, 'vi');
  });

  const roleLabel =
    roleFilter === 'ADMIN'
      ? 'Theo cơ sở · Admin'
      : roleFilter === 'CTV'
        ? 'Theo cơ sở · CTV & Học vụ'
        : 'Theo cơ sở · Tất cả bậc';

  return {
    rows,
    roleLabel,
    periodLabel:
      weekFilter === 'month'
        ? `Cả tháng (${String(weekStart).padStart(2, '0')}/${activeMonth} – ${String(weekEnd).padStart(2, '0')}/${activeMonth})`
        : `Tuần ${weekFilter} (${String(weekStart).padStart(2, '0')}/${activeMonth} – ${String(weekEnd).padStart(2, '0')}/${activeMonth})`,
  };
}

function buildSection2CampusTable(
  title: string,
  badgeColor: string,
  rows: ReturnType<typeof buildCampusWarningRows>['rows']
): Content[] {
  const headerRow: TableCell[] = [
    { text: '#', style: 'tableHeader', alignment: 'center' },
    { text: 'Cơ sở', style: 'tableHeader' },
    { text: 'Vi phạm', style: 'tableHeader', alignment: 'center' },
    { text: 'Kiểm tra', style: 'tableHeader', alignment: 'center' },
    { text: 'Tỷ lệ VP', style: 'tableHeader', alignment: 'center' },
    {
      text: 'Chi tiết vi phạm (Ngày · Nhân sự · Lỗi · Minh chứng)',
      style: 'tableHeader',
    },
  ];

  const body: TableCell[][] = [headerRow];

  if (rows.length === 0) {
    body.push([
      {
        text: 'Không có cơ sở nào có lỗi vi phạm trong kỳ đang chọn.',
        colSpan: 6,
        alignment: 'center',
        color: '#64748b',
        margin: [0, 8, 0, 8],
        fontSize: 9,
      },
      {},
      {},
      {},
      {},
      {},
    ]);
  } else {
    rows.forEach((row, idx) => {
      const detailStack: Content[] = row.violationRecords.map((rec, vIdx) => {
        const urls = extractUrls(rec.evidenceUrl);
        const timeText =
          rec.startTime || rec.endTime ? ` (${rec.startTime}–${rec.endTime})` : '';
        const textParts: Content[] = [
          {
            text: `${vIdx + 1}. ${rec.evaluationDate || '--/--/----'}${timeText}`,
            bold: true,
            color: '#0f172a',
          },
          {
            text: ` · ${rec.adminName || 'Chưa cập nhật tên'} (${rec.adminLevel || 'Admin'}) · `,
            color: '#334155',
          },
          { text: getErrorLabel(rec), color: '#b91c1c' },
        ];

        if (urls.length > 0) {
          urls.forEach((url, linkIdx) => {
            textParts.push({
              text:
                urls.length > 1
                  ? ` [Xem minh chứng ${linkIdx + 1}]`
                  : ' [Xem minh chứng]',
              link: url,
              color: '#1d4ed8',
              decoration: 'underline',
              bold: true,
            });
          });
        }

        return {
          text: textParts,
          fontSize: 8.5,
          lineHeight: 1.25,
          margin: [0, vIdx === 0 ? 0 : 2, 0, 0] as [number, number, number, number],
        };
      });

      body.push([
        {
          text: String(idx + 1),
          alignment: 'center',
          fontSize: 9,
          color: '#475569',
        },
        {
          stack: [
            { text: row.campusName, bold: true, fontSize: 9.5, color: '#0f172a' },
            {
              text: `${row.violatingPersonnelCount} nhân sự vi phạm`,
              fontSize: 8,
              color: '#64748b',
              margin: [0, 1, 0, 0],
            },
          ],
        },
        {
          text: `${row.periodViolations} lượt`,
          alignment: 'center',
          bold: true,
          fontSize: 9.5,
          color: '#dc2626',
        },
        {
          text: `${row.periodTotal} lượt`,
          alignment: 'center',
          fontSize: 9.5,
          color: '#0f172a',
        },
        {
          text: `${row.periodRate.toFixed(1)}%`,
          alignment: 'center',
          bold: true,
          fontSize: 9.5,
          color:
            row.periodRate >= 50
              ? '#dc2626'
              : row.periodRate >= 20
                ? '#d97706'
                : '#0f172a',
        },
        {
          stack: detailStack,
        },
      ]);
    });
  }

  return [
    {
      columns: [
        {
          text: `${title} (${rows.length} cơ sở)`,
          bold: true,
          fontSize: 10.5,
          color: badgeColor,
          margin: [0, 8, 0, 4],
        },
      ],
    },
    {
      table: {
        headerRows: 1,
        dontBreakRows: true,
        widths: [20, 88, 42, 42, 44, '*'],
        body,
      },
      layout: {
        fillColor: (rowIndex: number) => (rowIndex === 0 ? '#f1f5f9' : null),
        hLineColor: () => '#e2e8f0',
        vLineColor: () => '#e2e8f0',
        paddingLeft: () => 6,
        paddingRight: () => 6,
        paddingTop: () => 5,
        paddingBottom: () => 5,
      },
      margin: [0, 0, 0, 8],
    },
  ];
}

function buildSection2Table(
  title: string,
  badgeColor: string,
  rows: ReturnType<typeof buildPersonWarningRows>['rows']
): Content[] {
  const headerRow: TableCell[] = [
    { text: '#', style: 'tableHeader', alignment: 'center' },
    { text: 'Họ và tên', style: 'tableHeader' },
    { text: 'Vi phạm', style: 'tableHeader', alignment: 'center' },
    { text: 'Kiểm tra', style: 'tableHeader', alignment: 'center' },
    { text: 'Tỷ lệ VP', style: 'tableHeader', alignment: 'center' },
    {
      text: 'Chi tiết vi phạm (Ngày · Cơ sở · Lỗi · Minh chứng)',
      style: 'tableHeader',
    },
  ];

  const body: TableCell[][] = [headerRow];

  if (rows.length === 0) {
    body.push([
      {
        text: 'Không có nhân sự nào có lỗi vi phạm trong kỳ đang chọn.',
        colSpan: 6,
        alignment: 'center',
        color: '#64748b',
        margin: [0, 8, 0, 8],
        fontSize: 9,
      },
      {},
      {},
      {},
      {},
      {},
    ]);
  } else {
    rows.forEach((row, idx) => {
      const detailStack: Content[] = row.violationRecords.map((rec, vIdx) => {
        const urls = extractUrls(rec.evidenceUrl);
        const timeText =
          rec.startTime || rec.endTime ? ` (${rec.startTime}–${rec.endTime})` : '';
        const textParts: Content[] = [
          {
            text: `${vIdx + 1}. ${rec.evaluationDate || '--/--/----'}${timeText}`,
            bold: true,
            color: '#0f172a',
          },
          { text: ` · ${rec.campus || 'Chưa rõ cơ sở'} · `, color: '#334155' },
          { text: getErrorLabel(rec), color: '#b91c1c' },
        ];

        if (urls.length > 0) {
          urls.forEach((url, linkIdx) => {
            textParts.push({
              text:
                urls.length > 1
                  ? ` [Xem minh chứng ${linkIdx + 1}]`
                  : ' [Xem minh chứng]',
              link: url,
              color: '#1d4ed8',
              decoration: 'underline',
              bold: true,
            });
          });
        }

        return {
          text: textParts,
          fontSize: 8.5,
          lineHeight: 1.25,
          margin: [0, vIdx === 0 ? 0 : 2, 0, 0] as [number, number, number, number],
        };
      });

      body.push([
        {
          text: String(idx + 1),
          alignment: 'center',
          fontSize: 9,
          color: '#475569',
        },
        {
          stack: [
            { text: row.adminName, bold: true, fontSize: 9.5, color: '#0f172a' },
            { text: row.adminLevel, fontSize: 8, color: '#64748b', margin: [0, 1, 0, 0] },
          ],
        },
        {
          text: `${row.periodViolations} lượt`,
          alignment: 'center',
          bold: true,
          fontSize: 9.5,
          color: '#dc2626',
        },
        {
          text: `${row.periodTotal} lượt`,
          alignment: 'center',
          fontSize: 9.5,
          color: '#0f172a',
        },
        {
          text: `${row.periodRate.toFixed(1)}%`,
          alignment: 'center',
          bold: true,
          fontSize: 9.5,
          color:
            row.periodRate >= 50
              ? '#dc2626'
              : row.periodRate >= 20
                ? '#d97706'
                : '#0f172a',
        },
        {
          stack: detailStack,
        },
      ]);
    });
  }

  return [
    {
      columns: [
        {
          text: `${title} (${rows.length} người)`,
          bold: true,
          fontSize: 10.5,
          color: badgeColor,
          margin: [0, 8, 0, 4],
        },
      ],
    },
    {
      table: {
        headerRows: 1,
        dontBreakRows: true,
        widths: [20, 88, 42, 42, 44, '*'],
        body,
      },
      layout: {
        fillColor: (rowIndex: number) => (rowIndex === 0 ? '#f1f5f9' : null),
        hLineColor: () => '#e2e8f0',
        vLineColor: () => '#e2e8f0',
        paddingLeft: () => 6,
        paddingRight: () => 6,
        paddingTop: () => 5,
        paddingBottom: () => 5,
      },
      margin: [0, 0, 0, 8],
    },
  ];
}

function buildHandlingSectionContent(
  handlingRecords: HandlingSheetRecord[],
  allHandlingRecords: HandlingSheetRecord[]
): Content[] {
  const total = handlingRecords.length;
  const approved = handlingRecords.filter((r) => r.leaderApproved).length;
  const pending = total - approved;
  const rate = total > 0 ? ((approved / total) * 100).toFixed(1) : '0.0';
  const recidivism = computeHandlingRecidivismStats(handlingRecords, allHandlingRecords);

  const counts = { nhacNho: 0, canhCao: 0, kyLuat: 0, saThai: 0 };
  for (const r of handlingRecords) {
    const a = r.handlingAction.trim().toLowerCase();
    if (a.includes('nhắc nhở') || a.includes('nhac nho')) counts.nhacNho += 1;
    else if (a.includes('cảnh cáo') || a.includes('canh cao')) counts.canhCao += 1;
    else if (a.includes('kỷ luật') || a.includes('ky luat')) counts.kyLuat += 1;
    else if (a.includes('sa thải') || a.includes('sa thai')) counts.saThai += 1;
  }

  const kpiSummaryTable: Content = {
    table: {
      widths: ['*', '*', '*', '*', '*'],
      body: [
        [
          {
            stack: [
              { text: '1. TIẾP NHẬN', style: 'kpiLabel' },
              { text: `${total} lượt`, style: 'kpiValue' },
              {
                text: `Đã duyệt: ${approved} · Chưa duyệt: ${pending}`,
                fontSize: 7.5,
                color: '#475569',
              },
            ],
            margin: [4, 4, 4, 4],
          },
          {
            stack: [
              { text: '2. TỶ LỆ XỬ LÝ', style: 'kpiLabel' },
              { text: `${rate}%`, style: 'kpiValue', color: '#165193' },
              { text: `${approved}/${total} hồ sơ đã đóng`, fontSize: 7.5, color: '#475569' },
            ],
            margin: [4, 4, 4, 4],
          },
          {
            stack: [
              { text: '3. TRẠNG THÁI HỒ SƠ', style: 'kpiLabel' },
              { text: `Đã đóng: ${approved}`, fontSize: 10.5, bold: true, color: '#047857', margin: [0, 3, 0, 2] },
              { text: `Chưa xử lý: ${pending}`, fontSize: 8.5, bold: true, color: '#dc2626' },
            ],
            margin: [4, 4, 4, 4],
          },
          {
            stack: [
              { text: '4. PHƯƠNG ÁN XỬ LÝ', style: 'kpiLabel' },
              {
                text: `Nhắc nhở: ${counts.nhacNho} · Cảnh cáo: ${counts.canhCao}`,
                fontSize: 8,
                color: '#0f172a',
                margin: [0, 3, 0, 1],
              },
              {
                text: `Kỷ luật: ${counts.kyLuat} · Sa thải: ${counts.saThai}`,
                fontSize: 8,
                color: '#0f172a',
              },
            ],
            margin: [4, 4, 4, 4],
          },
          {
            stack: [
              { text: '5. CHỈ SỐ TÁI PHẠM', style: 'kpiLabel', color: '#be123c' },
              {
                text: `${recidivism.repeatPersonRate.toFixed(1)}%`,
                style: 'kpiValue',
                color: recidivism.repeatOffenderCount > 0 ? '#dc2626' : '#047857',
              },
              {
                text: `${recidivism.repeatOffenderCount}/${recidivism.uniquePeopleCount} người (${recidivism.repeatDossierCount} lần tái)`,
                fontSize: 7.5,
                color: '#475569',
              },
            ],
            margin: [4, 4, 4, 4],
          },
        ],
      ],
    },
    layout: {
      hLineColor: () => '#cbd5e1',
      vLineColor: () => '#cbd5e1',
    },
    margin: [0, 0, 0, 8],
  };

  const repeatTableBody: TableCell[][] = [
    [
      { text: '#', style: 'tableHeader', alignment: 'center' },
      { text: 'Nhân sự tái phạm', style: 'tableHeader' },
      { text: 'Tổng hồ sơ', style: 'tableHeader', alignment: 'center' },
      { text: 'Số lần tái', style: 'tableHeader', alignment: 'center' },
      { text: 'Tỷ lệ tái phạm', style: 'tableHeader', alignment: 'center' },
      { text: 'Đã nhắc nhở', style: 'tableHeader', alignment: 'center' },
      { text: 'Đã đóng', style: 'tableHeader', alignment: 'center' },
    ],
    ...recidivism.repeatOffenders.map((offender, idx): TableCell[] => [
      { text: String(idx + 1), alignment: 'center', fontSize: 8.5, color: '#475569' },
      {
        text: `${offender.adminName} (${offender.adminLevel})`,
        bold: true,
        fontSize: 8.5,
        color: '#0f172a',
      },
      { text: String(offender.totalDossiers), alignment: 'center', fontSize: 8.5 },
      {
        text: `${offender.repeatCount} lần`,
        alignment: 'center',
        bold: true,
        fontSize: 8.5,
        color: '#dc2626',
      },
      {
        text: `${offender.repeatRate.toFixed(1)}% (${offender.repeatCount}/${offender.totalDossiers})`,
        alignment: 'center',
        bold: true,
        fontSize: 8.5,
        color: '#be123c',
      },
      {
        text: `${offender.maxRemindedCount} lượt`,
        alignment: 'center',
        fontSize: 8.5,
      },
      {
        text: `${offender.closed}/${offender.totalDossiers}`,
        alignment: 'center',
        fontSize: 8.5,
        color: '#047857',
      },
    ]),
  ];

  const repeatSectionContent: Content[] =
    recidivism.repeatOffenders.length > 0
      ? [
          {
            text: `DANH SÁCH NGƯỜI TÁI PHẠM (${recidivism.repeatOffenders.length} người · ${recidivism.repeatDossierCount} lần tái)`,
            bold: true,
            fontSize: 9.5,
            color: '#be123c',
            margin: [0, 2, 0, 4],
          },
          {
            table: {
              headerRows: 1,
              dontBreakRows: true,
              widths: [20, '*', 48, 48, 66, 52, 52],
              body: repeatTableBody,
            },
            layout: {
              fillColor: (rowIndex: number) => (rowIndex === 0 ? '#fff1f2' : null),
              hLineColor: () => '#e2e8f0',
              vLineColor: () => '#e2e8f0',
              paddingLeft: () => 5,
              paddingRight: () => 5,
              paddingTop: () => 4,
              paddingBottom: () => 4,
            },
            margin: [0, 0, 0, 8],
          },
        ]
      : [];

  const detailBody: TableCell[][] = [
    [
      { text: 'Tuần / Tháng', style: 'tableHeader' },
      { text: 'Họ và tên', style: 'tableHeader' },
      { text: 'Đã nhắc', style: 'tableHeader', alignment: 'center' },
      { text: 'Chi tiết vi phạm & Minh chứng', style: 'tableHeader' },
      { text: 'Phương án', style: 'tableHeader' },
      { text: 'Trạng thái', style: 'tableHeader', alignment: 'center' },
    ],
  ];

  if (handlingRecords.length === 0) {
    detailBody.push([
      {
        text: 'Sheet “Trưởng nhóm xử lý” chưa có dữ liệu hồ sơ nào.',
        colSpan: 6,
        alignment: 'center',
        color: '#64748b',
        margin: [0, 8, 0, 8],
        fontSize: 9,
      },
      {},
      {},
      {},
      {},
      {},
    ]);
  } else {
    for (const rec of handlingRecords) {
      const summaryText =
        rec.violationDetails !== rec.evidenceUrl
          ? rec.violationDetails
          : formatViolationSummaryFromEvidence(rec.evidenceUrl) ||
            rec.cutoffDate ||
            rec.dateRange ||
            '—';
      const urls = extractUrls(rec.evidenceUrl);

      const evidenceStack: Content[] = [
        { text: summaryText, fontSize: 8.5, color: '#334155', lineHeight: 1.25 },
      ];
      if (urls.length > 0) {
        evidenceStack.push({
          text: urls.map((url, idx) => ({
            text: urls.length > 1 ? `[Minh chứng ${idx + 1}] ` : '[Xem minh chứng] ',
            link: url,
            color: '#1d4ed8',
            decoration: 'underline',
            fontSize: 8,
            bold: true,
          })),
          margin: [0, 2, 0, 0],
        });
      }

      detailBody.push([
        {
          stack: [
            { text: rec.week || '—', bold: true, fontSize: 8.5 },
            { text: rec.month || '', fontSize: 8, color: '#64748b' },
          ],
        },
        {
          stack: [
            { text: rec.adminName || '—', bold: true, fontSize: 9 },
            { text: rec.adminLevel || 'Admin', fontSize: 8, color: '#64748b' },
          ],
        },
        {
          text: String(rec.remindedCount),
          alignment: 'center',
          bold: true,
          fontSize: 9.5,
        },
        { stack: evidenceStack },
        { text: rec.handlingAction || '—', fontSize: 8.5 },
        {
          text: rec.leaderApproved ? 'Đã đóng' : 'Chưa xử lý',
          alignment: 'center',
          bold: true,
          fontSize: 8.5,
          color: rec.leaderApproved ? '#047857' : '#dc2626',
        },
      ]);
    }
  }

  return [
    kpiSummaryTable,
    ...repeatSectionContent,
    {
      table: {
        headerRows: 1,
        dontBreakRows: true,
        widths: [55, 85, 38, '*', 62, 55],
        body: detailBody,
      },
      layout: {
        fillColor: (rowIndex: number) => (rowIndex === 0 ? '#f1f5f9' : null),
        hLineColor: () => '#e2e8f0',
        vLineColor: () => '#e2e8f0',
        paddingLeft: () => 5,
        paddingRight: () => 5,
        paddingTop: () => 5,
        paddingBottom: () => 5,
      },
    },
  ];
}

export async function exportFullReportPdf(
  params: ExportPdfReportParams
): Promise<void> {
  const {
    allRecords,
    filteredRecords,
    handlingData,
    timeMode,
    selectedMonth,
    activeMonth,
    startDate,
    endDate,
    selectedCampus,
    weekFilter,
    roleFilter = 'ALL',
    viewMode = 'person',
  } = params;

  const [pdfMakeImport, pdfFontsImport] = await Promise.all([
    import('pdfmake/build/pdfmake'),
    import('pdfmake/build/vfs_fonts'),
  ]);

  const pdfMake = (pdfMakeImport as unknown as { default?: typeof pdfMakeImport }).default ?? pdfMakeImport;
  const pdfFonts =
    ((pdfFontsImport as unknown as { default?: TVirtualFileSystem }).default ??
      (pdfFontsImport as unknown as TVirtualFileSystem));

  if (typeof pdfMake.addVirtualFileSystem === 'function') {
    pdfMake.addVirtualFileSystem(pdfFonts);
  }

  const campusScoped =
    selectedCampus !== 'ALL'
      ? allRecords.filter((r) => r.campus === selectedCampus)
      : allRecords;
  const monthScoped = campusScoped.filter((r) => r.month === activeMonth);
  const resolvedMonth =
    monthScoped.length > 0 ? activeMonth : campusScoped[0]?.month || activeMonth;
  const activeMonthRecords =
    monthScoped.length > 0
      ? monthScoped
      : campusScoped.filter((r) => r.month === resolvedMonth);

  const isoDates = activeMonthRecords.map((r) => r.isoDate).filter(Boolean).sort();
  const latestIsoDate = isoDates.length > 0 ? isoDates[isoDates.length - 1] : '';
  const monthShort = resolvedMonth.split('/')[0] || '--';
  const latestDateShort = latestIsoDate
    ? `${latestIsoDate.split('-')[2]}/${latestIsoDate.split('-')[1]}`
    : `--/${monthShort}`;
  const daysInMonth = getDaysInMonth(resolvedMonth);
  const latestDayNum = latestIsoDate ? Number(latestIsoDate.split('-')[2]) : 1;
  const [wStart, wEnd] = getWeekBoundsForDay(
    Number.isFinite(latestDayNum) && latestDayNum >= 1 ? latestDayNum : 1,
    daysInMonth
  );
  const weekRangeShort = `${String(wStart).padStart(2, '0')}/${monthShort}–${String(
    wEnd
  ).padStart(2, '0')}/${monthShort}`;

  const dayRecs = latestIsoDate
    ? activeMonthRecords.filter((r) => r.isoDate === latestIsoDate)
    : [];
  const weekRecs = activeMonthRecords.filter((r) => {
    const d = getDayFromRecord(r);
    return d !== null && d >= wStart && d <= wEnd;
  });

  const dayTotal = dayRecs.length;
  const dayVio = dayRecs.filter((r) => r.isViolation).length;
  const weekTotal = weekRecs.length;
  const weekVio = weekRecs.filter((r) => r.isViolation).length;
  const monthTotal = activeMonthRecords.length;
  const monthVio = activeMonthRecords.filter((r) => r.isViolation).length;

  // Section 2 data
  const section2 = buildPersonWarningRows(
    allRecords,
    activeMonth,
    selectedCampus,
    weekFilter,
    roleFilter
  );
  const section2Campus = buildCampusWarningRows(
    allRecords,
    activeMonth,
    selectedCampus,
    weekFilter,
    roleFilter
  );

  // Filter period description
  const filterTimeText =
    timeMode === 'all'
      ? 'Tất cả các tháng'
      : timeMode === 'custom'
        ? `Từ ${formatIsoToDmy(startDate)} đến ${formatIsoToDmy(endDate)}`
        : `Tháng ${selectedMonth || activeMonth}`;
  const filterCampusText =
    selectedCampus === 'ALL' ? 'Tất cả cơ sở' : selectedCampus;

  const now = new Date();
  const exportedAt = `${String(now.getHours()).padStart(2, '0')}:${String(
    now.getMinutes()
  ).padStart(2, '0')} ${String(now.getDate()).padStart(2, '0')}/${String(
    now.getMonth() + 1
  ).padStart(2, '0')}/${now.getFullYear()}`;

  const handlingRecords = sortHandlingRecordsLikeSection2(
    filterHandlingRecordsByReportFilter(handlingData?.records ?? [], {
      timeMode,
      selectedMonth,
      startDate,
      endDate,
      selectedCampus,
    }),
    allRecords
  );

  const docDefinition: TDocumentDefinitions = {
    pageSize: 'A4',
    pageMargins: [28, 30, 28, 34],
    defaultStyle: {
      font: 'Roboto',
      fontSize: 9.5,
      color: '#0f172a',
    },
    styles: {
      sectionBadge: {
        fontSize: 11,
        bold: true,
        color: '#165193',
        margin: [0, 10, 0, 5],
      },
      kpiLabel: {
        fontSize: 8.5,
        bold: true,
        color: '#475569',
      },
      kpiValue: {
        fontSize: 18,
        bold: true,
        color: '#0f172a',
        margin: [0, 2, 0, 2],
      },
      tableHeader: {
        fontSize: 8.5,
        bold: true,
        color: '#1e293b',
      },
    },
    footer: (currentPage: number, pageCount: number) => ({
      columns: [
        {
          text: 'Báo cáo Đánh giá Admin · Cập nhật theo dữ liệu thực tế Google Sheet',
          fontSize: 8,
          color: '#64748b',
          margin: [28, 8, 0, 0],
        },
        {
          text: `Trang ${currentPage} / ${pageCount}`,
          alignment: 'right',
          fontSize: 8,
          color: '#64748b',
          margin: [0, 8, 28, 0],
        },
      ],
    }),
    content: [
      {
        text: 'BÁO CÁO ĐÁNH GIÁ ADMIN & THEO DÕI XỬ LÝ VI PHẠM',
        fontSize: 15,
        bold: true,
        color: '#0f172a',
      },
      {
        text: `Bộ lọc: ${filterTimeText} · Cơ sở: ${filterCampusText} · Xuất lúc ${exportedAt}`,
        fontSize: 9,
        color: '#475569',
        margin: [0, 3, 0, 10],
      },
      {
        canvas: [
          {
            type: 'line',
            x1: 0,
            y1: 0,
            x2: 539,
            y2: 0,
            lineWidth: 1,
            lineColor: '#cbd5e1',
          },
        ],
        margin: [0, 0, 0, 6],
      },

      // PHẦN 1: TỔNG QUAN
      { text: 'PHẦN 1 — TỔNG QUAN', style: 'sectionBadge' },
      {
        table: {
          widths: ['*', '*', '*'],
          body: [
            [
              {
                stack: [
                  { text: 'Tổng lượt đánh giá', style: 'kpiLabel', margin: [0, 0, 0, 5] },
                  { text: `Ngày ${latestDateShort}: ${dayTotal} lượt`, fontSize: 8.5, color: '#334155', margin: [0, 0, 0, 2] },
                  { text: `Tuần này (${weekRangeShort}): ${weekTotal} lượt`, fontSize: 8.5, color: '#334155', margin: [0, 0, 0, 2] },
                  { text: `Tháng ${resolvedMonth}: ${monthTotal} lượt`, fontSize: 8.5, color: '#334155' },
                ],
                margin: [6, 6, 6, 6],
              },
              {
                stack: [
                  { text: 'Tổng lượt vi phạm', style: 'kpiLabel', margin: [0, 0, 0, 5] },
                  {
                    text: `Ngày ${latestDateShort}: ${dayVio} lượt`,
                    fontSize: 8.5,
                    color: dayVio > 0 ? '#dc2626' : '#047857',
                    margin: [0, 0, 0, 2],
                  },
                  {
                    text: `Tuần này (${weekRangeShort}): ${weekVio} lượt`,
                    fontSize: 8.5,
                    color: weekVio > 0 ? '#dc2626' : '#047857',
                    margin: [0, 0, 0, 2],
                  },
                  {
                    text: `Tháng ${resolvedMonth}: ${monthVio} lượt`,
                    fontSize: 8.5,
                    color: monthVio > 0 ? '#dc2626' : '#047857',
                  },
                ],
                margin: [6, 6, 6, 6],
              },
              {
                stack: [
                  { text: 'Tỷ lệ vi phạm', style: 'kpiLabel', margin: [0, 0, 0, 5] },
                  {
                    text: `Ngày ${latestDateShort}: ${formatPct(dayVio, dayTotal)} (${dayVio}/${dayTotal} lượt)`,
                    fontSize: 8.5,
                    color: '#334155',
                    margin: [0, 0, 0, 2],
                  },
                  {
                    text: `Tuần này (${weekRangeShort}): ${formatPct(weekVio, weekTotal)} (${weekVio}/${weekTotal} lượt)`,
                    fontSize: 8.5,
                    color: '#334155',
                    margin: [0, 0, 0, 2],
                  },
                  {
                    text: `Tháng ${resolvedMonth}: ${formatPct(monthVio, monthTotal)} (${monthVio}/${monthTotal} lượt)`,
                    fontSize: 8.5,
                    color: '#334155',
                  },
                ],
                margin: [6, 6, 6, 6],
              },
            ],
          ],
        },
        layout: {
          hLineColor: () => '#cbd5e1',
          vLineColor: () => '#cbd5e1',
        },
        margin: [0, 0, 0, 6],
      },

      // PHẦN 2: BẢNG CẢNH BÁO VI PHẠM
      {
        text: `PHẦN 2 — BẢNG CẢNH BÁO VI PHẠM (${section2.periodLabel})`,
        style: 'sectionBadge',
        color: '#be123c',
      },
      ...(viewMode === 'campus'
        ? buildSection2CampusTable(
            section2Campus.roleLabel,
            '#165193',
            section2Campus.rows
          )
        : buildSection2Table(section2.roleLabel, '#165193', section2.rows)),

      // PHẦN 3: THEO DÕI & XỬ LÝ VI PHẠM ADMIN
      {
        text: 'PHẦN 3 — THEO DÕI & XỬ LÝ VI PHẠM ADMIN (SHEET “ADMIN” & “CTV”)',
        style: 'sectionBadge',
        color: '#047857',
      },
      ...buildHandlingSectionContent(handlingRecords, handlingData?.records ?? []),
    ],
  };

  const safePeriod =
    timeMode === 'month'
      ? (selectedMonth || activeMonth).replace('/', '-')
      : timeMode === 'custom'
        ? `${startDate || 'tu'}_den_${endDate || 'nay'}`
        : 'tat-ca-thang';

  await pdfMake
    .createPdf(docDefinition)
    .download(`bao-cao-danh-gia-admin-${safePeriod}.pdf`);
}
