// --- APIS ---
const GAS_API_URL = 'https://portal-api-proxy.plv.workers.dev'; 
const AUTH_API_URL = 'https://lms-d1-api.plv.workers.dev'; 
const MODEL_URL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model';

// --- STATE VARIABLES ---
let portalData = null;
let sDetails = null;
let activePin = ""; 

let modelsAreLoaded = false; 
let turnstilePassed = false;
let pendingRegAvatar = "";
let pendingSettingsAvatar = "";
let activeAvatarTarget = "";
let avatarStream = null;

let activeCameraStream = null; 
let appMode = ""; 
let activeTargetName = ""; 
let isLive = false;

let monitorTimer;
let sessionCheckTimer = null; 
let autoSaveInterval = null;

let examData = []; let studentAnswers = {}; let enumState = {};
let timerMinutes = 60; let examCurrentPage = 0; let violationTimer = null;
const questionsPerPage = 5;
let allImageIds = []; let viewerCurrentPage = 0; let currentViewMode = "continuous";

// --- IDLE TIMERS ---
let idleTimer = null;
let warningTimer = null;

// --- UTILITIES ---
window.normalizeAcademicTerm = function(rawString) {
    if (!rawString) return null;
    const squashed = String(rawString).toLowerCase().replace(/[\s\-_']/g, '');
    if (squashed.includes('midterm')) return 'midterm';
    if (squashed.includes('final')) return 'finals';
    return null;
};