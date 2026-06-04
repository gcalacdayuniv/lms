/**
 * ==================================================================
 * exam.gs - QUIZ ENGINE & AUTOSAVES
 * ==================================================================
 */

function finalizeLogin(studentNo, examName) {
  const lock = LockService.getScriptLock();
  try { lock.waitLock(10000); } catch (e) { return { success: false, error: "Server busy." }; }
  
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    
    // Fail-safe helpers
    let section = "";
    let status = "ACTIVE";
    try {
      section = getStudentSectionHelper(studentNo, ss);
      status = getActiveExamStatusHelper(studentNo, section, examName, ss);
    } catch(err) { /* Ignore helper fails, proceed with logging */ }
    
    let logSuffix = "";
    if (status === "ABSENT") logSuffix = " ABSENT";
    else if (status === "RETAKE") logSuffix = " RETAKE";
    else if (status === "MISSED") logSuffix = " MISSED";
    else if (status === "ERROR") logSuffix = " ERROR";
    
    let targetLogName = String(examName).trim() + logSuffix;

    // Fetch or create sheet safely
    let logSheet = ss.getSheetByName("Login Logs");
    if (!logSheet) {
      logSheet = ss.insertSheet("Login Logs");
      logSheet.appendRow(["Timestamp", "Student No", "Exam Name"]);
    }
    
    const logData = logSheet.getDataRange().getValues();
    
    // Check for existing session
    for (let i = 1; i < logData.length; i++) {
      if (String(logData[i][1]).trim() === String(studentNo).trim() && String(logData[i][2]).trim() === targetLogName) {
        try { finalizeStudentAutosave(studentNo, targetLogName, ss); } catch(e) {}
        lock.releaseLock(); 
        return { success: false, error: "SESSION CLOSED: You have already entered this exam, and your answers have been submitted." };
      }
    }
    
    // Append the log
    logSheet.appendRow([new Date(), String(studentNo).trim(), targetLogName]);
    lock.releaseLock(); 
    return { success: true };
    
  } catch (e) { 
    lock.releaseLock(); 
    return { success: false, error: "Login Error: " + e.toString() }; 
  }
}

function getInitialData(selectedSheetName) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const examSheet = ss.getSheetByName(selectedSheetName);
    if (!examSheet) return { error: "Exam sheet not found." };
    const minutes = parseInt(examSheet.getRange("B2").getValue()) || 60; 
    const monitorSecs = parseInt(examSheet.getRange("B3").getValue()) || 60; 
    const lastRow = examSheet.getLastRow();
    if (lastRow < 2) return { error: "Exam sheet is empty." };
    const lastCol = examSheet.getLastColumn();
    const numCols = Math.min(7, Math.max(0, lastCol - 5)); 
    const rawData = examSheet.getRange(2, 6, lastRow - 1, numCols).getValues();
    const questions = rawData.map((row, index) => {
      while (row.length < 7) row.push("");
      const qText = row[1] ? String(row[1]) : ""; 
      if (!qText) return null; 
      const qType = row[0] ? String(row[0]).trim() : "Essay"; 
      const choices = [row[2], row[3], row[4], row[5]].filter(c => String(c).trim() !== "").map(String);
      const answerKey = row[6] ? String(row[6]) : "";
      return { id: index, type: qType, question: qText, choices: choices, itemCount: (qType === "Enumeration" && answerKey) ? answerKey.split("|").length : 1 };
    }).filter(q => q !== null);
    return { questions: questions, timer: minutes, examName: selectedSheetName, monitorInterval: monitorSecs };
  } catch (e) { return { error: e.toString() }; }
}

function processSubmission(studentAnswers, type, name, sno, course, yrSec, examName) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000); 
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let subSheet = ss.getSheetByName("Submissions") || ss.insertSheet("Submissions");
    
    let section = `${course} ${yrSec}`;
    let status = getActiveExamStatusHelper(sno, section, examName, ss);
    
    let logSuffix = "";
    if (status === "ABSENT") logSuffix = " ABSENT";
    else if (status === "RETAKE") logSuffix = " RETAKE";
    else if (status === "MISSED") logSuffix = " MISSED";
    else if (status === "ERROR") logSuffix = " ERROR";
    
    let finalExamNameToSave = examName + logSuffix;

    let origTarget = String(examName).trim().toUpperCase();
    let baseTarget = origTarget.replace(/\s*(ABSENT|RETAKE|MISSED|ERROR)$/i, "").trim();
    
    let examSheet = null;
    const allSheets = ss.getSheets();
    
    for (let i = 0; i < allSheets.length; i++) {
      let sName = allSheets[i].getName().trim().toUpperCase();
      let sBaseName = sName.replace(/\s*(ABSENT|RETAKE|MISSED|ERROR)$/i, "").trim();
      
      if (sName === origTarget || sName === baseTarget || sBaseName === baseTarget) {
        examSheet = allSheets[i];
        break;
      }
    }

    if (!examSheet) { lock.releaseLock(); return { success: false, error: "Cannot find exam source data for: " + examName }; }
    
    const numCols = Math.min(7, Math.max(0, examSheet.getLastColumn() - 5));
    const rawData = examSheet.getRange(2, 6, examSheet.getLastRow() - 1, numCols).getValues();

    const validQuestions = rawData.map(row => {
      while (row.length < 7) row.push(""); 
      return { 
        type: row[0] ? String(row[0]).trim() || "Essay" : "Essay", 
        text: row[1] ? String(row[1]) : "", 
        key: row[6] !== undefined && row[6] !== null && String(row[6]).trim() !== "" ? String(row[6]).trim().toLowerCase() : "" 
      };
    }).filter(q => q.text !== "");

    let score = 0, autoGradableCount = 0, hasEssay = false;
    studentAnswers.forEach((ans, i) => {
      if (!validQuestions[i]) return;
      const q = validQuestions[i];
      const studentAnswer = ans.answer !== undefined && ans.answer !== null ? String(ans.answer).trim().toLowerCase() : "";
      
      if (q.type.toLowerCase() === "essay") { hasEssay = true; } 
      else if (q.type.toLowerCase() === "enumeration") {
        const requiredKeywords = q.key.split("|").map(k => k.trim()).filter(k => k !== "");
        if (requiredKeywords.length > 0) {
          autoGradableCount += requiredKeywords.length; 
          let matches = 0;
          [...new Set(studentAnswer.split("|").map(k => k.trim()))].forEach(val => { if (requiredKeywords.includes(val)) matches++; });
          score += matches; 
        }
      } 
      else { 
        autoGradableCount++; 
        if (studentAnswer !== "" && studentAnswer === q.key) score++; 
      }
    });

    let displayScore = Number.isInteger(score) ? score : score.toFixed(2);
    let finalRatingString = (autoGradableCount > 0) ? ((score / autoGradableCount) * 100).toFixed(1) + "%" : "0.0%";
    
    // --- THE ENFORCER (CHECK ATTENDANCE) ---
    // Only void the submission if the student is on their FIRST/original OPEN attempt.
    // RETAKE, MISSED, ABSENT, and ERROR statuses are deliberate second-chance attempts
    // granted by the lecturer and must never be voided by the attendance check.
    let isVerifiedAbsent = false;
    const attSheet = ss.getSheetByName("Attendance Log");
    if (status === "OPEN" && examSheet && attSheet) {
      let schedData = examSheet.getRange(5, 2, Math.max(1, examSheet.getLastRow() - 4), 4).getValues();
      let examDate = null;
      for(let r=0; r<schedData.length; r++) {
         if (String(schedData[r][3]).toUpperCase().trim() === "OPEN" && (String(schedData[r][0]).toUpperCase().trim() === section || String(schedData[r][0]).toUpperCase().trim() === "ALL")) {
             examDate = new Date(schedData[r][1]); break;
         }
      }
      if (examDate && !isNaN(examDate.getTime())) {
        let attData = attSheet.getDataRange().getValues();
        for (let i = 1; i < attData.length; i++) {
          let attD = new Date(attData[i][0]);
          if (String(attData[i][1]).trim() === sno && String(attData[i][6]).toUpperCase().trim() === "ABSENT" && !isNaN(attD.getTime())) {
            if (attD.getFullYear() === examDate.getFullYear() && attD.getMonth() === examDate.getMonth() && attD.getDate() === examDate.getDate()) {
              isVerifiedAbsent = true; break;
            }
          }
        }
      }
    }

    let finalStatus = type;
    if (isVerifiedAbsent) {
      finalStatus = "ABSENT";
      score = 0;
      displayScore = "0";
      finalRatingString = "0.0%";
    }

    const finalAnsStr = JSON.stringify(studentAnswers);
    const userEmail = Session.getActiveUser().getEmail() || "";
    const activeSettings = getActiveSystemSettings();
    const activeAY  = activeSettings.ay  || "";
    const activeSem = activeSettings.semester || "";

    const subData = subSheet.getDataRange().getValues();
    let foundRow = -1;
    for (let i = subData.length - 1; i >= 1; i--) {
      if (String(subData[i][2]).trim() === String(sno).trim() &&
          String(subData[i][12]).trim() === String(finalExamNameToSave).trim() &&
          String(subData[i][9]).toUpperCase().trim() === "AUTOSAVE") {
        foundRow = i + 1; break;
      }
    }

    // Cols A-M (1-13): core data | Col N (14): A.Y. | Col O (15): Semester
    const newRowData = [new Date(), name, sno, course, yrSec, userEmail, displayScore, autoGradableCount, validQuestions.length, finalStatus, finalRatingString, finalAnsStr, finalExamNameToSave, activeAY, activeSem];

    if (foundRow > -1) {
      subSheet.getRange(foundRow, 1, 1, 15).setValues([newRowData]);
      subSheet.getRange(foundRow, 11).setNumberFormat("@");
    } else {
      subSheet.appendRow(newRowData);
      subSheet.getRange(subSheet.getLastRow(), 11).setNumberFormat("@"); 
    }
    
    lock.releaseLock();
    return { success: true, score: displayScore, totalAuto: autoGradableCount, percentage: parseFloat(finalRatingString), status: finalStatus, name, sno, hasEssay, allEssay: (autoGradableCount === 0) };
  } catch (e) { lock.releaseLock(); return { success: false, error: e.toString() }; }
}

function logViolation(reason, name, sno, course, yrSec) {
  try { SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Logs").appendRow([new Date(), name, sno, course, yrSec, Session.getActiveUser().getEmail(), reason]); } catch (e) {}
}

function getQuizReview(payload) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const subSheet = ss.getSheetByName("Submissions");
    if (!subSheet) throw new Error("Submissions sheet not found.");
    
    let studentAnswers = null;
    const subData = subSheet.getDataRange().getValues();
    
    for (let i = subData.length - 1; i >= 1; i--) { 
      if (String(subData[i][2]).trim() === String(payload.studentNo).trim() &&
          String(subData[i][12]).toUpperCase().trim() === String(payload.examName).toUpperCase().trim() &&
          String(subData[i][9]).toUpperCase().trim() !== "AUTOSAVE") { 
        studentAnswers = JSON.parse(subData[i][11]);
        break;
      }
    }

    if (!studentAnswers) throw new Error("Submission record not found for this quiz.");

    let origTarget = String(payload.examName).trim().toUpperCase();
    let baseTarget = origTarget.replace(/\s*(ABSENT|RETAKE|MISSED|ERROR)$/i, "").trim();
    let examSheet = null;
    const allSheets = ss.getSheets();
    
    for (let i = 0; i < allSheets.length; i++) {
      let sName = allSheets[i].getName().trim().toUpperCase();
      let sBaseName = sName.replace(/\s*(ABSENT|RETAKE|MISSED|ERROR)$/i, "").trim();
      if (sName === origTarget || sName === baseTarget || sBaseName === baseTarget) { examSheet = allSheets[i]; break; }
    }

    if (!examSheet) throw new Error("Exam source data not found.");

    const numCols = Math.min(7, Math.max(0, examSheet.getLastColumn() - 5));
    const rawExamData = examSheet.getRange(2, 6, examSheet.getLastRow() - 1, numCols).getValues();

    let reviewData = [];

    studentAnswers.forEach((ans, i) => {
      if (!rawExamData[i]) return;
      let row = rawExamData[i];
      while (row.length < 7) row.push("");

      let type = row[0] ? String(row[0]).trim() : "Essay";
      let question = row[1] ? String(row[1]) : "";
      let key = row[6] !== undefined && row[6] !== null && String(row[6]).trim() !== "" ? String(row[6]).trim().toLowerCase() : "";
      let sAns = ans.answer !== undefined && ans.answer !== null ? String(ans.answer).trim().toLowerCase() : "";
      let displayAns = ans.answer !== undefined && ans.answer !== null && String(ans.answer).trim() !== "" ? String(ans.answer) : "No Answer";
      let isCorrect = null; 

      if (type.toLowerCase() !== "essay") {
        if (type.toLowerCase() === "enumeration") {
          const requiredKeywords = key.split("|").map(k => k.trim()).filter(k => k !== "");
          if (requiredKeywords.length > 0) {
            let matches = 0;
            [...new Set(sAns.split("|").map(k => k.trim()))].forEach(val => { if (requiredKeywords.includes(val)) matches++; });
            isCorrect = (matches === requiredKeywords.length); 
          }
        } else {
          isCorrect = (sAns !== "" && sAns === key);
        }
      }
      reviewData.push({ question: question, type: type, studentAnswer: displayAns, isCorrect: isCorrect });
    });

    return { success: true, reviewData: reviewData };
  } catch (err) { return { error: err.toString() }; }
}

function processAutoSave(studentAnswers, name, sno, course, yrSec, examName, totalItems) {
  const lock = LockService.getScriptLock();
  try {
    if (!lock.tryLock(5000)) return { success: false }; 
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let subSheet = ss.getSheetByName("Submissions");
    if (!subSheet) { lock.releaseLock(); return { success: false }; }

    let section = `${course} ${yrSec}`;
    let status = getActiveExamStatusHelper(sno, section, examName, ss);
    
    let logSuffix = "";
    if (status === "ABSENT") logSuffix = " ABSENT";
    else if (status === "RETAKE") logSuffix = " RETAKE";
    else if (status === "MISSED") logSuffix = " MISSED";
    else if (status === "ERROR") logSuffix = " ERROR";
    let finalExamNameToSave = examName + logSuffix;

    const data = subSheet.getDataRange().getValues();
    let foundRow = -1;
    for (let i = data.length - 1; i >= 1; i--) {
      if (String(data[i][2]).trim() === String(sno).trim() && String(data[i][12]).trim() === String(finalExamNameToSave).trim() && String(data[i][9]).toUpperCase().trim() === "AUTOSAVE") {
        foundRow = i + 1; break;
      }
    }

    const answerStr = JSON.stringify(studentAnswers);
    const userEmail = Session.getActiveUser().getEmail() || "";
    const activeSettings = getActiveSystemSettings();
    const activeAY  = activeSettings.ay  || "";
    const activeSem = activeSettings.semester || "";

    if (foundRow > -1) {
      subSheet.getRange(foundRow, 1).setValue(new Date()); 
      subSheet.getRange(foundRow, 6).setValue(userEmail);        
      subSheet.getRange(foundRow, 9).setValue(totalItems || 0);  
      subSheet.getRange(foundRow, 12).setValue(answerStr);
      // Ensure AY/Semester are written even on updates (backfills old autosave rows)
      subSheet.getRange(foundRow, 14).setValue(activeAY);
      subSheet.getRange(foundRow, 15).setValue(activeSem);
    } else {
      // Cols A-M (1-13): core data | Col N (14): A.Y. | Col O (15): Semester
      subSheet.appendRow([new Date(), name, sno, course, yrSec, userEmail, "0", "0", totalItems || 0, "AUTOSAVE", "0.0%", answerStr, finalExamNameToSave, activeAY, activeSem]);
    }
    lock.releaseLock(); return { success: true };
  } catch (e) { lock.releaseLock(); return { success: false }; }
}

function finalizeStudentAutosave(studentNo, examName, ss) {
  let subSheet = ss.getSheetByName("Submissions");
  if (!subSheet) return;
  const data = subSheet.getDataRange().getValues();
  let foundRow = -1; let answersJSON = "";
  for (let i = data.length - 1; i >= 1; i--) {
    if (String(data[i][2]).trim() === String(studentNo).trim() && String(data[i][12]).trim() === String(examName).trim() && String(data[i][9]).toUpperCase().trim() === "AUTOSAVE") {
      foundRow = i + 1; answersJSON = String(data[i][11]).trim(); break;
    }
  }
  if (foundRow === -1 || !answersJSON) return; 

  try {
    let studentAnswers = JSON.parse(answersJSON);
    let origTarget = String(examName).trim().toUpperCase();
    let baseTarget = origTarget.replace(/\s*(ABSENT|RETAKE|MISSED|ERROR)$/i, "").trim();
    
    let examSheet = null;
    const allSheets = ss.getSheets();
    for (let s = 0; s < allSheets.length; s++) {
      let sName = allSheets[s].getName().trim().toUpperCase();
      let sBaseName = sName.replace(/\s*(ABSENT|RETAKE|MISSED|ERROR)$/i, "").trim();
      if (sName === origTarget || sName === baseTarget || sBaseName === baseTarget) { examSheet = allSheets[s]; break; }
    }
    if (!examSheet) return;

    let numCols = Math.min(7, Math.max(0, examSheet.getLastColumn() - 5));
    let rawData = examSheet.getRange(2, 6, examSheet.getLastRow() - 1, numCols).getValues();

    let validQuestions = rawData.map(row => {
      while (row.length < 7) row.push("");
      return { type: row[0] ? String(row[0]).trim() || "Essay" : "Essay", text: row[1] ? String(row[1]) : "", key: row[6] !== undefined && row[6] !== null && String(row[6]).trim() !== "" ? String(row[6]).trim().toLowerCase() : "" };
    }).filter(q => q.text !== "");

    let score = 0; let autoGradableCount = 0;
    studentAnswers.forEach((ans, idx) => {
      if (!validQuestions[idx]) return;
      const q = validQuestions[idx];
      const studentAnswer = ans.answer !== undefined && ans.answer !== null ? String(ans.answer).trim().toLowerCase() : "";

      if (q.type.toLowerCase() === "enumeration") {
        const req = q.key.split("|").map(k => k.trim()).filter(k => k !== "");
        if (req.length > 0) {
          autoGradableCount += req.length;
          let matches = 0;
          [...new Set(studentAnswer.split("|").map(k => k.trim()))].forEach(val => { if (req.includes(val)) matches++; });
          score += matches;
        }
      } else if (q.type.toLowerCase() !== "essay") {
        autoGradableCount++;
        if (studentAnswer !== "" && studentAnswer === q.key) score++;
      }
    });

    let displayScore = Number.isInteger(score) ? score : score.toFixed(2);
    let finalPct = (autoGradableCount > 0) ? ((score / autoGradableCount) * 100).toFixed(1) + "%" : "0.0%";

    // --- THE ENFORCER (CHECK ATTENDANCE FOR ABANDONED) ---
    // Derive the schedule status from the exam name suffix that was baked in at login.
    // Only void if this was an OPEN attempt — never void a lecturer-granted second chance.
    const upperExamName = String(examName).toUpperCase().trim();
    const isSecondChanceAttempt = upperExamName.endsWith(" RETAKE") ||
                                  upperExamName.endsWith(" MISSED") ||
                                  upperExamName.endsWith(" ABSENT") ||
                                  upperExamName.endsWith(" ERROR");

    let isVerifiedAbsent = false;
    const attSheet = ss.getSheetByName("Attendance Log");
    if (!isSecondChanceAttempt && examSheet && attSheet) {
      let schedData = examSheet.getRange(5, 2, Math.max(1, examSheet.getLastRow() - 4), 4).getValues();
      let examDate = null;
      let sectionInfo = getStudentSectionHelper(studentNo, ss);
      for(let r=0; r<schedData.length; r++) {
         if (String(schedData[r][3]).toUpperCase().trim() === "OPEN" && (String(schedData[r][0]).toUpperCase().trim() === sectionInfo || String(schedData[r][0]).toUpperCase().trim() === "ALL")) {
             examDate = new Date(schedData[r][1]); break;
         }
      }
      if (examDate && !isNaN(examDate.getTime())) {
        let attData = attSheet.getDataRange().getValues();
        for (let i = 1; i < attData.length; i++) {
          let attD = new Date(attData[i][0]);
          if (String(attData[i][1]).trim() === String(studentNo).trim() && String(attData[i][6]).toUpperCase().trim() === "ABSENT" && !isNaN(attD.getTime())) {
            if (attD.getFullYear() === examDate.getFullYear() && attD.getMonth() === examDate.getMonth() && attD.getDate() === examDate.getDate()) {
              isVerifiedAbsent = true; break;
            }
          }
        }
      }
    }

    let finalStatusToSave = "Refreshed"; 
    if (isVerifiedAbsent) {
      finalStatusToSave = "ABSENT";
      displayScore = "0";
      finalPct = "0.0%";
    }
    // ---------------------------------------------------------

    const activeSettings = getActiveSystemSettings();
    subSheet.getRange(foundRow, 7).setValue(displayScore);
    subSheet.getRange(foundRow, 8).setValue(autoGradableCount);
    subSheet.getRange(foundRow, 10).setValue(finalStatusToSave); 
    subSheet.getRange(foundRow, 11).setValue(finalPct).setNumberFormat("@");
    // Backfill AY/Semester in case the autosave row predates this fix
    subSheet.getRange(foundRow, 14).setValue(activeSettings.ay || "");
    subSheet.getRange(foundRow, 15).setValue(activeSettings.semester || "");
  } catch(e) {}
}

function finalizeAllStudentAutosaves(studentNo, ss) {
  let subSheet = ss.getSheetByName("Submissions");
  if (!subSheet) return;
  const data = subSheet.getDataRange().getValues();
  let rowsToProcess = [];
  for (let i = data.length - 1; i >= 1; i--) {
    if (String(data[i][2]).trim() === String(studentNo).trim() && String(data[i][9]).toUpperCase().trim() === "AUTOSAVE") {
      rowsToProcess.push({ rowIdx: i + 1, answersJSON: String(data[i][11]).trim(), examName: String(data[i][12]).trim() });
    }
  }

  if (rowsToProcess.length === 0) return; 
  rowsToProcess.forEach(item => {
    try {
      let studentAnswers = JSON.parse(item.answersJSON);
      let origTarget = String(item.examName).trim().toUpperCase();
      let baseTarget = origTarget.replace(/\s*(ABSENT|RETAKE|MISSED|ERROR)$/i, "").trim();
      let examSheet = null;
      const allSheets = ss.getSheets();
      for (let s = 0; s < allSheets.length; s++) {
        let sName = allSheets[s].getName().trim().toUpperCase();
        let sBaseName = sName.replace(/\s*(ABSENT|RETAKE|MISSED|ERROR)$/i, "").trim();
        if (sName === origTarget || sName === baseTarget || sBaseName === baseTarget) { examSheet = allSheets[s]; break; }
      }
      if (!examSheet) return;

      let numCols = Math.min(7, Math.max(0, examSheet.getLastColumn() - 5));
      let rawData = examSheet.getRange(2, 6, examSheet.getLastRow() - 1, numCols).getValues();

      let validQuestions = rawData.map(row => {
        while (row.length < 7) row.push("");
        return { type: row[0] ? String(row[0]).trim() || "Essay" : "Essay", text: row[1] ? String(row[1]) : "", key: row[6] !== undefined && row[6] !== null && String(row[6]).trim() !== "" ? String(row[6]).trim().toLowerCase() : "" };
      }).filter(q => q.text !== "");

      let score = 0; let autoGradableCount = 0;
      studentAnswers.forEach((ans, idx) => {
        if (!validQuestions[idx]) return;
        const q = validQuestions[idx];
        const studentAnswer = ans.answer !== undefined && ans.answer !== null ? String(ans.answer).trim().toLowerCase() : "";

        if (q.type.toLowerCase() === "enumeration") {
          const req = q.key.split("|").map(k => k.trim()).filter(k => k !== "");
          if (req.length > 0) {
            autoGradableCount += req.length;
            let matches = 0;
            [...new Set(studentAnswer.split("|").map(k => k.trim()))].forEach(val => { if (req.includes(val)) matches++; });
            score += matches;
          }
        } else if (q.type.toLowerCase() !== "essay") {
          autoGradableCount++;
          if (studentAnswer !== "" && studentAnswer === q.key) score++;
        }
      });

      let displayScore = Number.isInteger(score) ? score : score.toFixed(2);
      let finalPct = (autoGradableCount > 0) ? ((score / autoGradableCount) * 100).toFixed(1) + "%" : "0.0%";

      // --- THE ENFORCER (CHECK ATTENDANCE FOR ABANDONED) ---
      // Derive the schedule status from the exam name suffix that was baked in at login.
      // Only void if this was an OPEN attempt — never void a lecturer-granted second chance.
      const upperItemExamName = String(item.examName).toUpperCase().trim();
      const isSecondChanceItem = upperItemExamName.endsWith(" RETAKE") ||
                                 upperItemExamName.endsWith(" MISSED") ||
                                 upperItemExamName.endsWith(" ABSENT") ||
                                 upperItemExamName.endsWith(" ERROR");

      let isVerifiedAbsent = false;
      const attSheet = ss.getSheetByName("Attendance Log");
      if (!isSecondChanceItem && examSheet && attSheet) {
        let schedData = examSheet.getRange(5, 2, Math.max(1, examSheet.getLastRow() - 4), 4).getValues();
        let examDate = null;
        let sectionInfo = getStudentSectionHelper(studentNo, ss);
        for(let r=0; r<schedData.length; r++) {
           if (String(schedData[r][3]).toUpperCase().trim() === "OPEN" && (String(schedData[r][0]).toUpperCase().trim() === sectionInfo || String(schedData[r][0]).toUpperCase().trim() === "ALL")) {
               examDate = new Date(schedData[r][1]); break;
           }
        }
        if (examDate && !isNaN(examDate.getTime())) {
          let attData = attSheet.getDataRange().getValues();
          for (let i = 1; i < attData.length; i++) {
            let attD = new Date(attData[i][0]);
            if (String(attData[i][1]).trim() === String(studentNo).trim() && String(attData[i][6]).toUpperCase().trim() === "ABSENT" && !isNaN(attD.getTime())) {
              if (attD.getFullYear() === examDate.getFullYear() && attD.getMonth() === examDate.getMonth() && attD.getDate() === examDate.getDate()) {
                isVerifiedAbsent = true; break;
              }
            }
          }
        }
      }

      let finalStatusToSave = "Refreshed"; 
      if (isVerifiedAbsent) {
        finalStatusToSave = "ABSENT";
        displayScore = "0";
        finalPct = "0.0%";
      }
      // ---------------------------------------------------------

      const activeSettings = getActiveSystemSettings();
      subSheet.getRange(item.rowIdx, 7).setValue(displayScore);
      subSheet.getRange(item.rowIdx, 8).setValue(autoGradableCount);
      subSheet.getRange(item.rowIdx, 10).setValue(finalStatusToSave); 
      subSheet.getRange(item.rowIdx, 11).setValue(finalPct).setNumberFormat("@");
      // Backfill AY/Semester in case the autosave row predates this fix
      subSheet.getRange(item.rowIdx, 14).setValue(activeSettings.ay || "");
      subSheet.getRange(item.rowIdx, 15).setValue(activeSettings.semester || "");
    } catch(e) {}
  });
}