/**
 * ==================================================================
 * lecturer.gs - LECTURER PORTAL BACKEND (FULLY INTEGRATED)
 * ==================================================================
 */

function processLecturerAction(action, payload) {
    if (action === "lec_getDashboard") return getLecturerDashboard(payload.empNo);
    if (action === "lec_getGradeReport") return generateWebGradeReport(payload);
    if (action === "lec_getExceptionReport") return generateWebExceptionReport(payload);
    if (action === "lec_uploadQuiz") return uploadNewQuiz(payload);
    if (action === "lec_updateSchedule") return updateQuizSchedule(payload);
    if (action === "lec_getProjects") return getLecturerProjects(payload);
    if (action === "lec_gradeProject") return gradeProject(payload);
    if (action === "lec_getStudentDetails") return getLecturerStudentDetails(payload); 
    throw new Error("Invalid Lecturer Action.");
}

/**
 * Strict Security Matrix: Maps Lecturer -> A.Y. -> Semester -> Subjects -> Sections
 */
function getLecturerAssignments(lecSheet, empNo, ay, semester) {
    const data = lecSheet.getDataRange().getValues();
    let assignments = []; 
    for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]).trim() === String(empNo).trim() && String(data[i][6]).toUpperCase().trim() === "ACTIVE") {
            let rowAY  = String(data[i][2]).trim();
            let rowSem = String(data[i][3]).trim();
            if ((!ay || rowAY === String(ay).trim()) && (!semester || rowSem === String(semester).trim())) {
                let subj = String(data[i][4]).trim().toUpperCase();
                let secs = String(data[i][5]).toUpperCase().split(',').map(s => s.trim());
                assignments.push({ subject: subj, sections: secs });
            }
        }
    }
    return assignments;
}

function getTermIndices(headers) {
    let h = headers.map(x => String(x).toUpperCase().replace(/[\s\.]/g, ''));
    return { ay: h.indexOf('AY'), sem: h.indexOf('SEMESTER') };
}

// ==========================================
// 1. DASHBOARD & EXAMS
// ==========================================

function getLecturerDashboard(empNo) {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const lecSheet = ss.getSheetByName("Lecturers");
    if (!lecSheet) throw new Error("Lecturers sheet not found.");
    
    let assignments = getLecturerAssignments(lecSheet, empNo, null, null);
    if (assignments.length === 0) throw new Error("Lecturer account not found or inactive.");

    let lecturerSubjects = [...new Set(assignments.map(a => a.subject))];
    let lecturer = { empNo: empNo, name: "", subjects: lecturerSubjects };
    
    const data = lecSheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]).trim() === String(empNo).trim()) { lecturer.name = String(data[i][1]).trim(); break; }
    }

    let quizzes = [];
    ss.getSheets().forEach(sheet => {
        let sName = sheet.getName();
        if (lecturerSubjects.some(subj => sName.toUpperCase().startsWith(subj))) {
            let schedules = [];
            if (sheet.getLastRow() >= 5) {
                let schedData = sheet.getRange(5, 1, sheet.getLastRow() - 4, 5).getValues();
                schedules = schedData.map(r => ({
                    id: r[0], target: r[1], 
                    start: r[2] ? Utilities.formatDate(new Date(r[2]), "GMT+8", "yyyy-MM-dd'T'HH:mm") : "", 
                    end:   r[3] ? Utilities.formatDate(new Date(r[3]), "GMT+8", "yyyy-MM-dd'T'HH:mm") : "", 
                    status: r[4] 
                })).filter(r => r.target !== "");
            }
            quizzes.push({ name: sName, schedules: schedules });
        }
    });

    return { success: true, lecturer: lecturer, quizzes: quizzes };
}

function uploadNewQuiz(payload) {
    const lock = LockService.getScriptLock();
    try { lock.waitLock(15000); } catch(e) { return { error: "Server busy." }; }
    try {
        const ss = SpreadsheetApp.getActiveSpreadsheet();
        let sheetName = `${payload.subject} - ${payload.term} - ${payload.title}`;
        let newSheet = ss.getSheetByName(sheetName);
        if (newSheet) { lock.releaseLock(); return { error: "A quiz with this exact name already exists." }; }
        
        newSheet = ss.insertSheet(sheetName);
        newSheet.getRange("A1").setValue("Exam Title").setFontWeight("bold");
        newSheet.getRange("B1").setValue(payload.title);
        newSheet.getRange("A2").setValue("Timer (Mins)").setFontWeight("bold");
        newSheet.getRange("B2").setValue(payload.timer);
        newSheet.getRange("A3").setValue("Monitor (Secs)").setFontWeight("bold");
        newSheet.getRange("B3").setValue(60); 
        newSheet.getRange("A4:E4").setValues([["Schedule ID", "Section/Target", "Start Date/Time", "End Date/Time", "Status"]]).setFontWeight("bold").setBackground("#dbeafe");
        newSheet.getRange("F1:L1").setValues([["Type", "Question", "C1", "C2", "C3", "C4", "Correct Answer"]]).setFontWeight("bold").setBackground("#fef08a");
        if (payload.csvData && payload.csvData.length > 0) newSheet.getRange(2, 6, payload.csvData.length, payload.csvData[0].length).setValues(payload.csvData);

        lock.releaseLock(); return { success: true, sheetName: sheetName };
    } catch(e) { lock.releaseLock(); return { error: e.toString() }; }
}

function updateQuizSchedule(payload) {
    const lock = LockService.getScriptLock();
    try { lock.waitLock(10000); } catch(e) { return { error: "Server busy." }; }
    try {
        const ss = SpreadsheetApp.getActiveSpreadsheet();
        const sheet = ss.getSheetByName(payload.sheetName);
        if (!sheet) throw new Error("Quiz sheet not found.");
        
        let dataB = sheet.getRange("B:B").getValues();
        let lastRowB = 4;
        for (let i = dataB.length - 1; i >= 4; i--) { if (String(dataB[i][0]).trim() !== "") { lastRowB = i + 1; break; } }
        
        payload.schedules.forEach(sched => {
            if (!sched.target) return;
            let startObj = sched.start ? new Date(sched.start) : "";
            let endObj   = sched.end   ? new Date(sched.end)   : "";
            let target   = String(sched.target).toUpperCase().trim();
            let found    = false;
            
            if (sched.id && lastRowB >= 5) {
                let dataA = sheet.getRange(5, 1, lastRowB - 4, 1).getValues();
                for (let i = 0; i < dataA.length; i++) {
                    if (String(dataA[i][0]) === String(sched.id)) {
                        sheet.getRange(i + 5, 2, 1, 4).setValues([[target, startObj, endObj, sched.status]]);
                        found = true; break;
                    }
                }
            }
            if (!found) {
                lastRowB++;
                sheet.getRange(lastRowB, 1, 1, 5).setValues([[Utilities.getUuid(), target, startObj, endObj, sched.status]]);
            }
        });
        lock.releaseLock(); return { success: true };
    } catch(e) { lock.releaseLock(); return { error: e.toString() }; }
}

// ==========================================
// 4. PROJECTS WORKSPACE
// ==========================================

/**
 * Projects sheet column map (1-indexed):
 *  A(1)  Timestamp       B(2)  Title         C(3)  Section
 *  D(4)  Term            E(5)  Category      F(6)  Uploader
 *  G(7)  Members         H(8)  Folder Link   I(9)  Grade
 *  J(10) Subject         K(11) AY            L(12) Semester
 *  M(13) Project Weight% N(14) Peer Weight%  O(15) Base Score
 */
function getLecturerProjects(payload) {
    const { empNo, ay, semester } = payload;
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const lecSheet = ss.getSheetByName("Lecturers");
    
    let assignments = getLecturerAssignments(lecSheet, empNo, ay, semester);
    let allowedSections = [];
    assignments.forEach(a => allowedSections.push(...a.sections));
    allowedSections = [...new Set(allowedSections)];
    let allowedSubjects = [...new Set(assignments.map(a => a.subject))];

    const projSheet = ss.getSheetByName("Projects");
    if (!projSheet) return { success: false, error: "Projects sheet not found." };

    let projects = [];
    const pData = projSheet.getDataRange().getValues();
    let idx = getTermIndices(pData[0]); 

    for (let i = 1; i < pData.length; i++) {
        let pSec  = String(pData[i][2]).trim().toUpperCase();
        let pSubj = String(pData[i][9]).trim().toUpperCase();
        let pAY   = idx.ay  > -1 ? String(pData[i][idx.ay]).trim()  : String(pData[i][10]).trim();
        let pSem  = idx.sem > -1 ? String(pData[i][idx.sem]).trim() : String(pData[i][11]).trim();

        if (pAY === String(ay).trim() && pSem === String(semester).trim() && 
            allowedSections.includes(pSec) && allowedSubjects.includes(pSubj)) {

            // Read grading weights — default to 100/0/0 for backward-compat
            let projWeight = parseFloat(pData[i][12]) || 100;
            let peerWeight = parseFloat(pData[i][13]) || 0;
            let baseScore  = parseFloat(pData[i][14]) || 0;

            projects.push({
                row:        i + 1,
                date:       pData[i][0] ? Utilities.formatDate(new Date(pData[i][0]), "GMT+8", "yyyy-MM-dd HH:mm") : "",
                title:      pData[i][1],
                section:    pSec,
                term:       pData[i][3],
                category:   pData[i][4],
                uploader:   pData[i][5],
                members:    pData[i][6],
                link:       pData[i][7],
                grade:      pData[i][8],
                subject:    pSubj,
                projWeight: projWeight,
                peerWeight: peerWeight,
                baseScore:  baseScore
            });
        }
    }
    return { 
        success: true, 
        projects: projects, 
        filterSections: allowedSections
    };
}

/**
 * Saves the raw group grade AND the three weighting columns in one write.
 * payload: { row, grade, projWeight, peerWeight, baseScore }
 */
function gradeProject(payload) {
    const { row, grade, projWeight, peerWeight, baseScore } = payload;
    const lock = LockService.getScriptLock();
    try { lock.waitLock(10000); } catch(e) { return { error: "Server busy." }; }
    
    try {
        const ss = SpreadsheetApp.getActiveSpreadsheet();
        const projSheet = ss.getSheetByName("Projects");
        if (!projSheet) throw new Error("Projects sheet missing.");

        // Col I (9): raw group grade
        projSheet.getRange(row, 9).setValue(grade);

        // Cols M-O (13-15): weighting config
        let pW  = (projWeight  !== undefined && projWeight  !== "") ? parseFloat(projWeight)  : 100;
        let peW = (peerWeight  !== undefined && peerWeight  !== "") ? parseFloat(peerWeight)  : 0;
        let bS  = (baseScore   !== undefined && baseScore   !== "") ? parseFloat(baseScore)   : 0;

        projSheet.getRange(row, 13).setValue(pW);
        projSheet.getRange(row, 14).setValue(peW);
        projSheet.getRange(row, 15).setValue(bS);

        lock.releaseLock();
        return { success: true };
    } catch (e) {
        lock.releaseLock();
        return { error: e.toString() };
    }
}