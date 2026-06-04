// --- SESSION MANAGEMENT ---

/**
 * checkSessionExpiry()
 * Reads the expiry timestamp that was saved at login and compares it
 * to Date.now() — pure in-memory, zero network calls.
 * Returns true if the session is still valid, false if it has expired.
 */
function checkSessionExpiry() {
  const expiry = localStorage.getItem('plv_session_expiry');
  if (!expiry) return false;
  return Date.now() < parseInt(expiry);
}

/**
 * verifyActiveSession()
 * Hits the D1 Auth API to confirm the token is still valid server-side.
 * Only called on visibilitychange (tab regains focus) — never on a timer.
 * This gives near-instant force-logout detection with zero polling overhead.
 */
async function verifyActiveSession() {
  if (!localStorage.getItem('plv_session_token')) return;
  // Fast local check first — skip the network round-trip if obviously expired
  if (!checkSessionExpiry()) { logoutUser(); return; }
  try { await authCall("/api/verifySession", {}); } 
  catch(e) { /* 401 handler inside authCall will call logoutUser() */ } 
}

function saveSession(token, expiryTime) { 
  localStorage.setItem('plv_session_token', token); 
  if (expiryTime) localStorage.setItem('plv_session_expiry', expiryTime);
}

async function logoutUser(forced = false) {
  const token = localStorage.getItem('plv_session_token');
  
  // 1. Destroy session on Cloudflare D1 Server
  if (token) {
    try {
      await fetch(`${AUTH_API_URL}/api/logout`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({}) 
      });
    } catch (e) {
      console.warn("Failed to reach D1 for logout", e);
    }
  }

  // 2. Clear local traces, state, timers, AND session expiry
  localStorage.removeItem('plv_session_token');
  localStorage.removeItem('plv_session_expiry'); 
  portalData = null;
  sDetails = null;
  lecData = null;
  
  if (idleTimer) clearInterval(idleTimer);
  if (warningTimer) clearInterval(warningTimer);
  if (monitorTimer) clearInterval(monitorTimer);
  if (autoSaveInterval) clearInterval(autoSaveInterval);
  
  // 3. Handle UI reload
  if (forced) toggleModal('forceLogoutModal', true);
  else window.location.reload();
}

function acknowledgeForceLogout() { window.location.reload(); }

async function checkSession() {
  const token = localStorage.getItem('plv_session_token');
  const expiry = localStorage.getItem('plv_session_expiry');
  
  if (token) {
    // --- HARMONIZED EXPIRY CHECK ---
    // If the 3-hour mark has passed, silently kill the local session
    if (expiry && Date.now() > parseInt(expiry)) {
        localStorage.removeItem('plv_session_token');
        localStorage.removeItem('plv_session_expiry');
        return; // Abort auto-login, leave them at the standard login screen
    }

    document.getElementById('termsCheck').checked = true;
    const waitModels = setInterval(() => {
      if (modelsAreLoaded) { clearInterval(waitModels); attemptLogin(true); }
    }, 500);
  }
}

// --- SMART IDLE TRACKER ---
function resetIdleTracker() {
  // GUARD CLAUSE: Do not track idle time if the user is on the login screen
  const loginScreen = document.getElementById('loginScreen');
  if (loginScreen && !loginScreen.classList.contains('hidden')) {
    clearTimeout(idleTimer); 
    clearTimeout(warningTimer);
    return; 
  }

  const modal = document.getElementById('idleModal');
  if (modal && !modal.classList.contains('hidden')) return;
  
  clearTimeout(idleTimer); 
  clearTimeout(warningTimer);
  idleTimer = setTimeout(triggerIdleWarning, 180000); // 3 minutes
}

function triggerIdleWarning() {
  if (sessionCheckTimer) { clearInterval(sessionCheckTimer); sessionCheckTimer = null; }
  toggleModal('idleModal', true);
  let timeLeft = 120;
  document.getElementById('idleCountdown').innerText = timeLeft;
  
  warningTimer = setInterval(() => {
    timeLeft--; document.getElementById('idleCountdown').innerText = timeLeft;
    if (timeLeft <= 0) {
      clearInterval(warningTimer); 
      sessionStorage.setItem('idle_logout_msg', 'You were securely logged out due to inactivity.');
      logoutUser(); 
    }
  }, 1000);
}

function imAwake() {
  const loginScreen = document.getElementById('loginScreen');
  if (loginScreen && !loginScreen.classList.contains('hidden')) {
    toggleModal('idleModal', false);
    return;
  }

  clearInterval(warningTimer); 
  toggleModal('idleModal', false);
  resetIdleTracker();
}

// --- HYBRID REGISTRATION (STUDENTS ONLY) ---
async function processRegistration() {
  const err = document.getElementById('regErrorMsg'); err.classList.add('hidden');
  const payload = {
    sno: document.getElementById('regStudentNo').value.trim(), name: document.getElementById('regName').value.trim(),
    email: document.getElementById('regEmail').value.trim(), course: document.getElementById('regCourse').value.trim(),
    yrSec: document.getElementById('regYrSec').value.trim(), avatarBase64: pendingRegAvatar
  };
  showLoading("Registering Account...");
  try {
    const res = await apiCall("registerStudent", payload);
    await authCall("/api/register", { sno: payload.sno, name: payload.name, email: payload.email, course: payload.course, yrSec: payload.yrSec, pin: res.generatedPin });
    hideLoading(); document.getElementById('generatedPinDisplay').innerText = res.generatedPin; toggleModal('pinModal', true);
  } catch (e) { hideLoading(); err.innerText = e.message; err.classList.remove('hidden'); }
}

// --- AUTOMATED ROLE-BASED LOGIN FLOW ---
async function attemptLogin(isAutoLogin = false) {
  const err = document.getElementById('errorMsg'); err.classList.add('hidden');
  const sno = document.getElementById('loginStudentNo').value.trim().toUpperCase(); 
  const pin = document.getElementById('loginPIN').value.trim();
  
  if (!isAutoLogin && (!sno || !pin || !document.getElementById('termsCheck').checked)) { err.innerText = "Complete all fields and accept terms."; err.classList.remove('hidden'); return; }
  if (!isAutoLogin && !turnstilePassed) { err.innerText = "Please complete the verification check."; err.classList.remove('hidden'); return; }
  if (!modelsAreLoaded) { err.innerText = "Security models loading. Please wait."; err.classList.remove('hidden'); return; }

  try {
    let actualSno = sno; 
    let actualPin = pin;
    let actualRole = "student";

    if (isAutoLogin) {
      showLoading("Restoring Secure Session...");
      const verifyRes = await authCall("/api/verifySession", {}); 
      if(verifyRes.error) throw new Error("Session expired.");
      actualSno = verifyRes.sno; 
      actualPin = verifyRes.pin; 
      actualRole = verifyRes.role || "student"; 
    } else {
      showLoading("Authenticating...");
      let loginRes = await authCall("/api/login", { sno: sno, pin: pin, userAgent: navigator.userAgent });
      
      if (loginRes.requiresForce) {
        hideLoading(); const confirmForce = confirm("ACTIVE SESSION DETECTED!\n\nYou are already logged in on another device. Do you want to forcefully log out the other device and continue here?");
        if (!confirmForce) return; 
        showLoading("Terminating previous session...");
        loginRes = await authCall("/api/login", { sno: sno, pin: pin, userAgent: navigator.userAgent, forceLogin: true });
      }
      if (loginRes.error) throw new Error(loginRes.error);
      
      // Save the token AND the precise expiration time returned by D1
      saveSession(loginRes.sessionToken, loginRes.expiresAt);
      
      actualRole = loginRes.role || "student";
    }

    // Session verification is now event-driven, not polled.
    // verifyActiveSession() is called on visibilitychange (see bottom of this file).

    // ==========================================
    // ROUTE 1: LECTURER WORKSPACE
    // ==========================================
    if (actualRole === "lecturer") {
      showLoading("Loading Lecturer Workspace...");
      const lecRes = await apiCall("lec_getDashboard", { empNo: actualSno });
      if (lecRes.error) throw new Error(lecRes.error);
      
      lecData = lecRes.lecturer;
      lecData.quizzes = lecRes.quizzes; 
      
      document.getElementById('navLecName').innerText = lecData.name;
      document.getElementById('sideLecName').innerText = lecData.name;
      document.getElementById('sideLecNo').innerText = lecData.empNo;
      
      renderLecturerQuizzes();
      
      document.getElementById('loginScreen').classList.add('hidden'); 
      document.getElementById('dashboardWrapper').classList.add('hidden'); 
      document.getElementById('lecturerDashboardWrapper').classList.remove('hidden');
      document.getElementById('lecturerDashboardWrapper').classList.add('flex');
      
      showLecPanel('lecQuizzesPanel');
      hideLoading();
      return; 
    }

    // ==========================================
    // ROUTE 2: STUDENT PORTAL (Requires Camera)
    // ==========================================
    showLoading("Authenticating Account...");
    const portalRes = await apiCall("getPortalData", { studentNo: actualSno });
    if (portalRes.error) throw new Error(portalRes.error);
    
    let camState = ''; try { const status = await navigator.permissions.query({ name: 'camera' }); camState = status.state; } catch(e) {}
    if (camState === 'granted') showLoading("Starting Secure Camera..."); else showLoading("Requesting Camera Permission... <br><span class='text-sm mt-2 block font-normal'>Please click Allow when prompted by your browser.</span>");
    
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
      const video = document.getElementById('video'); video.srcObject = stream;
      await new Promise(r => video.oncanplay = r); await video.play();
      const canvas = document.getElementById('canvas'); canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      canvas.getContext('2d').drawImage(video, 0, 0); const faceData = canvas.toDataURL('image/jpeg', 0.8);
      apiCall("savePortalLoginPhoto", { base64Data: faceData, name: portalRes.student.name, sno: portalRes.student.studentNo, section: portalRes.student.section }).catch(e => console.warn(e));
      stream.getTracks().forEach(t => t.stop()); 
    } catch (camErr) {
      if(isAutoLogin) logoutUser(); throw new Error("Camera access is strictly required to enter the portal.");
    }
    
    // Store bootstrap data — panels will lazy-load their own data on first open
    portalData = portalRes; sDetails = portalRes.student; activePin = actualPin;

    document.getElementById('navUserName').innerText = sDetails.name;
    document.getElementById('sideStudentName').innerText = sDetails.name;
    document.getElementById('sideStudentNo').innerText = sDetails.studentNo;
    document.getElementById('welcomeName').innerText = sDetails.name;
    const pic = sDetails.avatarBase64 || "https://ui-avatars.com/api/?name=" + encodeURIComponent(sDetails.name) + "&background=1e40af&color=fff";
    document.getElementById('navAvatar').src = pic;
    document.getElementById('welcomeAvatar').src = pic;
    document.getElementById('setAvatarPreview').src = pic;

    // Render only the lightweight welcome-screen pieces (notifications badge)
    renderNotifications();

    document.getElementById('loginScreen').classList.add('hidden'); 
    document.getElementById('lecturerDashboardWrapper').classList.add('hidden'); 
    document.getElementById('dashboardWrapper').classList.remove('hidden');
    document.getElementById('dashboardWrapper').classList.add('flex');
    showPanel('welcomePanel'); 
    hideLoading();

  } catch (e) { 
    hideLoading(); 
    err.innerText = e.message.replace("ACCESS DENIED:", "").trim(); 
    err.classList.remove('hidden'); 
  }
}

async function processSettingsUpdate() {
  const msg = document.getElementById('settingsMsg'); const btn = document.getElementById('settingsBtn');
  const newPin = document.getElementById('setNewPIN').value;
  if(newPin && newPin.length !== 4) { msg.innerText="PIN must be exactly 4 digits."; msg.className="p-3 rounded-lg text-sm font-bold text-center bg-red-50 text-red-600 block"; return; }
  if(!newPin && !pendingSettingsAvatar) { msg.innerText="No changes made."; msg.className="p-3 rounded-lg text-sm font-bold text-center bg-gray-100 text-gray-600 block"; return; }

  btn.disabled = true; btn.innerText = "Saving..."; msg.classList.add('hidden');
  try {
    if (newPin) { await authCall("/api/updatePin", { sno: sDetails.studentNo, newPin: newPin }); }
    const payload = { studentNo: sDetails.studentNo, oldPin: activePin, newPin: newPin || null, avatarBase64: pendingSettingsAvatar || null };
    await apiCall("updateSettings", payload);
    if(newPin) activePin = newPin; 
    if(pendingSettingsAvatar) {
      document.getElementById('navAvatar').src = pendingSettingsAvatar; document.getElementById('welcomeAvatar').src = pendingSettingsAvatar; sDetails.avatarBase64 = pendingSettingsAvatar;
    }
    msg.innerText = "Settings updated successfully!"; msg.className = "p-3 rounded-lg text-sm font-bold text-center bg-green-50 text-green-600 block";
    document.getElementById('setNewPIN').value = ""; pendingSettingsAvatar = "";
  } catch (e) { msg.innerText = e.message; msg.className = "p-3 rounded-lg text-sm font-bold text-center bg-red-50 text-red-600 block"; }
  btn.disabled = false; btn.innerText = "Save Changes";
}

// --- INIT ---
function checkLoginReady() {
  const btn = document.getElementById('loginBtn');
  if (modelsAreLoaded && turnstilePassed) { btn.disabled = false; btn.className = "w-full bg-blue-600 text-white font-bold p-3 rounded-lg hover:bg-blue-700 transition shadow mt-2"; btn.innerHTML = "Login Securely"; } 
  else { btn.disabled = true; btn.className = "w-full bg-gray-400 text-white font-bold p-3 rounded-lg cursor-not-allowed transition shadow mt-2"; if (!modelsAreLoaded) btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-2"></i> Loading Security...'; else btn.innerHTML = '<i class="fas fa-shield-alt mr-2"></i> Complete Verification...'; }
}

window.onTurnstileSuccess = function() { turnstilePassed = true; checkLoginReady(); }

window.onload = async () => {
  const idleMsg = sessionStorage.getItem('idle_logout_msg');
  if (idleMsg) { const err = document.getElementById('errorMsg'); err.innerText = idleMsg; err.classList.remove('hidden'); sessionStorage.removeItem('idle_logout_msg'); }
  try {
    if ('serviceWorker' in navigator) {
      const swCode = `self.addEventListener('install', e => self.skipWaiting()); self.addEventListener('activate', e => self.clients.claim()); self.addEventListener('fetch', e => { e.respondWith(fetch(e.request).catch(() => new Response('Offline'))); });`;
      const blob = new Blob([swCode], {type: 'application/javascript'}); navigator.serviceWorker.register(URL.createObjectURL(blob)).catch(()=>{});
    }
    if (typeof faceapi === 'undefined') throw new Error("Security models failed to load.");
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL)
    ]);
    modelsAreLoaded = true; checkLoginReady(); checkSession();
  } catch (e) { 
    const loginBtn = document.getElementById('loginBtn'); loginBtn.innerHTML = "<i class='fas fa-exclamation-triangle mr-2'></i> Security Error"; loginBtn.className = "w-full bg-red-600 text-white font-bold p-3 rounded-lg mt-2"; alert("Security Error: " + e.message); 
  }
  ['mousemove', 'keydown', 'scroll', 'click'].forEach(evt => document.addEventListener(evt, resetIdleTracker));
  resetIdleTracker();

  // Event-driven session verification: check only when the tab regains focus.
  // This replaces the 20-second polling interval (was 90 D1 reads/min at 30 students).
  // A student who is force-logged-out will be caught the moment they interact with the tab.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && localStorage.getItem('plv_session_token')) {
      verifyActiveSession();
    }
  });
};