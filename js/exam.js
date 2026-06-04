// --- AUTOSAVE LOGIC ---

// Dirty flag: set to true on any answer change; reset after a successful backend save.
// Prevents triggerBackendAutoSave from sending unchanged payloads every 60 seconds.
let answersDirty = false;

// Debounce timer for localBrowserSave — avoids JSON.stringify on every keystroke.
let _localSaveTimer = null;

function localBrowserSave() {	
  if (!isLive) return;
  answersDirty = true; // mark that answers have changed since last backend save
  clearTimeout(_localSaveTimer);
  _localSaveTimer = setTimeout(() => {
    const currentAnswers = examData.map((q, i) => ({ question: q.question, answer: studentAnswers[i] || "" }));
    localStorage.setItem(`plv_backup_${sDetails.studentNo}_${activeTargetName}`, JSON.stringify(currentAnswers));
  }, 1500); // coalesce rapid keystrokes into a single write after 1.5 s of quiet
}

function triggerBackendAutoSave() {
  // Skip entirely if no answers changed since the last save
  if (!isLive || !answersDirty) return;
  answersDirty = false; // reset before the call so a failure doesn't suppress future saves
  const currentAnswers = examData.map((q, i) => ({ question: q.question, answer: studentAnswers[i] || "" }));
  // Fire-and-forget: no await, no blocking the exam countdown timer
  apiCall("autoSave", { studentAnswers: currentAnswers, name: sDetails.name, sno: sDetails.studentNo, course: sDetails.course, yrSec: sDetails.yrSec, examName: activeTargetName, totalItems: examData.length })
    .catch(() => { console.warn("Background sync skipped."); });
}

async function initiateSecurity(mode, target) {
  document.getElementById('examSelectionError').classList.add('hidden'); appMode = mode; activeTargetName = target;
  let camState = ''; try { const status = await navigator.permissions.query({ name: 'camera' }); camState = status.state; } catch(e) {}
  if (camState === 'granted') showLoading("Starting Secure Camera..."); else showLoading("Requesting Camera Permission... <br><span class='text-sm mt-2 block font-normal'>Please click Allow when prompted by your browser.</span>");
  
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
    const video = document.getElementById('video'); video.srcObject = stream;
    video.oncanplay = async () => {
      await video.play(); showLoading("Verifying Identity...");
      setTimeout(async () => {
        try {
          const detection = await faceapi.detectSingleFace(video, new faceapi.TinyFaceDetectorOptions());
          if (!detection) throw new Error("Face not detected. Look clearly at the camera.");
          const canvas = document.getElementById('canvas'); canvas.width = video.videoWidth; canvas.height = video.videoHeight;
          canvas.getContext('2d').drawImage(video, 0, 0); const faceData = canvas.toDataURL('image/jpeg', 0.8);
          
          if (appMode === "exam") {
            apiCall("saveExamPhoto", { base64Data: faceData, name: sDetails.name, sno: sDetails.studentNo, course: sDetails.course, yrSec: sDetails.yrSec, examName: activeTargetName });
            const lockRes = await apiCall("finalizeLogin", { studentNo: sDetails.studentNo, examName: activeTargetName });
            if (!lockRes.success) throw new Error(lockRes.error);
            const dataRes = await apiCall("getInitialData", { examName: activeTargetName });
            examData = dataRes.questions; timerMinutes = dataRes.timer; examData.forEach((_, i) => studentAnswers[i] = "");
            activeCameraStream = stream; hideLoading(); launchExamUI();
          } else {
            apiCall("saveViewerPhoto", { base64Data: faceData, name: sDetails.name, sno: sDetails.studentNo, type: "LOGIN", section: sDetails.section });
            activeCameraStream = stream; hideLoading(); launchViewerUI();
          }
        } catch (err) { stopStream(stream); hideLoading(); const eBox = document.getElementById('examSelectionError'); eBox.innerText = err.message; eBox.classList.remove('hidden'); window.scrollTo(0,0); }
      }, 1500);
    };
  } catch (err) { hideLoading(); const eBox = document.getElementById('examSelectionError'); eBox.innerText = "Camera access required."; eBox.classList.remove('hidden'); window.scrollTo(0,0); }
}

function stopStream(stream) { if (stream) stream.getTracks().forEach(t => t.stop()); document.getElementById('video').srcObject = null; }

async function backgroundMonitorCycle() {
  if (!isLive) return;
  try {
    const video = document.getElementById('video'); 
    const detection = await faceapi.detectSingleFace(video, new faceapi.TinyFaceDetectorOptions());
    const canvas = document.getElementById('canvas'); canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0); const faceData = canvas.toDataURL('image/jpeg', 0.6);
    if (appMode === "exam") { apiCall("saveExamPhoto", { base64Data: faceData, name: sDetails.name, sno: sDetails.studentNo, course: sDetails.course, yrSec: sDetails.yrSec, examName: "MONITOR_" + activeTargetName }); } 
    else { 
      if (!detection) apiCall("logViewerTransaction", { action: "SECURITY_ABSENT", name: sDetails.name, sno: sDetails.studentNo }); 
      apiCall("saveViewerPhoto", { base64Data: faceData, name: sDetails.name, sno: sDetails.studentNo, type: "CHECK", section: sDetails.section }); 
    }
  } catch (e) { console.warn("Monitor fail"); }
}

function launchExamUI() {
  document.getElementById('examsPanel').classList.add('hidden'); document.getElementById('examInterface').classList.remove('hidden'); document.getElementById('examInterface').classList.add('flex');
  document.getElementById('examTitleDisplay').innerText = activeTargetName; isLive = true; examCurrentPage = 0; 
  const backup = localStorage.getItem(`plv_backup_${sDetails.studentNo}_${activeTargetName}`);
  if (backup) { try { JSON.parse(backup).forEach((item, idx) => { studentAnswers[idx] = item.answer || ""; }); } catch(e) {} }
  autoSaveInterval = setInterval(triggerBackendAutoSave, 60000); 
  renderExamPage();
  let sec = timerMinutes * 60; const display = document.getElementById('timer');
  const tInt = setInterval(() => { if (!isLive) return clearInterval(tInt); let m = Math.floor(sec/60), s = sec%60; display.innerText = m + ":" + (s < 10 ? '0' : '') + s; if (--sec < 0) { clearInterval(tInt); isLive = false; finishExam("Timeout"); } }, 1000);
  const violation = () => { if (isLive) { isLive = false; apiCall("logViolation", {reason: "Tab Switch/Hidden", name: sDetails.name, sno: sDetails.studentNo, course: sDetails.course, yrSec: sDetails.yrSec}); finishExam("Violation"); } };
  window.onblur = () => { if (isLive && !violationTimer) violationTimer = setTimeout(violation, 3000); };
  window.onfocus = () => { if (violationTimer) { clearTimeout(violationTimer); violationTimer = null; } };
  document.addEventListener("visibilitychange", () => { if(document.hidden) window.onblur(); else window.onfocus(); });
  if (portalData.supervisionList.includes(sDetails.studentNo)) monitorTimer = setInterval(backgroundMonitorCycle, 60000);
}

function changeExamPage(dir) { examCurrentPage += dir; renderExamPage(); }

function renderExamPage() {
  const area = document.getElementById('quizArea'); area.innerHTML = "";
  const start = examCurrentPage * questionsPerPage; const end = Math.min(start + questionsPerPage, examData.length);
  for (let i = start; i < end; i++) {
    let q = examData[i], val = studentAnswers[i] || "";
    let html = `<div class="bg-white border-l-4 border-l-blue-600 rounded-lg p-5 shadow-sm border border-gray-100"><div class="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">${q.type}</div><p class="font-bold text-slate-800 text-lg mb-4">${i+1}. ${q.question}</p>`;
    if (q.type === "Essay") { html += `<textarea oninput="studentAnswers[${i}]=this.value; localBrowserSave();" placeholder="Type your answer here..." class="w-full border rounded-lg p-3 outline-none focus:ring-2 focus:ring-blue-500 bg-gray-50 min-h-[100px]">${val}</textarea>`; } 
    else if (q.type === "Enumeration") {
      if (!enumState[i]) enumState[i] = val ? val.split(" | ") : new Array(q.itemCount).fill("");
      html += `<div class="space-y-3">`;
      for (let j = 0; j < q.itemCount; j++) { html += `<div class="flex items-center"><span class="font-bold text-gray-500 w-6">${j+1}.</span><input type="text" value="${enumState[i][j] || ''}" oninput="enumState[${i}][${j}]=this.value; studentAnswers[${i}]=enumState[${i}].join(' | '); localBrowserSave();" class="flex-1 border p-2 rounded outline-none focus:ring-2 focus:ring-blue-500 bg-gray-50" /></div>`; } html += `</div>`;
    } else if (q.type === "Identification" || q.type === "Modified True or False") { html += `<input type="text" oninput="studentAnswers[${i}]=this.value; localBrowserSave();" value="${val}" class="w-full border p-3 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 bg-gray-50" />`; } 
    else { html += `<div class="space-y-2">`; q.choices.forEach(c => { html += `<label class="flex items-center p-3 border rounded-lg cursor-pointer hover:bg-blue-50 transition bg-gray-50"><input type="radio" name="q${i}" value="${c}" ${val === c ? 'checked="checked"' : ''} onchange="studentAnswers[${i}]=this.value; localBrowserSave();" class="w-4 h-4 text-blue-600 mr-3" /> <span class="text-slate-700 font-medium">${c}</span></label>`; }); html += `</div>`; } area.innerHTML += html + `</div>`;
  }
  document.getElementById('pageIndicator').innerText = "Page " + (examCurrentPage + 1) + " of " + Math.ceil(examData.length / questionsPerPage);
  document.getElementById('prevBtn').classList.toggle('hidden', examCurrentPage === 0); document.getElementById('nextBtn').classList.toggle('hidden', end === examData.length);
  document.getElementById('submitBtn').classList.toggle('hidden', end !== examData.length); document.getElementById('examInterface').scrollTo(0, 0);
}

function proceedWithSubmit() { toggleModal('submitModal', false); isLive = false; finishExam("Normal"); }

async function finishExam(type) {
  document.getElementById('examInterface').classList.add('hidden'); document.getElementById('examInterface').classList.remove('flex'); showLoading("Saving Submission...");
  stopStream(activeCameraStream); activeCameraStream = null;
  if (autoSaveInterval) clearInterval(autoSaveInterval);
  localStorage.removeItem(`plv_backup_${sDetails.studentNo}_${activeTargetName}`);
  
  const finalA = examData.map((q, i) => ({ question: q.question, answer: studentAnswers[i] || "No Answer" }));
  try {
    const res = await apiCall("processSubmission", { studentAnswers: finalA, type: type, name: sDetails.name, sno: sDetails.studentNo, course: sDetails.course, yrSec: sDetails.yrSec, examName: activeTargetName });
    hideLoading(); let html = '';
    if (res.status === 'ABSENT') { html = `<i class="fas fa-user-slash text-6xl text-red-500 mb-4"></i><h1 class="text-2xl font-bold text-slate-800">Submission Voided</h1><p class="text-gray-500 mt-2 font-bold uppercase">Reason: Marked Absent</p><p class="text-sm text-gray-400 mt-2">You were marked absent during the online discussion for this topic. Your score has been zeroed.</p><div class="text-6xl font-black text-red-600 mt-6 mb-2">0 <span class="text-3xl text-gray-400">/ ${res.totalAuto}</span></div><div class="inline-block bg-red-100 text-red-800 px-4 py-1 rounded-full font-bold text-lg mb-4">0.0%</div>`; } 
    else {
      html = res.status !== "Normal" ? `<div class="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded mb-4 font-bold uppercase">🚨 ${res.status === 'Violation' ? 'TAB SWITCH DETECTED' : 'TIME EXPIRED'}</div>` : '';
      if (res.allEssay) html += `<i class="fas fa-check-circle text-6xl text-green-500 mb-4"></i><h1 class="text-2xl font-bold text-slate-800">Submitted for Manual Evaluation</h1>`;
      else html += `<h1 class="text-xl text-gray-500 font-bold uppercase tracking-wider mb-2">Grade</h1><div class="text-6xl font-black text-blue-600 mb-2">${res.score} <span class="text-3xl text-gray-400">/ ${res.totalAuto}</span></div><div class="inline-block bg-blue-100 text-blue-800 px-4 py-1 rounded-full font-bold text-lg mb-4">${res.percentage}%</div>`;
    }
    document.getElementById('resultCard').innerHTML = html + `<p class="text-gray-500 font-medium mt-4 border-t pt-4">${sDetails.name}</p>`;
    document.getElementById('resultScreen').classList.remove('hidden'); document.getElementById('resultScreen').classList.add('flex');
  } catch (e) { hideLoading(); document.getElementById('resultCard').innerHTML = `<i class="fas fa-exclamation-triangle text-6xl text-red-500 mb-4"></i><h1 class="text-2xl font-bold text-slate-800">Submission Error</h1><p class="text-gray-600 mt-2">${e.message}</p>`; document.getElementById('resultScreen').classList.remove('hidden'); document.getElementById('resultScreen').classList.add('flex'); }
}

function returnToDashboard() {
  document.getElementById('resultScreen').classList.add('hidden');
  document.getElementById('resultScreen').classList.remove('flex');
  // Reset the grades loaded flag so showPanel forces a fresh fetch after submission
  _panelLoaded.grades = false;
  showPanel('gradesPanel');
}

async function launchViewerUI() {
  document.getElementById('libraryPanel').classList.add('hidden'); document.getElementById('viewerInterface').classList.remove('hidden'); document.getElementById('viewerInterface').classList.add('flex');
  document.getElementById('bookTitleDisplay').innerText = activeTargetName; document.getElementById('viewerUserDisplay').innerText = sDetails.name; document.getElementById('viewerContentArea').innerHTML = '<div class="text-center mt-20 text-gray-400"><i class="fas fa-spinner fa-spin text-2xl mb-2"></i><br>Loading Material...</div>';
  isLive = true; if (portalData.supervisionList.includes(sDetails.studentNo)) monitorTimer = setInterval(backgroundMonitorCycle, portalData.viewerTimer * 1000);
  try {
    const res = await apiCall("getViewerImages", { chapterName: activeTargetName, studentSection: sDetails.section });
    allImageIds = res.images; viewerCurrentPage = 0; renderViewerContent();
  } catch (e) { document.getElementById('viewerContentArea').innerHTML = `<p class="text-red-500 text-center mt-20 font-bold">Error loading images.</p>`; }
}

function toggleViewMode() { currentViewMode = document.getElementById('viewMode').value; renderViewerContent(); }
function renderViewerContent() {
  const area = document.getElementById('viewerContentArea'); const footer = document.getElementById('viewerFooter'); area.innerHTML = "";
  if (allImageIds.length === 0) { footer.classList.add('hidden'); return; }
  if (currentViewMode === "continuous") { footer.classList.add('hidden'); allImageIds.forEach(id => area.appendChild(createImageElement(id))); } 
  else { footer.classList.remove('hidden'); area.appendChild(createImageElement(allImageIds[viewerCurrentPage])); document.getElementById('vPrevBtn').disabled = (viewerCurrentPage === 0); document.getElementById('vNextBtn').disabled = (viewerCurrentPage === allImageIds.length - 1); document.getElementById('vPageText').innerHTML = `Page ${viewerCurrentPage + 1} of ${allImageIds.length}`; }
}
function createImageElement(id) {
  let watermarkHTML = ""; for(let i=0; i<150; i++) watermarkHTML += `<span class="watermark-text">${sDetails.name}</span>`;
  const wrap = document.createElement('div'); wrap.className = 'relative w-full overflow-hidden mb-4 shadow-sm border rounded';
  wrap.innerHTML = `<div class="absolute inset-0 z-[100]"></div><div class="watermark-container">${watermarkHTML}</div><img src="http://googleusercontent.com/profile/picture/3{id}" class="w-full block" onerror="this.src='https://drive.google.com/thumbnail?sz=w4000&id=${id}'" />`;
  return wrap;
}
function changeViewerPage(step) { viewerCurrentPage += step; document.getElementById('viewerContentArea').scrollTo(0,0); renderViewerContent(); }

function exitViewer() { 
  isLive = false; if(monitorTimer) clearInterval(monitorTimer); 
  stopStream(activeCameraStream); activeCameraStream = null;
  document.getElementById('viewerInterface').classList.add('hidden'); document.getElementById('viewerInterface').classList.remove('flex'); showPanel('libraryPanel'); 
}