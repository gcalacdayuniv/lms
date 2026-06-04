/**
 * ==================================================================
 * database.gs - CORE DATA DASHBOARD ORCHESTRATOR
 * Now split into a lightweight bootstrap + 4 lazy-loaded endpoints.
 * ==================================================================
 */

// ------------------------------------------------------------------
// BOOTSTRAP: Called once on login. Returns only what the welcome
// screen and navbar need — student identity, supervision list, and
// absence notifications. Fast and lock-free for the bulk of reads.
// ------------------------------------------------------------------
function getPortalData(studentNo) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    // 1. Fetch Student Info
    const infoSheet = ss.getSheetByName("Student Information");
    if (!infoSheet) throw new Error("Missing 'Student Information' sheet.");
    const data        = infoSheet.getDataRange().getValues();
    const displayData = infoSheet.getDataRange().getDisplayValues(); // single bulk read
    let student = null;

    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === String(studentNo).trim()) {
        let accountStatus = String(data[i][7] || "").trim().toUpperCase();
        if (accountStatus !== "ACTIVE") { return { error: "Account pending validation." }; }
        let course = String(data[i][3]).toUpperCase().trim();
        let yrSec  = String(displayData[i][4]).toUpperCase().trim(); // O(1) — no API round-trip
        student = {
          name: String(data[i][1]).toUpperCase(),
          course: course, yrSec: yrSec,
          section: `${course} ${yrSec}`,
          studentNo: String(data[i][0]).trim(),
          avatarBase64: String(data[i][6]).trim()
        };
        break;
      }
    }
    if (!student) { return { error: "Account not found." }; }

    // 2. Determine Allowed Subjects (needed for notifications)
    const subjSheet = ss.getSheetByName("Subjects");
    let allowedCodes = [];
    if (subjSheet) {
      const subjData = subjSheet.getDataRange().getValues();
      for (let i = 1; i < subjData.length; i++) {
        if (String(subjData[i][0]).toUpperCase().trim() === student.section)
          allowedCodes.push(String(subjData[i][1]).toUpperCase().trim());
      }
    }

    // 3. Supervision list (cheap Settings sheet read)
    let supervisionList = getSharedSupervisionList(ss);

    // 4. Absence notifications only — lightweight attendance scan.
    //    getCalculatedAttendance() is called here independently because getPortalData
    //    is a bootstrap-only call (runs at login) and is never co-located in the same
    //    execution with getGradeData. No map to reuse — this read stands alone.
    let notifications = [];
    const liveAttendance = getCalculatedAttendance(ss);
    allowedCodes.forEach(subj => {
      let totalAbsences = 0;
      ['midterm', 'finals'].forEach(term => {
        if (liveAttendance[studentNo] && liveAttendance[studentNo][subj] && liveAttendance[studentNo][subj][term]) {
          let absentLogs = liveAttendance[studentNo][subj][term].logs.filter(l => String(l.status).toUpperCase() === "ABSENT");
          totalAbsences += absentLogs.length;
        }
      });
      if (totalAbsences >= 3) {
        notifications.push({
          title: "Maximum Absences Exceeded",
          subject: subj,
          message: `You have accumulated ${totalAbsences} absences in ${subj}. You have exceeded the allowed three (3) absences for this subject and will be marked as Unofficially Dropped. If you believe that you have a valid and acceptable reason to be excused for those instances, kindly submit a formal justification letter with attached proof to your subject lecturer.`,
          date: Utilities.formatDate(new Date(), "GMT+8", "MMM dd, yyyy")
        });
      }
    });

    return {
      success: true,
      student: student,
      allowedCodes: allowedCodes,
      supervisionList: supervisionList,
      notifications: notifications
    };

  } catch (e) {
    return { error: e.toString() };
  }
}

// ------------------------------------------------------------------
// LAZY ENDPOINT 1: Quizzes Panel
// ------------------------------------------------------------------
function getExamData(studentNo, section, allowedCodes) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    // Use client-supplied context when available (avoids a full sheet read).
    // Fall back to a sheet lookup only if the payload is missing either value.
    if (!section || !allowedCodes || allowedCodes.length === 0) {
      const student = getStudentRecordHelper(studentNo, ss);
      if (!student) return { error: "Account not found." };
      section      = student.section;
      allowedCodes = getAllowedCodes(section, ss);
    }

    const now = new Date();
    const targetStudent = String(studentNo).toUpperCase().trim();
    let availableExams = [];

    ss.getSheets().forEach(sheet => {
      const sName = sheet.getName().toUpperCase();
      const match = allowedCodes.find(code => sName.startsWith(code + " "));
      if (match && sheet.getLastRow() >= 5) {
        const schedData = sheet.getRange(5, 2, sheet.getLastRow() - 4, 4).getValues();
        let finalStatus = "HIDDEN"; let matchLevel = 0;
        for (let r = 0; r < schedData.length; r++) {
          const rowSec = String(schedData[r][0]).toUpperCase().trim();
          const rowStart = schedData[r][1] instanceof Date ? schedData[r][1] : null;
          const rowEnd   = schedData[r][2] instanceof Date ? schedData[r][2] : null;
          const rowStatus = String(schedData[r][3]).toUpperCase().trim();
          if (!rowStart || !rowEnd || (now >= rowStart && now <= rowEnd)) {
            if (rowSec === targetStudent)       { finalStatus = rowStatus; matchLevel = 3; }
            else if (rowSec === section && matchLevel < 3) { finalStatus = rowStatus; matchLevel = 2; }
            else if (rowSec === "ALL"   && matchLevel < 2) { finalStatus = rowStatus; matchLevel = 1; }
          }
        }
        if (finalStatus !== "CLOSED" && finalStatus !== "HIDDEN" && matchLevel > 0) {
          availableExams.push({
            fullSheetName: sheet.getName(),
            displayName: `${match} - ${sheet.getRange("B1").getValue() || sheet.getName().substring(match.length).trim()}`
          });
        }
      }
    });

    return { success: true, exams: availableExams };

  } catch (e) {
    return { error: e.toString() };
  }
}

// ------------------------------------------------------------------
// LAZY ENDPOINT 2: Library Panel
// ------------------------------------------------------------------
function getLibraryData(studentNo, section) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    if (!section) {
      const student = getStudentRecordHelper(studentNo, ss);
      if (!student) return { error: "Account not found." };
      section = student.section;
    }

    let chapters = []; let viewerTimer = 120;
    const vSheet = ss.getSheetByName("Viewer Settings");
    if (vSheet) {
      const vData = vSheet.getDataRange().getValues();
      for (let i = 1; i < vData.length; i++) {
        let chName = vData[i][0].toString().trim();
        if (chName === "Supervise Timer") { viewerTimer = parseInt(vData[i][1]) || 120; continue; }
        if (chName === "Supervised" || !vData[i][1]) continue;
        let isAllowed = (vData[i][2] ? vData[i][2].toString().trim().toUpperCase() : "").split('|').map(s => s.trim()).includes(section);
        chapters.push({ name: chName, available: isAllowed });
      }
    }

    return { success: true, books: chapters, viewerTimer: viewerTimer };

  } catch (e) {
    return { error: e.toString() };
  }
}

// ------------------------------------------------------------------
// LAZY ENDPOINT 3: Grades Panel
// ------------------------------------------------------------------
function getGradeData(studentNo, section, allowedCodes) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    if (!section || !allowedCodes || allowedCodes.length === 0) {
      const student = getStudentRecordHelper(studentNo, ss);
      if (!student) return { error: "Account not found." };
      section      = student.section;
      allowedCodes = getAllowedCodes(section, ss);
    }

    const targetStudent = String(studentNo).toUpperCase().trim();

    // Finalize any lingering autosaves before computing
    if (typeof finalizeAllStudentAutosaves === "function") finalizeAllStudentAutosaves(studentNo, ss);

    // FIX 4: Read attendance once here, before any grade computation.
    //   computeStudentGrades and injectProjectGrades do not call getCalculatedAttendance
    //   themselves — this is the sole I/O for attendance in this execution.
    //   Passing the map into future inner functions avoids any accidental re-reads.
    const liveAttendance = getCalculatedAttendance(ss);

    let grades = computeStudentGrades(ss, studentNo, allowedCodes, section);
    grades = injectProjectGrades(grades, targetStudent, ss);

    allowedCodes.forEach(subj => {
      let currentScore = 0;
      ['midterm', 'finals'].forEach(term => {
        if (liveAttendance[studentNo] && liveAttendance[studentNo][subj] && liveAttendance[studentNo][subj][term]) {
          let attData = liveAttendance[studentNo][subj][term];
          if (attData.total > 0 && grades[subj] && grades[subj][term]) {
            grades[subj][term].att = parseFloat(((attData.present / attData.total) * 100).toFixed(2));
            grades[subj].details.attendance[term] = attData.logs;
            let qW = parseFloat(grades[subj][term].quiz  || 0) * 0.25;
            let mW = parseFloat(grades[subj][term].major || 0) * 0.40;
            let pW = parseFloat(grades[subj][term].part  || 0) * 0.20;
            let aW = parseFloat(grades[subj][term].att   || 0) * 0.10;
            let cW = parseFloat(grades[subj][term].cond  || 0) * 0.05;
            grades[subj][term].total = (qW + mW + pW + aW + cW).toFixed(2);
          }
        }
      });

      if (grades[subj] && grades[subj].midterm && grades[subj].finals) {
        let newOverall = (parseFloat(grades[subj].midterm.total) + parseFloat(grades[subj].finals.total)) / 2;
        grades[subj].overall = newOverall.toFixed(2);
        currentScore = newOverall;
      } else if (grades[subj] && grades[subj].midterm) {
        currentScore = parseFloat(grades[subj].midterm.total);
      }

      if (currentScore > 0) {
        let rounded = Math.round(currentScore);
        let numGrade = "5.00";
        if (rounded >= 97) numGrade = "1.00"; else if (rounded >= 94) numGrade = "1.25";
        else if (rounded >= 91) numGrade = "1.50"; else if (rounded >= 88) numGrade = "1.75";
        else if (rounded >= 85) numGrade = "2.00"; else if (rounded >= 82) numGrade = "2.25";
        else if (rounded >= 79) numGrade = "2.50"; else if (rounded >= 76) numGrade = "2.75";
        else if (rounded >= 75) numGrade = "3.00";
        grades[subj].projectedRating = numGrade;
      }
    });

    return { success: true, grades: grades };

  } catch (e) {
    return { error: e.toString() };
  }
}

// ------------------------------------------------------------------
// LAZY ENDPOINT 4: Projects Panel
// ------------------------------------------------------------------
function getProjectData(studentNo, section, allowedCodes) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    if (!section || !allowedCodes || allowedCodes.length === 0) {
      const student = getStudentRecordHelper(studentNo, ss);
      if (!student) return { error: "Account not found." };
      section      = student.section;
      allowedCodes = getAllowedCodes(section, ss);
    }

    const targetStudent = String(studentNo).toUpperCase().trim();

    // Build name map for member display
    const infoSheet = ss.getSheetByName("Student Information");
    let nameMap = {};
    if (infoSheet) {
      const infoData = infoSheet.getDataRange().getValues();
      for (let i = 1; i < infoData.length; i++) {
        nameMap[String(infoData[i][0]).trim()] = String(infoData[i][1]).trim();
      }
    }

    let userProjects  = fetchUserProjects(ss, targetStudent, nameMap);
    let pendingEvals  = fetchPendingEvals(ss, targetStudent, nameMap);

    // Project templates
    let projectTemplates = [];
    const activeSettings = getActiveSystemSettings();
    const templateSheet  = ss.getSheetByName("Project Templates");
    if (templateSheet && activeSettings.ay && activeSettings.semester) {
      const tData = templateSheet.getDataRange().getValues();
      for (let i = 1; i < tData.length; i++) {
        let tAY   = String(tData[i][0]).trim();
        let tSem  = String(tData[i][1]).trim();
        let tSubj = String(tData[i][2]).toUpperCase().trim();
        if (tAY === activeSettings.ay && tSem === activeSettings.semester && allowedCodes.includes(tSubj)) {
          projectTemplates.push({
            subject: tSubj,
            title: String(tData[i][3]).trim(),
            url:   String(tData[i][4]).trim()
          });
        }
      }
    }

    // Subject list for the project submission dropdown
    let subjectList = allowedCodes;

    return {
      success: true,
      projects:  userProjects,
      pendingEvals: pendingEvals,
      templates: projectTemplates,
      subjectList: subjectList
    };

  } catch (e) {
    return { error: e.toString() };
  }
}

// ------------------------------------------------------------------
// SHARED INTERNAL HELPERS
// ------------------------------------------------------------------

function getStudentRecordHelper(studentNo, ss) {
  const infoSheet = ss.getSheetByName("Student Information");
  if (!infoSheet) return null;
  const data        = infoSheet.getDataRange().getValues();
  const displayData = infoSheet.getDataRange().getDisplayValues(); // single bulk read
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim() === String(studentNo).trim()) {
      let course = String(data[i][3]).toUpperCase().trim();
      let yrSec  = String(displayData[i][4]).toUpperCase().trim(); // O(1) — no API round-trip
      return {
        name: String(data[i][1]).toUpperCase(),
        course: course, yrSec: yrSec,
        section: `${course} ${yrSec}`,
        studentNo: String(data[i][0]).trim(),
        avatarBase64: String(data[i][6]).trim()
      };
    }
  }
  return null;
}

function getAllowedCodes(section, ss) {
  const subjSheet = ss.getSheetByName("Subjects");
  let codes = [];
  if (subjSheet) {
    const subjData = subjSheet.getDataRange().getValues();
    for (let i = 1; i < subjData.length; i++) {
      if (String(subjData[i][0]).toUpperCase().trim() === section)
        codes.push(String(subjData[i][1]).toUpperCase().trim());
    }
  }
  return codes;
}

function getSharedSupervisionList(ss) {
  const sheet = ss.getSheetByName("Settings");
  let list = [];
  if (sheet) {
    const data = sheet.getDataRange().getValues();
    for (let i = 0; i < data.length; i++) {
      let val = String(data[i][2] || "").trim();
      if (val !== "" && val.toLowerCase() !== "supervised" && val.toLowerCase() !== "student no") list.push(val);
    }
  }
  return list;
}

function getStudentSectionHelper(studentNo, ss) {
  const infoSheet = ss.getSheetByName("Student Information");
  if (!infoSheet) return "";
  const data        = infoSheet.getDataRange().getValues();
  const displayData = infoSheet.getDataRange().getDisplayValues(); // single bulk read
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim() === String(studentNo).trim()) {
      let course = String(data[i][3]).toUpperCase().trim();
      let yrSec  = String(displayData[i][4]).toUpperCase().trim(); // O(1) — no API round-trip
      return `${course} ${yrSec}`;
    }
  }
  return "";
}

function getActiveExamStatusHelper(studentNo, section, examName, ss) {
  let baseExamName = String(examName).replace(/\s*(ABSENT|RETAKE|MISSED|ERROR)$/i, "").trim();
  let sheet = ss.getSheetByName(baseExamName) || ss.getSheetByName(examName);
  if (!sheet) return "ACTIVE";
  let lastRow = sheet.getLastRow();
  if (lastRow < 5) return "ACTIVE";

  const schedData = sheet.getRange(5, 2, lastRow - 4, 4).getValues();
  const now = new Date();
  let activeStatus = "ACTIVE";

  for (let r = 0; r < schedData.length; r++) {
    const rowSec    = String(schedData[r][0]).toUpperCase().trim();
    const rowStart  = schedData[r][1] instanceof Date ? schedData[r][1] : null;
    const rowEnd    = schedData[r][2] instanceof Date ? schedData[r][2] : null;
    const rowStatus = String(schedData[r][3]).toUpperCase().trim();
    if (rowSec === "ALL" || rowSec === section || rowSec === String(studentNo).toUpperCase().trim()) {
      if (rowStatus !== "CLOSED" && rowStatus !== "HIDDEN") {
        if (!rowStart || !rowEnd || (now >= rowStart && now <= rowEnd)) { activeStatus = rowStatus; break; }
      }
    }
  }
  return activeStatus;
}