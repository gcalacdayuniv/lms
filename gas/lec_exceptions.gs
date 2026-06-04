// ==========================================
// 3. EXCEPTION REPORT
// ==========================================

function generateWebExceptionReport(payload) {
    const { empNo, ay, semester } = payload;
    const ss  = SpreadsheetApp.getActiveSpreadsheet();
    const now = new Date();
    const lecSheet = ss.getSheetByName("Lecturers");
    
    // STRICT ROUTING
    let assignments = getLecturerAssignments(lecSheet, empNo, ay, semester);
    let allowedSections = [];
    assignments.forEach(a => allowedSections.push(...a.sections));
    allowedSections = [...new Set(allowedSections)];
    let allowedSubjects = [...new Set(assignments.map(a => a.subject))];

    // ── PASS 1: single sweep of all allowed quiz sheets ───────────────────────
    // Builds two structures in one pass — all subsequent lookups are O(1) Set/Map
    // with zero additional I/O, avoiding the 524 timeout.
    //
    //   openTargets  — Set<"SHEETNAME_UPPER||TARGET_UPPER">
    //                  Any schedule row whose window includes `now` AND whose
    //                  status means the student still has access (OPEN or RETAKE).
    //                  TARGET can be a section, a student SNO, or "ALL".
    //
    //   examDates    — Map  sheetNameUpper -> { targetUpper: Date }
    //                  First OPEN start-date per target (for absence correlation).
    //
    //   schedCache   — Map  sheetName (original case) -> raw row arrays
    //                  Reused by the SCHED block so ss.getSheets() is only
    //                  iterated once.
    // ─────────────────────────────────────────────────────────────────────────

    // No status filtering — any schedule row whose time window covers `now`
    // means the student still has access, regardless of what the status label is.

    let openTargets = new Set();
    let examDates   = {};
    let schedCache  = {};

    ss.getSheets().forEach(sheet => {
        let sName   = sheet.getName();
        let sNameUp = sName.toUpperCase().trim();
        if (!allowedSubjects.some(subj => sNameUp.startsWith(subj))) return;
        if (sheet.getLastRow() < 5) return;

        // Read cols A–E (Schedule ID, Target, Start, End, Status)
        let schedData = sheet.getRange(5, 1, sheet.getLastRow() - 4, 5).getValues();
        schedCache[sName] = schedData;

        if (!examDates[sNameUp]) examDates[sNameUp] = {};

        schedData.forEach(r => {
            let target = String(r[1]).toUpperCase().trim(); if (!target) return;
            let start  = r[2] instanceof Date ? r[2] : new Date(r[2]);
            let end    = r[3] instanceof Date ? r[3] : new Date(r[3]);
            let status = String(r[4]).toUpperCase().trim();

            // Track first start-date per target for absence-day matching
            // (kept for any non-empty status so absence correlation still works)
            if (!isNaN(start.getTime())) {
                if (!examDates[sNameUp][target]) examDates[sNameUp][target] = start;
            }

            // A row is "currently active" purely by its time window.
            // Status label is irrelevant — if now falls inside start→end,
            // the student has access and must not appear in the exception report.
            if (!isNaN(start.getTime()) && !isNaN(end.getTime()) &&
                now >= start && now <= end) {
                openTargets.add(sNameUp + "||" + target);
            }
        });
    });

    // O(1) guard — is any active window open for this student on this quiz?
    function isCurrentlyActive(baseName, sno, section) {
        let b = baseName.toUpperCase().trim();
        return openTargets.has(b + "||" + sno.toUpperCase().trim())      ||
               openTargets.has(b + "||" + section.toUpperCase().trim())  ||
               openTargets.has(b + "||ALL");
    }

    // First OPEN start-date for a quiz / section (for absence correlation)
    function getExamDate(baseName, section) {
        let d = examDates[baseName.toUpperCase().trim()];
        if (!d) return null;
        return d[section.toUpperCase().trim()] || d["ALL"] || null;
    }

    // ── Load flat data sheets ─────────────────────────────────────────────────
    let students = {};
    const infoSheet = ss.getSheetByName("Student Information");
    if (infoSheet) {
        let sData       = infoSheet.getDataRange().getValues();
        let displayData = infoSheet.getDataRange().getDisplayValues();
        for (let i = 1; i < sData.length; i++) {
            let sno = String(sData[i][0]).trim(); if (!sno) continue;
            let course  = String(sData[i][3]).toUpperCase().trim();
            let yrSec   = String(displayData[i][4]).toUpperCase().trim(); 
            let section = `${course} ${yrSec}`;
            if (allowedSections.includes(section)) {
                students[sno] = {
                    name:     String(sData[i][1]).toUpperCase(),
                    section:  section,
                    subjects: assignments.filter(a => a.sections.includes(section)).map(a => a.subject)
                };
            }
        }
    }
    
    let requiredExams = {}; 
    const masterSheet = ss.getSheetByName("Exam Masterlist");
    if (masterSheet) {
        let data = masterSheet.getDataRange().getValues();
        let idx  = getTermIndices(data[0]);
        for (let i = 1; i < data.length; i++) {
            if (idx.ay  > -1 && String(data[i][idx.ay]).trim()  !== ay)       continue;
            if (idx.sem > -1 && String(data[i][idx.sem]).trim() !== semester) continue;
            let sec      = String(data[i][0]).toUpperCase().trim();
            let subj     = String(data[i][1]).toUpperCase().trim();
            let baseName = String(data[i][3]).toUpperCase().trim();
            if (!requiredExams[sec])       requiredExams[sec]       = {};
            if (!requiredExams[sec][subj]) requiredExams[sec][subj] = [];
            requiredExams[sec][subj].push(baseName);
        }
    }
    
    let studentSubmissions = {}; 
    const subSheet = ss.getSheetByName("Submissions");
    if (subSheet) {
        let data = subSheet.getDataRange().getValues();
        let idx  = getTermIndices(data[0]);
        for (let i = 1; i < data.length; i++) {
            if (idx.ay  > -1 && String(data[i][idx.ay]).trim()  !== ay)       continue;
            if (idx.sem > -1 && String(data[i][idx.sem]).trim() !== semester) continue;
            let sno      = String(data[i][2]).trim();
            let type     = String(data[i][9]).trim();
            let examName = String(data[i][12]).toUpperCase().trim();
            // Strip any suffix to get the base sheet name
            let baseName = examName.replace(/\s*(ABSENT|RETAKE|MISSED|ERROR)$/i, "").trim();
            if (type.toUpperCase() === "AUTOSAVE") continue;
            if (!studentSubmissions[sno]) studentSubmissions[sno] = {};
            studentSubmissions[sno][baseName] = {
                type: type.toUpperCase(), examName: examName,
                displayScore: `${data[i][6]}/${data[i][8]}`
            };
        }
    }

    let absencesByStudent = {};
    const attSheet = ss.getSheetByName("Attendance Log");
    if (attSheet) {
        let attData = attSheet.getDataRange().getValues();
        let idx     = getTermIndices(attData[0]);
        for (let i = 1; i < attData.length; i++) {
            if (idx.ay  > -1 && String(attData[i][idx.ay]).trim()  !== ay)       continue;
            if (idx.sem > -1 && String(attData[i][idx.sem]).trim() !== semester) continue;
            let attDate = new Date(attData[i][0]);
            let sno     = String(attData[i][1]).trim();
            let subj    = String(attData[i][4]).toUpperCase().trim();
            let status  = String(attData[i][6]).toUpperCase().trim();
            if (status === "ABSENT" && !isNaN(attDate.getTime())) {
                if (!absencesByStudent[sno])       absencesByStudent[sno]       = {};
                if (!absencesByStudent[sno][subj]) absencesByStudent[sno][subj] = [];
                absencesByStudent[sno][subj].push(attDate);
            }
        }
    }

    let examLogins = {};
    const logSheet = ss.getSheetByName("Login Logs"); 
    if (logSheet) {
        let logData = logSheet.getDataRange().getValues();
        for (let i = 1; i < logData.length; i++) {
            let rowText   = logData[i].join(" ").toUpperCase();
            let sno1      = String(logData[i][0]).trim();
            let sno2      = String(logData[i][1]).trim();
            let sno3      = String(logData[i][2]).trim();
            let targetSno = students[sno1] ? sno1 : (students[sno2] ? sno2 : (students[sno3] ? sno3 : null));
            if (targetSno) {
                if (!examLogins[targetSno]) examLogins[targetSno] = "";
                examLogins[targetSno] += rowText + " || "; 
            }
        }
    }

    // ── PASS 2: per-student exception classification (pure in-memory) ─────────
    let exceptions = [];
    
    for (let sno in students) {
        let st = students[sno];
        let expectedBaseNames = new Set();
        
        st.subjects.forEach(subj => {
            let reqs = [];
            if (requiredExams[st.section] && requiredExams[st.section][subj])
                reqs = reqs.concat(requiredExams[st.section][subj]);
            if (requiredExams["ALL"] && requiredExams["ALL"][subj])
                reqs = reqs.concat(requiredExams["ALL"][subj]);
            reqs.forEach(r => expectedBaseNames.add(r));
        });

        let submittedBaseNames = new Set();
        if (studentSubmissions[sno])
            Object.keys(studentSubmissions[sno]).forEach(b => submittedBaseNames.add(b));
        let allBaseNamesToEvaluate = new Set([...expectedBaseNames, ...submittedBaseNames]);

        allBaseNamesToEvaluate.forEach(baseName => {
            // ── GUARD: skip if the quiz is currently active for this student ──
            // Covers OPEN windows (first attempt) and RETAKE windows
            // (lecturer-granted second chance). Either way, no exception yet.
            if (isCurrentlyActive(baseName, sno, st.section)) return;

            let subState       = studentSubmissions[sno] && studentSubmissions[sno][baseName];
            let exceptionType  = null;
            let details        = "";
            let actualExamName = baseName;

            if (!subState && expectedBaseNames.has(baseName)) {
                // No submission — classify by attendance and login logs
                let examStart          = getExamDate(baseName, st.section);
                let wasAbsentOnExamDay = false;
                
                if (examStart && absencesByStudent[sno] && absencesByStudent[sno][st.subjects[0]]) {
                    for (let aDate of absencesByStudent[sno][st.subjects[0]]) {
                        if (aDate.getFullYear() === examStart.getFullYear() &&
                            aDate.getMonth()    === examStart.getMonth()    &&
                            aDate.getDate()     === examStart.getDate()) {
                            wasAbsentOnExamDay = true; break;
                        }
                    }
                }

                let attemptedLogin = examLogins[sno] && examLogins[sno].includes(baseName);

                if (wasAbsentOnExamDay)  { exceptionType = "ABSENT";    details = "Verified Absent on Scheduled Exam Date"; }
                else if (attemptedLogin) { exceptionType = "ABANDONED"; details = "Logged in / Started Exam, but did not submit"; }
                else                     { exceptionType = "MISSED";    details = "No Submission (Unexcused)"; }

            } else if (subState && subState.type === "VIOLATION") {
                exceptionType = "VIOLATION"; details = `Score: ${subState.displayScore}`; actualExamName = subState.examName;
            } else if (subState && subState.type === "ABSENT") {
                exceptionType = "ABSENT"; details = "Manually Voided / Marked Absent"; actualExamName = subState.examName;
            }

            if (exceptionType) {
                exceptions.push({
                    quizName: actualExamName, id: "", target: sno, name: st.name,
                    section: st.section, status: exceptionType, date: details, source: "LOGIC"
                });
            }
        });
    }

    // ── SCHED BLOCK: explicit schedule rows flagged MISSED / ABSENT / RETAKE ──
    // schedCache was populated in Pass 1 — no additional I/O.
    // Skip any row whose window is still currently active.
    const SCHED_EXCEPTION_STATUSES = ["MISSED", "ABSENT", "RETAKE"]; 

    for (let sName in schedCache) {
        let sNameUp = sName.toUpperCase().trim();
        if (!allowedSubjects.some(subj => sNameUp.startsWith(subj))) continue;

        schedCache[sName].forEach(r => {
            let status    = String(r[4]).trim().toUpperCase();
            let rowTarget = String(r[1]).toUpperCase().trim();
            if (!SCHED_EXCEPTION_STATUSES.includes(status)) return;
            if (!allowedSections.includes(rowTarget))        return;

            // Skip if this specific schedule row's window is still active now
            let rowStart = r[2] instanceof Date ? r[2] : new Date(r[2]);
            let rowEnd   = r[3] instanceof Date ? r[3] : new Date(r[3]);
            if (!isNaN(rowStart.getTime()) && !isNaN(rowEnd.getTime()) &&
                now >= rowStart && now <= rowEnd) return;

            exceptions.push({
                quizName: sName,
                id:       r[0],
                target:   r[1],
                name:     "Scheduled Block",
                section:  "MANUAL",
                status:   status,
                date:     r[2] ? Utilities.formatDate(new Date(r[2]), "GMT+8", "yyyy-MM-dd HH:mm") : "",
                source:   "SCHED"
            });
        });
    }

    return { success: true, exceptions: exceptions };
}