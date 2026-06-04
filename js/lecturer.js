// ============================================================================
// LECTURER PORTAL LOGIC (lecturer_3.js)
// ============================================================================

// --- STATE VARIABLES ---
let lecData = null;
let rawGradeData = [];
let rawExceptionsData = [];
let rawProjectsData = [];
let pendingBatchExceptions = [];

// --- UTILITIES: COLLAPSIBLE MULTI-SELECT ---
//
// Architecture:
//   Each filter <select id="X"> is upgraded into a custom widget:
//     - A visible toggle button  (#X_btn)   — shows label / selection count
//     - A collapsible panel      (#X_panel) — checkbox list, hidden by default
//     - The original <select multiple> stays in the DOM (display:none) as the
//       canonical source of truth, so getMultiSelectValues() / restoreMultiSelect()
//       need zero changes.
//
// Close-on-outside-click is handled by a single delegated listener at the
// bottom of this block.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Read selected values from the hidden backing <select multiple>.
 * Returns ["ALL"] when nothing is explicitly chosen or "ALL" is selected.
 */
const getMultiSelectValues = (id) => {
    const el = document.getElementById(id);
    if (!el) return ["ALL"];
    if (el.multiple) {
        const vals = Array.from(el.selectedOptions).map(o => o.value);
        return vals.length > 0 ? vals : ["ALL"];
    }
    return [el.value];
};

/**
 * _syncBackingSelect(id)
 * Reads the checkbox state from the visible panel and mirrors it into
 * the hidden <select multiple> so getMultiSelectValues() stays accurate.
 * Also refreshes the button label.
 */
const _syncBackingSelect = (id) => {
    const el      = document.getElementById(id);
    const panel   = document.getElementById(id + '_panel');
    const btn     = document.getElementById(id + '_btn');
    const btnText = document.getElementById(id + '_btntext');
    if (!el || !panel || !btn) return;

    const checked = Array.from(panel.querySelectorAll('input[type=checkbox]:checked')).map(cb => cb.value);

    // Mirror into backing select
    Array.from(el.options).forEach(opt => {
        opt.selected = checked.includes(opt.value);
    });

    // Update button label
    if (!btnText) return;
    if (checked.length === 0 || checked.includes('ALL')) {
        btnText.textContent = el.options[0]?.text || 'All';
        // Ensure "ALL" checkbox is checked when nothing else is
        const allCb = panel.querySelector('input[value="ALL"]');
        if (allCb) allCb.checked = true;
    } else {
        btnText.textContent = checked.length === 1
            ? checked[0]
            : `${checked.length} selected`;
    }
};

/**
 * makeCollapsibleMultiSelect(id, onChangeFn)
 * Wraps the <select id="X"> in a zero-height-when-closed custom widget.
 * onChangeFn is called after every checkbox change (e.g. renderGrades).
 */
const makeCollapsibleMultiSelect = (id, onChangeFn) => {
    const el = document.getElementById(id);
    if (!el || el.dataset.collapsible === '1') return; // already upgraded

    // Mark as upgraded to prevent double-init on re-render
    el.dataset.collapsible = '1';

    // Hide the native select but keep it in the DOM
    el.setAttribute('multiple', 'true');
    el.style.display = 'none';

    // Build wrapper that sits right after the native select
    const wrapper = document.createElement('div');
    wrapper.className = 'relative cms-wrapper';
    wrapper.dataset.cmsId = id;
    el.parentNode.insertBefore(wrapper, el.nextSibling);
    wrapper.appendChild(el); // move native select inside wrapper

    // Toggle button
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id   = id + '_btn';
    btn.className = [
        'w-full flex items-center justify-between gap-2',
        'border border-gray-300 bg-white hover:bg-gray-50',
        'rounded-lg px-3 py-2 text-xs font-bold text-gray-700',
        'shadow-sm transition focus:outline-none focus:ring-2 focus:ring-blue-400',
        'cms-toggle'
    ].join(' ');
    btn.setAttribute('data-cms-id', id);
    btn.innerHTML = `
        <span id="${id}_btntext" class="truncate">${el.options[0]?.text || 'All'}</span>
        <i id="${id}_chevron" class="fas fa-chevron-down text-gray-400 text-[10px] transition-transform duration-200 shrink-0"></i>`;
    wrapper.insertBefore(btn, el);

    // Collapsible checkbox panel
    const panel = document.createElement('div');
    panel.id        = id + '_panel';
    panel.className = [
        'absolute left-0 right-0 top-full mt-1 z-[800]',
        'bg-white border border-gray-200 rounded-lg shadow-xl',
        'overflow-y-auto max-h-48 text-xs',
        'hidden cms-panel'
    ].join(' ');
    wrapper.appendChild(panel);

    // Populate checkboxes from current options
    _rebuildCheckboxes(id, onChangeFn);

    // Toggle open/close on button click
    btn.addEventListener('click', (e) => {
        e.stopPropagation();
        _toggleCmsPanel(id);
    });
};

/**
 * _rebuildCheckboxes(id, onChangeFn)
 * Syncs the checkbox list with the current options of the backing <select>.
 * Called on init and after the select's innerHTML is replaced.
 */
const _rebuildCheckboxes = (id, onChangeFn) => {
    const el    = document.getElementById(id);
    const panel = document.getElementById(id + '_panel');
    if (!el || !panel) return;

    panel.innerHTML = '';
    Array.from(el.options).forEach(opt => {
        const label = document.createElement('label');
        label.className = [
            'flex items-center gap-2 px-3 py-2 cursor-pointer',
            'hover:bg-blue-50 transition select-none',
            'border-b border-gray-50 last:border-0'
        ].join(' ');

        const cb = document.createElement('input');
        cb.type    = 'checkbox';
        cb.value   = opt.value;
        cb.checked = opt.selected;
        cb.className = 'w-3.5 h-3.5 rounded text-blue-600 cursor-pointer shrink-0';

        // "ALL" checkbox clears all others; any other clears "ALL"
        cb.addEventListener('change', () => {
            if (opt.value === 'ALL') {
                panel.querySelectorAll('input[type=checkbox]').forEach(c => {
                    c.checked = (c.value === 'ALL');
                });
            } else {
                const allCb = panel.querySelector('input[value="ALL"]');
                if (allCb) allCb.checked = false;
                // If nothing left checked, revert to ALL
                const anyChecked = Array.from(
                    panel.querySelectorAll('input[type=checkbox]:not([value="ALL"])')
                ).some(c => c.checked);
                if (!anyChecked && allCb) allCb.checked = true;
            }
            _syncBackingSelect(id);
            if (onChangeFn) onChangeFn();
        });

        const span = document.createElement('span');
        span.className = 'font-medium text-gray-700 truncate';
        span.textContent = opt.text;

        label.appendChild(cb);
        label.appendChild(span);
        panel.appendChild(label);
    });
};

/**
 * _toggleCmsPanel(id)
 * Opens or closes a single collapsible panel, closing all others first.
 */
const _toggleCmsPanel = (id) => {
    const panel   = document.getElementById(id + '_panel');
    const chevron = document.getElementById(id + '_chevron');
    if (!panel) return;

    const isOpen = !panel.classList.contains('hidden');

    // Close every open panel
    document.querySelectorAll('.cms-panel').forEach(p => p.classList.add('hidden'));
    document.querySelectorAll('[id$="_chevron"]').forEach(c => c.classList.remove('rotate-180'));

    if (!isOpen) {
        panel.classList.remove('hidden');
        if (chevron) chevron.classList.add('rotate-180');
    }
};

// Single delegated listener — closes all panels when clicking outside any wrapper
document.addEventListener('click', (e) => {
    if (!e.target.closest('.cms-wrapper')) {
        document.querySelectorAll('.cms-panel').forEach(p => p.classList.add('hidden'));
        document.querySelectorAll('[id$="_chevron"]').forEach(c => c.classList.remove('rotate-180'));
    }
});

/**
 * makeSelectMultiple(id)
 * Kept for backward compatibility — now delegates to the collapsible widget.
 * The onChangeFn is inferred from the filter's id so call-sites don't change.
 */
const makeSelectMultiple = (id) => {
    // Map each filter id to its render callback
    const callbackMap = {
        filterSubject:  () => window.renderGrades(),
        filterSection:  () => window.renderGrades(),
        sortGrade:      () => window.renderGrades(),
        exFilterTerm:   () => window.renderExceptions(),
        exFilterSection:() => window.renderExceptions(),
        exFilterQuiz:   () => window.renderExceptions(),
        exFilterFlag:   () => window.renderExceptions(),
        exSort:         () => window.renderExceptions(),
    };
    makeCollapsibleMultiSelect(id, callbackMap[id] || null);
};

/**
 * restoreMultiSelect(id, previousValues)
 * After a select's innerHTML is replaced with fresh options, re-checks
 * the matching checkboxes and updates the button label.
 * Falls back to "ALL" if none of the previous values survived.
 */
const restoreMultiSelect = (id, previousValues) => {
    const el    = document.getElementById(id);
    const panel = document.getElementById(id + '_panel');
    if (!el) return;

    // Rebuild checkbox list to match new <option> set
    const callbackMap = {
        filterSubject:  () => window.renderGrades(),
        filterSection:  () => window.renderGrades(),
        exFilterTerm:   () => window.renderExceptions(),
        exFilterSection:() => window.renderExceptions(),
        exFilterQuiz:   () => window.renderExceptions(),
        exFilterFlag:   () => window.renderExceptions(),
    };
    _rebuildCheckboxes(id, callbackMap[id] || null);

    if (!panel || !previousValues || previousValues.includes('ALL')) {
        _syncBackingSelect(id);
        return;
    }

    // Re-check boxes whose values survived the rebuild
    let restored = false;
    panel.querySelectorAll('input[type=checkbox]').forEach(cb => {
        if (cb.value !== 'ALL' && previousValues.includes(cb.value)) {
            cb.checked = true; restored = true;
        } else if (cb.value !== 'ALL') {
            cb.checked = false;
        }
    });

    // Un-check ALL if specific values were restored
    const allCb = panel.querySelector('input[value="ALL"]');
    if (allCb) allCb.checked = !restored;

    _syncBackingSelect(id);
};

// --- NAVIGATION ---
window.showLecPanel = function(id) {
    ['lecGradesPanel', 'lecExceptionsPanel', 'lecQuizzesPanel', 'lecProjectsPanel'].forEach(p => {
        const el = document.getElementById(p);
        if(el) { el.classList.add('hidden'); el.classList.remove('block'); }
    });
    const activeEl = document.getElementById(id);
    if(activeEl) { activeEl.classList.remove('hidden'); activeEl.classList.add('block'); }

    // Always refresh data when navigating from the sidebar menu.
    if (id === 'lecQuizzesPanel')   window.refreshLecQuizzes();
    if (id === 'lecExceptionsPanel') window.loadExceptionReport(); 
    if (id === 'lecGradesPanel')    window.loadGradeReport(); 
    if (id === 'lecProjectsPanel')  window.loadProjects(); 
};

// Called when the lecturer changes the Active Term dropdowns in the sidebar.
// Refreshes whichever panel is currently visible with the new term context.
window.handleTermChange = function() {
    if (!document.getElementById('lecGradesPanel').classList.contains('hidden'))     window.loadGradeReport();
    if (!document.getElementById('lecExceptionsPanel').classList.contains('hidden')) window.loadExceptionReport();
    if (!document.getElementById('lecProjectsPanel').classList.contains('hidden'))   window.loadProjects();
    // Quizzes panel is not term-filtered so no refresh needed on term change.
};

window.toggleLecSidebar = function() {
    const sidebar = document.getElementById('lecSidebar');
    const overlay = document.getElementById('lecSidebarOverlay');
    if (sidebar) sidebar.classList.toggle('-translate-x-full');
    if (overlay) overlay.classList.toggle('hidden');
};

// --- PROJECTS WORKSPACE ---
window.loadProjects = async function() {
    const container = document.getElementById('lecProjectsList');
    if(!container) return;
    
    const ay = document.getElementById('globalLecAY').value;
    const sem = document.getElementById('globalLecSem').value;

    container.innerHTML = `<div class="text-center p-12"><i class="fas fa-spinner fa-spin text-4xl text-blue-500 mb-4"></i><p class="text-gray-500 font-bold tracking-widest uppercase text-sm">Fetching ${ay} ${sem} Projects...</p></div>`;
    
    try {
        const payload = { empNo: lecData.empNo, ay: ay, semester: sem };
        const res = await apiCall("lec_getProjects", payload);
        if (res.error) throw new Error(res.error);
        
        rawProjectsData = res.projects;

        // Save current selections before rebuilding
        const prevSec  = document.getElementById('projFilterSection').value;
        const prevTerm = document.getElementById('projFilterTerm').value;
        
        const secFilter = document.getElementById('projFilterSection');
        secFilter.innerHTML = `<option value="ALL">All Assigned Sections</option>` + 
                              res.filterSections.map(s => `<option value="${s}">${s}</option>`).join('');

        // Restore previous selections if they still exist in the new option set
        if (prevSec && [...secFilter.options].some(o => o.value === prevSec))
            secFilter.value = prevSec;
        if (prevTerm) document.getElementById('projFilterTerm').value = prevTerm;

        window.renderProjects();
    } catch (err) { 
        container.innerHTML = `<div class="p-8 bg-red-50 text-red-600 text-center font-bold">${err.message}</div>`; 
    }
};

window.renderProjects = function() {
    const container = document.getElementById('lecProjectsList');
    if(!container) return;
    
    const fSec = document.getElementById('projFilterSection').value;
    const fTerm = document.getElementById('projFilterTerm').value;
    
    let filtered = rawProjectsData.filter(p => {
        if (fSec !== "ALL" && p.section !== fSec) return false;
        if (fTerm !== "ALL" && window.normalizeAcademicTerm(p.term) !== window.normalizeAcademicTerm(fTerm)) return false;
        return true;
    });

    if (filtered.length === 0) { 
        container.innerHTML = `<div class="p-12 text-center text-gray-400 border-t bg-gray-50"><i class="fas fa-folder-open text-4xl mb-3 text-gray-300"></i><br><span class="font-bold">No projects found.</span><br><span class="text-xs">Adjust your filters or academic year.</span></div>`; 
        return; 
    }

    // Build a name-lookup from cached grade data (SNO → full name)
    const nameMap = {};
    rawGradeData.forEach(g => { nameMap[String(g.sno).toUpperCase().trim()] = g.name; });

    let html = `<div class="overflow-x-auto"><table class="w-full text-left bg-white">
    <thead class="bg-slate-800 text-white text-[10px] sm:text-xs uppercase tracking-wider">
    <tr>
    <th class="p-3">Project Details</th>
    <th class="p-3 text-center">Term / Sec</th>
    <th class="p-3 text-center">Files</th>
    <th class="p-3 text-center">Group Grade</th>
    </tr>
    </thead><tbody class="text-sm divide-y divide-gray-200">`;
    
    filtered.forEach(p => {
        const isGraded = p.grade && p.grade !== "PENDING" && p.grade !== "";
        const gradeBadgeColor = isGraded ? 'bg-green-100 text-green-800 border-green-200' : 'bg-orange-100 text-orange-800 border-orange-200';
        const displayGrade = isGraded ? p.grade : 'PENDING';

        // ── Members tooltip: resolve SNOs to names ──────────────────────────
        const memberList = String(p.members).split(',').map(s => s.trim()).filter(Boolean);
        const resolvedNames = memberList.map(sno => nameMap[sno.toUpperCase()] || sno).join('\n');
        const memberCount = memberList.length;
        const membersTooltipHtml = `
            <div class="member-tooltip-wrap inline-block">
                <button type="button" class="bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 text-[10px] font-black px-2 py-1 rounded-full transition shadow-sm">
                    <i class="fas fa-users mr-1 text-blue-500"></i>${memberCount} Member${memberCount !== 1 ? 's' : ''}
                </button>
                <div class="member-tooltip">${resolvedNames.replace(/\n/g, '<br>')}</div>
            </div>`;

        // ── Weight config: pre-fill from stored values ──────────────────────
        const projW = p.projWeight ?? 100;
        const peerW = p.peerWeight ?? 0;
        const baseS = p.baseScore  ?? 0;

        html += `
        <tr class="hover:bg-blue-50 transition align-top">
            <td class="p-3">
                <div class="font-black text-blue-900 text-[11px] sm:text-sm leading-tight">${p.title}</div>
                <div class="text-[9px] sm:text-[10px] text-gray-500 mt-1 uppercase font-bold"><span class="text-slate-700">${p.subject}</span> &bull; ${p.category}</div>
                <div class="mt-1.5">${membersTooltipHtml}</div>
            </td>
            <td class="p-3 text-center">
                <div class="font-bold text-slate-800 text-[11px] sm:text-sm uppercase">${p.term}</div>
                <div class="text-[10px] text-gray-500 font-bold">${p.section}</div>
            </td>
            <td class="p-3 text-center">
                <a href="${p.link}" target="_blank" class="inline-block bg-blue-50 text-blue-600 px-3 py-1.5 rounded text-[10px] font-black border border-blue-200 hover:bg-blue-100 transition shadow-sm whitespace-nowrap">
                    <i class="fab fa-google-drive mr-1 text-lg align-middle"></i> Open
                </a>
            </td>
            <td class="p-3 min-w-[200px]">
                <!-- Group Grade input -->
                <div class="flex gap-2 justify-center items-center mb-2">
                    <input type="number" id="gradeInput_${p.row}" value="${isGraded ? p.grade : ''}" placeholder="0-100" min="0" max="100"
                        class="w-20 p-1 text-center border rounded text-sm font-bold outline-none focus:border-blue-500">
                    <button onclick="saveProjectGrade(${p.row})" class="bg-slate-800 hover:bg-slate-700 text-white px-3 py-1.5 rounded text-xs font-bold transition shadow-sm whitespace-nowrap">
                        <i class="fas fa-save mr-1"></i>Save
                    </button>
                </div>
                <!-- Weight configuration row -->
                <div class="grid grid-cols-3 gap-1 mb-2">
                    <div class="flex flex-col items-center">
                        <label class="text-[8px] font-black text-gray-400 uppercase tracking-wide mb-0.5">Proj&nbsp;Wt&nbsp;%</label>
                        <input type="number" id="projWInput_${p.row}" value="${projW}" min="0" max="100"
                            class="w-full p-1 text-center border rounded text-[10px] font-bold outline-none focus:border-blue-500 bg-blue-50">
                    </div>
                    <div class="flex flex-col items-center">
                        <label class="text-[8px] font-black text-gray-400 uppercase tracking-wide mb-0.5">Peer&nbsp;Wt&nbsp;%</label>
                        <input type="number" id="peerWInput_${p.row}" value="${peerW}" min="0" max="100"
                            class="w-full p-1 text-center border rounded text-[10px] font-bold outline-none focus:border-blue-500 bg-purple-50">
                    </div>
                    <div class="flex flex-col items-center">
                        <label class="text-[8px] font-black text-gray-400 uppercase tracking-wide mb-0.5">Base&nbsp;Score</label>
                        <input type="number" id="baseInput_${p.row}" value="${baseS}" min="0" max="100"
                            class="w-full p-1 text-center border rounded text-[10px] font-bold outline-none focus:border-blue-500 bg-green-50">
                    </div>
                </div>
                <!-- Status badge -->
                <div class="text-center">
                    <span class="text-[9px] font-black uppercase px-2 py-0.5 rounded border inline-block ${gradeBadgeColor}" id="gradeStatus_${p.row}">${displayGrade}</span>
                </div>
            </td>
        </tr>`;
    });
    html += `</tbody></table></div>`;
    container.innerHTML = html;
};

window.saveProjectGrade = async function(row) {
    const inputField  = document.getElementById(`gradeInput_${row}`);
    const projWField  = document.getElementById(`projWInput_${row}`);
    const peerWField  = document.getElementById(`peerWInput_${row}`);
    const baseField   = document.getElementById(`baseInput_${row}`);
    const statusBadge = document.getElementById(`gradeStatus_${row}`);
    const newGrade    = inputField.value.trim();

    if (!newGrade || isNaN(newGrade) || parseFloat(newGrade) < 0 || parseFloat(newGrade) > 100) {
        return alert("Please enter a valid numeric grade between 0 and 100.");
    }

    const projWeight = parseFloat(projWField?.value ?? 100);
    const peerWeight = parseFloat(peerWField?.value ?? 0);
    const baseScore  = parseFloat(baseField?.value  ?? 0);

    // Basic sanity check: projWeight + peerWeight should equal 100
    if (Math.abs((projWeight + peerWeight) - 100) > 0.01) {
        return alert(`Project Weight (${projWeight}%) + Peer Weight (${peerWeight}%) must add up to 100%.`);
    }

    // Disable all inputs during save
    [inputField, projWField, peerWField, baseField].forEach(el => { if(el) el.disabled = true; });
    statusBadge.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
    statusBadge.className = 'text-[9px] font-black uppercase px-2 py-0.5 rounded border inline-block bg-blue-100 text-blue-800 border-blue-200';

    try {
        const payload = { row: row, grade: newGrade, projWeight: projWeight, peerWeight: peerWeight, baseScore: baseScore };
        const res = await apiCall("lec_gradeProject", payload);
        if (!res.success) throw new Error(res.error);
        
        // Update local cache
        let proj = rawProjectsData.find(p => p.row === row);
        if (proj) { proj.grade = newGrade; proj.projWeight = projWeight; proj.peerWeight = peerWeight; proj.baseScore = baseScore; }
        
        statusBadge.innerText = newGrade;
        statusBadge.className = 'text-[9px] font-black uppercase px-2 py-0.5 rounded border inline-block bg-green-100 text-green-800 border-green-200';
    } catch (err) {
        alert("Failed to save grade: " + err.message);
        statusBadge.innerText = "ERROR";
        statusBadge.className = 'text-[9px] font-black uppercase px-2 py-0.5 rounded border inline-block bg-red-100 text-red-800 border-red-200';
    } finally {
        [inputField, projWField, peerWField, baseField].forEach(el => { if(el) el.disabled = false; });
    }
};

// --- QUIZ MANAGEMENT ---
window.openUploadQuizModal = function() {
    document.getElementById('uploadQuizForm').reset();
    const subjSelect = document.getElementById('newQuizSubject');
    subjSelect.innerHTML = lecData.subjects.map(s => `<option value="${s}">${s}</option>`).join('');
    toggleModal('uploadQuizModal', true);
};

window.processQuizUpload = async function() {
    const btn = document.getElementById('uploadQuizBtn');
    const fileInput = document.getElementById('quizCsvFile');
    if (!fileInput.files.length) return alert("Please select a CSV file.");
    
    const file = fileInput.files[0];
    const reader = new FileReader();
    
    reader.onload = async function(e) {
        const text = e.target.result;
        const rows = [];
        let row = [], inQuotes = false, val = '';
        
        for (let i = 0; i < text.length; i++) {
            let char = text[i];
            if (char === '"' && text[i+1] === '"') { val += '"'; i++; } 
            else if (char === '"') { inQuotes = !inQuotes; }
            else if (char === ',' && !inQuotes) { row.push(val.trim()); val = ''; }
            else if ((char === '\n' || char === '\r') && !inQuotes) {
                if (char === '\r' && text[i+1] === '\n') i++; 
                row.push(val.trim());
                if(row.some(cell => cell !== "")) rows.push(row); 
                row = []; val = '';
            } else { val += char; }
        }
        if (val !== '' || row.length > 0) { row.push(val.trim()); rows.push(row); }

        if(rows.length > 0 && rows[0][0].toLowerCase() === "type") { rows.shift(); }
        if (rows.length === 0) return alert("Invalid CSV format or file is empty.");
        
        const payload = {
            title: document.getElementById('newQuizTitle').value.trim(),
            timer: document.getElementById('newQuizTimer').value,
            subject: document.getElementById('newQuizSubject').value,
            term: document.getElementById('newQuizTerm').value,
            csvData: rows
        };

        btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Uploading...';
        try {
            const res = await apiCall("lec_uploadQuiz", payload);
            if (!res.success) throw new Error(res.error);
            alert("Quiz uploaded successfully!");
            toggleModal('uploadQuizModal', false);
            window.refreshLecQuizzes();
        } catch (err) { alert("Upload Failed: " + err.message); } 
        finally { btn.disabled = false; btn.innerHTML = 'Upload Quiz'; }
    };
    reader.readAsText(file);
};

let activeScheduleSheet = "";
window.refreshLecQuizzes = async function() {
    const btn = document.getElementById('refreshLecQuizBtn');
    let ogHTML = 'Refresh';
    if(btn) { ogHTML = btn.innerHTML; btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-1"></i>'; btn.disabled = true; }
    try {
        const lecRes = await apiCall("lec_getDashboard", { empNo: lecData.empNo });
        if (lecRes.error) throw new Error(lecRes.error);
        lecData.quizzes = lecRes.quizzes;
        window.renderLecturerQuizzes();
    } catch (err) { alert("Failed to refresh: " + err.message); } 
    finally { if(btn) { btn.innerHTML = ogHTML; btn.disabled = false; } }
};

// ── Portrait tab switcher ────────────────────────────────────────────────────
window.switchSchedTab = function(tab) {
    ['list', 'form'].forEach(t => {
        const pane = document.getElementById(`schedPane_${t}`);
        const btn  = document.getElementById(`schedTab_${t}`);
        if (!pane || !btn) return;
        if (t === tab) {
            pane.classList.add('active');
            btn.classList.add('border-blue-500', 'text-blue-300', 'bg-slate-800');
            btn.classList.remove('border-transparent', 'text-slate-400');
        } else {
            pane.classList.remove('active');
            btn.classList.remove('border-blue-500', 'text-blue-300', 'bg-slate-800');
            btn.classList.add('border-transparent', 'text-slate-400');
        }
    });
};

// Shared helper: renders the left-panel schedule list using a pre-built nameMap.
// Populates both the desktop list and the portrait list simultaneously.
function _renderScheduleList(quiz, nameMap) {
    const list         = document.getElementById('currentSchedulesList');
    const listPortrait = document.getElementById('currentSchedulesList_portrait');

    const resolveTargetLabel = (target) => {
        const key = String(target).toUpperCase().trim();
        const resolved = nameMap[key];
        if (resolved) {
            return `<span class="font-black text-blue-900">${target}</span>
                    <span class="block text-[10px] text-blue-500 font-semibold leading-tight mt-0.5">${resolved}</span>`;
        }
        return `<span class="font-black text-blue-900">${target}</span>`;
    };

    const statusColors = {
        OPEN:      'bg-green-100 text-green-800 border-green-300',
        RETAKE:    'bg-blue-100 text-blue-800 border-blue-300',
        MISSED:    'bg-orange-100 text-orange-800 border-orange-300',
        ABSENT:    'bg-red-100 text-red-800 border-red-300',
        VIOLATION: 'bg-purple-100 text-purple-800 border-purple-300',
        ABANDONED: 'bg-yellow-100 text-yellow-800 border-yellow-300',
        ERROR:     'bg-gray-200 text-gray-700 border-gray-300',
        CLOSED:    'bg-gray-100 text-gray-500 border-gray-200',
    };

    const fmtDate = (d) => {
        if (!d) return '—';
        try { return new Date(d).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
        catch(e) { return d; }
    };

    if (quiz && quiz.schedules && quiz.schedules.length > 0) {
        list.innerHTML = quiz.schedules.map(s => {
            const badgeClass = statusColors[String(s.status).toUpperCase()] || 'bg-gray-200 text-gray-700 border-gray-300';
            return `
            <div onclick="editSchedule('${s.id}', '${s.target}', '${s.start}', '${s.end}', '${s.status}')"
                 class="group cursor-pointer bg-white hover:bg-blue-50 border border-gray-200 hover:border-blue-300 rounded-lg p-3 transition shadow-sm active:bg-blue-100"
                 title="Tap to load into editor">
                <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0 flex-1">
                        <div class="text-sm leading-snug">${resolveTargetLabel(s.target)}</div>
                        <div class="text-[10px] text-gray-400 mt-1.5 font-medium">
                            <i class="far fa-clock mr-1 text-gray-300"></i>${fmtDate(s.start)}
                            <span class="mx-1 text-gray-300">→</span>${fmtDate(s.end)}
                        </div>
                    </div>
                    <div class="flex flex-col items-end gap-1 shrink-0">
                        <span class="px-2 py-0.5 rounded text-[9px] font-black uppercase border ${badgeClass}">${s.status}</span>
                        <i class="fas fa-pencil-alt text-[10px] text-gray-300 group-hover:text-blue-400 transition"></i>
                    </div>
                </div>
            </div>`;
        }).join('');
    } else {
        list.innerHTML = `<div class="flex flex-col items-center justify-center py-10 text-gray-400">
            <i class="fas fa-calendar-times text-3xl mb-2 text-gray-300"></i>
            <p class="text-xs font-bold">No schedules set yet.</p>
            <p class="text-[10px] mt-1">Add a target using the form below.</p>
        </div>`;
    }
    // Sync portrait list
    if (listPortrait) listPortrait.innerHTML = list.innerHTML;
}

window.openScheduleModal = async function(sheetName) {
    activeScheduleSheet = sheetName;
    document.getElementById('schedSheetTitle').innerText = sheetName;

    // Clear both form containers and seed one blank row
    const desktopCont  = document.getElementById('schedRowsContainer');
    const portraitCont = document.getElementById('schedRowsContainer_portrait');
    if (desktopCont)  desktopCont.innerHTML  = '';
    if (portraitCont) portraitCont.innerHTML = '';
    window.addScheduleRow();

    // Reset portrait tabs to "Schedules" tab on open
    window.switchSchedTab('list');

    toggleModal('scheduleModal', true);

    const quiz = lecData.quizzes.find(q => q.name === sheetName);
    const list         = document.getElementById('currentSchedulesList');
    const listPortrait = document.getElementById('currentSchedulesList_portrait');
    const spinnerHTML = `<div class="flex flex-col items-center justify-center py-10 text-gray-400">
        <i class="fas fa-spinner fa-spin text-2xl mb-2 text-blue-300"></i>
        <p class="text-xs font-bold">Loading schedules...</p>
    </div>`;
    if (list)         list.innerHTML         = spinnerHTML;
    if (listPortrait) listPortrait.innerHTML = spinnerHTML;

    // Build nameMap — use cached rawGradeData if already loaded,
    // otherwise fetch the grade report now so names are always available.
    let nameMap = {};
    try {
        if (!rawGradeData || rawGradeData.length === 0) {
            const ay  = document.getElementById('globalLecAY')  ? document.getElementById('globalLecAY').value  : '';
            const sem = document.getElementById('globalLecSem') ? document.getElementById('globalLecSem').value : '';
            const res = await apiCall("lec_getGradeReport", { empNo: lecData.empNo, ay: ay, semester: sem });
            if (res.grades && res.grades.length > 0) {
                rawGradeData = res.grades; // cache for future use
            }
        }
        rawGradeData.forEach(g => { nameMap[String(g.sno).toUpperCase().trim()] = g.name; });
    } catch(e) {
        // Non-fatal: proceed without names if the fetch fails
        console.warn("Could not fetch grade data for name enrichment:", e.message);
    }

    _renderScheduleList(quiz, nameMap);
};

window.editSchedule = function(id, target, startStr, endStr, status) {
    let duration = 60;
    if (startStr && endStr) {
        let sTime = new Date(startStr).getTime(), eTime = new Date(endStr).getTime();
        duration = Math.max(1, Math.round((eTime - sTime) / 60000));
    }
    // On portrait, switch to the form tab so the user can see the populated row
    if (window.innerWidth < 640) window.switchSchedTab('form');
    window.addScheduleRow(id, target, startStr, duration, status);
};

window.addScheduleRow = function(id = "", t = "", s = "", d = "60", stat = "OPEN") {
    const desktopCont  = document.getElementById('schedRowsContainer');
    const portraitCont = document.getElementById('schedRowsContainer_portrait');

    const makeRow = () => {
        const div = document.createElement('div');
        div.className = "sched-row sched-row-inline";
        const options = ['OPEN', 'MISSED', 'ABANDONED', 'ERROR', 'VIOLATION', 'ABSENT', 'RETAKE']
            .map(opt => `<option ${stat === opt ? 'selected' : ''}>${opt}</option>`).join('');
        div.innerHTML = `
            <input type="hidden" class="id-input" value="${id}">
            <input type="text"          placeholder="Target (e.g. FM 4-1)" value="${t}" required title="Section or Student No" class="inp-target target-input">
            <input type="datetime-local" value="${s}" required title="Start Date & Time"  class="inp-start start-input">
            <input type="number"        placeholder="Mins" value="${d}" required title="Duration in minutes" min="1" class="inp-duration duration-input">
            <select class="inp-status status-input">${options}</select>
            <button type="button" class="btn-del" title="Remove row"><i class="fas fa-trash"></i></button>
        `;
        return div;
    };

    const rowA = makeRow();
    const rowB = makeRow();

    // Paired delete: removing one removes the other
    rowA.querySelector('.btn-del').onclick = () => { rowA.remove(); rowB.remove(); };
    rowB.querySelector('.btn-del').onclick = () => { rowA.remove(); rowB.remove(); };

    if (desktopCont)  desktopCont.appendChild(rowA);
    if (portraitCont) portraitCont.appendChild(rowB);
};

window.saveSchedule = async function() {
    // Determine which container to read from based on viewport
    const isPortrait = window.innerWidth < 640;
    const containerId = isPortrait ? 'schedRowsContainer_portrait' : 'schedRowsContainer';
    const btn = isPortrait
        ? document.getElementById('saveSchedBtn_portrait')
        : document.getElementById('saveSchedBtn');

    const rows = document.querySelectorAll(`#${containerId} .sched-row`);
    let schedules = [];
    rows.forEach(row => {
        let target = row.querySelector('.target-input').value.trim();
        if (target) {
            let id = row.querySelector('.id-input').value;
            let startStr = row.querySelector('.start-input').value;
            let duration = parseInt(row.querySelector('.duration-input').value) || 0;
            let stObj = new Date(startStr); stObj.setMinutes(stObj.getMinutes() + duration);
            let tzOffset = stObj.getTimezoneOffset() * 60000;
            let localISOEnd = (new Date(stObj - tzOffset)).toISOString().slice(0, 16);
            schedules.push({ id: id, target: target, start: startStr, end: localISOEnd, status: row.querySelector('.status-input').value });
        }
    });
    if (schedules.length === 0) return alert("Please add at least one schedule target.");
    const payload = { sheetName: activeScheduleSheet, schedules: schedules };
    if (btn) { btn.disabled = true; btn.innerHTML = 'Saving...'; }
    try {
        const res = await apiCall("lec_updateSchedule", payload);
        if (!res.success) throw new Error(res.error);
        alert("Schedules updated successfully!");
        toggleModal('scheduleModal', false); window.refreshLecQuizzes();
    } catch (err) { alert("Update Failed: " + err.message); }
    finally { if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-save mr-2"></i>Save Schedules'; } }
};

window.renderLecturerQuizzes = function() {
    const container = document.getElementById('lecQuizList');
    if(!container) return; 
    if (!lecData || !lecData.quizzes || lecData.quizzes.length === 0) {
        container.innerHTML = "<div class='p-4 text-gray-500'>No quizzes found for your subjects.</div>"; return;
    }
    container.innerHTML = lecData.quizzes.map(q => `
    <div class="bg-white border rounded-lg p-4 shadow-sm flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
    <div><h4 class="font-bold text-slate-800">${q.name}</h4><p class="text-xs text-gray-500">${q.schedules.length} active schedule blocks</p></div>
    <button onclick="openScheduleModal('${q.name}')" class="w-full sm:w-auto bg-blue-50 text-blue-600 px-3 py-1.5 rounded text-sm font-bold border border-blue-200 hover:bg-blue-100 transition whitespace-nowrap">Manage Schedules</button>
    </div>`).join('');
};

// --- GRADE REPORT SYSTEM ---
window.loadGradeReport = async function() {
    const container = document.getElementById('lecGradesList');
    if(!container) return;
    
    const ay = document.getElementById('globalLecAY') ? document.getElementById('globalLecAY').value : '';
    const sem = document.getElementById('globalLecSem') ? document.getElementById('globalLecSem').value : '';

    container.innerHTML = '<div class="text-center p-12"><i class="fas fa-spinner fa-spin text-4xl text-blue-500 mb-4"></i><p class="text-gray-500 font-bold tracking-widest uppercase text-sm">Aggregating Term Grades...</p></div>';
    try {
        const res = await apiCall("lec_getGradeReport", { empNo: lecData.empNo, ay: ay, semester: sem });
        if (res.error) throw new Error(res.error);
        rawGradeData = res.grades;
        
        let subjects = [...new Set(rawGradeData.map(g => g.subject))];
        let sections = [...new Set(rawGradeData.map(g => g.section))];

        // Save current selections before rebuilding (empty on first load)
        const prevSubjs = getMultiSelectValues('filterSubject');
        const prevSecs  = getMultiSelectValues('filterSection');
        const prevSort  = document.getElementById('sortGrade').value;

        document.getElementById('filterSubject').innerHTML = `<option value="ALL">All Subjects</option>` + subjects.map(s => `<option value="${s}">${s}</option>`).join('');
        document.getElementById('filterSection').innerHTML = `<option value="ALL">All Sections</option>` + sections.map(s => `<option value="${s}">${s}</option>`).join('');
        
        makeSelectMultiple('filterSubject');
        makeSelectMultiple('filterSection');

        // Restore previous selections if they still exist in the new option set
        restoreMultiSelect('filterSubject', prevSubjs);
        restoreMultiSelect('filterSection', prevSecs);
        if (prevSort) document.getElementById('sortGrade').value = prevSort;

        window.renderGrades();
    } catch (err) { container.innerHTML = `<div class="p-4 bg-red-50 text-red-600 rounded-lg text-center font-bold shadow-sm">${err.message}</div>`; }
};

// Ensure this variable is at the top of your file with the other state variables
window.gradesAreHidden = false;

window.renderGrades = function() {
    const container = document.getElementById('lecGradesList');
    if(!container) return;
    
    const fSubjs = getMultiSelectValues('filterSubject');
    const fSecs = getMultiSelectValues('filterSection');
    const sortMode = document.getElementById('sortGrade').value;
    
    let filtered = rawGradeData.filter(g => {
        if (!fSubjs.includes("ALL") && !fSubjs.includes(g.subject)) return false;
        if (!fSecs.includes("ALL") && !fSecs.includes(g.section)) return false;
        return true;
    });
    
    if(sortMode === 'name_asc') filtered.sort((a,b) => a.name.localeCompare(b.name));
    if(sortMode === 'name_desc') filtered.sort((a,b) => b.name.localeCompare(a.name));
    if(sortMode === 'grade_desc') filtered.sort((a,b) => parseFloat(b.overall) - parseFloat(a.overall));
    if(sortMode === 'grade_asc') filtered.sort((a,b) => parseFloat(a.overall) - parseFloat(b.overall));
    
    if (filtered.length === 0) { container.innerHTML = `<div class="p-8 text-center text-gray-500 border rounded-lg bg-gray-50 font-bold">No grade records found for this filter.</div>`; return; }
    
    // Determine the icon based on current state
    let iconClass = window.gradesAreHidden ? 'fa-eye-slash text-red-400' : 'fa-eye text-blue-200';
    
    let html = `<div class="overflow-x-auto"><table class="w-full text-left bg-white rounded-lg shadow-sm border overflow-hidden">
    <thead class="bg-blue-900 text-white text-[10px] sm:text-xs uppercase tracking-wider">
    <tr>
    <th class="p-2 sm:p-3">Student Info</th>
    <th class="p-2 sm:p-3 text-center border-l border-blue-800">Midterm</th>
    <th class="p-2 sm:p-3 text-center">Finals</th>
    
    <th class="p-2 sm:p-3 text-center border-l border-blue-800 cursor-pointer hover:bg-blue-800 transition select-none" onclick="toggleGradesVisibility(event)" title="Toggle Grade Privacy">
        Overall <i class="fas ${iconClass} ml-2"></i>
    </th>
    
    <th class="p-2 sm:p-3 text-center">Rating</th>
    </tr>
    </thead><tbody class="text-sm divide-y divide-gray-200">`;
    
    filtered.forEach(g => {
        // --- NEW: Convert grades to *** if hidden ---
        let displayMidterm = window.gradesAreHidden ? '***' : g.midterm;
        let displayFinals  = window.gradesAreHidden ? '***' : g.finals;
        let displayOverall = window.gradesAreHidden ? '***' : g.overall;
        let displayRating  = window.gradesAreHidden ? '***' : g.rating;

        // Keep the background color logic intact for the rating
        let ratingColor = parseFloat(g.rating) <= 3.00 ? 'text-green-700 bg-green-50' : 'text-red-700 bg-red-50';
        let udBadge = g.absences >= 3 ? `<div class="mt-1 text-[9px] bg-red-600 text-white font-black px-1.5 py-0.5 rounded shadow-sm tracking-widest inline-block" title="Unofficially Dropped (${g.absences} Absences)">UD</div>` : '';

        html += `
        <tr class="hover:bg-blue-50 transition cursor-pointer" onclick="viewGradeDetails('${g.sno}', '${g.subject}')" title="Click to view details">
        <td class="p-2 sm:p-3">
            <div class="font-bold text-slate-800 uppercase text-[11px] sm:text-sm leading-tight">${g.name}</div>
            <div class="text-[9px] sm:text-[10px] text-gray-500 mt-1 font-medium"><span class="font-bold text-blue-700">${g.sno}</span> &bull; ${g.section} &bull; ${g.subject}</div>
        </td>
        <td class="p-2 sm:p-3 text-center font-bold text-gray-800 border-l border-gray-100 text-[11px] sm:text-sm">${displayMidterm}</td>
        <td class="p-2 sm:p-3 text-center font-bold text-gray-800 text-[11px] sm:text-sm">${displayFinals}</td>
        <td class="p-2 sm:p-3 text-center font-black text-blue-800 border-l border-gray-100 text-[11px] sm:text-sm">${displayOverall}</td>
        <td class="p-2 sm:p-3 text-center border border-transparent rounded ${ratingColor} text-[11px] sm:text-sm">
            <div class="font-black tracking-widest">${displayRating}</div>
            ${udBadge}
        </td>
        </tr>`;
    });
    html += `</tbody></table></div>`;
    container.innerHTML = html;
};

// --- PRIVACY TOGGLE FUNCTION ---
window.toggleGradesVisibility = function(event) {
    if(event) event.stopPropagation(); // Prevents accidental clicks bubbling up
    
    // Flip the state (true to false, false to true)
    window.gradesAreHidden = !window.gradesAreHidden; 
    
    // Re-render the table with the new asterisks or actual numbers
    renderGrades(); 
};

window.viewGradeDetails = function(sno, subj) {
    let g = rawGradeData.find(x => x.sno === sno && x.subject === subj);
    if(!g) return;
    document.getElementById('gradeDetailTitle').innerText = `${g.name} - ${g.subject}`;
    
    // Create links that safely stop propagation and open the Z-100 modal
    const makeLink = (label, val, term) => `
        <div class="flex justify-between items-center group cursor-pointer hover:bg-blue-100 p-1 -mx-1 rounded transition" onclick="event.stopPropagation(); fetchAndShowSpecificDetails('${sno}', '${subj}', '${term}', '${g.section}')" title="Click to view specific logs">
            <span>${label}</span>
            <span class="text-blue-600 underline font-black group-hover:text-blue-800 transition"><i class="fas fa-search text-[10px] mr-1"></i>${val}</span>
        </div>
    `;

    let html = `
    <div class="space-y-4">
        <!-- Midterm Block -->
        <div class="bg-blue-50 p-4 rounded-xl border border-blue-100 relative shadow-sm">
            <h4 class="font-black text-blue-900 mb-3 border-b border-blue-200 pb-2">MIDTERM <span class="float-right text-blue-700 font-black">${g.breakdown.midterm.total}%</span></h4>
            <div class="grid grid-cols-2 gap-x-4 gap-y-1 text-sm text-blue-800 mb-1">
                ${makeLink('Quizzes (25%)', g.breakdown.midterm.quizAvg, 'midterm')}
                ${makeLink('Major (40%)', g.breakdown.midterm.major, 'midterm')}
                <div class="flex justify-between items-center p-1"><span>Part. (20%)</span> <b>${g.breakdown.midterm.part}</b></div>
                ${makeLink('Attend. (10%)', g.breakdown.midterm.att, 'midterm')}
                <div class="flex justify-between items-center col-span-2 border-t border-blue-100 pt-2 p-1 mt-1"><span>Conduct (5%)</span> <b>${g.breakdown.midterm.cond}</b></div>
            </div>
            <p class="text-[10px] text-blue-500 font-bold text-center mt-2 uppercase tracking-widest"><i class="fas fa-hand-pointer mr-1"></i> Click underlined scores for breakdown</p>
        </div>
        
        <!-- Finals Block -->
        <div class="bg-blue-50 p-4 rounded-xl border border-blue-100 relative shadow-sm">
            <h4 class="font-black text-blue-900 mb-3 border-b border-blue-200 pb-2">FINALS <span class="float-right text-blue-700 font-black">${g.breakdown.finals.total}%</span></h4>
            <div class="grid grid-cols-2 gap-x-4 gap-y-1 text-sm text-blue-800 mb-1">
                ${makeLink('Quizzes (25%)', g.breakdown.finals.quizAvg, 'finals')}
                ${makeLink('Major (40%)', g.breakdown.finals.major, 'finals')}
                <div class="flex justify-between items-center p-1"><span>Part. (20%)</span> <b>${g.breakdown.finals.part}</b></div>
                ${makeLink('Attend. (10%)', g.breakdown.finals.att, 'finals')}
                <div class="flex justify-between items-center col-span-2 border-t border-blue-100 pt-2 p-1 mt-1"><span>Conduct (5%)</span> <b>${g.breakdown.finals.cond}</b></div>
            </div>
            <p class="text-[10px] text-blue-500 font-bold text-center mt-2 uppercase tracking-widest"><i class="fas fa-hand-pointer mr-1"></i> Click underlined scores for breakdown</p>
        </div>
        
        <!-- Overall Summary -->
        <div class="bg-slate-800 text-white p-4 rounded-xl flex justify-between items-center shadow-md">
            <div><span class="text-xs text-gray-300 block">Overall Grade</span><span class="font-black text-xl">${g.overall}%</span></div>
            <div class="text-right"><span class="text-xs text-gray-300 block">Final Rating</span><span class="font-black text-2xl text-blue-300">${g.rating}</span></div>
        </div>
    </div>`;
    
    document.getElementById('gradeDetailContent').innerHTML = html;
    toggleModal('gradeDetailsModal', true);
};

// --- EXCEPTION REPORT SYSTEM ---
window.loadExceptionReport = async function() {
    const container = document.getElementById('lecExceptionsList');
    if(!container) return;
    
    const ay = document.getElementById('globalLecAY') ? document.getElementById('globalLecAY').value : '';
    const sem = document.getElementById('globalLecSem') ? document.getElementById('globalLecSem').value : '';

    container.innerHTML = '<div class="text-center p-12"><i class="fas fa-spinner fa-spin text-4xl text-blue-500 mb-4"></i><p class="text-gray-500 font-bold tracking-widest uppercase text-sm">Scanning logs & schedules...</p></div>';
    try {
        const res = await apiCall("lec_getExceptionReport", { empNo: lecData.empNo, ay: ay, semester: sem });
        if (res.error) throw new Error(res.error);
        rawExceptionsData = res.exceptions;

        let terms    = ["MIDTERM", "FINALS"]; 
        let sections = [...new Set(rawExceptionsData.map(e => e.section))].filter(s => s !== 'N/A' && s !== 'MANUAL');
        let quizzes  = [...new Set(rawExceptionsData.map(e => e.quizName))];
        let flags    = [...new Set(rawExceptionsData.map(e => e.status))];

        // Save current selections before rebuilding
        const prevTerms   = getMultiSelectValues('exFilterTerm');
        const prevSecs    = getMultiSelectValues('exFilterSection');
        const prevQuizzes = getMultiSelectValues('exFilterQuiz');
        const prevFlags   = getMultiSelectValues('exFilterFlag');
        const prevSort    = document.getElementById('exSort').value;
        
        document.getElementById('exFilterTerm').innerHTML    = `<option value="ALL">All Terms</option>`    + terms.map(t   => `<option value="${t}">${t}</option>`).join('');
        document.getElementById('exFilterSection').innerHTML = `<option value="ALL">All Sections</option>` + sections.map(s => `<option value="${s}">${s}</option>`).join('');
        document.getElementById('exFilterQuiz').innerHTML    = `<option value="ALL">All Quizzes</option>`  + quizzes.map(q  => `<option value="${q}">${q}</option>`).join('');
        document.getElementById('exFilterFlag').innerHTML    = `<option value="ALL">All Flags</option>`    + flags.map(f   => `<option value="${f}">${f}</option>`).join('');

        ['exFilterTerm', 'exFilterSection', 'exFilterQuiz', 'exFilterFlag'].forEach(id => makeSelectMultiple(id));

        // Restore previous selections if they still exist in the new option set
        restoreMultiSelect('exFilterTerm',    prevTerms);
        restoreMultiSelect('exFilterSection', prevSecs);
        restoreMultiSelect('exFilterQuiz',    prevQuizzes);
        restoreMultiSelect('exFilterFlag',    prevFlags);
        if (prevSort) document.getElementById('exSort').value = prevSort;

        window.renderExceptions();
    } catch (err) { container.innerHTML = `<div class="p-4 bg-red-50 text-red-600 rounded-lg text-center font-bold shadow-sm">${err.message}</div>`; }
};

window.renderExceptions = function() {
    const container = document.getElementById('lecExceptionsList');
    if(!container) return;
    
    let fTerms = getMultiSelectValues('exFilterTerm');
    let fSecs = getMultiSelectValues('exFilterSection');
    let fQuizzes = getMultiSelectValues('exFilterQuiz');
    let fFlags = getMultiSelectValues('exFilterFlag');
    let exSort = document.getElementById('exSort').value;

    let filtered = rawExceptionsData.filter(e => {
        if (!fSecs.includes("ALL") && !fSecs.includes(e.section) && e.section !== "N/A" && e.section !== "MANUAL") return false;
        if (!fQuizzes.includes("ALL") && !fQuizzes.includes(e.quizName)) return false;
        if (!fFlags.includes("ALL") && !fFlags.includes(e.status)) return false;
        
        if (!fTerms.includes("ALL")) {
            const normalizedQuiz = window.normalizeAcademicTerm(e.quizName);
            const matchTerm = fTerms.some(t => normalizedQuiz === window.normalizeAcademicTerm(t));
            if (!matchTerm) return false;
        }
        return true;
    });

    if (exSort === 'name_asc') filtered.sort((a,b) => a.name.localeCompare(b.name));
    if (exSort === 'sno_asc') filtered.sort((a,b) => String(a.target).localeCompare(String(b.target)));

    if (filtered.length === 0) {
        container.innerHTML = `<div class="bg-white p-10 rounded-xl border text-center text-gray-500 shadow-sm"><i class="fas fa-check-circle text-5xl mb-3 text-green-500"></i><br><span class="font-bold">System Clear.</span><br><span class="text-xs">No exceptions matched your filters.</span></div>`;
        return;
    }
    
    let html = `
    <div class="mb-3 flex justify-between items-center bg-white p-3 rounded-lg border shadow-sm">
        <label class="flex items-center text-sm font-bold text-gray-700 cursor-pointer select-none">
            <input type="checkbox" id="selectAllExceptions" onchange="toggleAllExceptions(this)" class="mr-2 w-4 h-4 text-blue-600 rounded cursor-pointer"> Select All Exceptions
        </label>
        <button onclick="openBatchResolveModal()" class="bg-blue-600 text-white px-4 py-2 rounded font-bold shadow-sm hover:bg-blue-700 transition text-sm">
            <i class="fas fa-tools mr-1"></i> Resolve Selected
        </button>
    </div>
    <div class="overflow-x-auto"><table class="w-full text-left bg-white rounded-lg shadow-sm border overflow-hidden">
    <thead class="bg-slate-800 text-white text-[10px] sm:text-xs uppercase tracking-wider">
    <tr>
    <th class="p-3 w-8 text-center"></th>
    <th class="p-3">Target Exam</th>
    <th class="p-3">Student Details</th>
    <th class="p-3 text-center">Exception Flag</th>
    </tr>
    </thead><tbody class="text-sm divide-y divide-gray-200">`;
    
    filtered.forEach(ex => {
        let badge = 'bg-red-100 text-red-800 border-red-200';
        if(ex.status === 'MISSED') badge = 'bg-orange-100 text-orange-800 border-orange-200';
        if(ex.status === 'RETAKE') badge = 'bg-blue-100 text-blue-800 border-blue-200';

        let exDataStr = encodeURIComponent(JSON.stringify(ex));
        let chkId = `chk_${ex.id || ex.target.replace(/\s/g, '')}`;

        html += `
        <tr class="hover:bg-blue-50 transition cursor-pointer" onclick="document.getElementById('${chkId}').click()">
        <td class="p-3 text-center" onclick="event.stopPropagation()">
            <input type="checkbox" class="ex-checkbox w-4 h-4 text-blue-600 rounded cursor-pointer" id="${chkId}" value="${exDataStr}">
        </td>
        <td class="p-3"><div class="font-bold text-slate-800 text-[11px] sm:text-sm">${ex.quizName}</div><div class="text-[9px] sm:text-[10px] text-gray-500 mt-1 italic">${ex.date}</div></td>
        <td class="p-3"><div class="font-black text-blue-900 tracking-wider text-[11px] sm:text-sm">${ex.target}</div><div class="text-[9px] sm:text-[10px] text-gray-500 font-bold mt-0.5">${ex.name}</div></td>
        <td class="p-3 text-center"><span class="px-2 py-1 rounded text-[9px] sm:text-[10px] font-black uppercase border ${badge} shadow-sm">${ex.status}</span><div class="text-[8px] text-gray-400 mt-1 uppercase font-bold w-full block">SRC: ${ex.source}</div></td>
        </tr>`;
    });
    html += `</tbody></table></div>`;
    container.innerHTML = html;
};

window.toggleAllExceptions = function(source) {
    const checkboxes = document.querySelectorAll('.ex-checkbox');
    checkboxes.forEach(cb => cb.checked = source.checked);
};

window.openBatchResolveModal = function() {
    const checkboxes = document.querySelectorAll('.ex-checkbox:checked');
    if (checkboxes.length === 0) return alert("Please select at least one exception to resolve.");

    pendingBatchExceptions = Array.from(checkboxes).map(cb => JSON.parse(decodeURIComponent(cb.value)));

    document.getElementById('resolveQuizName').innerText = `Batch Resolution: ${pendingBatchExceptions.length} Selected`;
    
    const targetInput = document.getElementById('resolveTarget');
    const statusInput = document.getElementById('resolveStatus');
    
    if (targetInput) { 
        targetInput.style.display = 'none'; 
        targetInput.removeAttribute('required'); 
        if(targetInput.previousElementSibling) targetInput.previousElementSibling.style.display = 'none'; 
    }
    if (statusInput) { 
        statusInput.style.display = 'none'; 
        statusInput.removeAttribute('required'); 
        if(statusInput.previousElementSibling) statusInput.previousElementSibling.style.display = 'none'; 
    }

    document.getElementById('resolveStart').value = ""; 
    document.getElementById('resolveDuration').value = "60";
    
    toggleModal('resolveExceptionModal', true);
};

window.submitResolution = async function() {
    const btn = document.getElementById('resolveSubmitBtn');
    const startStr = document.getElementById('resolveStart').value;
    const duration = parseInt(document.getElementById('resolveDuration').value) || 0;
    
    if (!startStr) return alert("Start Date and Time are required.");
    
    let stObj = new Date(startStr); stObj.setMinutes(stObj.getMinutes() + duration);
    let tzOffset = stObj.getTimezoneOffset() * 60000; 
    let localISOEnd = (new Date(stObj - tzOffset)).toISOString().slice(0, 16);
    
    let payloadGroups = {};
    
    pendingBatchExceptions.forEach(ex => {
        if (!payloadGroups[ex.quizName]) {
            payloadGroups[ex.quizName] = { sheetName: ex.quizName, schedules: [] };
        }
        
        let finalStatus = "RETAKE"; 
        if (ex.status === "ABSENT") finalStatus = "ABSENT";
        else if (ex.status === "VIOLATION") finalStatus = "RETAKE";
        else if (ex.status === "MISSED" || ex.status === "ABANDONED") finalStatus = "MISSED";

        payloadGroups[ex.quizName].schedules.push({
            id: ex.id || "",
            target: ex.target, 
            start: startStr,
            end: localISOEnd,
            status: finalStatus
        });
    });

    btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-2"></i> Saving Batch...';
    try {
        let groups = Object.values(payloadGroups);
        for (let payload of groups) {
            const res = await apiCall("lec_updateSchedule", payload);
            if (!res.success) throw new Error(res.error || "Server rejected the update.");
        }

        toggleModal('resolveExceptionModal', false); 
        window.loadExceptionReport(); 
        
        const targetInput = document.getElementById('resolveTarget');
        const statusInput = document.getElementById('resolveStatus');
        
        if (targetInput) { 
            targetInput.style.display = 'block'; 
            targetInput.setAttribute('required', 'true'); 
            if(targetInput.previousElementSibling) targetInput.previousElementSibling.style.display = 'block'; 
        }
        if (statusInput) { 
            statusInput.style.display = 'block'; 
            statusInput.setAttribute('required', 'true'); 
            if(statusInput.previousElementSibling) statusInput.previousElementSibling.style.display = 'block'; 
        }

        apiCall("lec_getDashboard", { empNo: lecData.empNo }).then(lecRes => { 
            lecData.quizzes = lecRes.quizzes; 
            if (document.getElementById('lecQuizzesPanel').classList.contains('block')) window.renderLecturerQuizzes();
        });
    } catch (err) { 
        alert("Batch Resolution Failed: " + err.message); 
    } finally { 
        btn.disabled = false; btn.innerHTML = 'Save Resolution'; 
    }
};

// ==========================================
// ON-DEMAND DETAILS (LAZY LOADING INJECTOR)
// ==========================================
window.fetchAndShowSpecificDetails = async function(sno, subject, term, section) {
    if (!document.getElementById('detailedBreakdownModal')) {
        const div = document.createElement('div');
        div.id = 'detailedBreakdownModal';
        // Z-[100] ENSURES IT POPS UP IN FRONT OF THE FIRST MODAL
        div.className = 'fixed inset-0 bg-slate-900/60 backdrop-blur-sm hidden items-center justify-center z-[100] p-4';
        div.innerHTML = `
            <div class="bg-gray-50 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh] border border-gray-200">
                <div class="bg-white border-b p-4 flex justify-between items-center shadow-sm z-10">
                    <div>
                        <h2 id="detailedBreakdownTitle" class="font-black text-xl text-slate-800">Term Details</h2>
                        <p class="text-xs text-blue-600 font-bold uppercase tracking-widest mt-1">Live Database Fetch</p>
                    </div>
                    <button onclick="toggleModal('detailedBreakdownModal', false)" class="text-gray-400 hover:text-red-500 bg-gray-100 hover:bg-red-50 h-8 w-8 rounded-full flex items-center justify-center transition">
                        <i class="fas fa-times text-lg"></i>
                    </button>
                </div>
                <div id="detailedBreakdownContent" class="p-5 overflow-y-auto"></div>
                <div class="bg-white border-t p-4 flex justify-end">
                     <button onclick="toggleModal('detailedBreakdownModal', false)" class="bg-gray-200 text-slate-700 font-bold px-6 py-2.5 rounded-lg hover:bg-gray-300 transition shadow-sm text-sm">Close Logs</button>
                </div>
            </div>`;
        document.body.appendChild(div);
    }

    showLoading(`Fetching ${term.toUpperCase()} details...`);
    try {
        const res = await apiCall("lec_getStudentDetails", { sno: sno, subject: subject, term: term, section: section });
        if (!res.success) throw new Error(res.error);
        hideLoading();
        window.renderDetailedBreakdown(sno, subject, term, res.details);
    } catch(e) {
        hideLoading();
        alert("Failed to fetch details: " + e.message);
    }
};

window.renderDetailedBreakdown = function(sno, subject, term, details) {
    document.getElementById('detailedBreakdownTitle').innerText = `${term.toUpperCase()} - Specific Details`;
    let html = '<div class="space-y-4">';
    
    // 1. Quizzes & Mini-Projects Table
    html += `<div class="bg-white border rounded-lg shadow-sm overflow-hidden"><h4 class="bg-blue-900 text-white font-bold p-3 text-sm"><i class="fas fa-tasks mr-2"></i>Quizzes & Mini-Projects</h4>`;
    if (!details.quizzes || details.quizzes.length === 0) {
        html += `<div class="p-4 text-sm text-gray-500 text-center font-medium">No quizzes recorded yet.</div>`;
    } else {
        html += `<div class="overflow-x-auto"><table class="w-full text-sm text-left border"><thead class="bg-gray-50 text-gray-600"><tr><th class="p-3 border-b">Description</th><th class="p-3 border-b text-center">Raw Score</th><th class="p-3 border-b text-center">Rating</th></tr></thead><tbody class="divide-y">`;
        details.quizzes.forEach(r => {
            let isVoided = r.name.includes("VOIDED - ABSENT");
            let ratingHTML = isVoided ? `<span class="text-red-600 font-black">Void: absent</span>` : `<span class="text-blue-600 font-bold">${parseFloat(r.pct).toFixed(1)}%</span>`;
            let rawHTML = isVoided ? `<span class="text-red-400 font-medium">0/0</span>` : r.raw;
            html += `<tr><td class="p-3 font-medium text-slate-800">${r.name}</td><td class="p-3 text-center text-gray-600">${rawHTML}</td><td class="p-3 text-center">${ratingHTML}</td></tr>`;
        });
        html += `</tbody></table></div>`;
    }
    html += `</div>`;
    
    // 2. Major Exams & Capstones Table
    html += `<div class="bg-white border rounded-lg shadow-sm overflow-hidden"><h4 class="bg-slate-800 text-white font-bold p-3 text-sm"><i class="fas fa-file-signature mr-2"></i>Major Exams & Capstones</h4>`;
    if (!details.majors || details.majors.length === 0) {
        html += `<div class="p-4 text-sm text-gray-500 text-center font-medium">No major exams recorded yet.</div>`;
    } else {
        html += `<div class="overflow-x-auto"><table class="w-full text-sm text-left border"><thead class="bg-gray-50 text-gray-600"><tr><th class="p-3 border-b">Description</th><th class="p-3 border-b text-center">Raw Score</th><th class="p-3 border-b text-center">Rating</th></tr></thead><tbody class="divide-y">`;
        details.majors.forEach(r => {
            let isVoided = r.name.includes("VOIDED - ABSENT");
            let ratingHTML = isVoided ? `<span class="text-red-600 font-black">Void: absent</span>` : `<span class="text-blue-600 font-bold">${parseFloat(r.pct).toFixed(1)}%</span>`;
            let rawHTML = isVoided ? `<span class="text-red-400 font-medium">0/0</span>` : r.raw;
            html += `<tr><td class="p-3 font-medium text-slate-800">${r.name}</td><td class="p-3 text-center text-gray-600">${rawHTML}</td><td class="p-3 text-center">${ratingHTML}</td></tr>`;
        });
        html += `</tbody></table></div>`;
    }
    html += `</div>`;
    
    // 3. Attendance Logs Table
    html += `<div class="bg-white border rounded-lg shadow-sm overflow-hidden"><h4 class="bg-gray-200 text-slate-800 border-b font-bold p-3 text-sm"><i class="fas fa-calendar-check mr-2"></i>Attendance Logs</h4>`;
    if (!details.attendance || details.attendance.length === 0) {
        html += `<div class="p-4 text-sm text-gray-500 text-center font-medium">No attendance recorded yet.</div>`;
    } else {
        html += `<div class="overflow-x-auto"><table class="w-full text-sm text-left border"><thead class="bg-gray-50 text-gray-600"><tr><th class="p-3 border-b">Date</th><th class="p-3 border-b text-center">Status</th></tr></thead><tbody class="divide-y">`;
        details.attendance.forEach(a => {
            let sColor = a.status === 'ABSENT' ? 'text-red-600 font-bold' : 'text-green-600';
            if(a.status.includes('LATE') || a.status.includes('UNDERTIME')) sColor = 'text-yellow-600 font-bold';
            html += `<tr><td class="p-3 font-medium text-slate-800">${a.date}</td><td class="p-3 text-center ${sColor}">${a.status}</td></tr>`;
        });
        html += `</tbody></table></div>`;
    }
    html += `</div></div>`;
    
    document.getElementById('detailedBreakdownContent').innerHTML = html;
    toggleModal('detailedBreakdownModal', true);
};