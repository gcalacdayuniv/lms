/**
 * ==================================================================
 * api.gs - UNIFIED API BACKEND & ROUTER
 * ==================================================================
 */

var SS_ID = SpreadsheetApp.getActiveSpreadsheet().getId();
var PHOTO_FOLDER_ID = "1-ELk8xBhZkO6ql08vvsCPlVz_kvavcaQ"; // Update if your folder ID changed

function doPost(e) {
  try {
    const request = JSON.parse(e.postData.contents);
    
    // --- SECURITY LAYER ---
    if (request.secretKey !== "PLV_PORTAL_SECURE_KEY_2026") {
      throw new Error("UNAUTHORIZED ACCESS: Invalid API Key.");
    }

    const action = request.action;
    const payload = request.payload;
    let response = {};

    // --- 1. LECTURER ROUTING ---
    if (action && action.startsWith("lec_")) { response = processLecturerAction(action, payload); }
    
    // --- 2. STUDENT ROUTING ---
    else if (action === "getPortalData")  { response = getPortalData(payload.studentNo); }
    else if (action === "getExamData")    { response = getExamData(payload.studentNo, payload.section, payload.allowedCodes); }
    else if (action === "getLibraryData") { response = getLibraryData(payload.studentNo, payload.section); }
    else if (action === "getGradeData")   { response = getGradeData(payload.studentNo, payload.section, payload.allowedCodes); }
    else if (action === "getProjectData") { response = getProjectData(payload.studentNo, payload.section, payload.allowedCodes); }
    else if (action === "savePortalLoginPhoto") { response = savePortalLoginPhoto(payload.base64Data, payload.name, payload.sno, payload.section); }
    else if (action === "finalizeLogin") { response = finalizeLogin(payload.studentNo, payload.examName); } 
    else if (action === "getInitialData") { response = getInitialData(payload.examName); } 
    else if (action === "saveExamPhoto") { response = saveExamPhoto(payload.base64Data, payload.name, payload.sno, payload.course, payload.yrSec, payload.examName); } 
    else if (action === "processSubmission") { response = processSubmission(payload.studentAnswers, payload.type, payload.name, payload.sno, payload.course, payload.yrSec, payload.examName); } 
    else if (action === "logViolation") { logViolation(payload.reason, payload.name, payload.sno, payload.course, payload.yrSec); response = { success: true }; } 
    else if (action === "getViewerImages") { response = getViewerImages(payload.chapterName, payload.studentSection); }
    else if (action === "saveViewerPhoto") { response = saveViewerPhoto(payload.base64Data, payload.name, payload.sno, payload.type, payload.section); }
    else if (action === "logViewerTransaction") { logViewerTransaction(payload.action, payload.name, payload.sno); response = { success: true }; }
    else if (action === "registerStudent") { response = registerStudent(payload); }
    else if (action === "updateSettings") { response = updateSettings(payload); }
    else if (action === "getQuizReview") { response = getQuizReview(payload); }
    else if (action === "autoSave") { response = processAutoSave(payload.studentAnswers, payload.name, payload.sno, payload.course, payload.yrSec, payload.examName, payload.totalItems); }
    
    // --- 3. PROJECT ENDPOINTS ---
    else if (action === "initializeProject") { response = initializeProject(payload); }
    else if (action === "uploadProjectFile") { response = uploadProjectFile(payload); }
    else if (action === "submitPeerEvals") { response = submitPeerEvals(payload); }
    
    // --- 4. FALLBACK ---
    else { 
      throw new Error("Invalid API Action: " + action); 
    }

    return ContentService.createTextOutput(JSON.stringify(response)).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ error: err.toString() })).setMimeType(ContentService.MimeType.JSON);
  }
}

function doGet(e) { 
  return ContentService.createTextOutput("Portal API Active & Secured.").setMimeType(ContentService.MimeType.TEXT); 
}

/**
 * ==================================================================
 * auth.gs - REGISTRATION & PROFILE MANAGEMENT
 * ==================================================================
 */

function registerStudent(payload) {
  const ss = SpreadsheetApp.openById(SS_ID);
  const sheet = ss.getSheetByName("Student Information");
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] == payload.sno) { throw new Error("Student Number is already registered."); }
  }

  let imageUrl = "";
  if (payload.avatarBase64 && payload.avatarBase64.trim() !== "") {
    imageUrl = uploadImageToDrive(payload.avatarBase64, payload.sno + "_Profile");
  }

  const generatedPin = Math.floor(1000 + Math.random() * 9000).toString();

  sheet.appendRow([ payload.sno, payload.name, payload.email, payload.course, payload.yrSec, generatedPin, imageUrl, "ACTIVE" ]);
  sheet.setRowHeight(sheet.getLastRow(), 100); 

  return { success: true, generatedPin: generatedPin, message: "Registered successfully" };
}

function updateSettings(payload) {
  const ss = SpreadsheetApp.openById(SS_ID);
  const sheet = ss.getSheetByName("Student Information");
  const data = sheet.getDataRange().getValues();
  let rowIndex = -1;
  
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] == payload.studentNo) { rowIndex = i + 1; break; }
  }

  if (rowIndex === -1) throw new Error("Student record not found.");
  if (payload.newPin) sheet.getRange(rowIndex, 6).setValue(payload.newPin); 
  if (payload.avatarBase64 && payload.avatarBase64.trim() !== "") {
    const imageUrl = uploadImageToDrive(payload.avatarBase64, payload.studentNo + "_Profile_Updated");
    sheet.getRange(rowIndex, 7).setValue(imageUrl); 
    sheet.setRowHeight(rowIndex, 100); 
  }

  return { success: true, message: "Settings updated successfully" };
}

/**
 * Fetches the global active Academic Year and Semester from the System Settings sheet.
 */
function getActiveSystemSettings() {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const settingsSheet = ss.getSheetByName("System Settings");
    
    if (!settingsSheet) return { ay: null, semester: null };
    
    const data = settingsSheet.getDataRange().getValues();
    let settings = { ay: "", semester: "" };
    
    for (let i = 1; i < data.length; i++) {
        let key = String(data[i][0]).trim();
        let val = String(data[i][1]).trim();
        
        if (key === "Active_AY") settings.ay = val;
        if (key === "Active_Semester") settings.semester = val;
    }
    
    return settings;
}

/**
 * Validates a student's enrollment status against the global active settings.
 * CALL THIS inside your existing student login/auth function before returning success.
 */
function validateStudentTermAccess(sno) {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const activeSettings = getActiveSystemSettings();
    
    if (!activeSettings.ay || !activeSettings.semester) {
        throw new Error("System Settings are not configured. Contact Administrator.");
    }
    
    const infoSheet = ss.getSheetByName("Student Information");
    if (!infoSheet) throw new Error("Student Information sheet missing.");
    
    const data = infoSheet.getDataRange().getValues();
    // Locate the student
    for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]).trim() === String(sno).trim()) {
            // Assuming A.Y. is added at Column F (Index 5) and Semester at Column G (Index 6)
            // Adjust the index numbers [5] and [6] below if your sheet has more columns before them
            let studentAY = String(data[i][5]).trim();
            let studentSem = String(data[i][6]).trim();
            
            if (studentAY !== activeSettings.ay || studentSem !== activeSettings.semester) {
                return {
                    authorized: false,
                    error: `Access Denied: Your account is registered for ${studentAY} (${studentSem} Semester). The portal is currently active for ${activeSettings.ay} (${activeSettings.semester} Semester).`
                };
            }
            
            return { authorized: true, activeAY: activeSettings.ay, activeSem: activeSettings.semester };
        }
    }
    
    return { authorized: false, error: "Student record not found." };
}