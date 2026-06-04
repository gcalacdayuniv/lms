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
    //    getCalculatedAttendance() is called independently here (bootstrap call);
    //    this execution never shares a call stack with getGradeData. No reuse possible.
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

    // FIX 4: Read attendance once here, before grade computation.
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

/**
 * generateWebGradeReport(payload)
 * Returns a JSON grade summary for the Lecturer Portal dashboard.
 * Strictly scoped to the lecturer's assigned sections and subjects
 * for the given A.Y. and Semester.
 *
 * payload: { empNo, ay, semester }
 * returns: { success: true, grades: [ { sno, name, section, subject,
 *            midterm, finals, overall, rating, absences, breakdown } ] }
 */
function generateWebGradeReport(payload) {
    const { empNo, ay, semester } = payload;
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const lecSheet = ss.getSheetByName("Lecturers");

    // ── 1. Security Matrix ────────────────────────────────────────────────────
    const assignments   = getLecturerAssignments(lecSheet, empNo, ay, semester);
    const allowedSubjects = [...new Set(assignments.map(a => a.subject))];
    let   allowedSections = [];
    assignments.forEach(a => allowedSections.push(...a.sections));
    allowedSections = [...new Set(allowedSections)];

    if (allowedSubjects.length === 0) {
        return { success: false, error: "No active assignments found for this term." };
    }

    // ── 2. Build Student Roster (only allowed sections) ───────────────────────
    const infoSheet   = ss.getSheetByName("Student Information");
    if (!infoSheet) return { success: false, error: "Student Information sheet missing." };

    const infoData    = infoSheet.getDataRange().getValues();
    const dispData    = infoSheet.getDataRange().getDisplayValues();
    let students = {};

    for (let i = 1; i < infoData.length; i++) {
        let sno    = String(infoData[i][0]).trim();
        if (!sno) continue;
        let course = String(infoData[i][3]).toUpperCase().trim();
        let yrSec  = String(dispData[i][4]).toUpperCase().trim();
        let section = `${course} ${yrSec}`;
        if (!allowedSections.includes(section)) continue;

        // Only include subjects this lecturer teaches in this section
        let subjectsForSection = assignments
            .filter(a => a.sections.includes(section))
            .map(a => a.subject);

        students[sno] = {
            name:     String(infoData[i][1]).toUpperCase().trim(),
            section:  section,
            subjects: [...new Set(subjectsForSection)]
        };
    }

    // ── 3. Load Exam Masterlist (AY + Semester filtered) ──────────────────────
    let masterlist = {};
    const masterSheet = ss.getSheetByName("Exam Masterlist");
    if (masterSheet) {
        const mData = masterSheet.getDataRange().getValues();
        const idx   = getTermIndices(mData[0]);
        for (let i = 1; i < mData.length; i++) {
            if (idx.ay  > -1 && String(mData[i][idx.ay]).trim()  !== ay)       continue;
            if (idx.sem > -1 && String(mData[i][idx.sem]).trim() !== semester) continue;
            let sec      = String(mData[i][0]).toUpperCase().trim();
            let subj     = String(mData[i][1]).toUpperCase().trim();
            let term     = normalizeAcademicTerm(mData[i][2]);
            let baseName = String(mData[i][3]).toUpperCase().trim();
            if (!term || !baseName) continue;
            if (!masterlist[sec])           masterlist[sec]        = {};
            if (!masterlist[sec][subj])     masterlist[sec][subj]  = { midterm: [], finals: [] };
            masterlist[sec][subj][term].push(baseName);
        }
    }

    // ── 4. Load Submissions (AY + Semester filtered) ──────────────────────────
    let quizzes = {};
    const subSheet = ss.getSheetByName("Submissions");
    if (subSheet) {
        const subData = subSheet.getDataRange().getValues();
        const idx     = getTermIndices(subData[0]);
        for (let i = 1; i < subData.length; i++) {
            if (idx.ay  > -1 && String(subData[i][idx.ay]).trim()  !== ay)       continue;
            if (idx.sem > -1 && String(subData[i][idx.sem]).trim() !== semester) continue;
            let sno      = String(subData[i][2]).trim();
            if (!students[sno]) continue;
            let type     = String(subData[i][9]).toUpperCase().trim();
            if (type === "AUTOSAVE") continue;
            let examName = String(subData[i][12]).toUpperCase().trim();
            let pct      = parseFloat(String(subData[i][10]).replace('%','')) || 0;

            let isRetake          = examName.endsWith("RETAKE") || type === "RETAKE";
            let isMissed          = examName.endsWith("MISSED") || type === "MISSED";
            let isManualVoid      = (type === "ABSENT");
            let isAbsentPenalized = examName.endsWith("ABSENT") && !isManualVoid;

            if (isRetake || isMissed)  pct = Math.max(0, pct - 5);
            if (isAbsentPenalized)     pct = Math.max(0, pct - 15);
            if (isManualVoid)          pct = 0;

            let term = normalizeAcademicTerm(examName);
            let subj = students[sno].subjects.find(s => examName.startsWith(s));
            if (!subj || !term) continue;

            let baseExamName = examName.replace(/\s*(ABSENT|RETAKE|MISSED|ERROR)$/i, "").trim();
            if (!quizzes[sno])         quizzes[sno]        = {};
            if (!quizzes[sno][subj])   quizzes[sno][subj]  = {};
            quizzes[sno][subj][baseExamName] = { pct, term };
        }
    }

    // ── 5. Load Major Exams ───────────────────────────────────────────────────
    let majors = {};
    const majSheet = ss.getSheetByName("Major Exams");
    if (majSheet) {
        const majData = majSheet.getDataRange().getValues();
        for (let i = 1; i < majData.length; i++) {
            let sno  = String(majData[i][0]).trim();
            if (!students[sno]) continue;
            let subj = String(majData[i][1]).toUpperCase().trim();
            let term = normalizeAcademicTerm(majData[i][2]);
            let pct  = ((parseFloat(majData[i][3]) || 0) / (parseFloat(majData[i][4]) || 1)) * 100;
            pct = (pct * 0.60) + 40;
            if (!term) continue;
            if (!majors[sno])        majors[sno]        = {};
            if (!majors[sno][subj])  majors[sno][subj]  = {};
            majors[sno][subj][term] = pct;
        }
    }

    // ── 6. Load PAC ───────────────────────────────────────────────────────────
    let pacs = {};
    const pacSheet = ss.getSheetByName("PAC");
    if (pacSheet) {
        const pacData = pacSheet.getDataRange().getValues();
        for (let i = 1; i < pacData.length; i++) {
            let sno  = String(pacData[i][0]).trim();
            if (!students[sno]) continue;
            let subj = String(pacData[i][1]).toUpperCase().trim();
            let term = normalizeAcademicTerm(pacData[i][2]);
            if (!term) continue;
            if (!pacs[sno])        pacs[sno]        = {};
            if (!pacs[sno][subj])  pacs[sno][subj]  = {};
            pacs[sno][subj][term] = {
                part: parseFloat(pacData[i][3]) || 0,
                cond: parseFloat(pacData[i][5]) || 0
            };
        }
    }

    // ── 7. Load Project Grades ────────────────────────────────────────────────
    let projectGrades = {};
    const projSheet = ss.getSheetByName("Projects");
    const peerSheet = ss.getSheetByName("Peer Evaluations");
    if (projSheet) {
        const pData    = projSheet.getDataRange().getValues();
        const peerData = peerSheet ? peerSheet.getDataRange().getValues() : [];

        // Pre-index peer ratings for O(1) lookup
        const peerIndex = new Map();
        for (let r = 1; r < peerData.length; r++) {
            if (String(peerData[r][5]) !== "COMPLETED") continue;
            const title  = peerData[r][1];
            const target = String(peerData[r][3]).trim().toUpperCase();
            const rating = parseFloat(peerData[r][4]);
            if (!peerIndex.has(title)) peerIndex.set(title, new Map());
            if (!peerIndex.get(title).has(target)) peerIndex.get(title).set(target, []);
            peerIndex.get(title).get(target).push(rating);
        }

        for (let i = 1; i < pData.length; i++) {
            let membersStr = String(pData[i][6]).toUpperCase();
            let groupGrade = String(pData[i][8]).trim();
            let subj       = String(pData[i][9]).toUpperCase().trim();
            let term       = normalizeAcademicTerm(pData[i][3]);
            let category   = String(pData[i][4]).toUpperCase().trim();
            if (groupGrade === "PENDING" || groupGrade === "" || !term) continue;
            if (!allowedSubjects.includes(subj)) continue;

            let projWeight = parseFloat(pData[i][12]) || 100;
            let peerWeight = parseFloat(pData[i][13]) || 0;
            let baseScore  = parseFloat(pData[i][14]) || 0;
            let title      = pData[i][1];

            for (let sno in students) {
                if (!membersStr.includes(sno)) continue;
                const peerRatings = (peerIndex.has(title) && peerIndex.get(title).has(sno))
                    ? peerIndex.get(title).get(sno) : [];
                let finalGrade = computeProjectFinalGrade(parseFloat(groupGrade), peerRatings, projWeight, peerWeight, baseScore);

                if (!projectGrades[sno])         projectGrades[sno]        = {};
                if (!projectGrades[sno][subj])   projectGrades[sno][subj]  = {};
                if (!projectGrades[sno][subj][term]) projectGrades[sno][subj][term] = { quizzes: [], majors: [] };

                if (category === "CAPSTONE" || category === "PROJECT") {
                    projectGrades[sno][subj][term].majors.push(finalGrade);
                } else {
                    projectGrades[sno][subj][term].quizzes.push(finalGrade);
                }
            }
        }
    }

    // ── 8. Load Attendance (single pass) ─────────────────────────────────────
    const liveAtt = getCalculatedAttendance(ss);

    // ── 9. Compute & Build Output ─────────────────────────────────────────────
    let output = [];

    for (let sno in students) {
        let st = students[sno];

        st.subjects.forEach(subj => {
            let termsTotal  = [];
            let breakdown   = {};
            let totalAbsences = 0;

            ['midterm', 'finals'].forEach(term => {
                // -- Quiz Average --
                let termQuizzes = [];
                let reqList = [];
                if (masterlist[st.section] && masterlist[st.section][subj] && masterlist[st.section][subj][term])
                    reqList = reqList.concat(masterlist[st.section][subj][term]);
                if (masterlist["ALL"] && masterlist["ALL"][subj] && masterlist["ALL"][subj][term])
                    reqList = reqList.concat(masterlist["ALL"][subj][term]);

                if (reqList.length === 0) {
                    if (quizzes[sno] && quizzes[sno][subj]) {
                        for (let b in quizzes[sno][subj]) {
                            if (quizzes[sno][subj][b].term === term)
                                termQuizzes.push(quizzes[sno][subj][b].pct);
                        }
                    }
                } else {
                    reqList.forEach(b => {
                        termQuizzes.push(
                            (quizzes[sno] && quizzes[sno][subj] && quizzes[sno][subj][b])
                                ? quizzes[sno][subj][b].pct : 0
                        );
                    });
                }

                if (projectGrades[sno] && projectGrades[sno][subj] && projectGrades[sno][subj][term])
                    termQuizzes = termQuizzes.concat(projectGrades[sno][subj][term].quizzes);

                let quizAvg = termQuizzes.length > 0
                    ? termQuizzes.reduce((a, b) => a + b, 0) / termQuizzes.length
                    : 75;

                // -- Major Average --
                let termMajors = [];
                if (majors[sno] && majors[sno][subj] && majors[sno][subj][term])
                    termMajors.push(majors[sno][subj][term]);
                if (projectGrades[sno] && projectGrades[sno][subj] && projectGrades[sno][subj][term])
                    termMajors = termMajors.concat(projectGrades[sno][subj][term].majors);
                if (termMajors.length === 0) termMajors.push(75);
                let majorGrade = termMajors.reduce((a, b) => a + b, 0) / termMajors.length;

                // -- PAC --
                let partGrade = 0, condGrade = 0;
                if (pacs[sno] && pacs[sno][subj] && pacs[sno][subj][term]) {
                    partGrade = pacs[sno][subj][term].part;
                    condGrade = pacs[sno][subj][term].cond;
                }

                // -- Attendance --
                let attGrade = 100;
                let absCount = 0;
                if (liveAtt[sno] && liveAtt[sno][subj] && liveAtt[sno][subj][term]) {
                    let ad = liveAtt[sno][subj][term];
                    if (ad.total > 0) attGrade = (ad.present / ad.total) * 100;
                    absCount = ad.logs.filter(l => String(l.status).toUpperCase() === "ABSENT").length;
                    totalAbsences += absCount;
                }

                let termTotal = (majorGrade * 0.40) + (quizAvg * 0.25) + (partGrade * 0.20) + (attGrade * 0.10) + (condGrade * 0.05);
                termsTotal.push(termTotal);

                breakdown[term] = {
                    quizAvg:  quizAvg.toFixed(2),
                    major:    majorGrade.toFixed(2),
                    part:     partGrade.toFixed(2),
                    att:      attGrade.toFixed(2),
                    cond:     condGrade.toFixed(2),
                    total:    termTotal.toFixed(2)
                };
            });

            let overall  = ((termsTotal[0] || 0) + (termsTotal[1] || 0)) / 2;
            let rounded  = Math.round(overall);
            let rating   = "5.00";
            if      (rounded >= 97) rating = "1.00";
            else if (rounded >= 94) rating = "1.25";
            else if (rounded >= 91) rating = "1.50";
            else if (rounded >= 88) rating = "1.75";
            else if (rounded >= 85) rating = "2.00";
            else if (rounded >= 82) rating = "2.25";
            else if (rounded >= 79) rating = "2.50";
            else if (rounded >= 76) rating = "2.75";
            else if (rounded >= 75) rating = "3.00";

            output.push({
                sno:      sno,
                name:     st.name,
                section:  st.section,
                subject:  subj,
                midterm:  breakdown.midterm ? breakdown.midterm.total : "0.00",
                finals:   breakdown.finals  ? breakdown.finals.total  : "0.00",
                overall:  overall.toFixed(2),
                rating:   rating,
                absences: totalAbsences,
                breakdown: breakdown
            });
        });
    }

    return { success: true, grades: output };
}

/**
 * getLecturerStudentDetails(payload)
 * Returns per-term quiz, major exam, and attendance breakdown for a single
 * student, scoped to the lecturer's assigned subjects.
 *
 * payload: { sno, subject, term, section }
 * returns: { success: true, details: { quizzes, majors, attendance } }
 */
function getLecturerStudentDetails(payload) {
    const { sno, subject, term, section } = payload;
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    let details = { quizzes: [], majors: [], attendance: [] };

    // ── 1. Quizzes from Submissions ───────────────────────────────────────────
    const subSheet = ss.getSheetByName("Submissions");
    if (subSheet) {
        const subData = subSheet.getDataRange().getValues();
        const idx     = getTermIndices(subData[0]);

        for (let i = 1; i < subData.length; i++) {
            if (String(subData[i][2]).trim() !== String(sno).trim()) continue;
            let type     = String(subData[i][9]).toUpperCase().trim();
            if (type === "AUTOSAVE") continue;

            let examName = String(subData[i][12]).toUpperCase().trim();
            let examTerm = normalizeAcademicTerm(examName);
            if (examTerm !== term) continue;

            // Must belong to the requested subject
            if (!examName.startsWith(String(subject).toUpperCase().trim())) continue;

            let pct      = parseFloat(String(subData[i][10]).replace('%', '')) || 0;
            let rawScore = String(subData[i][6]) || "0";
            let total    = String(subData[i][8]) || "0";

            let isRetake          = examName.endsWith("RETAKE") || type === "RETAKE";
            let isMissed          = examName.endsWith("MISSED") || type === "MISSED";
            let isManualVoid      = (type === "ABSENT");
            let isAbsentPenalized = examName.endsWith("ABSENT") && !isManualVoid;
            let isError           = examName.endsWith("ERROR")  || type === "ERROR";

            if (isRetake || isMissed)  pct = Math.max(0, pct - 5);
            if (isAbsentPenalized)     pct = Math.max(0, pct - 15);
            if (isManualVoid)          pct = 0;

            // Build a clean display name (strip subject prefix and suffix flags)
            let cleanName = examName
                .replace(String(subject).toUpperCase().trim() + " - ", "")
                .replace(String(subject).toUpperCase().trim() + " ", "")
                .replace(/\s*(ABSENT|RETAKE|MISSED|ERROR)$/i, "")
                .trim();

            if (isRetake)          cleanName += " RETAKE (-5% Penalty)";
            else if (isMissed)     cleanName += " MISSED (-5% Penalty)";
            else if (isAbsentPenalized) cleanName += " ABSENT (-15% Penalty)";
            else if (isManualVoid) cleanName += " (VOIDED - ABSENT)";
            else if (isError)      cleanName += " (Error Retake)";

            details.quizzes.push({
                name: cleanName,
                raw:  `${rawScore}/${total}`,
                pct:  pct,
                term: term
            });
        }
    }

    // ── 2. Project grades injected into quiz/major buckets ────────────────────
    const projSheet = ss.getSheetByName("Projects");
    const peerSheet = ss.getSheetByName("Peer Evaluations");
    if (projSheet) {
        const pData    = projSheet.getDataRange().getValues();
        const peerData = peerSheet ? peerSheet.getDataRange().getValues() : [];
        const targetSno = String(sno).toUpperCase().trim();

        for (let i = 1; i < pData.length; i++) {
            let membersStr = String(pData[i][6]).toUpperCase();
            if (!membersStr.includes(targetSno)) continue;

            let groupGrade = String(pData[i][8]).trim();
            let pSubj      = String(pData[i][9]).toUpperCase().trim();
            let pTerm      = normalizeAcademicTerm(pData[i][3]);
            let category   = String(pData[i][4]).toUpperCase().trim();
            let title      = pData[i][1];

            if (groupGrade === "PENDING" || groupGrade === "" || !pTerm) continue;
            if (pSubj !== String(subject).toUpperCase().trim()) continue;
            if (pTerm !== term) continue;

            let projWeight = parseFloat(pData[i][12]) || 100;
            let peerWeight = parseFloat(pData[i][13]) || 0;
            let baseScore  = parseFloat(pData[i][14]) || 0;

            // Collect peer ratings for this student
            let peerRatings = [];
            for (let r = 1; r < peerData.length; r++) {
                if (peerData[r][1] === title &&
                    String(peerData[r][3]).trim().toUpperCase() === targetSno &&
                    String(peerData[r][5]) === "COMPLETED") {
                    peerRatings.push(parseFloat(peerData[r][4]));
                }
            }

            let finalGrade = computeProjectFinalGrade(
                parseFloat(groupGrade), peerRatings, projWeight, peerWeight, baseScore
            );

            let peerAvgDisplay = peerRatings.length > 0
                ? (peerRatings.reduce((a, b) => a + b, 0) / peerRatings.length).toFixed(1)
                : null;
            let labelSuffix = peerAvgDisplay
                ? ` (Project: ${groupGrade}, Peer: ${peerAvgDisplay}/10)`
                : "";

            let record = {
                name: title + labelSuffix,
                raw:  `${finalGrade.toFixed(1)}/100`,
                pct:  finalGrade,
                term: term
            };

            if (category === "CAPSTONE" || category === "PROJECT") {
                details.majors.push(record);
            } else {
                details.quizzes.push(record);
            }
        }
    }

    // ── 3. Major Exams ────────────────────────────────────────────────────────
    const majSheet = ss.getSheetByName("Major Exams");
    if (majSheet) {
        const majData = majSheet.getDataRange().getValues();
        for (let i = 1; i < majData.length; i++) {
            if (String(majData[i][0]).trim() !== String(sno).trim()) continue;
            let mSubj = String(majData[i][1]).toUpperCase().trim();
            let mTerm = normalizeAcademicTerm(majData[i][2]);
            if (mSubj !== String(subject).toUpperCase().trim()) continue;
            if (mTerm !== term) continue;

            let score = parseFloat(majData[i][3]) || 0;
            let total = parseFloat(majData[i][4]) || 1;
            let rawPct = (score / total) * 100;
            let pct    = (rawPct * 0.60) + 40;

            details.majors.push({
                name: `${term.toUpperCase()} MAJOR EXAM`,
                raw:  `${score}/${total}`,
                pct:  pct,
                term: term
            });
        }
    }

    // ── 4. Attendance Logs ────────────────────────────────────────────────────
    const liveAtt = getCalculatedAttendance(ss);
    if (liveAtt[sno] && liveAtt[sno][subject] && liveAtt[sno][subject][term]) {
        details.attendance = liveAtt[sno][subject][term].logs;
    }

    return { success: true, details: details };
}