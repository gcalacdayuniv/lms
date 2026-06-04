/**
 * ==================================================================
 * reports.gs - SPREADSHEET CUSTOM MENUS & REPORTS
 * ==================================================================
 */

function onOpen() {
  const ui = SpreadsheetApp.getUi();
  ui.createMenu('🎓 Grading Portal')
      .addItem('Generate Grade Report', 'openReportDialog')
      .addSeparator()
      .addItem('Generate Exception Report', 'openExceptionDialog')
      .addToUi();
}

function getReportFilterOptions() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sections = new Set(), subjects = new Set();
  
  const infoSheet = ss.getSheetByName("Student Information");
  if (infoSheet) {
    const data = infoSheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      let course = String(data[i][3]).toUpperCase().trim();
      let yrSec = String(infoSheet.getRange(i + 1, 5).getDisplayValue()).toUpperCase().trim();
      if (course && yrSec) sections.add(`${course} ${yrSec}`);
    }
  }
  const subjSheet = ss.getSheetByName("Subjects");
  if (subjSheet) {
    const data = subjSheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      let subj = String(data[i][1]).toUpperCase().trim();
      if (subj) subjects.add(subj);
    }
  }
  return { sections: Array.from(sections).sort(), subjects: Array.from(subjects).sort() };
}

function openReportDialog() {
  const htmlString = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 20px; color: #1e293b; background: #f8fafc; margin: 0; }
        .container { background: white; padding: 20px; border-radius: 8px; box-shadow: 0 4px 6px rgba(0,0,0,0.05); }
        label { display: block; font-weight: bold; margin-top: 15px; margin-bottom: 5px; font-size: 13px; color: #475569; text-transform: uppercase; letter-spacing: 0.5px; }
        select, button { width: 100%; padding: 12px; border-radius: 6px; border: 1px solid #cbd5e1; font-size: 14px; box-sizing: border-box; outline: none; }
        select:focus { border-color: #3b82f6; }
        button { background: #3b82f6; color: white; font-weight: bold; border: none; margin-top: 25px; cursor: pointer; transition: 0.2s; }
        button:hover { background: #2563eb; }
        button:disabled { background: #94a3b8; cursor: not-allowed; }
        .loader { border: 3px solid #f3f3f3; border-top: 3px solid #3b82f6; border-radius: 50%; width: 16px; height: 16px; animation: spin 1s linear infinite; display: inline-block; vertical-align: middle; margin-right: 8px; }
        @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
      </style>
    </head>
    <body>
      <div class="container">
        <div id="loading" style="text-align:center; padding: 40px 0; color: #64748b; font-weight: bold;">
          <div class="loader" style="width:24px; height:24px; margin-bottom:10px;"></div><br>Scanning Database...
        </div>
        
        <div id="form" style="display:none;">
          <label>Filter by Section</label>
          <select id="sec"><option value="ALL">-- ALL SECTIONS --</option></select>
          
          <label>Filter by Subject</label>
          <select id="subj"><option value="ALL">-- ALL SUBJECTS --</option></select>
          
          <label>Sort Report By</label>
          <select id="sortBy">
            <option value="name">Student Last Name</option>
            <option value="sno">Student Number</option>
            <option value="grade">Overall Grade Rating</option>
          </select>
          
          <label>Sort Order</label>
          <select id="sortOrder">
            <option value="asc">Ascending (A-Z / Lowest to Highest)</option>
            <option value="desc">Descending (Z-A / Highest to Lowest)</option>
          </select>
          
          <button id="btn" onclick="generate()">Generate Report</button>
        </div>
      </div>

      <script>
        google.script.run.withSuccessHandler(function(data) {
          const secSelect = document.getElementById('sec');
          data.sections.forEach(s => secSelect.innerHTML += '<option value="' + s + '">' + s + '</option>');
          
          const subjSelect = document.getElementById('subj');
          data.subjects.forEach(s => subjSelect.innerHTML += '<option value="' + s + '">' + s + '</option>');
          
          document.getElementById('loading').style.display = 'none';
          document.getElementById('form').style.display = 'block';
        }).getReportFilterOptions();

        function generate() {
          document.getElementById('btn').disabled = true;
          document.getElementById('btn').innerHTML = '<div class="loader" style="border-top-color:white;"></div> Generating...';
          
          const config = {
            section: document.getElementById('sec').value,
            subject: document.getElementById('subj').value,
            sortBy: document.getElementById('sortBy').value,
            sortOrder: document.getElementById('sortOrder').value
          };
          
          google.script.run.withSuccessHandler(function() {
            google.script.host.close();
          }).generateGradeReport(config);
        }
      </script>
    </body>
    </html>
  `;
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(htmlString).setWidth(450).setHeight(550), 'Grade Report Settings');
}

function generateGradeReport(config) {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  
  const infoSheet = ss.getSheetByName("Student Information");
  if (!infoSheet) return;
  const studentData = infoSheet.getDataRange().getValues();
  let students = {};
  
  for (let i = 1; i < studentData.length; i++) {
    let sno = String(studentData[i][0]).trim();
    if (!sno) continue;
    let name = String(studentData[i][1]).toUpperCase().trim();
    let course = String(studentData[i][3]).toUpperCase().trim();
    let yrSec = String(infoSheet.getRange(i + 1, 5).getDisplayValue()).toUpperCase().trim();
    let section = `${course} ${yrSec}`;
    
    if (config.section !== "ALL" && section !== config.section) continue;
    students[sno] = { name: name, section: section, subjects: [] };
  }

  const subjSheet = ss.getSheetByName("Subjects");
  if (subjSheet) {
    const subjData = subjSheet.getDataRange().getValues();
    for (let i = 1; i < subjData.length; i++) {
      let sec = String(subjData[i][0]).toUpperCase().trim();
      let subj = String(subjData[i][1]).toUpperCase().trim();
      if (config.subject !== "ALL" && subj !== config.subject) continue;
      for (let sno in students) {
        if (students[sno].section === sec) students[sno].subjects.push(subj);
      }
    }
  }

  let hasData = false;
  for (let s in students) { if (students[s].subjects.length > 0) hasData = true; }
  if (!hasData) { ui.alert("No Results", "No students or subjects matched your filter criteria.", ui.ButtonSet.OK); return; }

  let masterlist = {}; 
  const masterSheet = ss.getSheetByName("Exam Masterlist");
  if (masterSheet) {
    const mData = masterSheet.getDataRange().getValues();
    for (let i = 1; i < mData.length; i++) {
      let sec = String(mData[i][0]).toUpperCase().trim();
      let subj = String(mData[i][1]).toUpperCase().trim();
      let rawTerm = String(mData[i][2]).toLowerCase().trim();
      let term = rawTerm.includes("midterm") ? "midterm" : (rawTerm.includes("final") ? "finals" : null);
      let baseName = String(mData[i][3]).toUpperCase().trim();
      if (term && baseName) {
        if (!masterlist[sec]) masterlist[sec] = {};
        if (!masterlist[sec][subj]) masterlist[sec][subj] = { midterm: [], finals: [] };
        masterlist[sec][subj][term].push(baseName);
      }
    }
  }

  let quizzes = {}; 
  const subSheet = ss.getSheetByName("Submissions");
  if (subSheet) {
    const subData = subSheet.getDataRange().getValues();
    for(let i = 1; i < subData.length; i++) {
      let sno = String(subData[i][2]).trim();
      let type = String(subData[i][9]).toUpperCase().trim();
      if (!students[sno] || type === "AUTOSAVE") continue;
      
      let examName = String(subData[i][12]).toUpperCase().trim();
      let pct = parseFloat(String(subData[i][10]).replace('%','')) || 0;
      
      let isRetake = examName.endsWith("RETAKE") || type === "RETAKE";
      let isMissed = examName.endsWith("MISSED") || type === "MISSED";
      let isManualVoid = (type === "ABSENT");
      let isAbsentPenalized = examName.endsWith("ABSENT") && !isManualVoid;
      
      if (isRetake || isMissed) pct = Math.max(0, pct - 5); 
      if (isAbsentPenalized) pct = Math.max(0, pct - 15);
      if (isManualVoid) pct = 0; 
      
      let term = examName.includes("MIDTERM") ? "midterm" : (examName.includes("FINAL") ? "finals" : null);
      let subj = students[sno].subjects.find(s => examName.startsWith(s));
      
      if (subj && term) {
        let baseExamName = examName.replace(/\s*(ABSENT|RETAKE|MISSED|ERROR)$/i, "").trim();
        if (!quizzes[sno]) quizzes[sno] = {};
        if (!quizzes[sno][subj]) quizzes[sno][subj] = {};
        quizzes[sno][subj][baseExamName] = { pct: pct, isRetake: isRetake, isMissed: isMissed, term: term };
      }
    }
  }

  let majors = {};
  const majSheet = ss.getSheetByName("Major Exams");
  if (majSheet) {
    const majData = majSheet.getDataRange().getValues();
    for (let i = 1; i < majData.length; i++) {
      let sno = String(majData[i][0]).trim();
      if (!students[sno]) continue;
      let subj = String(majData[i][1]).toUpperCase().trim();
      let rawTerm = String(majData[i][2]).toLowerCase().trim();
      let term = rawTerm.includes("midterm") ? "midterm" : (rawTerm.includes("final") ? "finals" : null);
      let score = parseFloat(majData[i][3]) || 0;
      let total = parseFloat(majData[i][4]) || 1;
      let rawPct = (score / total) * 100;
      let pct = (rawPct * 0.60) + 40;
      if (subj && term) {
        if (!majors[sno]) majors[sno] = {};
        if (!majors[sno][subj]) majors[sno][subj] = {};
        majors[sno][subj][term] = pct;
      }
    }
  }

  let pacs = {};
  const pacSheet = ss.getSheetByName("PAC");
  if (pacSheet) {
    const pacData = pacSheet.getDataRange().getValues();
    for (let i = 1; i < pacData.length; i++) {
      let sno = String(pacData[i][0]).trim();
      if (!students[sno]) continue;
      let subj = String(pacData[i][1]).toUpperCase().trim();
      let rawTerm = String(pacData[i][2]).toLowerCase().trim();
      let term = rawTerm.includes("midterm") ? "midterm" : (rawTerm.includes("final") ? "finals" : null);
      if (subj && term) {
        if (!pacs[sno]) pacs[sno] = {};
        if (!pacs[sno][subj]) pacs[sno][subj] = {};
        pacs[sno][subj][term] = { part: parseFloat(pacData[i][3]) || 0, cond: parseFloat(pacData[i][5]) || 0 };
      }
    }
  }

  // --- INJECT PROJECT & PEER EVALUATION GRADES ---
 let projectGrades = {};
 const projSheet = ss.getSheetByName("Projects");
 const peerSheet = ss.getSheetByName("Peer Evaluations");
 
 if (projSheet) {
   let pData = projSheet.getDataRange().getValues();
   let peerData = peerSheet ? peerSheet.getDataRange().getValues() : [];
   
   for (let i = 1; i < pData.length; i++) {
     let membersStr = String(pData[i][6]).toUpperCase();
     let groupGrade = String(pData[i][8]).trim();
     let subj = String(pData[i][9]).toUpperCase().trim();
     let rawTerm = String(pData[i][3]).toLowerCase().trim();
     let term = rawTerm.includes("midterm") ? "midterm" : (rawTerm.includes("final") ? "finals" : null);
     let category = String(pData[i][4]).toUpperCase().trim();
     let title = pData[i][1];

     if (groupGrade !== "PENDING" && groupGrade !== "" && term) {
       // Read weight columns (M=13, N=14, O=15 → index 12, 13, 14)
       let projWeight = parseFloat(pData[i][12]) || 100;
       let peerWeight = parseFloat(pData[i][13]) || 0;
       let baseScore  = parseFloat(pData[i][14]) || 0;

       for (let sno in students) {
         if (membersStr.includes(sno)) {
           let peerRatings = [];
           for (let r = 1; r < peerData.length; r++) {
             if (peerData[r][1] === title &&
                 String(peerData[r][3]).trim().toUpperCase() === sno &&
                 String(peerData[r][5]) === "COMPLETED") {
               peerRatings.push(parseFloat(peerData[r][4]));
             }
           }
           let finalGrade = computeProjectFinalGrade(parseFloat(groupGrade), peerRatings, projWeight, peerWeight, baseScore);

           if (!projectGrades[sno]) projectGrades[sno] = {};
           if (!projectGrades[sno][subj]) projectGrades[sno][subj] = {};
           if (!projectGrades[sno][subj][term]) projectGrades[sno][subj][term] = { quizzes: [], majors: [] };

           if (category === "CAPSTONE" || category === "PROJECT") {
             projectGrades[sno][subj][term].majors.push(finalGrade);
           } else {
             projectGrades[sno][subj][term].quizzes.push(finalGrade);
           }
         }
       }
     }
   }
 }
 // -----------------------------------------------

 // Live Attendance Integration.
  // FIX 4: This is the single attendance read for the entire grade report.
  //   It covers all students in one pass — no per-student re-reads.
  //   The map is consumed inline in the loop below; getLecturerStudentDetails
  //   (called later via a separate HTTP request) builds its own map because
  //   GAS is stateless between requests.
  let liveAtt = getCalculatedAttendance(ss);
  let outputData = [];
  
  for (let sno in students) {
    let st = students[sno];
    st.subjects.forEach(subj => {
      let row = [st.section, sno, st.name, subj];
      let termsTotal = [];
      
      ['midterm', 'finals'].forEach(term => {
        let quizAvg = 75; 
        let termQuizzes = [];
        let reqList = [];
        if (masterlist[st.section] && masterlist[st.section][subj] && masterlist[st.section][subj][term]) reqList = masterlist[st.section][subj][term];
        if (masterlist["ALL"] && masterlist["ALL"][subj] && masterlist["ALL"][subj][term]) reqList = reqList.concat(masterlist["ALL"][subj][term]);
        
        if (reqList.length === 0) {
          if (quizzes[sno] && quizzes[sno][subj]) {
            for (let bName in quizzes[sno][subj]) { if (quizzes[sno][subj][bName].term === term) termQuizzes.push(quizzes[sno][subj][bName].pct); }
          }
        } else {
          reqList.forEach(reqBase => {
            if (quizzes[sno] && quizzes[sno][subj] && quizzes[sno][subj][reqBase]) { termQuizzes.push(quizzes[sno][subj][reqBase].pct); } 
            else { termQuizzes.push(0); }
          });
        }
        
        // --- Combine standard quizzes with project quizzes ---
        if (projectGrades[sno] && projectGrades[sno][subj] && projectGrades[sno][subj][term] && projectGrades[sno][subj][term].quizzes.length > 0) {
          termQuizzes = termQuizzes.concat(projectGrades[sno][subj][term].quizzes);
        }
        if (termQuizzes.length > 0) quizAvg = termQuizzes.reduce((a,b)=>a+b,0) / termQuizzes.length;
        
        // --- Combine standard major exams with capstone projects ---
        let termMajors = [];

        if (majors[sno] && majors[sno][subj] && majors[sno][subj][term]) {
          termMajors.push(majors[sno][subj][term]);
        }

        // Concatenate project grades FIRST
        if (projectGrades[sno] && projectGrades[sno][subj] && projectGrades[sno][subj][term] && projectGrades[sno][subj][term].majors.length > 0) {
          termMajors = termMajors.concat(projectGrades[sno][subj][term].majors);
        }

        // Add default 75 ONLY if no online major exam AND no capstone project exists
        if (termMajors.length === 0) {
          termMajors.push(75);
        }

        let majorGrade = termMajors.reduce((a,b) => a + b, 0) / termMajors.length;

        let partGrade = 0, condGrade = 0, attGrade = 100;
        
        if (pacs[sno] && pacs[sno][subj] && pacs[sno][subj][term]) {
          partGrade = pacs[sno][subj][term].part;
          condGrade = pacs[sno][subj][term].cond;
        }
        
        if (liveAtt[sno] && liveAtt[sno][subj] && liveAtt[sno][subj][term]) {
          let ad = liveAtt[sno][subj][term];
          if(ad.total > 0) attGrade = (ad.present / ad.total) * 100;
        }
        
        let termTotal = (majorGrade * 0.40) + (quizAvg * 0.25) + (partGrade * 0.20) + (attGrade * 0.10) + (condGrade * 0.05);
        termsTotal.push(termTotal);
        row.push(quizAvg.toFixed(2), majorGrade.toFixed(2), partGrade.toFixed(2), attGrade.toFixed(2), condGrade.toFixed(2), termTotal.toFixed(2));
      });
      
      let overall = ((termsTotal[0] + termsTotal[1]) / 2);
      let rounded = Math.round(overall);
      let numGrade = "5.00";
      if (rounded >= 97) numGrade = "1.00";
      else if (rounded >= 94) numGrade = "1.25";
      else if (rounded >= 91) numGrade = "1.50";
      else if (rounded >= 88) numGrade = "1.75";
      else if (rounded >= 85) numGrade = "2.00";
      else if (rounded >= 82) numGrade = "2.25";
      else if (rounded >= 79) numGrade = "2.50";
      else if (rounded >= 76) numGrade = "2.75";
      else if (rounded >= 75) numGrade = "3.00";
      
      row.push(overall.toFixed(2), numGrade);
      outputData.push(row);
    });
  }

  outputData.sort((a, b) => {
    let valA, valB;
    if (config.sortBy === 'sno') { valA = a[1]; valB = b[1]; }
    else if (config.sortBy === 'grade') { valA = parseFloat(a[16]) || 0; valB = parseFloat(b[16]) || 0; }
    else { valA = String(a[2]).trim().split(/\s+/).pop(); valB = String(b[2]).trim().split(/\s+/).pop(); }
    let cmp = 0;
    if (typeof valA === 'number') { cmp = valA - valB; } else { cmp = String(valA).localeCompare(String(valB)); }
    if (config.sortOrder === 'desc') cmp *= -1;
    if (cmp === 0) { let secCmp = String(a[0]).localeCompare(String(b[0])); if (secCmp !== 0) return secCmp; return String(a[3]).localeCompare(String(b[3])); }
    return cmp;
  });

  let reportSheet = ss.getSheetByName("Grade Report");
  if (!reportSheet) { reportSheet = ss.insertSheet("Grade Report"); } 
  else { reportSheet.clear(); if (reportSheet.getFilter()) reportSheet.getFilter().remove(); }

  const headers = [
    ["Section", "Student No", "Name", "Subject", 
     "MT Quiz (25%)", "MT Major (40%)", "MT Part (20%)", "MT Att (10%)", "MT Cond (5%)", "MT TOTAL",
     "FN Quiz (25%)", "FN Major (40%)", "FN Part (20%)", "FN Att (10%)", "FN Cond (5%)", "FN TOTAL",
     "OVERALL", "RATING"]
  ];

  let fullRange = reportSheet.getRange(1, 1, outputData.length + 1, headers[0].length);
  reportSheet.getRange(1, 1, 1, headers[0].length).setValues(headers).setBackground("#1e293b").setFontColor("white").setFontWeight("bold").setHorizontalAlignment("center");
                 
  if (outputData.length > 0) {
    reportSheet.getRange(2, 1, outputData.length, outputData[0].length).setValues(outputData);
    reportSheet.autoResizeColumns(1, 4);
    fullRange.createFilter();
    const rules = [
      SpreadsheetApp.newConditionalFormatRule().whenNumberBetween(1.0, 3.0).setBackground("#e6f4ea").setFontColor("#137333").setRanges([reportSheet.getRange(2, 18, outputData.length, 1)]).build(),
      SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo("5.00").setBackground("#fce8e6").setFontColor("#c5221f").setRanges([reportSheet.getRange(2, 18, outputData.length, 1)]).build()
    ];
    reportSheet.setConditionalFormatRules(rules);
  }

  reportSheet.setFrozenRows(1); reportSheet.setFrozenColumns(3);
  ss.setActiveSheet(reportSheet);
  ui.alert("Success!", "Grade Report generated and sorted successfully.", ui.ButtonSet.OK);
}

function openExceptionDialog() {
  const htmlString = `
    <!DOCTYPE html>
    <html><head><style>
        body { font-family: sans-serif; padding: 20px; background: #f8fafc; margin: 0; }
        .container { background: white; padding: 20px; border-radius: 8px; box-shadow: 0 4px 6px rgba(0,0,0,0.05); }
        label { display: block; font-weight: bold; margin-top: 15px; margin-bottom: 5px; font-size: 13px; color: #475569; text-transform: uppercase; }
        select, button { width: 100%; padding: 12px; border-radius: 6px; border: 1px solid #cbd5e1; font-size: 14px; box-sizing: border-box; outline: none; }
        button { background: #ef4444; color: white; font-weight: bold; border: none; margin-top: 25px; cursor: pointer; }
        button:hover { background: #dc2626; }
        .loader { border: 3px solid #f3f3f3; border-top: 3px solid #ef4444; border-radius: 50%; width: 16px; height: 16px; animation: spin 1s linear infinite; display: inline-block; vertical-align: middle; margin-right: 8px; }
        @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
      </style></head><body>
      <div class="container">
        <div id="loading" style="text-align:center; padding: 40px 0;"><div class="loader"></div><br>Scanning Database...</div>
        <div id="form" style="display:none;">
          <label>Filter by Section</label><select id="sec"><option value="ALL">-- ALL SECTIONS --</option></select>
          <label>Filter by Subject</label><select id="subj"><option value="ALL">-- ALL SUBJECTS --</option></select>
          <label>Filter by Term</label><select id="term"><option value="ALL">-- ALL TERMS --</option><option value="midterm">Midterm</option><option value="finals">Finals</option></select>
          <label>Filter by Exception Type</label>
          <select id="type">
            <option value="ALL">-- ALL EXCEPTIONS --</option>
            <option value="MISSED">Missed (No Attempt)</option>
            <option value="ABANDONED">Abandoned (Started, No Submission)</option>
            <option value="VIOLATION">Tab Switch Violation</option>
            <option value="ABSENT">Marked Absent</option>
          </select>
          <button id="btn" onclick="generate()">Generate Report</button>
        </div>
      </div>
      <script>
        google.script.run.withSuccessHandler(function(data) {
          const secSelect = document.getElementById('sec'); data.sections.forEach(s => secSelect.innerHTML += '<option value="' + s + '">' + s + '</option>');
          const subjSelect = document.getElementById('subj'); data.subjects.forEach(s => subjSelect.innerHTML += '<option value="' + s + '">' + s + '</option>');
          document.getElementById('loading').style.display = 'none'; document.getElementById('form').style.display = 'block';
        }).getReportFilterOptions();
        function generate() {
          document.getElementById('btn').disabled = true; document.getElementById('btn').innerHTML = 'Generating...';
          const config = { section: document.getElementById('sec').value, subject: document.getElementById('subj').value, term: document.getElementById('term').value, type: document.getElementById('type').value };
          google.script.run.withSuccessHandler(function() { google.script.host.close(); }).generateFilteredExceptionReport(config);
        }
      </script></body></html>`;
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(htmlString).setWidth(450).setHeight(550), 'Exception Settings');
}

function generateFilteredExceptionReport(config) {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  
  let students = {};
  const infoSheet = ss.getSheetByName("Student Information");
  if(infoSheet) {
    let data = infoSheet.getDataRange().getValues();
    for(let i=1; i<data.length; i++) {
      let sno = String(data[i][0]).trim(); if(!sno) continue;
      let course = String(data[i][3]).toUpperCase().trim();
      let yrSec = String(infoSheet.getRange(i+1, 5).getDisplayValue()).toUpperCase().trim();
      let section = `${course} ${yrSec}`;
      if (config.section !== "ALL" && section !== config.section) continue;
      students[sno] = { name: String(data[i][1]).toUpperCase(), course: course, yrSec: yrSec, section: section, subjects: [] };
    }
  }
  
  const subjSheet = ss.getSheetByName("Subjects");
  if(subjSheet) {
    let data = subjSheet.getDataRange().getValues();
    for(let i=1; i<data.length; i++) {
      let sec = String(data[i][0]).toUpperCase().trim(); let subj = String(data[i][1]).toUpperCase().trim();
      if (config.subject !== "ALL" && subj !== config.subject) continue;
      for(let sno in students) { if(students[sno].section === sec) students[sno].subjects.push(subj); }
    }
  }
  
  let requiredExams = {}; 
  const masterSheet = ss.getSheetByName("Exam Masterlist");
  if(masterSheet) {
    let data = masterSheet.getDataRange().getValues();
    for(let i=1; i<data.length; i++) {
       let sec = String(data[i][0]).toUpperCase().trim(); let subj = String(data[i][1]).toUpperCase().trim();
       let rawTerm = String(data[i][2]).toLowerCase().trim(); let term = rawTerm.includes("midterm") ? "midterm" : (rawTerm.includes("final") ? "finals" : null);
       let baseName = String(data[i][3]).toUpperCase().trim();
       if (config.term !== "ALL" && term !== config.term) continue;
       if(!requiredExams[sec]) requiredExams[sec] = {};
       if(!requiredExams[sec][subj]) requiredExams[sec][subj] = [];
       requiredExams[sec][subj].push(baseName);
    }
  }
  
  let studentSubmissions = {}; let exceptions = []; 
  const subSheet = ss.getSheetByName("Submissions");
  if(subSheet) {
    let data = subSheet.getDataRange().getValues();
    for(let i=1; i<data.length; i++) {
      let sno = String(data[i][2]).trim(); let type = String(data[i][9]).trim();
      let examName = String(data[i][12]).toUpperCase().trim();
      let baseName = examName.replace(/\s*(ABSENT|RETAKE|MISSED|ERROR)$/i, "").trim();
      if(type.toUpperCase() === "AUTOSAVE") continue;
      if(!studentSubmissions[sno]) studentSubmissions[sno] = {};
      studentSubmissions[sno][baseName] = { type: type.toUpperCase(), examName: examName, displayScore: `${data[i][6]}/${data[i][8]}` };
    }
  }

  let absencesByStudent = {};
  const attSheet = ss.getSheetByName("Attendance Log");
  if(attSheet) {
    let attData = attSheet.getDataRange().getValues();
    for(let i=1; i<attData.length; i++) {
      let attDate = new Date(attData[i][0]);
      let sno = String(attData[i][1]).trim();
      let subj = String(attData[i][4]).toUpperCase().trim();
      let status = String(attData[i][6]).toUpperCase().trim();
      if (status === "ABSENT" && !isNaN(attDate.getTime())) {
        if(!absencesByStudent[sno]) absencesByStudent[sno] = {};
        if(!absencesByStudent[sno][subj]) absencesByStudent[sno][subj] = [];
        absencesByStudent[sno][subj].push(attDate);
      }
    }
  }

  let examLogins = {};
  const logSheet = ss.getSheetByName("Login Logs"); 
  if(logSheet) {
    let logData = logSheet.getDataRange().getValues();
    for(let i=1; i<logData.length; i++) {
      let rowText = logData[i].join(" ").toUpperCase();
      let sno1 = String(logData[i][0]).trim(), sno2 = String(logData[i][1]).trim(), sno3 = String(logData[i][2]).trim();
      let targetSno = students[sno1] ? sno1 : (students[sno2] ? sno2 : (students[sno3] ? sno3 : null));
      if (targetSno) {
         if(!examLogins[targetSno]) examLogins[targetSno] = "";
         examLogins[targetSno] += rowText + " || "; 
      }
    }
  }

  let examDatesCache = {};
  let getExamDate = (baseName, section) => {
     if (examDatesCache[baseName] === undefined) {
         examDatesCache[baseName] = {};
         let sheet = ss.getSheetByName(baseName);
         if (sheet && sheet.getLastRow() >= 5) {
             let schedData = sheet.getRange(5, 2, sheet.getLastRow() - 4, 4).getValues();
             for(let r=0; r<schedData.length; r++) {
                 let sec = String(schedData[r][0]).toUpperCase().trim();
                 let status = String(schedData[r][3]).toUpperCase().trim();
                 let start = new Date(schedData[r][1]);
                 if (status === "OPEN" && !isNaN(start.getTime())) {
                     if (!examDatesCache[baseName][sec]) examDatesCache[baseName][sec] = start;
                 }
             }
         }
     }
     return examDatesCache[baseName][section] || examDatesCache[baseName]["ALL"] || null;
  };
  
  for(let sno in students) {
    let st = students[sno];
    let expectedBaseNames = new Set();
    st.subjects.forEach(subj => {
       let reqs = [];
       if(requiredExams[st.section] && requiredExams[st.section][subj]) reqs = reqs.concat(requiredExams[st.section][subj]);
       if(requiredExams["ALL"] && requiredExams["ALL"][subj]) reqs = reqs.concat(requiredExams["ALL"][subj]);
       reqs.forEach(r => expectedBaseNames.add(r));
    });

    let submittedBaseNames = new Set();
    if(studentSubmissions[sno]) Object.keys(studentSubmissions[sno]).forEach(b => submittedBaseNames.add(b));
    let allBaseNamesToEvaluate = new Set([...expectedBaseNames, ...submittedBaseNames]);

    allBaseNamesToEvaluate.forEach(baseName => {
       let subState = studentSubmissions[sno] && studentSubmissions[sno][baseName];
       let exceptionType = null; let details = ""; let actualExamName = baseName;

       if(!subState && expectedBaseNames.has(baseName)) {
         let examStart = getExamDate(baseName, st.section);
         let wasAbsentOnExamDay = false;
         if (examStart && absencesByStudent[sno] && absencesByStudent[sno][st.subjects[0]]) {
             let absList = absencesByStudent[sno][st.subjects[0]];
             for (let aDate of absList) {
                if (aDate.getFullYear() === examStart.getFullYear() && aDate.getMonth() === examStart.getMonth() && aDate.getDate() === examStart.getDate()) {
                    wasAbsentOnExamDay = true; break;
                }
             }
         }

         let attemptedLogin = examLogins[sno] && examLogins[sno].includes(baseName);

         if (wasAbsentOnExamDay) { exceptionType = "ABSENT"; details = "Verified Absent on Scheduled Exam Date"; } 
         else if (attemptedLogin) { exceptionType = "ABANDONED"; details = "Logged in / Started Exam, but did not submit"; } 
         else { exceptionType = "MISSED"; details = "No Submission (Unexcused)"; }
         
       } else if (subState && subState.type === "VIOLATION") {
         exceptionType = "VIOLATION"; details = `Score: ${subState.displayScore}`; actualExamName = subState.examName;
       } else if (subState && subState.type === "ABSENT") {
         exceptionType = "ABSENT"; details = "Manually Voided / Marked Absent"; actualExamName = subState.examName;
       }

       if (exceptionType && (config.type === "ALL" || config.type === exceptionType)) {
         exceptions.push([st.course, st.yrSec, sno, st.name, actualExamName, exceptionType, details]);
       }
    });
  }
  
  if(exceptions.length === 0) return ui.alert("No Exceptions", "No records matched your filter criteria.", ui.ButtonSet.OK);
  
  let exSheet = ss.getSheetByName("Exception Report");
  if(!exSheet) { exSheet = ss.insertSheet("Exception Report"); }
  else { exSheet.clear(); if(exSheet.getFilter()) exSheet.getFilter().remove(); }
  
  let headers = [["Course", "Year & Section", "Student No", "Student Name", "Exam / Quiz Name", "Exception Type", "Details"]];
  exSheet.getRange(1, 1, 1, 7).setValues(headers).setBackground("#ef4444").setFontColor("white").setFontWeight("bold");
  exSheet.getRange(2, 1, exceptions.length, 7).setValues(exceptions);
  exSheet.autoResizeColumns(1, 7);
  exSheet.getRange(1, 1, exceptions.length + 1, 7).createFilter();
  ss.setActiveSheet(exSheet);
  ui.alert("Report Generated", `Found ${exceptions.length} exception(s) matching your filters.`, ui.ButtonSet.OK);
}