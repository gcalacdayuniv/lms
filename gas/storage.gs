/**
 * ==================================================================
 * storage.gs - FILE STORAGE, PROJECTS & PEER EVALUATIONS
 * ==================================================================
 *
 * PERF FIXES:
 *  FIX 2 — submitPeerEvals: batch contiguous Sheets API writes.
 *           Was: 2 × N individual setValue calls (2N I/O).
 *           Now: sort rows, detect runs, write each run in one
 *               getRange(row, 5, count, 2).setValues() call.
 *
 *  FIX 3 — Photo-save helpers: extract _getRootFolderId(ss) so
 *           the Settings!B3 read happens once per request.
 *           Collapse savePortalLoginPhoto / saveExamPhoto /
 *           saveViewerPhoto into savePhoto(base64Data, ctx)
 *           dispatcher — three identical I/O preambles become one.
 *           Public wrappers preserved so api.gs needs zero changes.
 * ==================================================================
 */

// --- PROJECT & PEER EVALUATION HANDLERS ---

function initializeProject(payload) {
  const lock = LockService.getScriptLock();
  try { lock.waitLock(10000); } catch (e) { return { success: false, error: "Server busy." }; }
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const rootFolder = DriveApp.getFolderById(PHOTO_FOLDER_ID);
    
    let projFolderIter = rootFolder.getFoldersByName("Project");
    let projFolder = projFolderIter.hasNext() ? projFolderIter.next() : rootFolder.createFolder("Project");
    let secFolderName = new Date().getFullYear().toString() + " " + payload.section;
    let secFolderIter = projFolder.getFoldersByName(secFolderName);
    let secFolder = secFolderIter.hasNext() ? secFolderIter.next() : projFolder.createFolder(secFolderName);
    let dateStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
    let dateFolderIter = secFolder.getFoldersByName(dateStr);
    let dateFolder = dateFolderIter.hasNext() ? dateFolderIter.next() : secFolder.createFolder(dateStr);
    let safeTitle = String(payload.title).replace(/[^a-zA-Z0-9_\s-]/g, "").trim() || "Untitled Project";
    let targetFolderIter = dateFolder.getFoldersByName(safeTitle);
    let targetFolder = targetFolderIter.hasNext() ? targetFolderIter.next() : dateFolder.createFolder(safeTitle);

    let pSheet = ss.getSheetByName("Projects");
    if (!pSheet) {
      pSheet = ss.insertSheet("Projects");
      pSheet.appendRow(["Timestamp", "Title", "Section", "Term", "Category", "Uploader", "Members", "Folder Link", "Grade", "Subject", "AY", "Semester"]);
    }
    
    let data = pSheet.getDataRange().getValues();
    let isRevision = false;
    for(let i = 1; i < data.length; i++) {
       if(String(data[i][1]).trim() === safeTitle && String(data[i][2]).trim() === payload.section) {
          pSheet.getRange(i + 1, 1).setValue(new Date()); 
          pSheet.getRange(i + 1, 6).setValue(payload.uploaderSno); 
          isRevision = true; break;
       }
    }
    
    if (!isRevision) {
      const activeSettings = getActiveSystemSettings();
      const activeAY  = activeSettings.ay  || "";
      const activeSem = activeSettings.semester || "";

      // Cols A-J (1-10): core data | Col K (11): A.Y. | Col L (12): Semester
      pSheet.appendRow([new Date(), safeTitle, payload.section, payload.term, payload.category, payload.uploaderSno, payload.members, targetFolder.getUrl(), "PENDING", payload.subject, activeAY, activeSem]);
      
      let peerSheet = ss.getSheetByName("Peer Evaluations");
      if (!peerSheet) {
         peerSheet = ss.insertSheet("Peer Evaluations");
         peerSheet.appendRow(["Timestamp", "Project Title", "Rater Sno", "Target Sno", "Rating (1-10)", "Status"]);
      }
      let memArray = payload.members.split(",").map(s => s.trim()).filter(s => s !== "");
      if (memArray.length > 1) {
         for (let i = 0; i < memArray.length; i++) {
            for (let j = 0; j < memArray.length; j++) {
               if (i !== j) peerSheet.appendRow([new Date(), safeTitle, memArray[i], memArray[j], "", "PENDING"]);
            }
         }
      }
    }
    lock.releaseLock(); return { success: true, folderId: targetFolder.getId(), isRevision: isRevision };
  } catch (e) { lock.releaseLock(); return { success: false, error: e.toString() }; }
}

function uploadProjectFile(payload) {
  try {
    const folder = DriveApp.getFolderById(payload.folderId);
    let blob = Utilities.newBlob(Utilities.base64Decode(payload.base64Data), payload.mimeType, payload.fileName);
    folder.createFile(blob);
    return { success: true };
  } catch (e) {
    return { success: false, error: e.toString() };
  }
}

// =============================================================================
// FIX 2: submitPeerEvals — batched contiguous Sheets writes
// =============================================================================
// Before: every eval wrote two separate setValue() calls (40 for 20 evals).
// After:  evals are sorted by row, then consecutive rows are collapsed into
//         a single getRange(startRow, 5, runLen, 2).setValues() call.
//
// Worst case (no consecutive rows):  20 writes  (was 40)
// Best  case (all rows consecutive): 1  write   (was 40)
// =============================================================================
function submitPeerEvals(payload) {
  const lock = LockService.getScriptLock();
  try { lock.waitLock(10000); } catch(e) { return { success: false, error: "Server busy" }; }
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const peerSheet = ss.getSheetByName("Peer Evaluations");
    if (!peerSheet) throw new Error("Peer Evaluations sheet not found.");

    // 1. Sort by rowIdx ascending so consecutive rows are adjacent
    const sorted = payload.evals.slice().sort((a, b) => a.rowIdx - b.rowIdx);

    // 2. Walk sorted list, detecting contiguous runs
    let i = 0;
    while (i < sorted.length) {
      const runStartRow = sorted[i].rowIdx;
      const runValues   = [[sorted[i].rating, "COMPLETED"]];

      // Extend run while the next item is exactly one row later
      let j = i + 1;
      while (j < sorted.length && sorted[j].rowIdx === sorted[j - 1].rowIdx + 1) {
        runValues.push([sorted[j].rating, "COMPLETED"]);
        j++;
      }

      // One API call writes the entire run (cols 5 = Rating, 6 = Status)
      peerSheet.getRange(runStartRow, 5, runValues.length, 2).setValues(runValues);

      i = j; // advance past this run
    }

    lock.releaseLock();
    return { success: true };
  } catch(e) {
    lock.releaseLock();
    return { success: false, error: e.toString() };
  }
}

// --- HELPERS EXTRACTED FOR DATABASE DASHBOARD ---
function fetchUserProjects(ss, targetStudent, nameMap) {
  let userProjects = [];
  const projSheet = ss.getSheetByName("Projects");
  if (!projSheet) return userProjects;

  const projData = projSheet.getDataRange().getValues();
  for (let i = 1; i < projData.length; i++) {
    let rowMembers = String(projData[i][6]).toUpperCase();
    if (rowMembers.includes(targetStudent)) {
       let uploaderSno = String(projData[i][5]).trim();
       userProjects.push({
         timestamp: projData[i][0], title: projData[i][1], term: projData[i][3], category: projData[i][4],
         uploader: nameMap[uploaderSno] || uploaderSno,
         members: String(projData[i][6]).split(',').map(s => nameMap[s.trim()] || s.trim()), 
         grade: projData[i][8]
       });
    }
  }
  return userProjects;
}

function fetchPendingEvals(ss, targetStudent, nameMap) {
  let pendingEvals = [];
  const peerSheet = ss.getSheetByName("Peer Evaluations");
  if (!peerSheet) return pendingEvals;

  const peerData = peerSheet.getDataRange().getValues();
  for(let i=1; i<peerData.length; i++) {
     if(String(peerData[i][2]).trim().toUpperCase() === targetStudent && String(peerData[i][5]).toUpperCase() === "PENDING") {
        let tSno = String(peerData[i][3]).trim();
        pendingEvals.push({ rowIdx: i + 1, title: peerData[i][1], targetName: nameMap[tSno] || tSno });
     }
  }
  return pendingEvals;
}

// =============================================================================
// FIX 3: Unified photo-save infrastructure
// =============================================================================
// Before: savePortalLoginPhoto, saveExamPhoto, saveViewerPhoto each did:
//   ss.getSheetByName("Settings") + getRange("B3").getValue()  — 3 separate
//   Sheets reads of the exact same cell per request.
//
// After:
//   _getRootFolderId(ss)   — reads Settings!B3 exactly once.
//   _decodePhoto(base64)   — shared base64 → blob helper.
//   savePhoto(base64, ctx) — single dispatcher covering all 5 scenarios.
//
// Public wrappers kept so the doPost router in api.gs is unchanged.
// =============================================================================

/**
 * _getRootFolderId(ss)
 * Returns the Drive root folder ID, preferring the override in Settings!B3
 * over the global PHOTO_FOLDER_ID constant.  Called once per savePhoto().
 */
function _getRootFolderId(ss) {
  try {
    const settingsSheet = ss.getSheetByName("Settings");
    if (settingsSheet) {
      const override = String(settingsSheet.getRange("B3").getValue()).trim();
      if (override) return override;
    }
  } catch(e) { /* fall through */ }
  return PHOTO_FOLDER_ID;
}

/**
 * _decodePhoto(base64Data)
 * Handles both data-URI ("data:image/jpeg;base64,...") and raw base64.
 * Returns { contentType, bytes } ready for Utilities.newBlob().
 */
function _decodePhoto(base64Data) {
  if (base64Data.indexOf(',') > -1) {
    const contentType = base64Data.substring(5, base64Data.indexOf(';'));
    const bytes = Utilities.base64Decode(base64Data.split(',')[1]);
    return { contentType, bytes };
  }
  return { contentType: MimeType.JPEG, bytes: Utilities.base64Decode(base64Data) };
}

/**
 * savePhoto(base64Data, ctx)
 * Central photo-save dispatcher.  Reads the root folder ID once, then
 * branches on ctx.scenario to build the correct Drive folder path.
 *
 * ctx fields:
 *   scenario : "LOGIN" | "QUIZ_STANDARD" | "QUIZ_MONITORED"
 *              | "BOOK_STANDARD" | "BOOK_MONITORED"
 *   name     : student display name
 *   sno      : student number
 *   section  : "COURSE YR-SEC"  (LOGIN / BOOK_*)
 *   course   : course code      (QUIZ_*)
 *   yrSec    : year-section     (QUIZ_*)
 */
function savePhoto(base64Data, ctx) {
  try {
    const ss         = SpreadsheetApp.getActiveSpreadsheet();
    const folderId   = _getRootFolderId(ss);          // single Settings!B3 read
    const rootFolder = DriveApp.getFolderById(folderId);
    const now        = new Date();
    const YYYY       = Utilities.formatDate(now, "GMT+8", "yyyy");
    const YYYYMMDD   = Utilities.formatDate(now, "GMT+8", "yyyyMMdd");
    const timeStr    = Utilities.formatDate(now, "GMT+8", "HHmmss");
    const { contentType, bytes } = _decodePhoto(base64Data);

    let targetFolder, fileName;

    switch (ctx.scenario) {

      case "LOGIN": {
        // Drive path: Login / [YYYY SECTION] / [YYYYMMDD]
        const label   = `${YYYY} ${ctx.section}`.trim().replace(/\//g, "-");
        const lf      = getOrCreateFolder(rootFolder, "Login");
        const cf      = getOrCreateFolder(lf, label);
        targetFolder  = getOrCreateFolder(cf, YYYYMMDD);
        fileName      = `${ctx.name}_${ctx.sno}_${timeStr}.jpg`;
        break;
      }

      case "QUIZ_STANDARD": {
        // Drive path: Quiz / [YYYY COURSE YRSEC] / [YYYYMMDD]
        const section = `${ctx.course} ${ctx.yrSec}`;
        const label   = `${YYYY} ${section}`.trim().replace(/\//g, "-");
        const qf      = getOrCreateFolder(rootFolder, "Quiz");
        const cf      = getOrCreateFolder(qf, label);
        targetFolder  = getOrCreateFolder(cf, YYYYMMDD);
        fileName      = `${ctx.name}_${ctx.sno}_${timeStr}.jpg`;
        break;
      }

      case "QUIZ_MONITORED": {
        // Drive path: Quiz / Monitored / [YYYY COURSE YRSEC] / [SNO_NAME] / [YYYYMMDD]
        const section = `${ctx.course} ${ctx.yrSec}`;
        const label   = `${YYYY} ${section}`.trim().replace(/\//g, "-");
        const qf      = getOrCreateFolder(rootFolder, "Quiz");
        const mf      = getOrCreateFolder(qf, "Monitored");
        const cf      = getOrCreateFolder(mf, label);
        const sf      = getOrCreateFolder(cf, `${ctx.sno}_${ctx.name.toUpperCase()}`);
        targetFolder  = getOrCreateFolder(sf, YYYYMMDD);
        fileName      = `${YYYYMMDD}_${ctx.sno}_${timeStr}.jpg`;
        break;
      }

      case "BOOK_STANDARD": {
        // Drive path: Book / [YYYY SECTION] / [YYYYMMDD]
        const label   = `${YYYY} ${ctx.section}`.trim().replace(/\//g, "-");
        const bf      = getOrCreateFolder(rootFolder, "Book");
        const cf      = getOrCreateFolder(bf, label);
        targetFolder  = getOrCreateFolder(cf, YYYYMMDD);
        fileName      = `${ctx.name}_${ctx.sno}_${timeStr}.jpg`;
        break;
      }

      case "BOOK_MONITORED": {
        // Drive path: Book / Monitored / [YYYY SECTION] / [SNO_NAME] / [YYYYMMDD]
        const label   = `${YYYY} ${ctx.section}`.trim().replace(/\//g, "-");
        const bf      = getOrCreateFolder(rootFolder, "Book");
        const mf      = getOrCreateFolder(bf, "Monitored");
        const cf      = getOrCreateFolder(mf, label);
        const sf      = getOrCreateFolder(cf, `${ctx.sno}_${ctx.name.toUpperCase()}`);
        targetFolder  = getOrCreateFolder(sf, YYYYMMDD);
        fileName      = `${YYYYMMDD}_${ctx.sno}_${timeStr}.jpg`;
        break;
      }

      default:
        throw new Error("savePhoto: unknown scenario: " + ctx.scenario);
    }

    targetFolder.createFile(Utilities.newBlob(bytes, contentType, fileName));
    return { success: true };
  } catch (e) {
    return { success: false, error: e.toString() };
  }
}

// ── Public wrappers — api.gs router calls these by name, no changes needed ───

function savePortalLoginPhoto(base64Data, name, sno, section) {
  return savePhoto(base64Data, { scenario: "LOGIN", name, sno, section });
}

function saveExamPhoto(base64Data, name, sno, course, yrSec, examName) {
  const isMonitor = String(examName).startsWith("MONITOR_");
  return savePhoto(base64Data, {
    scenario: isMonitor ? "QUIZ_MONITORED" : "QUIZ_STANDARD",
    name, sno, course, yrSec, examName
  });
}

function saveViewerPhoto(base64Data, name, sno, type, section) {
  return savePhoto(base64Data, {
    scenario: type === "LOGIN" ? "BOOK_STANDARD" : "BOOK_MONITORED",
    name, sno, section
  });
}

// ── Unchanged utilities ───────────────────────────────────────────────────────

function normalize(text) { return text ? text.toString().trim().toUpperCase() : ""; }
function getOrCreateFolder(parent, name) { const f = parent.getFoldersByName(name); return f.hasNext() ? f.next() : parent.createFolder(name); }

function uploadImageToDrive(base64String, fileName) {
  const folder = DriveApp.getFolderById(PHOTO_FOLDER_ID);
  let data = base64String;
  if (data.indexOf(',') > -1) { data = data.split(',')[1]; }
  const blob = Utilities.newBlob(Utilities.base64Decode(data), MimeType.JPEG, fileName + ".jpg");
  const file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return "https://drive.google.com/thumbnail?sz=w200&id=" + file.getId();
}

function getViewerImages(chapterName, studentSection) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const data = ss.getSheetByName("Viewer Settings").getDataRange().getValues();
  let folderId = null, isAllowed = false, cleanStudent = normalize(studentSection);

  for (let i = 1; i < data.length; i++) {
    if (data[i][0].toString().trim() === chapterName) { 
      folderId = data[i][1]; 
      let permittedRaw = data[i][2] ? data[i][2].toString().trim() : "";
      if (permittedRaw !== "") {
        let allowedList = permittedRaw.split('|').map(s => normalize(s));
        if (allowedList.includes(cleanStudent)) isAllowed = true;
      }
      break; 
    }
  }
  if (!folderId) return { error: "Folder not found" };
  if (!isAllowed) return { error: "ACCESS_DENIED" };

  const files = DriveApp.getFolderById(folderId).getFiles();
  let imageList = [];
  while (files.hasNext()) {
    let file = files.next();
    if (file.getMimeType().match(/image\/.*/)) imageList.push({ id: file.getId(), name: file.getName() });
  }
  imageList.sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric: true}));
  return { success: true, images: imageList.map(item => item.id) };
}

function logViewerTransaction(action, name, sno) {
  try { SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Viewer Logs").appendRow([new Date(), name, sno, action]); } catch(e) {}
}