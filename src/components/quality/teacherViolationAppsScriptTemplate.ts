// ============================================================================
// STANDALONE GOOGLE APPS SCRIPT FOR TEACHER CAMERA VIOLATIONS (V2 - AGGREGATED)
// File "Xử lý vi phạm" (1003lfdUh6S_Tkg5H4qChw7KrziAon1uvgkoFMj9FK0E)
// Aggregates violations BY TEACHER per WEEK (1 row = 1 teacher in that week):
//   - Counts total violation occurrences in a dedicated numeric column
//   - Aggregates all violation details cleanly into 1 cell
//   - Combines all evidence URLs into 1 cell separated by "; " with clickable RichText links
//   - Splits into 2 tabs: "Xử lý vi phạm GV cờ" and "Xử lý vi phạm GV vẽ"
// Runs completely independently in its own Apps Script project (script.new).
// ============================================================================

export const TEACHER_VIOLATION_APPS_SCRIPT_TEMPLATE = `// =============================================================================
// APPS SCRIPT ĐỘC LẬP (V2) - TỔNG HỢP VI PHẠM GIÁO VIÊN THEO TUẦN
// File Google Sheet: "Xử lý vi phạm" (1003lfdUh6S_Tkg5H4qChw7KrziAon1uvgkoFMj9FK0E)
// 2 Tab đích riêng biệt:
//   1. "Xử lý vi phạm GV cờ"  (Giáo viên Khối Cờ Vua)
//   2. "Xử lý vi phạm GV vẽ"  (Giáo viên Khối Mỹ Thuật)
// Quy tắc ghi: Mỗi giáo viên trong 1 tuần = 1 dòng tổng hợp gồm:
//   - Số lượt vi phạm trong tuần (cột F)
//   - Tổng hợp tất cả các lỗi trong tuần vào 1 ô (cột G)
//   - Gom toàn bộ link minh chứng vào 1 ô, cách nhau bởi "; " & gắn hyperlink từng link (cột I)
// =============================================================================
var TV_SCHEMA_VERSION_ = 2;
var TV_DEFAULT_SPREADSHEET_ID_ = "1003lfdUh6S_Tkg5H4qChw7KrziAon1uvgkoFMj9FK0E";
var TV_CHESS_SHEET_NAME_ = "Xử lý vi phạm GV cờ";
var TV_DRAW_SHEET_NAME_ = "Xử lý vi phạm GV vẽ";

var TV_SOLUTIONS_ = [
  "Nhắc nhở qua Zalo",
  "Trao đổi trực tiếp",
  "Đào tạo lại",
  "Họp online 1-1",
  "Họp offline 1-1",
  "Cảnh cáo / Kỷ luật"
];

var TV_HEADERS_ = [
  "Mã hồ sơ",
  "Kỳ báo cáo",
  "Giáo viên",
  "Bậc GV",
  "Cơ sở vi phạm",
  "Số lượt vi phạm",
  "Tổng hợp lỗi vi phạm",
  "Mức độ",
  "Link minh chứng",
  "Đã xử lý / duyệt",
  "Phương án xử lý",
  "Ghi chú xử lý",
  "Thời gian cập nhật",
  "Người cập nhật",
  "QLCL xác nhận",
  "Trạng thái xử lý",
  "Lịch sử đồng bộ"
];

var TV_COL_WIDTHS_ = [
  190, // A: Mã hồ sơ
  165, // B: Kỳ báo cáo
  185, // C: Giáo viên
  90,  // D: Bậc GV
  175, // E: Cơ sở vi phạm
  115, // F: Số lượt vi phạm
  430, // G: Tổng hợp lỗi vi phạm
  125, // H: Mức độ
  340, // I: Link minh chứng (nhiều link cách nhau bởi "; ")
  130, // J: Đã xử lý / duyệt
  195, // K: Phương án xử lý
  230, // L: Ghi chú xử lý
  160, // M: Thời gian cập nhật
  165, // N: Người cập nhật
  125, // O: QLCL xác nhận
  165, // P: Trạng thái xử lý
  220  // Q: Lịch sử đồng bộ
];

function doGet(e) {
  return ContentService.createTextOutput(JSON.stringify({
    status: "ok",
    teacherViolationSupported: true,
    schemaVersion: TV_SCHEMA_VERSION_,
    chessSheetName: TV_CHESS_SHEET_NAME_,
    drawSheetName: TV_DRAW_SHEET_NAME_,
    message: "Web App Độc Lập Đồng Bộ Tổng Hợp Vi Phạm Giáo Viên (V2) đang hoạt động!"
  })).setMimeType(ContentService.MimeType.JSON);
}

function tvNormStr_(v) {
  if (v === null || v === undefined) return "";
  return String(v).replace(/\\s+/g, " ").trim().toLowerCase();
}

function tvGetWeekInMonth_(day) {
  var d = parseInt(day, 10);
  if (isNaN(d) || d <= 8) return 1;
  if (d <= 15) return 2;
  if (d <= 22) return 3;
  return 4;
}

function tvRowBelongs_(code, rPer, periodCode, periodLabel) {
  var pCode = String(periodCode || "TV_ALL").trim();
  if (pCode === "TV_ALL") return true;

  var c = String(code || "").trim();
  var rp = String(rPer || "").trim();

  var mMW = /^TV_(\\d{4})-(\\d{2})_W([1-4])$/.exec(pCode);
  if (mMW) {
    var yyyy = mMW[1], mm = mMW[2], w = mMW[3];
    if (c.toLowerCase().indexOf(("Tuần " + w + "_" + mm + "/" + yyyy + "_").toLowerCase()) === 0) {
      return true;
    }
    var mAnyWeekSameMonth = /^Tuần\\s*([1-4])_(\\d{2})\\/(\\d{4})_/i.exec(c);
    if (mAnyWeekSameMonth) {
      return mAnyWeekSameMonth[1] === w && mAnyWeekSameMonth[2] === mm && mAnyWeekSameMonth[3] === yyyy;
    }
    return Boolean(periodLabel && rp === periodLabel);
  }

  var mAW = /^TV_ALL_W([1-4])$/.exec(pCode);
  if (mAW) {
    var wAll = mAW[1];
    var mWCode = /^Tuần\\s*([1-4])_/i.exec(c);
    if (mWCode) return mWCode[1] === wAll;
    var mWPer = /^Tuần\\s*([1-4])\\b/i.exec(rp);
    if (mWPer) return mWPer[1] === wAll;
    return Boolean(periodLabel && rp === periodLabel);
  }

  var mM = /^TV_(\\d{4})-(\\d{2})$/.exec(pCode);
  if (mM) {
    var yM = mM[1], mStr = mM[2];
    if (c.indexOf(pCode + "__") === 0) return true;
    var mWeekMonth = new RegExp("^Tuần\\\\s*\\\\d+_" + mStr + "/" + yM + "_", "i");
    if (mWeekMonth.test(c)) return true;
    if (rp && rp.indexOf("Tháng " + mStr + "/" + yM) !== -1) return true;
    return Boolean(periodLabel && rp === periodLabel);
  }

  return (c.indexOf(pCode + "__") === 0) || Boolean(periodLabel && rp === periodLabel);
}

function tvParseBool_(v) {
  if (v === true) return true;
  if (v === false || v === null || v === undefined) return false;
  var s = String(v).trim().toLowerCase();
  return s === "true" || s === "yes" || s === "1" || s === "✓" || s === "x";
}

function tvTeacherWeekKey_(rPer, teacherName) {
  return tvNormStr_(rPer) + "|" + tvNormStr_(teacherName);
}

function tvPeriodSortOrder_(code, rPer) {
  var mCode = /^Tuần\\s*([1-4])_(\\d{2})\\/(\\d{4})/i.exec(String(code || "").trim());
  if (mCode) {
    return (parseInt(mCode[3], 10) * 1000) + (parseInt(mCode[2], 10) * 10) + parseInt(mCode[1], 10);
  }
  var mPer = /Tuần\\s*([1-4]).*?Tháng\\s*(\\d{1,2})\\/(\\d{4})/i.exec(String(rPer || "").trim());
  if (mPer) {
    return (parseInt(mPer[3], 10) * 1000) + (parseInt(mPer[2], 10) * 10) + parseInt(mPer[1], 10);
  }
  return 99999999;
}

function tvFindSheet_(ss, name) {
  var target = tvNormStr_(name);
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (tvNormStr_(sheets[i].getName()) === target) return sheets[i];
  }
  return null;
}

function tvIsTargetViolationSheetName_(sheetName) {
  var n = tvNormStr_(sheetName);
  return n === tvNormStr_(TV_CHESS_SHEET_NAME_) || n === tvNormStr_(TV_DRAW_SHEET_NAME_);
}

// Tạo RichTextValue cho ô "Link minh chứng" (mỗi link cách nhau bởi "; " đều bấm mở trực tiếp được!)
function tvBuildEvidenceRichText_(rawText) {
  var str = String(rawText || "").trim();
  if (!str) {
    return SpreadsheetApp.newRichTextValue().setText("").build();
  }
  var builder = SpreadsheetApp.newRichTextValue().setText(str);
  var urlRegex = /https?:\\/\\/[^\\s;]+/gi;
  var match;
  while ((match = urlRegex.exec(str)) !== null) {
    var u = match[0];
    var start = match.index;
    var end = start + u.length;
    try {
      builder.setLinkUrl(start, end, u);
    } catch (e) {}
  }
  return builder.build();
}

// Tự động ghi Thời gian cập nhật (cột M = 13) & Trạng thái (cột P = 16) khi tick ô cột J (10) hoặc O (15)
function onTeacherViolationSheetEdit(e) {
  try {
    if (!e || !e.range) return;
    var range = e.range;
    var sheet = range.getSheet();
    if (!sheet || !tvIsTargetViolationSheetName_(sheet.getName())) return;

    var startRow = range.getRow();
    var numRows = range.getNumRows();
    var startCol = range.getColumn();
    var endCol = startCol + range.getNumColumns() - 1;
    if (startRow + numRows - 1 < 2) return;

    var touchedHandled = (startCol <= 10 && endCol >= 10);
    var touchedMethodOrNote = (startCol <= 12 && endCol >= 11);
    var touchedQlcl = (startCol <= 15 && endCol >= 15);
    if (!touchedHandled && !touchedMethodOrNote && !touchedQlcl) return;

    var effStart = Math.max(2, startRow);
    var effCount = (startRow + numRows - 1) - effStart + 1;
    if (effCount <= 0) return;

    var nowTs = Utilities.formatDate(new Date(), "Asia/Ho_Chi_Minh", "dd/MM/yyyy HH:mm:ss");
    var editorEmail = "";
    try {
      editorEmail = String((e.user && e.user.getEmail && e.user.getEmail()) || Session.getActiveUser().getEmail() || "").trim();
    } catch (uErr) {}

    var rowsData = sheet.getRange(effStart, 1, effCount, 17).getValues();
    for (var i = 0; i < rowsData.length; i++) {
      var r = rowsData[i];
      if (!String(r[0] || "").trim() && !String(r[2] || "").trim()) continue;
      var targetRow = effStart + i;
      var isHandled = tvParseBool_(r[9]);
      var isQlcl = tvParseBool_(r[14]);
      if (effCount === 1 && startCol === endCol && e.value !== undefined) {
        if (startCol === 10) isHandled = tvParseBool_(e.value);
        if (startCol === 15) isQlcl = tvParseBool_(e.value);
      }
      var curUpdater = String(r[13] || "").trim();
      var nextStatus = isQlcl ? "Đã đóng" : (isHandled ? "Chờ QLCL xác nhận" : "Chưa xử lý");
      sheet.getRange(targetRow, 16).setValue(nextStatus);

      if ((touchedHandled && isHandled) || (touchedQlcl && isQlcl)) {
        sheet.getRange(targetRow, 13).setValue(nowTs).setNumberFormat("@").setHorizontalAlignment("center");
        if (editorEmail && !curUpdater) {
          sheet.getRange(targetRow, 14).setValue(editorEmail);
        }
      } else if (touchedHandled && !isHandled && !isQlcl) {
        sheet.getRange(targetRow, 13).setValue("");
      }
    }
    SpreadsheetApp.flush();
  } catch (err) {}
}

function onEdit(e) {
  onTeacherViolationSheetEdit(e);
}

function tvEnsureEditTrigger_(ss) {
  try {
    var targetSsId = ss.getId();
    var triggers = ScriptApp.getProjectTriggers();
    for (var i = 0; i < triggers.length; i++) {
      if (triggers[i].getHandlerFunction() === "onTeacherViolationSheetEdit") {
        return { active: true, error: "" };
      }
    }
    ScriptApp.newTrigger("onTeacherViolationSheetEdit")
      .forSpreadsheet(targetSsId)
      .onEdit()
      .create();
    return { active: true, error: "" };
  } catch (tErr) {
    return { active: false, error: tErr ? String(tErr) : "Không tạo được trình kích hoạt onEdit" };
  }
}

function caiDatTuDongGhiThoiGianViPhamGV() {
  var ss = SpreadsheetApp.openById(TV_DEFAULT_SPREADSHEET_ID_);
  var res = tvEnsureEditTrigger_(ss);
  Logger.log("caiDatTuDongGhiThoiGianViPhamGV: " + JSON.stringify(res));
  return res;
}

function tvFormatSheet_(sheet, dataCount, richTextEvidenceMatrix) {
  var numCols = TV_HEADERS_.length; // 17
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, numCols).setValues([TV_HEADERS_]);
  sheet.getRange(1, 1, 1, numCols)
    .setFontWeight("bold")
    .setFontColor("#ffffff")
    .setBackground("#0f2942")
    .setVerticalAlignment("middle")
    .setHorizontalAlignment("center")
    .setWrap(true);
  sheet.setRowHeight(1, 38);

  for (var c = 0; c < TV_COL_WIDTHS_.length; c++) {
    sheet.setColumnWidth(c + 1, TV_COL_WIDTHS_[c]);
  }

  var count = Math.max(0, Number(dataCount || 0));
  if (count > 0) {
    sheet.getRange(2, 1, count, numCols).setVerticalAlignment("middle");
    sheet.getRange(2, 1, count, 2).setNumberFormat("@");
    sheet.getRange(2, 3, count, 1).setFontWeight("bold").setWrap(true);
    sheet.getRange(2, 4, count, 1).setHorizontalAlignment("center").setWrap(true);
    sheet.getRange(2, 5, count, 1).setWrap(true);
    sheet.getRange(2, 6, count, 1).setNumberFormat("0").setHorizontalAlignment("center").setFontWeight("bold");
    sheet.getRange(2, 7, count, 1).setWrap(true).setVerticalAlignment("top");
    sheet.getRange(2, 8, count, 1).setHorizontalAlignment("center").setFontWeight("bold");
    sheet.getRange(2, 9, count, 1).setWrap(true).setVerticalAlignment("top");
    if (richTextEvidenceMatrix && richTextEvidenceMatrix.length === count) {
      try {
        sheet.getRange(2, 9, count, 1).setRichTextValues(richTextEvidenceMatrix);
      } catch (rtErr) {}
    }
    sheet.getRange(2, 10, count, 1).insertCheckboxes().setHorizontalAlignment("center");
    sheet.getRange(2, 11, count, 2).setWrap(true);
    sheet.getRange(2, 13, count, 1).setNumberFormat("@").setHorizontalAlignment("center");
    sheet.getRange(2, 15, count, 1).insertCheckboxes().setHorizontalAlignment("center");
    sheet.getRange(2, 16, count, 1).setFontWeight("bold").setHorizontalAlignment("center");
    sheet.getRange(2, 17, count, 1).setWrap(true);

    var solRule = SpreadsheetApp.newDataValidation().requireValueInList(TV_SOLUTIONS_, true).setAllowInvalid(true).build();
    sheet.getRange(2, 11, count, 1).setDataValidation(solRule).setHorizontalAlignment("center").setWrap(true);
  }

  var clearFrom = 2 + count;
  var lastRow = sheet.getLastRow();
  var maxColClear = Math.max(numCols, sheet.getLastColumn());
  if (maxColClear > numCols) {
    sheet.getRange(1, numCols + 1, Math.max(1, lastRow), maxColClear - numCols).clearContent().clearDataValidations();
  }
  if (clearFrom <= lastRow) {
    var tr = sheet.getRange(clearFrom, 1, lastRow - clearFrom + 1, maxColClear);
    tr.clearContent();
    tr.clearDataValidations();
    try { tr.setBorder(false, false, false, false, false, false); } catch (e) {}
  }

  try {
    sheet.getRange(1, 1, 1 + count, numCols).setBorder(true, true, true, true, true, true, "#cbd5e1", SpreadsheetApp.BorderStyle.SOLID);
  } catch (e) {}
}

// Chuyển đổi dữ liệu V1 (18 cột, mỗi dòng 1 lỗi) sang V2 (17 cột, gom theo GV + tuần)
function tvConvertLegacyV1Rows_(exVals, nowTs) {
  var grouped = {};
  var order = [];
  for (var i = 0; i < exVals.length; i++) {
    var r = exVals[i];
    var rc = String(r[0] || "").trim();
    var rPer = String(r[1] || "").trim();
    var dStr = r[2] instanceof Date ? Utilities.formatDate(r[2], "Asia/Ho_Chi_Minh", "dd/MM/yyyy") : String(r[2] || "").trim();
    var teacher = String(r[3] || "").trim();
    if (!rc && !teacher) continue;
    var rank = String(r[4] || "").trim();
    var fac = String(r[5] || "").trim();
    var cam = String(r[6] || "").trim();
    var viol = String(r[7] || "").trim();
    var sev = String(r[8] || "").trim();
    var ev = String(r[9] || "").trim();
    var hand = tvParseBool_(r[10]);
    var meth = String(r[11] || "").trim();
    var note = String(r[12] || "").trim();
    var tm = String(r[13] || "").trim();
    var upd = String(r[14] || "").trim();
    var qlcl = tvParseBool_(r[15]);

    var gk = tvNormStr_(rPer || rc) + "|" + tvNormStr_(teacher);
    if (!grouped[gk]) {
      grouped[gk] = {
        code: rc.replace(/^(.+?_[0-9]{2}\\/[0-9]{4}_).*$/, "$1") + tvNormStr_(teacher).replace(/[^a-z0-9]/g, "").slice(0, 8),
        rPer: rPer,
        teacher: teacher,
        rank: rank,
        facs: {},
        count: 0,
        severeCount: 0,
        details: [],
        evidences: [],
        evSet: {},
        hand: false,
        meth: "",
        note: "",
        tm: "",
        upd: "",
        qlcl: false
      };
      order.push(gk);
    }
    var g = grouped[gk];
    if (fac) g.facs[fac] = true;
    g.count += 1;
    if (tvNormStr_(sev).indexOf("nghiêm trọng") !== -1) g.severeCount += 1;
    g.details.push(g.count + ". [" + (dStr || "?") + "] " + (fac ? fac + " · " : "") + (cam ? cam + ": " : "") + viol);
    if (ev && !g.evSet[ev]) {
      g.evSet[ev] = true;
      g.evidences.push(ev);
    }
    if (hand) g.hand = true;
    if (qlcl) g.qlcl = true;
    if (meth && !g.meth) g.meth = meth;
    if (note && !g.note) g.note = note;
    if (tm && !g.tm) g.tm = tm;
    if (upd && !g.upd) g.upd = upd;
  }

  var converted = [];
  for (var k = 0; k < order.length; k++) {
    var item = grouped[order[k]];
    var facsList = Object.keys(item.facs).join(", ");
    var sevLabel = item.severeCount > 0 || item.count >= 3 ? "Cảnh báo cao" : (item.count === 2 ? "Cần lưu ý" : "Nhắc nhở");
    var st = item.qlcl ? "Đã đóng" : (item.hand ? "Chờ QLCL xác nhận" : "Chưa xử lý");
    converted.push([
      item.code,
      item.rPer,
      item.teacher,
      item.rank,
      facsList,
      item.count,
      item.details.join("\\n"),
      sevLabel,
      item.evidences.join("; "),
      item.hand,
      item.meth,
      item.note,
      item.tm,
      item.upd,
      item.qlcl,
      st,
      "Chuyển sang bảng tổng hợp V2 lúc " + nowTs
    ]);
  }
  return converted;
}

function tvProcessSingleTab_(ss, sheetName, rawRows, periodCode, periodLabel, mode, nowTs) {
  var numCols = TV_HEADERS_.length; // 17
  var sheet = tvFindSheet_(ss, sheetName);
  if (mode === "check_only" && !sheet) {
    return {
      alreadyExists: false,
      sheetId: 0,
      sheetTitle: sheetName,
      existingRowCount: 0,
      tabUrl: "https://docs.google.com/spreadsheets/d/" + ss.getId() + "/edit"
    };
  }
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    tvFormatSheet_(sheet, 0, null);
  }

  var lastRow = sheet.getLastRow();
  var otherRows = [];
  var thisRows = [];
  var byCode = {};
  var byTeacherWeek = {};

  if (lastRow >= 1) {
    var hdr = sheet.getRange(1, 1, 1, Math.min(18, Math.max(4, sheet.getLastColumn()))).getValues()[0];
    var isLegacyV1 = String(hdr[2] || "").trim() === "Ngày" && String(hdr[3] || "").trim() === "Giáo viên";

    if (lastRow > 1) {
      var parsedExisting;
      if (isLegacyV1) {
        var v1Vals = sheet.getRange(2, 1, lastRow - 1, Math.max(18, sheet.getLastColumn())).getValues();
        parsedExisting = tvConvertLegacyV1Rows_(v1Vals, nowTs);
      } else {
        parsedExisting = sheet.getRange(2, 1, lastRow - 1, numCols).getValues();
      }

      for (var i = 0; i < parsedExisting.length; i++) {
        var r = parsedExisting[i];
        var pad = [];
        for (var c = 0; c < numCols; c++) pad.push(r[c] !== undefined ? r[c] : "");
        if (!String(pad[0] || "").trim() && !String(pad[2] || "").trim()) continue;
        pad[9] = tvParseBool_(pad[9]);
        pad[14] = tvParseBool_(pad[14]);

        var code = String(pad[0] || "").trim();
        var rPer = String(pad[1] || "").trim();
        if (tvRowBelongs_(code, rPer, periodCode, periodLabel)) {
          var idx = thisRows.length;
          thisRows.push(pad);
          if (code) {
            if (!byCode.hasOwnProperty(code)) byCode[code] = [];
            byCode[code].push({ idx: idx, values: pad });
          }
          var tk = tvTeacherWeekKey_(rPer, pad[2]);
          if (!byTeacherWeek.hasOwnProperty(tk)) byTeacherWeek[tk] = [];
          byTeacherWeek[tk].push({ idx: idx, values: pad });
        } else {
          otherRows.push(pad);
        }
      }
    }
  }

  if (mode === "check_only") {
    return {
      alreadyExists: thisRows.length > 0,
      sheetId: sheet.getSheetId(),
      sheetTitle: sheet.getName(),
      existingRowCount: thisRows.length,
      tabUrl: "https://docs.google.com/spreadsheets/d/" + ss.getId() + "/edit#gid=" + sheet.getSheetId()
    };
  }

  if (mode !== "update" && thisRows.length > 0) {
    return {
      alreadyExists: true,
      sheetId: sheet.getSheetId(),
      sheetTitle: sheet.getName(),
      existingRowCount: thisRows.length,
      tabUrl: "https://docs.google.com/spreadsheets/d/" + ss.getId() + "/edit#gid=" + sheet.getSheetId()
    };
  }

  var matched = {};
  var merged = [];
  var updatedCount = 0;
  var addedCount = 0;

  for (var s = 0; s < rawRows.length; s++) {
    var src = rawRows[s] || {};
    var rc = String(src.recordCode || ("Tuần 1_" + (src.teacherName || "GV"))).trim();
    var rpl = String(src.periodLabel || periodLabel || "").trim();
    var tv = String(src.teacherName || "").trim();
    var rk = String(src.teacherRank || "").trim();
    var facs = String(src.facilitiesSummary || src.facility || "").trim();
    var vCount = Number(src.violationCount || 1);
    var vSummary = String(src.violationsSummary || src.violationDetail || "").trim();
    var sv = String(src.severityLabel || "Nhắc nhở").trim();
    var evLinks = String(src.evidenceLinksJoined || src.evidenceUrl || "").trim();

    var initHandled = tvParseBool_(src.initialHandled);
    var initMethod = String(src.handlingMethod || "").trim();
    var initNote = String(src.handlingNote || "").trim();
    var initStatus = String(src.initialStatus || "Chưa xử lý").trim();

    var ex = null;
    var cands = byTeacherWeek[tvTeacherWeekKey_(rpl, tv)] || [];
    for (var ci = 0; ci < cands.length; ci++) {
      if (!matched[cands[ci].idx]) { ex = cands[ci]; break; }
    }
    if (!ex) {
      var cCands = byCode[rc] || [];
      for (var cci = 0; cci < cCands.length; cci++) {
        if (!matched[cCands[cci].idx]) { ex = cCands[cci]; break; }
      }
    }

    if (ex) {
      matched[ex.idx] = true;
      var ov = ex.values;
      var oHand = tvParseBool_(ov[9]);
      var oQlcl = tvParseBool_(ov[14]);
      var oMethod = String(ov[10] || "").trim() || initMethod;
      var oNote = String(ov[11] || "").trim() || initNote;
      var oTime = String(ov[12] || "").trim();
      if ((oHand || oQlcl) && !oTime) oTime = nowTs;
      var nSt = oQlcl
        ? "Đã đóng"
        : (oHand ? "Chờ QLCL xác nhận" : (String(ov[15] || "").trim() || initStatus || "Chưa xử lý"));
      merged.push([
        rc, rpl, tv, rk, facs, vCount, vSummary, sv, evLinks,
        oHand, oMethod, oNote, oTime, ov[13] || "", oQlcl, nSt,
        "Cập nhật tổng hợp (" + vCount + " lượt) lúc " + nowTs
      ]);
      updatedCount++;
    } else {
      merged.push([
        rc, rpl, tv, rk, facs, vCount, vSummary, sv, evLinks,
        initHandled, initMethod, initNote,
        initHandled ? nowTs : "", "", false,
        initHandled ? "Chờ QLCL xác nhận" : (initStatus || "Chưa xử lý"),
        "Tổng hợp từ Giám sát Camera (" + vCount + " lượt) lúc " + nowTs
      ]);
      addedCount++;
    }
  }

  for (var wi = 0; wi < thisRows.length; wi++) {
    if (!matched[wi]) {
      var unw = thisRows[wi];
      if ((tvParseBool_(unw[9]) || tvParseBool_(unw[14])) && !String(unw[12] || "").trim()) {
        unw[12] = nowTs;
      }
      merged.push(unw);
    }
  }

  var finalRows = otherRows.concat(merged);
  finalRows.sort(function (a, b) {
    var pA = tvPeriodSortOrder_(a[0], a[1]);
    var pB = tvPeriodSortOrder_(b[0], b[1]);
    if (pA !== pB) return pA - pB;
    var cA = Number(a[5] || 0);
    var cB = Number(b[5] || 0);
    if (cA !== cB) return cB - cA;
    return tvNormStr_(a[2]).localeCompare(tvNormStr_(b[2]));
  });

  var richTextEvidenceMatrix = [];
  for (var ri = 0; ri < finalRows.length; ri++) {
    richTextEvidenceMatrix.push([tvBuildEvidenceRichText_(finalRows[ri][8])]);
  }

  if (finalRows.length > 0) {
    sheet.getRange(2, 1, finalRows.length, numCols).setValues(finalRows);
  }
  tvFormatSheet_(sheet, finalRows.length, richTextEvidenceMatrix);
  SpreadsheetApp.flush();

  return {
    alreadyExists: false,
    sheetId: sheet.getSheetId(),
    sheetTitle: sheet.getName(),
    tabUrl: "https://docs.google.com/spreadsheets/d/" + ss.getId() + "/edit#gid=" + sheet.getSheetId(),
    updatedCount: updatedCount,
    addedCount: addedCount,
    totalRowsVerified: merged.length,
    totalSheetRows: finalRows.length
  };
}

function doPost(e) {
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    var ssId = String(payload.spreadsheetId || TV_DEFAULT_SPREADSHEET_ID_).trim();
    var ss = null;
    try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e0) {}
    if (!ss || (ssId && ss.getId() !== ssId)) {
      ss = SpreadsheetApp.openById(ssId || TV_DEFAULT_SPREADSHEET_ID_);
    }

    var action = String(payload.action || "");
    if (action === "teacher_violation_ping") {
      return ContentService.createTextOutput(JSON.stringify({
        success: true,
        teacherViolationSupported: true,
        schemaVersion: TV_SCHEMA_VERSION_,
        spreadsheetId: ss.getId(),
        spreadsheetName: ss.getName(),
        chessSheetName: TV_CHESS_SHEET_NAME_,
        drawSheetName: TV_DRAW_SHEET_NAME_
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (action !== "sync_teacher_violations") {
      return ContentService.createTextOutput(JSON.stringify({
        success: false,
        teacherViolationSupported: true,
        schemaVersion: TV_SCHEMA_VERSION_,
        error: "Script độc lập này chỉ phục vụ đồng bộ vi phạm giáo viên (GV Cờ & GV Vẽ)."
      })).setMimeType(ContentService.MimeType.JSON);
    }

    var trigInfo = tvEnsureEditTrigger_(ss);
    var chessSheetName = String(payload.chessSheetName || TV_CHESS_SHEET_NAME_).trim();
    var drawSheetName = String(payload.drawSheetName || TV_DRAW_SHEET_NAME_).trim();
    var periodCode = String(payload.periodCode || "TV_ALL").trim();
    var periodLabel = String(payload.periodLabel || "").trim();
    var mode = String(payload.mode || "create");
    var chessRows = Array.isArray(payload.chessRows) ? payload.chessRows : [];
    var drawRows = Array.isArray(payload.drawRows) ? payload.drawRows : [];
    var nowTs = Utilities.formatDate(new Date(), "Asia/Ho_Chi_Minh", "dd/MM/yyyy HH:mm:ss");

    if (mode !== "update") {
      var checkChess = chessRows.length > 0
        ? tvProcessSingleTab_(ss, chessSheetName, [], periodCode, periodLabel, "check_only", nowTs)
        : null;
      var checkDraw = drawRows.length > 0
        ? tvProcessSingleTab_(ss, drawSheetName, [], periodCode, periodLabel, "check_only", nowTs)
        : null;

      var existingChess = (checkChess && checkChess.alreadyExists) ? checkChess.existingRowCount : 0;
      var existingDraw = (checkDraw && checkDraw.alreadyExists) ? checkDraw.existingRowCount : 0;
      if (existingChess > 0 || existingDraw > 0) {
        return ContentService.createTextOutput(JSON.stringify({
          success: false,
          teacherViolationSupported: true,
          schemaVersion: TV_SCHEMA_VERSION_,
          alreadyExists: true,
          chessTab: checkChess,
          drawTab: checkDraw,
          existingChessCount: existingChess,
          existingDrawCount: existingDraw,
          existingRowCount: existingChess + existingDraw,
          message: "Dữ liệu tổng hợp vi phạm giáo viên kỳ '" + (periodLabel || periodCode) + "' đã tồn tại (" + existingChess + " GV Cờ, " + existingDraw + " GV Vẽ)."
        })).setMimeType(ContentService.MimeType.JSON);
      }
    }

    var chessRes = chessRows.length > 0
      ? tvProcessSingleTab_(ss, chessSheetName, chessRows, periodCode, periodLabel, mode, nowTs)
      : {
          alreadyExists: false,
          sheetId: (tvFindSheet_(ss, chessSheetName) ? tvFindSheet_(ss, chessSheetName).getSheetId() : 0),
          sheetTitle: chessSheetName,
          tabUrl: "https://docs.google.com/spreadsheets/d/" + ss.getId() + "/edit",
          updatedCount: 0,
          addedCount: 0,
          totalRowsVerified: 0,
          totalSheetRows: 0
        };

    var drawRes = drawRows.length > 0
      ? tvProcessSingleTab_(ss, drawSheetName, drawRows, periodCode, periodLabel, mode, nowTs)
      : {
          alreadyExists: false,
          sheetId: (tvFindSheet_(ss, drawSheetName) ? tvFindSheet_(ss, drawSheetName).getSheetId() : 0),
          sheetTitle: drawSheetName,
          tabUrl: "https://docs.google.com/spreadsheets/d/" + ss.getId() + "/edit",
          updatedCount: 0,
          addedCount: 0,
          totalRowsVerified: 0,
          totalSheetRows: 0
        };

    var totalUpdated = Number(chessRes.updatedCount || 0) + Number(drawRes.updatedCount || 0);
    var totalAdded = Number(chessRes.addedCount || 0) + Number(drawRes.addedCount || 0);
    var totalVerified = Number(chessRes.totalRowsVerified || 0) + Number(drawRes.totalRowsVerified || 0);

    return ContentService.createTextOutput(JSON.stringify({
      success: true,
      teacherViolationSupported: true,
      schemaVersion: TV_SCHEMA_VERSION_,
      mode: mode,
      spreadsheetId: ss.getId(),
      spreadsheetUrl: "https://docs.google.com/spreadsheets/d/" + ss.getId() + "/edit",
      chessTab: chessRes,
      drawTab: drawRes,
      syncedAt: nowTs,
      updatedCount: totalUpdated,
      addedCount: totalAdded,
      totalRowsVerified: totalVerified,
      editTriggerActive: trigInfo.active,
      editTriggerError: trigInfo.error,
      message: (mode === "update" ? "Đã cập nhật " : "Đã ghi ") +
        totalVerified + " hồ sơ giáo viên (" + chessRes.totalRowsVerified + " GV Cờ vào tab \\"" + chessSheetName + "\\", " +
        drawRes.totalRowsVerified + " GV Vẽ vào tab \\"" + drawSheetName + "\\") lúc " + nowTs + "."
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({
      success: false,
      teacherViolationSupported: true,
      schemaVersion: TV_SCHEMA_VERSION_,
      error: err && err.message ? err.message : String(err)
    })).setMimeType(ContentService.MimeType.JSON);
  }
}
`;
