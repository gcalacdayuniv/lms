/**
 * ==================================================================
 * grades.gs - GRADE COMPUTATION & ATTENDANCE LOGIC
 * ==================================================================
 */

function normalizeAcademicTerm(rawString) {
    if (!rawString) return null;
    const squashed = String(rawString).toLowerCase().replace(/[\s\-_']/g, '');
    if (squashed.includes('midterm')) return 'midterm';
    if (squashed.includes('final'))   return 'finals';
    return null;
}

/**
 * computeProjectFinalGrade(projectGrade, peerRatings, projWeight, peerWeight, baseScore)
 *
 * Central formula used everywhere project grades are computed.
 *
 * @param {number}   projectGrade  Raw group grade (0-100) entered by the lecturer.
 * @param {number[]} peerRatings   Array of individual peer ratings (1-10 scale).
 * @param {number}   projWeight    % weight allocated to the project grade (default 100).
 * @param {number}   peerWeight    % weight allocated to peer evaluation (default 0).
 * @param {number}   baseScore     Minimum floor score (default 0).
 * @returns {number} Final computed grade, clamped to [0, 100].
 *
 * Steps:
 *  1. peerAvg  = average of peerRatings scaled to 0-100 (divide by 10 × 100).
 *               If no peer data, peerAvg falls back to peerWeight's share going to project.
 *  2. composite = (projectGrade × projWeight/100) + (peerAvg × peerWeight/100)
 *  3. final    = composite × ((100 - baseScore) / 100) + baseScore
 *
 * Example: project=95, peers=[9,9,9]→peerAvg=90, projW=60, peerW=40, base=40
 *   composite = 95×0.60 + 90×0.40 = 57 + 36 = 93
 *   final     = 93 × (60/100) + 40 = 55.8 + 40 = 95.8
 */
function computeProjectFinalGrade(projectGrade, peerRatings, projWeight, peerWeight, baseScore) {
    // Sanitise inputs with safe defaults
    let pG   = parseFloat(projectGrade) || 0;
    let pW   = (projWeight  != null && projWeight  !== "") ? parseFloat(projWeight)  : 100;
    let peW  = (peerWeight  != null && peerWeight  !== "") ? parseFloat(peerWeight)  : 0;
    let base = (baseScore   != null && baseScore   !== "") ? parseFloat(baseScore)   : 0;

    // Peer average on 0-100 scale
    let peerAvg = 0;
    if (peerRatings && peerRatings.length > 0) {
        let sum = peerRatings.reduce((a, b) => a + parseFloat(b), 0);
        peerAvg = (sum / peerRatings.length) * 10; // 1-10 → 0-100
    } else {
        // No peer data: redistribute peer weight to project so total stays 100%
        pW  = pW + peW;
        peW = 0;
    }

    // Step 1: weighted composite
    let composite = (pG * (pW / 100)) + (peerAvg * (peW / 100));

    // Step 2: apply base floor
    let scaledRange = (100 - base) / 100;
    let final = (composite * scaledRange) + base;

    return Math.min(100, Math.max(0, final));
}

function injectProjectGrades(grades, targetStudent, ss) {
    try {
        const projSheet = ss.getSheetByName("Projects");
        const peerSheet = ss.getSheetByName("Peer Evaluations");
        if (!projSheet || !grades) return grades;

        const pData    = projSheet.getDataRange().getValues();
        const peerData = peerSheet ? peerSheet.getDataRange().getValues() : [];

        // Pre-index peer ratings: Map< title → Map< targetSnoUpper → rating[] > >
        // Built once here — all subsequent lookups are O(1) instead of O(n).
        const peerIndex = new Map();
        for (let r = 1; r < peerData.length; r++) {
            if (String(peerData[r][5]) !== "COMPLETED") continue;
            const title  = peerData[r][1];
            const target = String(peerData[r][3]).trim().toUpperCase();
            const rating = parseFloat(peerData[r][4]);
            if (!peerIndex.has(title)) peerIndex.set(title, new Map());
            const titleMap = peerIndex.get(title);
            if (!titleMap.has(target)) titleMap.set(target, []);
            titleMap.get(target).push(rating);
        }

        for (let i = 1; i < pData.length; i++) {
            let membersStr = String(pData[i][6]).toUpperCase();
            let groupGrade = String(pData[i][8]).trim();
            let subj       = String(pData[i][9]).trim(); 
            let term       = normalizeAcademicTerm(pData[i][3]); 
            let category   = String(pData[i][4]).toUpperCase();

            if (membersStr.includes(targetStudent) && groupGrade !== "PENDING" && groupGrade !== "" && grades[subj] && grades[subj][term]) {
                let title = pData[i][1];

                // Read weight columns (M=13, N=14, O=15 → index 12, 13, 14)
                let projWeight = parseFloat(pData[i][12]) || 100;
                let peerWeight = parseFloat(pData[i][13]) || 0;
                let baseScore  = parseFloat(pData[i][14]) || 0;

                // O(1) lookup via pre-built index
                const peerRatings = (peerIndex.has(title) && peerIndex.get(title).has(targetStudent))
                    ? peerIndex.get(title).get(targetStudent)
                    : [];

                let finalGrade = computeProjectFinalGrade(parseFloat(groupGrade), peerRatings, projWeight, peerWeight, baseScore);

                // Build display label
                let peerAvgDisplay = peerRatings.length > 0
                    ? (peerRatings.reduce((a,b)=>a+b,0) / peerRatings.length).toFixed(1)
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

                // Inject into correct category bucket
                if (category === "CAPSTONE" || category === "PROJECT") grades[subj].details.majorExams.push(record);
                else grades[subj].details.quizzes.push(record);

                // Recalculate dashboard totals
                let sumQ = grades[subj].details.quizzes.filter(d => d.term === term).reduce((s, d) => s + parseFloat(d.pct), 0);
                let cntQ = grades[subj].details.quizzes.filter(d => d.term === term).length || 1;
                grades[subj][term].quiz = (sumQ / cntQ).toFixed(2);

                let sumM = grades[subj].details.majorExams.filter(d => d.term === term).reduce((s, d) => s + parseFloat(d.pct), 0);
                let cntM = grades[subj].details.majorExams.filter(d => d.term === term).length || 1;
                grades[subj][term].major = (sumM / cntM).toFixed(2);

                let qW = parseFloat(grades[subj][term].quiz  || 0) * 0.25;
                let mW = parseFloat(grades[subj][term].major || 0) * 0.40;
                let pW = parseFloat(grades[subj][term].part  || 0) * 0.20;
                let aW = parseFloat(grades[subj][term].att   || 0) * 0.10;
                let cW = parseFloat(grades[subj][term].cond  || 0) * 0.05;
                
                grades[subj][term].total = (qW + mW + pW + aW + cW).toFixed(2);
                grades[subj].overall = ((parseFloat(grades[subj].midterm.total) + parseFloat(grades[subj].finals.total)) / 2).toFixed(2);
            }
        }
        return grades;
    } catch (e) { return grades; }
}

function computeStudentGrades(ss, sno, enrolledSubjects, section) {
    let report = {};
    let requiredQuizzes = {}; 

    enrolledSubjects.forEach(subj => {
        report[subj] = { 
            midterm: { quiz: 75, major: 75, part: 0, att: 100, cond: 0, total: 0 }, 
            finals:  { quiz: 75, major: 75, part: 0, att: 100, cond: 0, total: 0 }, 
            overall: 0,
            projectedRating: "5.00",
            details: { quizzes: [], majorExams: [], attendance: {} } 
        };
        requiredQuizzes[subj] = { midterm: [], finals: [] };
    });

    const safeSno = String(sno).trim(); 

    const masterSheet = ss.getSheetByName("Exam Masterlist");
    if (masterSheet) {
        const masterData = masterSheet.getDataRange().getValues();
        for (let i = 1; i < masterData.length; i++) {
            let mSec      = String(masterData[i][0]).toUpperCase().trim();
            let mSubj     = String(masterData[i][1]).toUpperCase().trim();
            let mTerm     = normalizeAcademicTerm(masterData[i][2]);
            let mBaseName = String(masterData[i][3]).toUpperCase().trim(); 

            if ((mSec === "ALL" || mSec === String(section).toUpperCase().trim()) && requiredQuizzes[mSubj] && mTerm) {
                requiredQuizzes[mSubj][mTerm].push(mBaseName);
            }
        }
    }

    const subSheet = ss.getSheetByName("Submissions");
    if (subSheet) {
        const subData = subSheet.getDataRange().getValues();
        let tempQuizzes = {}; 

        for (let i = 1; i < subData.length; i++) {
            if (String(subData[i][2]).trim() === safeSno) {
                let type     = String(subData[i][9]).toUpperCase().trim();
                if (type === "AUTOSAVE") continue; 

                let examName = String(subData[i][12]).toUpperCase().trim(); 
                let pct      = parseFloat(String(subData[i][10]).replace('%','')) || 0; 

                let isRetake         = examName.endsWith("RETAKE") || type === "RETAKE";
                let isMissed         = examName.endsWith("MISSED") || type === "MISSED";
                let isError          = examName.endsWith("ERROR")  || type === "ERROR";
                let isManualVoid     = (type === "ABSENT");
                let isAbsentPenalized = examName.endsWith("ABSENT") && !isManualVoid;
                
                if (isRetake || isMissed)    pct = Math.max(0, pct - 5);
                if (isAbsentPenalized)       pct = Math.max(0, pct - 15);
                if (isManualVoid)            pct = 0; 

                let rawScore   = String(subData[i][6]) || "0";
                let totalItems = String(subData[i][8]) || "0";
                let term       = normalizeAcademicTerm(examName);
                let subj       = enrolledSubjects.find(s => examName.startsWith(s));
                
                if (subj && term) {
                    let baseExamName = examName.replace(/\s*(ABSENT|RETAKE|MISSED|ERROR)$/i, "").trim();
                    if (!tempQuizzes[subj]) tempQuizzes[subj] = {};
                    
                    let cleanName = examName.replace(subj + " - ", "").replace(subj + " ", "");
                    cleanName = cleanName.replace(/\s*(ABSENT|RETAKE|MISSED|ERROR)$/i, "").trim();
                    
                    if (isRetake)          cleanName += " RETAKE (-5% Penalty)";
                    else if (isMissed)     cleanName += " MISSED (-5% Penalty)";
                    else if (isAbsentPenalized) cleanName += " ABSENT (-15% Penalty)";
                    else if (isManualVoid) cleanName += " (VOIDED - ABSENT)";
                    else if (isError)      cleanName += " (Error Retake)";

                    tempQuizzes[subj][baseExamName] = { pct: pct, raw: `${rawScore}/${totalItems}`, term: term, cleanName: cleanName, isRetake: isRetake, examName: String(subData[i][12]).trim() };
                }
            }
        }

        for (let subj of enrolledSubjects) {
            let onlineScores = { midterm: [], finals: [] };
            
            ['midterm', 'finals'].forEach(term => {
                let reqList = requiredQuizzes[subj][term];

                if (reqList.length === 0) {
                    for (let baseName in (tempQuizzes[subj] || {})) {
                        let q = tempQuizzes[subj][baseName];
                        if (q.term === term) {
                            onlineScores[term].push(q.pct);
                            report[subj].details.quizzes.push({ name: q.cleanName, pct: q.pct, raw: q.raw, term: term, examName: q.examName });
                        }
                    }
                } else {
                    reqList.forEach(reqBaseName => {
                        if (tempQuizzes[subj] && tempQuizzes[subj][reqBaseName]) {
                            let q = tempQuizzes[subj][reqBaseName];
                            onlineScores[term].push(q.pct);
                            report[subj].details.quizzes.push({ name: q.cleanName, pct: q.pct, raw: q.raw, term: term, examName: q.examName });
                        } else {
                            let cleanMissedName = reqBaseName.replace(subj + " - ", "").replace(subj + " ", "") + " (MISSED)";
                            onlineScores[term].push(0); 
                            report[subj].details.quizzes.push({ name: cleanMissedName, pct: 0, raw: "0/0", term: term, examName: null }); 
                        }
                    });
                }
                if (onlineScores[term].length > 0) {
                    report[subj][term].quiz = onlineScores[term].reduce((a,b)=>a+b,0) / onlineScores[term].length;
                }
            });
        }
    }

    const majSheet = ss.getSheetByName("Major Exams");
    if (majSheet) {
        const majData = majSheet.getDataRange().getValues();
        for (let i = 1; i < majData.length; i++) {
            if (String(majData[i][0]).trim() === safeSno) {
                let subj  = String(majData[i][1]).toUpperCase().trim();
                let term  = normalizeAcademicTerm(majData[i][2]);
                let score = parseFloat(majData[i][3]) || 0;
                let total = parseFloat(majData[i][4]) || 1;
                let rawPct = (score / total) * 100;
                let pct    = (rawPct * 0.60) + 40; 

                if (report[subj] && term) {
                    report[subj][term].major = pct;
                    report[subj].details.majorExams.push({ name: `${term.toUpperCase()} MAJOR EXAM`, pct: pct, raw: `${score}/${total}`, term: term });
                }
            }
        }
    }

    const pacSheet = ss.getSheetByName("PAC");
    if (pacSheet) {
        const pacData = pacSheet.getDataRange().getValues();
        for (let i = 1; i < pacData.length; i++) {
            if (String(pacData[i][0]).trim() === safeSno) {
                let subj = String(pacData[i][1]).toUpperCase().trim();
                let term = normalizeAcademicTerm(pacData[i][2]);
                if (report[subj] && term) {
                    report[subj][term].part = parseFloat(pacData[i][3]) || 0;
                    report[subj][term].cond = parseFloat(pacData[i][5]) || 0;
                }
            }
        }
    }

    enrolledSubjects.forEach(subj => {
        ['midterm', 'finals'].forEach(t => {
            let calc = (report[subj][t].major * 0.40) + 
                       (report[subj][t].quiz  * 0.25) + 
                       (report[subj][t].part  * 0.20) + 
                       (report[subj][t].att   * 0.10) + 
                       (report[subj][t].cond  * 0.05);
            report[subj][t].total = calc.toFixed(2);
        });
        
        let mt = parseFloat(report[subj].midterm.total) || 0;
        let ft = parseFloat(report[subj].finals.total)  || 0;
        let overallGrade = ((mt + ft) / (mt > 0 && ft > 0 ? 2 : 1));
        report[subj].overall = overallGrade.toFixed(2); 

        let rounded = Math.round(overallGrade);
        let numGrade = "5.00";
        if      (rounded >= 97) numGrade = "1.00";
        else if (rounded >= 94) numGrade = "1.25";
        else if (rounded >= 91) numGrade = "1.50";
        else if (rounded >= 88) numGrade = "1.75";
        else if (rounded >= 85) numGrade = "2.00";
        else if (rounded >= 82) numGrade = "2.25";
        else if (rounded >= 79) numGrade = "2.50";
        else if (rounded >= 76) numGrade = "2.75";
        else if (rounded >= 75) numGrade = "3.00";

        report[subj].projectedRating = numGrade;
    });

    return report;
}

// =============================================================================
// FIX 4: getCalculatedAttendance — optional pre-built map parameter
// =============================================================================
// Before: called independently in getPortalData, getGradeData,
//         generateWebGradeReport, and getLecturerStudentDetails.
//         Each call did a full .getDataRange().getValues() on the (potentially
//         very large) Attendance Log sheet.
//
// After:  callers that already computed the map pass it in as `existingMap`.
//         When a pre-built map is supplied, the sheet read is skipped entirely.
//         getPortalData still calls without an argument (notifications only need
//         the current student, so a targeted read makes less sense than reuse).
//         getGradeData reads it once and threads it through; so does
//         generateWebGradeReport.
//
// Signature: getCalculatedAttendance(ss, existingMap = null)
//   ss          — active Spreadsheet (always required for the fallback read)
//   existingMap — optional already-built map; when provided, returns it as-is.
// =============================================================================
function getCalculatedAttendance(ss, existingMap) {
    // If the caller already built the map this execution, skip the I/O entirely.
    if (existingMap) return existingMap;

    let attMap = {};
    const sheet = ss.getSheetByName("Attendance Log");
    if (!sheet) return attMap;
    
    const data = sheet.getDataRange().getValues();
    
    for (let i = 1; i < data.length; i++) {
        let rawDate = data[i][0];
        let formattedDate = "";
        if (rawDate instanceof Date && !isNaN(rawDate.getTime())) {
            formattedDate = Utilities.formatDate(rawDate, "GMT+8", "MM/dd/yyyy");
        } else {
            formattedDate = String(rawDate).trim();
        }
        
        let sno    = String(data[i][1]).trim(); 
        let subj   = String(data[i][4]).toUpperCase().trim(); 
        let term   = normalizeAcademicTerm(data[i][5]);
        let status = String(data[i][6]).toUpperCase().trim(); 

        if (!sno || !subj || !term) continue;
        
        if (!attMap[sno])             attMap[sno]             = {};
        if (!attMap[sno][subj])       attMap[sno][subj]       = { midterm: { total: 0, present: 0, logs: [] }, finals: { total: 0, present: 0, logs: [] } };
        
        attMap[sno][subj][term].total += 1;
        attMap[sno][subj][term].logs.push({ date: formattedDate, status: status });
        
        if (status === "PRESENT" || status === "EXCUSED")                             { attMap[sno][subj][term].present += 1; } 
        else if (status.includes("LATE") || status.includes("UNDERTIME"))             { attMap[sno][subj][term].present += 0.5; }
    }
    return attMap;
}