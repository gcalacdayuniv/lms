// --- UI HELPERS ---
function toggleModal(id, show) { const el = document.getElementById(id); if(show) { el.classList.remove('hidden'); el.classList.add('flex'); } else { el.classList.add('hidden'); el.classList.remove('flex'); } }
function showLoading(msg) { document.getElementById('loadingText').innerHTML = msg; document.getElementById('loadingOverlay').classList.remove('hidden'); document.getElementById('loadingOverlay').classList.add('flex'); }
function hideLoading() { document.getElementById('loadingOverlay').classList.add('hidden'); document.getElementById('loadingOverlay').classList.remove('flex'); }
function toggleSidebar() { document.getElementById('sidebar').classList.toggle('-translate-x-full'); document.getElementById('sidebarOverlay').classList.toggle('hidden'); }

function togglePinVisibility(inputId, icon) {
  const input = document.getElementById(inputId);
  if (input.type === "password") { input.type = "text"; icon.classList.remove("fa-eye"); icon.classList.add("fa-eye-slash"); } 
  else { input.type = "password"; icon.classList.remove("fa-eye-slash"); icon.classList.add("fa-eye"); }
}

// ─── PANEL SKELETON LOADER ────────────────────────────────────────────────────
function panelSkeleton(rows = 3) {
  return Array.from({ length: rows }, () =>
    `<div class="bg-white border rounded-xl p-5 shadow-sm animate-pulse">
       <div class="h-4 bg-gray-200 rounded w-2/3 mb-3"></div>
       <div class="h-3 bg-gray-100 rounded w-1/2 mb-2"></div>
       <div class="h-3 bg-gray-100 rounded w-1/3"></div>
     </div>`
  ).join('');
}

// ─── PANEL VISIBILITY ─────────────────────────────────────────────────────────
function showPanel(id) {
  const panels = ['welcomePanel', 'examsPanel', 'libraryPanel', 'gradesPanel', 'settingsPanel', 'projectsPanel'];
  panels.forEach(p => {
    const el = document.getElementById(p);
    if (el) { el.classList.add('hidden'); el.classList.remove('flex', 'block'); }
  });
  const target = document.getElementById(id);
  if (target) {
    if (id === 'welcomePanel') target.classList.add('flex');
    else target.classList.add('block');
    target.classList.remove('hidden');
  }

  // Always force a fresh fetch when navigating from the sidebar menu.
  // settingsPanel and welcomePanel have no remote data to refresh.
  if (id === 'examsPanel')    { _panelLoaded.exams    = false; loadExamsPanel(); }
  if (id === 'libraryPanel')  { _panelLoaded.library  = false; loadLibraryPanel(); }
  if (id === 'gradesPanel')   { _panelLoaded.grades   = false; loadGradesPanel(); }
  if (id === 'projectsPanel') { _panelLoaded.projects = false; loadProjectsPanel(); }
}

// ─── LAZY PANEL LOADERS ───────────────────────────────────────────────────────

// Track which panels have been loaded so we don't re-fetch on every open.
// Set to null to force a refresh (used by the per-panel refresh buttons).
const _panelLoaded = { exams: false, library: false, grades: false, projects: false };

async function loadExamsPanel(force = false) {
  if (_panelLoaded.exams && !force) return;
  const list = document.getElementById('examList');
  const errBox = document.getElementById('examSelectionError');
  if (errBox) errBox.classList.add('hidden');
  list.innerHTML = panelSkeleton(4);

  try {
    const res = await apiCall("getExamData", { studentNo: sDetails.studentNo });
    if (res.error) throw new Error(res.error);

    // Persist into portalData for exam.js to reference
    portalData.exams = res.exams;

    if (res.exams.length === 0) {
      list.innerHTML = "<div class='col-span-full text-center py-10 text-gray-400'><i class='fas fa-pen-square text-4xl mb-3 block text-gray-300'></i>No active quizzes at this time.</div>";
    } else {
      list.innerHTML = res.exams.map(ex =>
        `<div class="bg-white border p-4 rounded-xl shadow-sm hover:shadow-md transition flex flex-col justify-between">
           <h3 class="font-bold text-gray-800 text-lg mb-4 truncate">${ex.displayName}</h3>
           <button onclick="initiateSecurity('exam', '${ex.fullSheetName}')" class="w-full bg-blue-600 text-white font-bold p-2.5 rounded-lg hover:bg-blue-700 shadow-sm">
             <i class="fas fa-edit mr-1"></i> Take Quiz
           </button>
         </div>`
      ).join('');
    }
    _panelLoaded.exams = true;
  } catch (e) {
    list.innerHTML = `<div class="col-span-full bg-red-50 text-red-600 p-4 rounded-lg font-bold text-center">${e.message}</div>`;
  }
}

async function loadLibraryPanel(force = false) {
  if (_panelLoaded.library && !force) return;
  const list = document.getElementById('libraryList');
  list.innerHTML = panelSkeleton(4);

  try {
    const res = await apiCall("getLibraryData", { studentNo: sDetails.studentNo });
    if (res.error) throw new Error(res.error);

    portalData.books       = res.books;
    portalData.viewerTimer = res.viewerTimer;

    if (res.books.length === 0) {
      list.innerHTML = "<div class='col-span-full text-center py-10 text-gray-400'><i class='fas fa-book text-4xl mb-3 block text-gray-300'></i>No materials available.</div>";
    } else {
      list.innerHTML = res.books.map(bk =>
        `<div class="bg-white border p-4 rounded-xl shadow-sm transition flex flex-col justify-between ${bk.available ? 'hover:shadow-md' : 'opacity-60'}">
           <h3 class="font-bold text-gray-800 text-lg mb-4 truncate">${bk.name} ${bk.available ? '' : '<i class="fas fa-lock text-gray-400 text-sm ml-1"></i>'}</h3>
           <button onclick="initiateSecurity('viewer', '${bk.name}')" ${bk.available ? '' : 'disabled'}
             class="w-full text-white font-bold p-2.5 rounded-lg ${bk.available ? 'bg-green-600 hover:bg-green-700 shadow-sm' : 'cursor-not-allowed bg-gray-400'}">
             <i class="fas fa-book-open mr-1"></i> Read
           </button>
         </div>`
      ).join('');
    }
    _panelLoaded.library = true;
  } catch (e) {
    list.innerHTML = `<div class="col-span-full bg-red-50 text-red-600 p-4 rounded-lg font-bold text-center">${e.message}</div>`;
  }
}

async function loadGradesPanel(force = false) {
  if (_panelLoaded.grades && !force) return;
  const wrapper = document.getElementById('gradesWrapper');
  wrapper.innerHTML = panelSkeleton(3);

  try {
    const res = await apiCall("getGradeData", { studentNo: sDetails.studentNo });
    if (res.error) throw new Error(res.error);

    portalData.grades = res.grades;
    renderGradesUI();
    _panelLoaded.grades = true;
  } catch (e) {
    wrapper.innerHTML = `<div class="bg-red-50 text-red-600 p-4 rounded-lg font-bold text-center">${e.message}</div>`;
  }
}

async function loadProjectsPanel(force = false) {
  if (_panelLoaded.projects && !force) return;
  const listCont = document.getElementById('projectListContainer');
  listCont.innerHTML = panelSkeleton(3);

  try {
    const res = await apiCall("getProjectData", { studentNo: sDetails.studentNo });
    if (res.error) throw new Error(res.error);

    portalData.projects     = res.projects;
    portalData.pendingEvals = res.pendingEvals;
    portalData.templates    = res.templates;

    // Populate subject dropdown for new project modal
    const subjSelect = document.getElementById('projSubject');
    if (subjSelect && res.subjectList) {
      subjSelect.innerHTML = res.subjectList.map(s => `<option value="${s}">${s}</option>`).join('');
    }

    renderProjectsUI();
    _panelLoaded.projects = true;
  } catch (e) {
    listCont.innerHTML = `<div class="col-span-full bg-red-50 text-red-600 p-4 rounded-lg font-bold text-center">${e.message}</div>`;
  }
}

// ─── PER-PANEL REFRESH BUTTONS ────────────────────────────────────────────────

async function refreshExams() {
  const btn = document.getElementById('refreshExamsBtn');
  if (btn) { const og = btn.innerHTML; btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-1"></i>'; btn.disabled = true;
    await loadExamsPanel(true);
    btn.innerHTML = og; btn.disabled = false; }
  else { await loadExamsPanel(true); }
}

async function refreshGrades() {
  const btn = document.getElementById('refreshGradesBtn');
  if (btn) { const og = btn.innerHTML; btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-1"></i>'; btn.disabled = true;
    await loadGradesPanel(true);
    btn.innerHTML = og; btn.disabled = false; }
  else { await loadGradesPanel(true); }
}

async function refreshProjects() {
  const btn = document.getElementById('refreshProjectsBtn');
  if (btn) { const og = btn.innerHTML; btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-1"></i>'; btn.disabled = true;
    await loadProjectsPanel(true);
    btn.innerHTML = og; btn.disabled = false; }
  else { await loadProjectsPanel(true); }
}

// ─── NOTIFICATION RENDERER (runs at login, no panel needed) ──────────────────
function renderNotifications() {
  const badge     = document.getElementById('notifBadge');
  const notifList = document.getElementById('notificationsList');
  const notifications = portalData.notifications || [];

  if (notifications.length === 0) {
    if (badge) badge.classList.add('hidden');
    if (notifList) notifList.innerHTML = `<div class="text-center py-10 text-gray-400"><i class="fas fa-check-circle text-5xl mb-3 text-gray-300"></i><p class="font-medium text-sm">You're all caught up!</p></div>`;
  } else {
    if (badge) { badge.innerText = notifications.length; badge.classList.remove('hidden'); }
    if (notifList) {
      notifList.innerHTML = notifications.map(n =>
        `<div class="p-4 border-l-4 border-red-500 bg-red-50 rounded-lg shadow-sm border-t border-r border-b border-red-100">
           <div class="flex justify-between items-start mb-2">
             <h4 class="font-bold text-red-700 text-sm"><i class="fas fa-exclamation-triangle mr-1"></i> ${n.title}</h4>
             <span class="text-[10px] text-red-400 font-bold bg-white px-2 py-0.5 rounded shadow-sm">${n.date}</span>
           </div>
           <p class="text-xs text-red-800 font-bold mb-1 border-b border-red-200 pb-1">${n.subject}</p>
           <p class="text-xs text-red-600 leading-relaxed">${n.message}</p>
         </div>`
      ).join('');
    }
  }
}

// ─── GRADES UI RENDERER ───────────────────────────────────────────────────────
function renderGradesUI() {
  const gw = document.getElementById('gradesWrapper');
  let gHTML = "";
  const createLink = (val, subj, type, term) =>
    `<span class="text-blue-600 underline cursor-pointer font-black hover:text-blue-800 transition" onclick="showGradeDetails('${subj}', '${type}', '${term}')">${parseFloat(val).toFixed(1)}%</span>`;

  for (let subj in portalData.grades) {
    let sd = portalData.grades[subj];
    gHTML += `<div class="bg-white border rounded-xl shadow-sm overflow-hidden">
      <div class="bg-blue-600 text-white font-bold px-4 py-3 text-lg">${subj}</div>
      <div class="overflow-x-auto"><table class="w-full min-w-[600px] text-sm text-center">
        <thead class="bg-gray-50 text-gray-600 text-xs uppercase border-b">
          <tr><th class="py-3 px-2 font-bold text-left pl-4">Term</th><th class="py-3 px-2">Quiz (25%)</th><th class="py-3 px-2">Major Ex (40%)</th><th class="py-3 px-2">Part (20%)</th><th class="py-3 px-2">Att (10%)</th><th class="py-3 px-2">Cond (5%)</th><th class="py-3 px-2 font-bold text-blue-800">TOTAL</th></tr>
        </thead>
        <tbody class="divide-y divide-gray-100">
          <tr class="hover:bg-gray-50"><td class="py-3 px-2 font-bold text-slate-700 text-left pl-4">Midterm</td><td class="py-3 px-2">${createLink(sd.midterm.quiz, subj, 'quizzes', 'midterm')}</td><td class="py-3 px-2">${createLink(sd.midterm.major, subj, 'majorExams', 'midterm')}</td><td class="py-3 px-2">${parseFloat(sd.midterm.part).toFixed(1)}%</td><td class="py-3 px-2">${createLink(sd.midterm.att, subj, 'attendance', 'midterm')}</td><td class="py-3 px-2">${parseFloat(sd.midterm.cond).toFixed(1)}%</td><td class="py-3 px-2 font-bold text-blue-600">${sd.midterm.total}%</td></tr>
          <tr class="hover:bg-gray-50"><td class="py-3 px-2 font-bold text-slate-700 text-left pl-4">Finals</td><td class="py-3 px-2">${createLink(sd.finals.quiz, subj, 'quizzes', 'finals')}</td><td class="py-3 px-2">${createLink(sd.finals.major, subj, 'majorExams', 'finals')}</td><td class="py-3 px-2">${parseFloat(sd.finals.part).toFixed(1)}%</td><td class="py-3 px-2">${createLink(sd.finals.att, subj, 'attendance', 'finals')}</td><td class="py-3 px-2">${parseFloat(sd.finals.cond).toFixed(1)}%</td><td class="py-3 px-2 font-bold text-blue-600">${sd.finals.total}%</td></tr>
        </tbody>
      </table></div>
      <div class="bg-gray-50 border-t p-4 flex flex-col sm:flex-row justify-end items-center gap-4">
        <div class="text-sm font-bold text-gray-600">OVERALL GRADE: <span class="text-slate-800 text-lg ml-1">${sd.overall}%</span></div>
        <div class="text-sm font-bold text-gray-600">PROJECTED RATING: <span class="bg-blue-100 text-blue-700 px-3 py-1 rounded-md text-lg ml-1">${sd.projectedRating}</span></div>
      </div>
    </div>`;
  }
  gw.innerHTML = gHTML || "<div class='text-gray-500 py-4 text-center'>No grade data available yet.</div>";
}

// ─── PROJECTS UI RENDERER ─────────────────────────────────────────────────────
function renderProjectsUI() {
  // Templates
  const templatesCont = document.getElementById('projectTemplatesContainer');
  if (templatesCont) {
    if (portalData.templates && portalData.templates.length > 0) {
      templatesCont.innerHTML = portalData.templates.map(tpl =>
        `<div class="bg-blue-50 border border-blue-200 rounded-xl p-4 flex flex-col sm:flex-row justify-between items-center shadow-sm">
           <div class="mb-3 sm:mb-0">
             <h3 class="text-blue-900 font-bold"><i class="fas fa-info-circle mr-2"></i>${tpl.title}</h3>
             <p class="text-xs text-blue-700 mt-1 uppercase tracking-wider font-bold">${tpl.subject} OFFICIAL TEMPLATE</p>
           </div>
           <a href="${tpl.url}" target="_blank" rel="noopener noreferrer"
             class="w-full sm:w-auto bg-white text-blue-700 border border-blue-300 hover:bg-blue-100 font-bold py-2 px-4 rounded-lg shadow-sm transition flex items-center justify-center whitespace-nowrap text-sm">
             <i class="fas fa-file-word text-blue-600 mr-2"></i> Download
           </a>
         </div>`
      ).join('');
    } else {
      templatesCont.innerHTML = '';
    }
  }

  // Project list
  const plist = document.getElementById('projectListContainer');
  if (plist) {
    if (!portalData.projects || portalData.projects.length === 0) {
      plist.innerHTML = `<div class="col-span-full text-center p-10 bg-white border rounded-xl shadow-sm">
        <i class="fas fa-folder-open text-4xl text-gray-300 mb-3"></i>
        <p class="text-gray-500 font-medium">No projects submitted yet.</p>
        <p class="text-xs text-gray-400 mt-1">Click 'New' to upload your group requirements.</p>
      </div>`;
    } else {
      plist.innerHTML = portalData.projects.map(proj => {
        let badgeColor = proj.grade === "PENDING"
          ? "bg-yellow-100 text-yellow-800 border border-yellow-200"
          : "bg-green-100 text-green-800 border border-green-200";
        let membersHtml = proj.members.map(m =>
          `<span class="bg-gray-50 border border-gray-200 text-gray-600 text-xs px-2 py-1 rounded shadow-sm">${m}</span>`
        ).join('');
        let dateString = new Date(proj.timestamp).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
        let safeTitle = proj.title.replace(/'/g, "\\'");
        return `
        <div class="bg-white border rounded-xl p-5 shadow-sm hover:shadow-md transition relative overflow-hidden flex flex-col justify-between">
          <div class="absolute top-0 left-0 w-1 h-full bg-blue-500"></div>
          <div>
            <div class="flex justify-between items-start border-b pb-3 mb-3">
              <div>
                <h3 class="font-bold text-gray-800 text-lg leading-tight mb-1">${proj.title}</h3>
                <p class="text-[10px] text-blue-600 uppercase font-bold tracking-wider">${proj.term} • ${proj.category}</p>
              </div>
              <span class="px-2 py-1 rounded text-[10px] font-black tracking-widest ${badgeColor}">${proj.grade}</span>
            </div>
            <div class="mb-4">
              <p class="text-[10px] font-bold text-gray-400 mb-1.5 uppercase tracking-wider">Group Members:</p>
              <div class="flex flex-wrap gap-1.5">${membersHtml}</div>
            </div>
          </div>
          <div class="mt-2 space-y-2">
            <p class="text-xs text-gray-500 font-medium bg-gray-50 p-2 rounded border border-gray-100">
              <i class="fas fa-history mr-1"></i> Uploaded by <span class="font-bold text-gray-700">${proj.uploader}</span><br>
              <span class="text-[10px] text-gray-400">${dateString}</span>
            </p>
            <button onclick="openReviseProjectModal('${safeTitle}', '${proj.term}', '${proj.category}')"
              class="w-full bg-orange-50 text-orange-600 hover:bg-orange-100 font-bold py-2 rounded-lg border border-orange-200 transition text-sm">
              <i class="fas fa-edit mr-1"></i> Submit File Revision
            </button>
          </div>
        </div>`;
      }).join('');
    }
  }

  // Peer evaluations
  const peerCont = document.getElementById('peerEvalContainer');
  const peerList = document.getElementById('peerEvalList');
  if (portalData.pendingEvals && portalData.pendingEvals.length > 0) {
    peerCont.classList.remove('hidden');
    peerList.innerHTML = portalData.pendingEvals.map(ev =>
      `<div class="bg-white p-3 rounded border border-yellow-200 flex justify-between items-center peer-eval-item shadow-sm" data-row="${ev.rowIdx}">
         <div>
           <p class="font-bold text-gray-800">${ev.targetName}</p>
           <p class="text-xs text-gray-500">${ev.title}</p>
         </div>
         <div class="flex items-center gap-2">
           <input type="number" min="1" max="10" placeholder="1-10" class="peer-rating-input w-20 border border-yellow-300 p-2 rounded text-center font-bold outline-none focus:ring-2 focus:ring-yellow-500 bg-yellow-50 text-yellow-900" required>
           <span class="text-gray-400 text-sm font-bold">/ 10</span>
         </div>
       </div>`
    ).join('');
  } else {
    if (peerCont) peerCont.classList.add('hidden');
  }
}

// ─── GRADE DETAIL MODALS (unchanged, reads from portalData.grades) ────────────
window.showGradeDetails = function(subj, type, term) {
  let records = []; let titleType = "";
  if (type === 'attendance') { records = portalData.grades[subj].details.attendance[term] || []; titleType = 'ATTENDANCE LOGS'; }
  else { records = portalData.grades[subj].details[type].filter(d => d.term === term); titleType = type === 'quizzes' ? 'QUIZZES' : 'MAJOR EXAMS/PROJECTS'; }
  document.getElementById('gradeDetailTitle').innerText = `${subj} - ${term.toUpperCase()} ${titleType}`;
  let html = '';
  if (records.length === 0) { html = '<p class="text-gray-500 text-center py-4">No records found for this term.</p>'; }
  else {
    if (type === 'attendance') {
      html = `<div class="overflow-x-auto"><table class="w-full text-sm text-left border"><thead class="bg-gray-50 text-gray-600"><tr><th class="p-3 border-b">Date</th><th class="p-3 border-b text-center">Status</th></tr></thead><tbody class="divide-y">`;
      records.forEach(r => {
        let statusColor = "text-green-600";
        if (r.status === "ABSENT") statusColor = "text-red-600 font-bold";
        else if (r.status.includes("LATE") || r.status.includes("UNDERTIME")) statusColor = "text-yellow-600 font-bold";
        html += `<tr><td class="p-3 font-medium text-slate-800">${r.date}</td><td class="p-3 text-center ${statusColor}">${r.status}</td></tr>`;
      });
      html += `</tbody></table></div>`;
    } else {
      html = `<div class="overflow-x-auto"><table class="w-full text-sm text-left border"><thead class="bg-gray-50 text-gray-600"><tr><th class="p-3 border-b">Description</th><th class="p-3 border-b text-center">Raw Score</th><th class="p-3 border-b text-center">Rating</th><th class="p-3 border-b text-center">Action</th></tr></thead><tbody class="divide-y">`;
      records.forEach(r => {
        let isVoided = r.name.includes("VOIDED - ABSENT");
        let ratingHTML = isVoided ? `<span class="text-red-600 font-black">Void: absent</span>` : `<span class="text-blue-600 font-bold">${parseFloat(r.pct).toFixed(1)}%</span>`;
        let rawHTML = isVoided ? `<span class="text-red-400 font-medium">0/0</span>` : r.raw;
        html += `<tr><td class="p-3 font-medium text-slate-800">${r.name}</td><td class="p-3 text-center text-gray-600">${rawHTML}</td><td class="p-3 text-center">${ratingHTML}</td>`;
        if (type === 'quizzes' && r.examName && !r.name.includes("MISSED") && !isVoided) {
          html += `<td class="p-3 text-center"><button onclick="viewQuizDetails('${r.examName}', this)" class="text-xs bg-blue-100 text-blue-700 font-bold px-3 py-1.5 rounded hover:bg-blue-200 transition whitespace-nowrap"><i class="fas fa-search mr-1"></i> Review</button></td>`;
        } else { html += `<td class="p-3 text-center text-gray-400">-</td>`; }
        html += `</tr>`;
      });
      html += `</tbody></table></div>`;
    }
  }
  document.getElementById('gradeDetailContent').innerHTML = html;
  toggleModal('gradeDetailsModal', true);
};

window.viewQuizDetails = async function(examName, btn) {
  const ogHTML = btn.innerHTML; btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-1"></i> Loading...'; btn.disabled = true;
  try {
    const res = await apiCall("getQuizReview", { studentNo: sDetails.studentNo, examName: examName });
    document.getElementById('quizReviewTitle').innerText = `${examName} - Review`;
    let html = '';
    res.reviewData.forEach((item, index) => {
      let borderClass = "border-gray-300"; let bgClass = "bg-white"; let icon = "";
      if (item.isCorrect === true)  { borderClass = "border-green-500"; bgClass = "bg-green-50"; icon = '<i class="fas fa-check-circle text-green-500 absolute top-4 right-4 text-2xl"></i>'; }
      else if (item.isCorrect === false) { borderClass = "border-red-500"; bgClass = "bg-red-50"; icon = '<i class="fas fa-times-circle text-red-500 absolute top-4 right-4 text-2xl"></i>'; }
      html += `<div class="relative border-2 ${borderClass} ${bgClass} rounded-xl p-5 shadow-sm">${icon}<div class="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">${item.type}</div><p class="font-bold text-slate-800 text-lg pr-8 mb-4">${index + 1}. ${item.question}</p><div class="border-t border-gray-200 pt-3 mt-3"><span class="text-[10px] text-gray-500 uppercase font-black tracking-widest">Your Answer:</span><p class="text-md font-medium text-slate-700 mt-1">${item.studentAnswer.replace(/\|/g, ', ')}</p></div></div>`;
    });
    document.getElementById('quizReviewContent').innerHTML = html || "<p class='text-center text-gray-500 py-10'>No review data available.</p>";
    toggleModal('quizReviewModal', true);
  } catch (err) { alert("Unable to fetch review data."); }
  finally { btn.innerHTML = ogHTML; btn.disabled = false; }
};

// ─── SUBMIT PEER EVALUATIONS ──────────────────────────────────────────────────
window.submitPeerEvals = async function() {
  const items = document.querySelectorAll('.peer-eval-item');
  let evals = []; let hasError = false;
  items.forEach(item => {
    let rating = item.querySelector('.peer-rating-input').value;
    if (!rating || rating < 1 || rating > 10) hasError = true;
    evals.push({ rowIdx: item.getAttribute('data-row'), rating: parseInt(rating) });
  });
  if (hasError) { alert("Please provide a valid rating between 1 and 10 for all members before submitting."); return; }
  showLoading("Submitting evaluations securely...");
  try {
    const res = await apiCall("submitPeerEvals", { evals: evals });
    if (!res.success) throw new Error(res.error);
    alert("Peer evaluations saved successfully! Your grade report will update once the instructor finalizes the group grade.");
    await loadProjectsPanel(true);
  } catch(e) { alert("Error: " + e.message); }
  finally { hideLoading(); }
};

// ─── CAMERA & FILES ───────────────────────────────────────────────────────────
function handleImageCompression(e, callback, previewElementId) {
  const file = e.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = (event) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas'); canvas.width = 200; canvas.height = 200;
      const ctx = canvas.getContext('2d'); const size = Math.min(img.width, img.height);
      const x = (img.width - size) / 2; const y = (img.height - size) / 2;
      ctx.drawImage(img, x, y, size, size, 0, 0, 200, 200);
      const base64 = canvas.toDataURL('image/jpeg', 0.8);
      document.getElementById(previewElementId).src = base64; callback(base64);
    };
    img.src = event.target.result;
  };
  reader.readAsDataURL(file);
}

document.addEventListener("DOMContentLoaded", () => {
  document.getElementById('regAvatarInput').addEventListener('change', (e) => handleImageCompression(e, val => pendingRegAvatar = val, 'regAvatarPreview'));
  document.getElementById('setAvatarInput').addEventListener('change', (e) => handleImageCompression(e, val => pendingSettingsAvatar = val, 'setAvatarPreview'));
});

async function openAvatarCamera(targetId) {
  activeAvatarTarget = targetId; toggleModal('avatarCameraModal', true);
  try {
    avatarStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } });
    const video = document.getElementById('avatarVideo'); video.srcObject = avatarStream; await video.play();
  } catch(e) { alert("Camera access denied."); closeAvatarCamera(); }
}

function closeAvatarCamera() {
  toggleModal('avatarCameraModal', false);
  if (avatarStream) { avatarStream.getTracks().forEach(t => t.stop()); avatarStream = null; }
}

function snapAvatarCamera() {
  const video = document.getElementById('avatarVideo');
  const canvas = document.createElement('canvas'); const size = Math.min(video.videoWidth, video.videoHeight);
  canvas.width = 200; canvas.height = 200; const ctx = canvas.getContext('2d');
  const sx = (video.videoWidth - size) / 2; const sy = (video.videoHeight - size) / 2;
  ctx.translate(200, 0); ctx.scale(-1, 1);
  ctx.drawImage(video, sx, sy, size, size, 0, 0, 200, 200);
  const base64 = canvas.toDataURL('image/jpeg', 0.8);
  document.getElementById(activeAvatarTarget).src = base64;
  if (activeAvatarTarget === 'regAvatarPreview') pendingRegAvatar = base64;
  if (activeAvatarTarget === 'setAvatarPreview') pendingSettingsAvatar = base64;
  closeAvatarCamera();
}

async function captureAndSendPhoto(scenario, examOrChapterName = "") {
  const video = document.getElementById('video');
  const canvas = document.getElementById('canvas');
  if (!video || video.readyState !== 4) return;
  canvas.width = video.videoWidth; canvas.height = video.videoHeight;
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  const base64Data = canvas.toDataURL('image/jpeg', 0.8);
  let payload = { base64Data, name: sDetails?.name || "UNKNOWN", sno: sDetails?.studentNo || "00-0000", course: sDetails?.course || "", yrSec: sDetails?.yrSec || "", section: sDetails?.section || "" };
  try {
    if (scenario === "LOGIN") await apiCall("savePortalLoginPhoto", payload);
    else if (scenario === "QUIZ_STANDARD" || scenario === "QUIZ_MONITORED") { payload.examName = (scenario === "QUIZ_MONITORED" ? "MONITOR_" : "") + examOrChapterName; await apiCall("saveExamPhoto", payload); }
    else if (scenario === "BOOK_STANDARD" || scenario === "BOOK_MONITORED") { payload.type = (scenario === "BOOK_MONITORED" ? "MONITOR" : "LOGIN"); await apiCall("saveViewerPhoto", payload); }
  } catch (error) { console.error("Photo routing failed"); }
}

// ─── PROJECT SUBMISSION LOGIC ─────────────────────────────────────────────────
let isRevisionMode = false;

window.openNewProjectModal = function() {
  isRevisionMode = false;
  document.getElementById('projectForm').reset();
  document.getElementById('projModalTitle').innerHTML = '<i class="fas fa-cloud-upload-alt text-blue-600 mr-2"></i>Upload New Project';
  document.getElementById('projSubmitText').innerText = "Start Upload";
  document.getElementById('projTitle').readOnly = false;
  document.getElementById('projTerm').disabled = false;
  document.getElementById('projCategory').disabled = false;
  document.getElementById('projSubject').disabled = false;
  document.getElementById('projTitle').classList.remove('bg-gray-200');
  document.getElementById('projTerm').classList.remove('bg-gray-200');
  document.getElementById('projCategory').classList.remove('bg-gray-200');
  document.getElementById('projSubject').classList.remove('bg-gray-200');
  document.getElementById('fileRequirementText').innerText = "All 3 Files are Required for Initial Submission (Max 50MB each)";
  document.getElementById('reqPdf').innerText = "*Required"; document.getElementById('reqDoc').innerText = "*Required"; document.getElementById('reqPpt').innerText = "*Required";
  document.getElementById('addMemberBtn').classList.remove('hidden');
  document.getElementById('revisionMemberMsg').classList.add('hidden');
  document.getElementById('membersContainer').innerHTML = '';
  toggleModal('projectSubmitModal', true);
};

window.openReviseProjectModal = function(title, term, category) {
  isRevisionMode = true;
  document.getElementById('projectForm').reset();
  document.getElementById('projModalTitle').innerHTML = '<i class="fas fa-edit text-orange-500 mr-2"></i>Submit File Revision';
  document.getElementById('projSubmitText').innerText = "Upload Revisions";
  document.getElementById('projTitle').value = title;
  document.getElementById('projTitle').readOnly = true; document.getElementById('projTitle').classList.add('bg-gray-200');
  document.getElementById('projTerm').value = term;
  document.getElementById('projTerm').disabled = true; document.getElementById('projTerm').classList.add('bg-gray-200');
  document.getElementById('projCategory').value = category;
  document.getElementById('projCategory').disabled = true; document.getElementById('projCategory').classList.add('bg-gray-200');
  document.getElementById('projSubject').disabled = true; document.getElementById('projSubject').classList.add('bg-gray-200');
  document.getElementById('fileRequirementText').innerText = "Upload only the specific files you want to revise (Max 50MB each)";
  document.getElementById('reqPdf').innerText = "(Optional)"; document.getElementById('reqDoc').innerText = "(Optional)"; document.getElementById('reqPpt').innerText = "(Optional)";
  document.getElementById('addMemberBtn').classList.add('hidden');
  document.getElementById('revisionMemberMsg').classList.remove('hidden');
  document.getElementById('membersContainer').innerHTML = '';
  toggleModal('projectSubmitModal', true);
};

function addMemberField() {
  const container = document.getElementById('membersContainer'); const div = document.createElement('div'); div.className = "flex gap-2 items-center";
  div.innerHTML = `<input type="text" placeholder="Student No (e.g. 26-1234)" pattern="[0-9]{2}-[0-9]{4}" class="member-input flex-1 border p-2 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 bg-white text-sm"><button type="button" onclick="this.parentElement.remove()" class="bg-red-50 text-red-500 p-2 rounded-lg hover:bg-red-100 transition border border-red-100"><i class="fas fa-trash"></i></button>`;
  container.appendChild(div);
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(',')[1]); reader.onerror = error => reject(error); reader.readAsDataURL(file); });
}

async function startSequentialUpload() {
  const btn = document.getElementById('projSubmitBtn'); const progressArea = document.getElementById('uploadProgressArea');
  const statusText = document.getElementById('uploadStatusText'); const progressBar = document.getElementById('uploadProgressBar');
  const percentText = document.getElementById('uploadPercentage');
  const pdfFile = document.getElementById('projPdf').files[0]; const docFile = document.getElementById('projDoc').files[0]; const pptFile = document.getElementById('projPpt').files[0];
  if (!isRevisionMode) { if (!pdfFile || !docFile || !pptFile) { alert("Initial submissions require ALL THREE file types (PDF, Word, and PPT)."); return; } }
  else { if (!pdfFile && !docFile && !pptFile) { alert("You must select at least one file to upload for your revision."); return; } }
  const maxSize = 52428800;
  if ((pdfFile && pdfFile.size > maxSize) || (docFile && docFile.size > maxSize) || (pptFile && pptFile.size > maxSize)) { alert("One of your files exceeds the maximum 50MB limit. Please compress it before uploading."); return; }
  let members = [sDetails.studentNo];
  document.querySelectorAll('.member-input').forEach(input => { if (input.value.trim() !== "") members.push(input.value.trim()); });
  members = [...new Set(members)];
  btn.disabled = true; btn.classList.add('opacity-50', 'cursor-not-allowed'); progressArea.classList.remove('hidden');
  const updateProgress = (status, percent) => { statusText.innerText = status; percentText.innerText = `${percent}%`; progressBar.style.width = `${percent}%`; };
  try {
    updateProgress("Creating secure folder structure...", 10);
    const initPayload = { uploaderSno: sDetails.studentNo, section: sDetails.section, title: document.getElementById('projTitle').value.trim(), term: document.getElementById('projTerm').value, category: document.getElementById('projCategory').value, subject: document.getElementById('projSubject').value, members: members.join(',') };
    const initRes = await apiCall("initializeProject", initPayload);
    if (!initRes.success) throw new Error(initRes.error);
    const targetFolderId = initRes.folderId;
    let filesToUpload = [];
    if (pdfFile) filesToUpload.push({ file: pdfFile, type: "application/pdf" });
    if (docFile) filesToUpload.push({ file: docFile, type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    if (pptFile) filesToUpload.push({ file: pptFile, type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" });
    let progressStep = 90 / filesToUpload.length; let currentProgress = 10;
    let safeDate = new Date().toISOString().slice(0,10).replace(/-/g,"");
    for (let i = 0; i < filesToUpload.length; i++) {
      let fileObj = filesToUpload[i];
      let finalName = isRevisionMode ? `[REVISED_${safeDate}] ${fileObj.file.name}` : fileObj.file.name;
      updateProgress(`Reading ${fileObj.file.name}...`, Math.round(currentProgress));
      let base64Data = await fileToBase64(fileObj.file);
      updateProgress(`Uploading ${fileObj.file.name}...`, Math.round(currentProgress + (progressStep / 2)));
      const uploadRes = await apiCall("uploadProjectFile", { folderId: targetFolderId, base64Data: base64Data, fileName: finalName, mimeType: fileObj.type });
      if (!uploadRes.success) throw new Error(`Failed to upload ${fileObj.file.name}: ${uploadRes.error}`);
      currentProgress += progressStep; updateProgress("Upload successful...", Math.round(currentProgress));
    }
    updateProgress("All files submitted successfully!", 100); progressBar.classList.replace('bg-blue-600', 'bg-green-500');
    setTimeout(() => {
      alert(isRevisionMode ? "Project revision uploaded successfully!" : "Project submitted successfully!");
      toggleModal('projectSubmitModal', false); document.getElementById('projectForm').reset(); document.getElementById('membersContainer').innerHTML = '';
      progressArea.classList.add('hidden'); progressBar.classList.replace('bg-green-500', 'bg-blue-600'); progressBar.style.width = '0%';
      btn.disabled = false; btn.classList.remove('opacity-50', 'cursor-not-allowed');
      loadProjectsPanel(true);
    }, 1000);
  } catch (error) {
    updateProgress("Error during upload.", currentProgress); progressBar.classList.replace('bg-blue-600', 'bg-red-500');
    alert("Submission Error: " + error.message);
    btn.disabled = false; btn.classList.remove('opacity-50', 'cursor-not-allowed');
  }
}

function toggleRegister(show) {
  document.getElementById('loginScreen').classList.toggle('hidden', show);
  document.getElementById('loginScreen').classList.toggle('flex', !show);
  document.getElementById('registerScreen').classList.toggle('hidden', !show);
  document.getElementById('registerScreen').classList.toggle('flex', show);
  if (!show) { document.getElementById('registerForm').reset(); pendingRegAvatar = ""; document.getElementById('regAvatarPreview').src = "https://ui-avatars.com/api/?name=Student&background=f8fafc&color=cbd5e1"; document.getElementById('regErrorMsg').classList.add('hidden'); }
}