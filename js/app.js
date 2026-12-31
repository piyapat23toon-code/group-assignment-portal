/**
 * =============================================================================
 * Group Assignment Submission Portal — Main SPA Controller
 * =============================================================================
 */
import { APP_CONFIG } from '../config.js?v=20261231d';
import {
  isDemoMode,
  fetchPortalState,
  saveTextSubmission,
  trashSubmittedFile,
  buildDriveDownloadUrl
} from './api.js?v=20261231d';
import { uploadFileResumable } from './uploader.js?v=20261231d';
import { VoiceRecorder, isRecordingSupported } from './recorder.js?v=20261231d';

// =============================================================================
// APPLICATION STATE
// =============================================================================
const state = {
  portal: null,
  isLoading: true,
  isSyncing: false,
  view: 'home', // 'home' | 'member' | 'dashboard'
  selectedMemberName: null,
  memberSearch: '',
  openTasks: new Set(), // task keys expanded in Personal Workspace
  taskTabs: {
    task_3: 'upload',   // 'upload' | 'text'
    task_4: 'upload'    // 'upload' (default) | 'record'
  },
  textDrafts: {
    text: '',
    format: 'pdf',
    submitting: false
  },
  uploads: {}, // taskKey -> Array<{ id, originalName, finalFileName, loaded, total, percent, phase, status, error, controller }>
  recorder: {
    instance: null,
    status: 'idle', // 'idle' | 'recording' | 'recorded'
    elapsedSec: 0,
    blob: null,
    audioUrl: null,
    mimeType: '',
    ext: 'webm',
    durationSec: 0,
    uploading: false
  }
};

// DOM References
const els = {
  envBanner: document.getElementById('env-banner'),
  envBannerMessage: document.getElementById('env-banner-message'),
  envBannerClose: document.getElementById('env-banner-close'),
  deadlineBanner: document.getElementById('deadline-banner'),
  deadlineBannerText: document.getElementById('deadline-banner-text'),
  brandHomeBtn: document.getElementById('brand-home-btn'),
  portalTitle: document.getElementById('portal-title'),
  portalSubtitle: document.getElementById('portal-subtitle'),
  syncBtn: document.getElementById('sync-btn'),
  syncBtnIcon: document.getElementById('sync-btn-icon'),
  navDashboardBtn: document.getElementById('nav-dashboard-btn'),
  mobileNavHome: document.getElementById('mobile-nav-home'),
  mobileNavDashboard: document.getElementById('mobile-nav-dashboard'),
  mobileNavSync: document.getElementById('mobile-nav-sync'),
  mobileSyncIcon: document.getElementById('mobile-sync-icon'),
  loadingView: document.getElementById('loading-view'),
  errorView: document.getElementById('error-view'),
  errorViewMessage: document.getElementById('error-view-message'),
  retryLoadBtn: document.getElementById('retry-load-btn'),
  viewRoot: document.getElementById('view-root'),
  syncTimestamp: document.getElementById('sync-timestamp'),
  footerDriveLink: document.getElementById('footer-drive-link'),
  modalBackdrop: document.getElementById('modal-backdrop'),
  modalTitle: document.getElementById('modal-title'),
  modalSubtitle: document.getElementById('modal-subtitle'),
  modalBody: document.getElementById('modal-body'),
  modalFooter: document.getElementById('modal-footer'),
  modalCloseBtn: document.getElementById('modal-close-btn'),
  toastContainer: document.getElementById('toast-container')
};

// =============================================================================
// INITIALIZATION
// =============================================================================
function init() {
  els.portalTitle.textContent = APP_CONFIG.PORTAL_TITLE;
  els.portalSubtitle.textContent = APP_CONFIG.PORTAL_SUBTITLE;
  els.footerDriveLink.href = APP_CONFIG.ROOT_DRIVE_URL;

  setupEnvironmentBanner();
  setupDeadlineBanner();
  bindGlobalEvents();
  parseHashRoute();
  refreshIcons();

  loadPortalData({ initial: true });
}

function setupDeadlineBanner() {
  const cfg = APP_CONFIG.DEADLINE_BANNER;
  if (!cfg || !cfg.enabled || !els.deadlineBanner) return;
  const deadlineText = cfg.deadlineText || 'ส่งได้จนถึงวันที่ 1 มกราคม 2570 เวลา 20.00 น.';
  const greetingText = cfg.greetingText || 'สวัสดีปีใหม่ 2570 ขอให้ทุกคนมีความสุข ความเจริญ';

  els.deadlineBanner.querySelectorAll('[data-deadline-text]').forEach((el) => {
    el.textContent = deadlineText;
  });
  els.deadlineBanner.querySelectorAll('[data-greeting-text]').forEach((el) => {
    el.textContent = greetingText;
  });

  const marqueeEl = els.deadlineBanner.querySelector('.deadline-marquee');
  if (marqueeEl) marqueeEl.setAttribute('aria-label', `${deadlineText} — ${greetingText}`);
  els.deadlineBanner.classList.remove('hidden');
}

function setupEnvironmentBanner() {
  if (isDemoMode()) {
    els.envBannerMessage.textContent =
      'โหมดตัวอย่าง (Demo Mode) — วาง Google Apps Script Web App URL ในไฟล์ config.js เพื่อเชื่อมต่อ Google Drive จริง';
    els.envBanner.classList.remove('hidden');
  } else if (window.location.protocol === 'file:') {
    els.envBannerMessage.textContent =
      'เปิดผ่าน file:// อยู่ — แนะนำให้ Deploy บน GitHub Pages / Cloudflare Pages หรือเปิดผ่าน Local Server เพื่อให้อัปโหลดไฟล์ใหญ่เข้า Drive ได้สมบูรณ์';
    els.envBanner.classList.remove('hidden');
  }
}

function bindGlobalEvents() {
  els.envBannerClose.addEventListener('click', () => {
    els.envBanner.classList.add('hidden');
  });

  els.brandHomeBtn.addEventListener('click', () => navigate('home'));

  els.navDashboardBtn.addEventListener('click', () => {
    if (state.view === 'dashboard') {
      navigate('home');
    } else {
      navigate('dashboard');
    }
  });

  els.syncBtn.addEventListener('click', () => {
    loadPortalData({ manual: true });
  });

  if (els.mobileNavHome) {
    els.mobileNavHome.addEventListener('click', () => navigate('home'));
  }
  if (els.mobileNavDashboard) {
    els.mobileNavDashboard.addEventListener('click', () => navigate('dashboard'));
  }
  if (els.mobileNavSync) {
    els.mobileNavSync.addEventListener('click', () => loadPortalData({ manual: true }));
  }

  els.retryLoadBtn.addEventListener('click', () => {
    loadPortalData({ initial: true });
  });

  els.modalCloseBtn.addEventListener('click', closeModal);
  els.modalBackdrop.addEventListener('click', (e) => {
    if (e.target === els.modalBackdrop) closeModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.modalBackdrop.classList.contains('hidden')) {
      closeModal();
    }
  });

  window.addEventListener('hashchange', () => {
    parseHashRoute();
    render();
  });

  // Warn user if closing/reloading page while a file upload is actively running
  window.addEventListener('beforeunload', (e) => {
    const hasActiveUpload = Object.values(state.uploads).some((queue) =>
      Array.isArray(queue) && queue.some((u) => u.status === 'uploading')
    );
    if (hasActiveUpload) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}

// =============================================================================
// ROUTING
// =============================================================================
function parseHashRoute() {
  const hash = window.location.hash || '#home';
  if (hash === '#dashboard') {
    cleanupRecorder();
    state.view = 'dashboard';
    return;
  }
  if (hash.startsWith('#member/')) {
    const decoded = decodeURIComponent(hash.slice('#member/'.length));
    if (decoded) {
      if (state.selectedMemberName !== decoded) {
        cleanupRecorder();
        state.selectedMemberName = decoded;
        state.openTasks.clear();
        state.textDrafts.text = '';
      }
      state.view = 'member';
      return;
    }
  }
  cleanupRecorder();
  state.view = 'home';
  state.selectedMemberName = null;
}

function navigate(view, memberName = null) {
  if (view === 'dashboard') {
    window.location.hash = '#dashboard';
  } else if (view === 'member' && memberName) {
    window.location.hash = '#member/' + encodeURIComponent(memberName);
  } else {
    window.location.hash = '#home';
  }
}

// =============================================================================
// DATA SYNC
// =============================================================================
async function loadPortalData({ initial = false, manual = false, silent = false } = {}) {
  if (state.isSyncing) return;
  state.isSyncing = true;

  if (initial) {
    state.isLoading = true;
    els.loadingView.classList.remove('hidden');
    els.errorView.classList.add('hidden');
    els.viewRoot.classList.add('hidden');
  }

  els.syncBtn.disabled = true;
  els.syncBtnIcon.classList.add('is-spinning');
  if (els.mobileSyncIcon) els.mobileSyncIcon.classList.add('is-spinning');

  try {
    const data = await fetchPortalState();
    state.portal = data;
    state.isLoading = false;

    if (data.rootFolder && data.rootFolder.url) {
      els.footerDriveLink.href = data.rootFolder.url;
    }

    updateSyncTimestamp(data.syncedAt);
    els.loadingView.classList.add('hidden');
    els.errorView.classList.add('hidden');
    els.viewRoot.classList.remove('hidden');

    // Validate selected member still exists
    if (state.view === 'member' && !getSelectedMember()) {
      state.view = 'home';
      state.selectedMemberName = null;
    }

    // Avoid interrupting user if they are actively recording audio or typing in Task 3 during a silent background sync
    const isActivelyRecording = state.recorder.status === 'recording';
    const activeEl = document.activeElement;
    const isTypingInTask3 = Boolean(activeEl && activeEl.id === 'task3-textarea');
    if (!(silent && (isActivelyRecording || isTypingInTask3))) {
      render();
    }

    if (manual && !silent) {
      showToast('ซิงก์ข้อมูลล่าสุดจาก Google Drive เรียบร้อยแล้ว', 'success');
    }
  } catch (err) {
    state.isLoading = false;
    const msg = (err && err.message) || 'เกิดข้อผิดพลาดในการเชื่อมต่อ';
    if (!state.portal) {
      els.loadingView.classList.add('hidden');
      els.viewRoot.classList.add('hidden');
      els.errorViewMessage.textContent = msg;
      els.errorView.classList.remove('hidden');
    } else if (!silent) {
      showToast('ซิงก์ข้อมูลไม่สำเร็จ: ' + msg, 'error');
    }
  } finally {
    state.isSyncing = false;
    els.syncBtn.disabled = false;
    els.syncBtnIcon.classList.remove('is-spinning');
    if (els.mobileSyncIcon) els.mobileSyncIcon.classList.remove('is-spinning');
    refreshIcons();
  }
}

function updateSyncTimestamp(isoString) {
  if (!isoString) return;
  const date = new Date(isoString);
  const formatted = date.toLocaleTimeString('th-TH', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  const modeSuffix = isDemoMode() ? ' (โหมดตัวอย่าง)' : ' (ซิงก์ตรงจาก Drive)';
  els.syncTimestamp.textContent = `อัปเดตล่าสุด ${formatted} น.${modeSuffix}`;
}

function getSelectedMember() {
  if (!state.portal || !state.selectedMemberName) return null;
  return state.portal.members.find((m) => m.name === state.selectedMemberName) || null;
}

// =============================================================================
// TOP-LEVEL RENDERER
// =============================================================================
function render() {
  if (!state.portal) return;

  // Update dashboard toggle button & mobile bottom nav states
  if (state.view === 'dashboard') {
    els.navDashboardBtn.classList.add('is-active');
    els.navDashboardBtn.innerHTML = `
      <i data-lucide="users" class="icon-sm" aria-hidden="true"></i>
      <span>เลือกชื่อสมาชิก</span>
    `;
  } else {
    els.navDashboardBtn.classList.remove('is-active');
    els.navDashboardBtn.innerHTML = `
      <i data-lucide="layout-grid" class="icon-sm" aria-hidden="true"></i>
      <span>แดชบอร์ดภาพรวม</span>
    `;
  }

  if (els.mobileNavHome && els.mobileNavDashboard) {
    els.mobileNavHome.classList.toggle('is-active', state.view !== 'dashboard');
    els.mobileNavDashboard.classList.toggle('is-active', state.view === 'dashboard');
  }

  if (state.view === 'member') {
    const member = getSelectedMember();
    if (member) {
      renderMemberWorkspace(member);
      refreshIcons();
      return;
    }
  }

  if (state.view === 'dashboard') {
    renderDashboard();
    refreshIcons();
    return;
  }

  renderHomeView();
  refreshIcons();
}

// =============================================================================
// VIEW 1: MEMBER SELECTION (HOME)
// =============================================================================
function renderHomeView() {
  const members = state.portal.members || [];
  const totalMembers = members.length;
  const fullyDoneCount = members.filter((m) => m.completedTasks === m.totalTasks).length;
  const totalTaskSlots = totalMembers * APP_CONFIG.TASKS.length;
  const totalCompletedSlots = members.reduce((sum, m) => sum + m.completedTasks, 0);
  const overallPercent = totalTaskSlots > 0 ? Math.round((totalCompletedSlots / totalTaskSlots) * 100) : 0;

  const query = state.memberSearch.trim().toLowerCase();
  const filteredMembers = query
    ? members.filter((m) => m.name.toLowerCase().includes(query))
    : members;

  const missingFolders = (state.portal.tasks || []).filter((t) => t.missing);

  els.viewRoot.innerHTML = `
    <div class="view-animate">
      <section class="page-header page-header--row">
        <div>
          <span class="eyebrow"><i data-lucide="sparkles" class="icon-xs" aria-hidden="true"></i>Taste &amp; Tell Workspace</span>
          <h1 class="page-header__title">เลือกชื่อสมาชิกเพื่อส่งงาน</h1>
          <p class="page-header__desc">เลือกชื่อของคุณเพื่ออัปโหลดไฟล์งานเข้าโฟลเดอร์ Google Drive โดยไม่ต้องล็อกอิน</p>
        </div>
        ${totalMembers > 4 ? `
          <div class="search-box">
            <i data-lucide="search" class="icon-sm search-box__icon" aria-hidden="true"></i>
            <input
              type="search"
              id="member-search-input"
              class="search-box__input"
              placeholder="ค้นหาชื่อสมาชิก..."
              aria-label="ค้นหาชื่อสมาชิก"
              value="${escapeAttr(state.memberSearch)}"
            />
          </div>
        ` : ''}
      </section>

      ${missingFolders.length > 0 ? `
        <div class="callout callout--warning" style="margin-bottom: 18px;">
          <i data-lucide="alert-triangle" class="icon-sm callout__icon" aria-hidden="true"></i>
          <div>
            ไม่พบโฟลเดอร์งานหลักบางรายการใน Google Drive:
            <strong>${missingFolders.map((f) => escapeHtml(f.folderName)).join(', ')}</strong>
            — กรุณาตรวจสอบตัวสะกดใน <code>backend/Code.gs</code>
          </div>
        </div>
      ` : ''}

      <section class="overview-bento" aria-label="สรุปความคืบหน้ากลุ่ม">
        <div class="ring-wrap">
          ${renderProgressRingSvg(overallPercent, overallPercent === 100)}
          <div>
            <div style="font-family: var(--font-display); font-weight: 700; font-size: 16px; color: var(--ink);">ภาพรวมความคืบหน้ากลุ่ม</div>
            <div style="font-size: 13.5px; color: var(--ink-secondary);">ซิงก์สถานะจริงจาก Google Drive</div>
          </div>
        </div>
        <div class="overview-bento__metrics">
          <div class="metric-cell">
            <div class="metric-cell__label">สมาชิกทั้งหมด</div>
            <div class="metric-cell__value tabular">${totalMembers}</div>
            <div class="metric-cell__sub">คน</div>
          </div>
          <div class="metric-cell">
            <div class="metric-cell__label">ส่งครบทุกข้อ</div>
            <div class="metric-cell__value tabular">${fullyDoneCount}/${totalMembers}</div>
            <div class="metric-cell__sub">คน</div>
          </div>
          <div class="metric-cell">
            <div class="metric-cell__label">ส่งแล้วรวม</div>
            <div class="metric-cell__value tabular">${totalCompletedSlots}/${totalTaskSlots}</div>
            <div class="metric-cell__sub">รายการ</div>
          </div>
        </div>
      </section>

      ${filteredMembers.length === 0 ? `
        <div class="state-card">
          <p class="state-card__title">${totalMembers === 0 ? 'ยังไม่พบโฟลเดอร์ชื่อสมาชิกใน Google Drive' : 'ไม่พบชื่อสมาชิกที่ค้นหา'}</p>
          <p class="state-card__desc">${totalMembers === 0
            ? 'กรุณาสร้างโฟลเดอร์ย่อยชื่อสมาชิกภายในโฟลเดอร์งานหลักทั้ง 5 โฟลเดอร์ใน Google Drive แล้วกดซิงก์ข้อมูล'
            : 'ลองตรวจสอบตัวสะกดหรือล้างคำค้นหา'}</p>
        </div>
      ` : `
        <section class="member-grid" aria-label="รายชื่อสมาชิก">
          ${filteredMembers.map((member, idx) => renderMemberCardHtml(member, idx)).join('')}
        </section>
      `}
    </div>
  `;

  // Bind search input
  const searchInput = document.getElementById('member-search-input');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      state.memberSearch = e.target.value;
      renderHomeView();
      refreshIcons();
      const el = document.getElementById('member-search-input');
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
  }

  // Bind card clicks
  els.viewRoot.querySelectorAll('[data-select-member]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const name = btn.getAttribute('data-select-member');
      navigate('member', name);
    });
  });
}

function renderMemberCardHtml(member, index = 0) {
  const isComplete = member.completedTasks === member.totalTasks;
  const pct = Math.round((member.completedTasks / member.totalTasks) * 100);
  const initials = getInitials(member.name);
  const tintIdx = index % 6;

  const segmentsHtml = APP_CONFIG.TASKS.map((t) => {
    const taskState = member.tasks[t.key];
    const st = taskState ? taskState.status : 'pending';
    const cls = st === 'complete' ? 'segment-bar--complete' : st === 'partial' ? 'segment-bar--partial' : '';
    return `<span class="segment-bar ${cls}" title="ข้อ ${t.code} ${t.shortTitle}: ${statusLabelTh(st)}"></span>`;
  }).join('');

  const remaining = member.totalTasks - member.completedTasks;

  return `
    <button type="button" class="member-card" data-select-member="${escapeAttr(member.name)}">
      <div class="member-card__top">
        <div class="member-card__identity">
          <div class="avatar ${isComplete ? 'avatar--complete' : `avatar--tint-${tintIdx}`}">${escapeHtml(initials)}</div>
          <div style="min-width: 0;">
            <h2 class="member-card__name">${escapeHtml(member.name)}</h2>
            <div class="member-card__meta tabular">ส่งแล้ว ${member.completedTasks}/${member.totalTasks} รายการ</div>
          </div>
        </div>
        <span class="member-card__arrow" aria-hidden="true">
          <i data-lucide="chevron-right" class="icon-sm"></i>
        </span>
      </div>

      <div class="segment-track" aria-label="ความคืบหน้า 5 รายการ">${segmentsHtml}</div>

      <div class="member-card__footer">
        <span class="member-card__tasks-hint">${isComplete ? 'ส่งงานครบทุกรายการแล้ว' : `เหลืออีก ${remaining} รายการ`}</span>
        ${isComplete
          ? `<span class="badge badge--complete"><i data-lucide="check" class="icon-xs" aria-hidden="true"></i>ครบทั้งหมด</span>`
          : `<span class="badge ${member.completedTasks > 0 ? 'badge--partial' : 'badge--pending'} tabular">${pct}%</span>`
        }
      </div>
    </button>
  `;
}

// =============================================================================
// VIEW 2: PERSONAL SUBMISSION WORKSPACE
// =============================================================================
function renderMemberWorkspace(member) {
  // Auto-open first incomplete task on initial entry
  if (state.openTasks.size === 0) {
    const firstPending = APP_CONFIG.TASKS.find((t) => {
      const ts = member.tasks[t.key];
      return !ts || ts.status !== 'complete';
    });
    state.openTasks.add(firstPending ? firstPending.key : APP_CONFIG.TASKS[0].key);
  }

  const pct = Math.round((member.completedTasks / member.totalTasks) * 100);
  const isAllComplete = member.completedTasks === member.totalTasks;

  const stepPillsHtml = APP_CONFIG.TASKS.map((t) => {
    const ts = member.tasks[t.key];
    const st = ts ? ts.status : 'pending';
    const cls = st === 'complete' ? 'step-pill--complete' : st === 'partial' ? 'step-pill--partial' : '';
    const icon = st === 'complete' ? 'check' : st === 'partial' ? 'clock' : 'circle';
    return `
      <button type="button" class="step-pill ${cls}" data-jump-task="${t.key}">
        <i data-lucide="${icon}" class="icon-xs" aria-hidden="true"></i>
        <span>ข้อ ${escapeHtml(t.code)}</span>
      </button>
    `;
  }).join('');

  els.viewRoot.innerHTML = `
    <div class="view-animate">
      <div class="workspace-nav">
        <button type="button" id="back-to-members-btn" class="btn btn--ghost btn--sm">
          <i data-lucide="arrow-left" class="icon-sm" aria-hidden="true"></i>
          <span>เปลี่ยนชื่อสมาชิก</span>
        </button>
        <span class="badge ${isAllComplete ? 'badge--complete' : 'badge--pending'} tabular">
          ${isAllComplete ? 'ส่งครบทุกข้อแล้ว' : `เหลืออีก ${member.totalTasks - member.completedTasks} รายการ`}
        </span>
      </div>

      <section class="workspace-hero">
        <div class="workspace-hero__top">
          <div class="workspace-hero__identity">
            ${renderProgressRingSvg(pct, isAllComplete)}
            <div>
              <span class="eyebrow">Personal Workspace</span>
              <h1 class="workspace-hero__title">${escapeHtml(member.name)}</h1>
              <p class="workspace-hero__sub tabular">ส่งครบแล้ว ${member.completedTasks} จาก ${member.totalTasks} รายการ</p>
            </div>
          </div>
        </div>
        <div class="step-pills" aria-label="ทางลัดไปยังแต่ละข้อ">${stepPillsHtml}</div>
      </section>

      ${renderReferenceLinksHtml()}

      <div class="callout callout--danger callout--action" style="margin-bottom: 18px;" role="note">
        <div class="callout__content">
          <i data-lucide="alert-triangle" class="icon-sm callout__icon" aria-hidden="true"></i>
          <div>
            <strong>แนะนำหากอัปโหลดใช้เวลานาน:</strong> โดยเฉพาะไฟล์วิดีโอขนาดใหญ่ หากอัปโหลดผ่านหน้าเว็บใช้เวลานาน สามารถกดอัปโหลดไฟล์เข้าโฟลเดอร์ Google Drive ของคุณโดยตรงได้ทันที (ระบบจะซิงก์สถานะให้อัตโนมัติ)
          </div>
        </div>
        <a
          href="${escapeAttr(APP_CONFIG.ROOT_DRIVE_URL)}"
          target="_blank"
          rel="noopener noreferrer"
          class="callout__link-btn"
        >
          <i data-lucide="folder-open" class="icon-xs" aria-hidden="true"></i>
          <span>เปิด Google Drive รวม</span>
          <i data-lucide="external-link" class="icon-xs" aria-hidden="true"></i>
        </a>
      </div>

      <section class="task-list" aria-label="รายการส่งงานทั้ง 5 ข้อ">
        ${APP_CONFIG.TASKS.map((task) => renderTaskCardHtml(member, task)).join('')}
      </section>
    </div>
  `;

  // Bind workspace interactions
  document.getElementById('back-to-members-btn').addEventListener('click', () => navigate('home'));

  // Quick-jump task step pills
  els.viewRoot.querySelectorAll('[data-jump-task]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-jump-task');
      state.openTasks.add(key);
      render();
      const targetEl = document.getElementById('card-' + key);
      if (targetEl) targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  // Reference links placeholder guard
  els.viewRoot.querySelectorAll('[data-ref-placeholder]').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      showToast('ยังไม่ได้ตั้งค่าลิงก์นี้ — แก้ไข URL ได้ที่ตัวแปร REFERENCE_LINKS ในไฟล์ config.js', 'info');
    });
  });

  // Accordion toggle
  els.viewRoot.querySelectorAll('[data-toggle-task]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-toggle-task');
      if (state.openTasks.has(key)) {
        state.openTasks.delete(key);
        if (key === 'task_4') cleanupRecorder();
      } else {
        state.openTasks.add(key);
      }
      render();
    });
  });

  // Segmented tabs (Task 3 & Task 4)
  els.viewRoot.querySelectorAll('[data-task-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const taskKey = btn.getAttribute('data-task-key');
      const tab = btn.getAttribute('data-task-tab');
      if (taskKey === 'task_4' && tab !== 'record') {
        cleanupRecorder();
      }
      state.taskTabs[taskKey] = tab;
      render();
    });
  });

  // File dropzones & inputs
  els.viewRoot.querySelectorAll('[data-dropzone]').forEach((zone) => {
    const taskKey = zone.getAttribute('data-dropzone');
    const input = zone.querySelector('input[type="file"]');

    ['dragenter', 'dragover'].forEach((evt) => {
      zone.addEventListener(evt, (e) => {
        e.preventDefault();
        zone.classList.add('is-dragover');
      });
    });

    ['dragleave', 'drop'].forEach((evt) => {
      zone.addEventListener(evt, (e) => {
        e.preventDefault();
        zone.classList.remove('is-dragover');
      });
    });

    zone.addEventListener('drop', (e) => {
      const files = e.dataTransfer && e.dataTransfer.files;
      if (files && files.length) {
        handleSelectedFiles(member.name, taskKey, Array.from(files));
      }
    });

    if (input) {
      input.addEventListener('change', (e) => {
        const files = e.target.files ? Array.from(e.target.files) : [];
        e.target.value = '';
        if (files.length) {
          handleSelectedFiles(member.name, taskKey, files);
        }
      });
    }
  });

  // Cancel active upload buttons
  els.viewRoot.querySelectorAll('[data-cancel-upload]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const taskKey = btn.getAttribute('data-task-key');
      const uploadId = btn.getAttribute('data-cancel-upload');
      const queue = state.uploads[taskKey] || [];
      const item = queue.find((u) => u.id === uploadId);
      if (item && item.controller) {
        item.controller.abort();
      }
    });
  });

  // Task 3 Direct Text Submission bindings
  bindTask3TextHandlers(member);

  // Task 4 Voice Recorder bindings
  bindTask4RecorderHandlers(member);

  // File delete buttons
  els.viewRoot.querySelectorAll('[data-trash-file]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const fileId = btn.getAttribute('data-trash-file');
      const fileName = btn.getAttribute('data-file-name');
      const taskKey = btn.getAttribute('data-task-key');
      confirmTrashFile(member.name, taskKey, fileId, fileName);
    });
  });
}

function renderReferenceLinksHtml() {
  const links = APP_CONFIG.REFERENCE_LINKS || [];
  if (links.length === 0) return '';

  return `
    <section class="ref-card" aria-label="ลิงก์อ้างอิงประกอบการทำงาน">
      <div class="ref-card__heading">
        <i data-lucide="bookmark" class="icon-xs"></i>
        <span>ลิงก์อ้างอิงและเอกสารประกอบ</span>
      </div>
      <div class="ref-links">
        ${links.map((item) => {
          const isPlaceholder = !item.url || item.url.includes('REPLACE_WITH');
          return `
            <a
              href="${isPlaceholder ? '#' : escapeAttr(item.url)}"
              ${isPlaceholder ? 'data-ref-placeholder="1"' : 'target="_blank" rel="noopener noreferrer"'}
              class="ref-link"
              title="${escapeAttr(item.description || item.label)}"
            >
              <span class="ref-link__left">
                <span class="ref-link__icon" aria-hidden="true">
                  <i data-lucide="${escapeAttr(item.icon || 'link')}" class="icon-sm"></i>
                </span>
                <span style="min-width: 0;">
                  <span class="ref-link__label">${escapeHtml(item.label)}</span>
                  ${item.description ? `<span class="ref-link__sub">${escapeHtml(item.description)}</span>` : ''}
                </span>
              </span>
              <i data-lucide="external-link" class="icon-xs" style="color: var(--ink-muted);" aria-hidden="true"></i>
            </a>
          `;
        }).join('')}
      </div>
    </section>
  `;
}

function renderTaskCardHtml(member, task) {
  const taskState = member.tasks[task.key] || {
    files: [],
    count: 0,
    requiredCount: task.requiredCount,
    status: 'pending'
  };
  const isOpen = state.openTasks.has(task.key);
  const isComplete = taskState.status === 'complete';
  const countText = task.requiredCount > 1
    ? `อัปแล้ว ${taskState.count}/${task.requiredCount} ${task.unitLabel}`
    : taskState.count > 0
      ? `อัปแล้ว ${taskState.count} ${task.unitLabel}`
      : `ยังไม่ส่ง (ต้องการ ${task.requiredCount} ${task.unitLabel})`;

  const statusBadgeHtml = renderStatusBadgeHtml(taskState.status, taskState.count, task.requiredCount);

  const statusClass = taskState.status === 'complete'
    ? 'task-card--complete'
    : taskState.status === 'partial'
      ? 'task-card--partial'
      : '';
  const iconStatusClass = taskState.status === 'complete'
    ? 'task-icon--complete'
    : taskState.status === 'partial'
      ? 'task-icon--partial'
      : '';

  return `
    <article class="task-card ${statusClass} ${isOpen ? 'is-open' : ''}" id="card-${task.key}">
      <button type="button" class="task-card__header" data-toggle-task="${task.key}" aria-expanded="${isOpen}">
        <div class="task-card__left">
          <div class="task-icon ${iconStatusClass}" aria-hidden="true">
            <i data-lucide="${escapeAttr(task.icon)}" class="icon-md"></i>
          </div>
          <div style="min-width: 0;">
            <div class="task-card__title-row">
              <span class="badge badge--code">ข้อ ${escapeHtml(task.code)}</span>
              <h2 class="task-card__title">${escapeHtml(task.title)}</h2>
            </div>
            <div class="task-card__count tabular">${countText}</div>
          </div>
        </div>
        <div class="task-card__right">
          ${statusBadgeHtml}
          <i data-lucide="chevron-down" class="icon-md task-card__chevron"></i>
        </div>
      </button>

      ${isOpen ? `
        <div class="task-card__body">
          <p class="task-desc">${escapeHtml(task.description)}</p>

          ${task.notice ? `
            <div class="callout ${task.key === 'task_2' || task.key === 'task_4' ? 'callout--warning' : ''}">
              <i data-lucide="${task.key === 'task_2' || task.key === 'task_4' ? 'alert-circle' : 'info'}" class="icon-sm callout__icon"></i>
              <div>${escapeHtml(task.notice)}</div>
            </div>
          ` : ''}

          ${renderInlineTaskLinksHtml(task)}
          ${renderTemplateDownloadCardHtml(task, taskState)}
          ${renderTaskInputAreaHtml(member, task, taskState)}
          ${renderDirectDriveFallbackHtml(member, task, taskState)}
          ${renderUploadQueueHtml(task.key)}
          ${renderSubmittedFilesHtml(member, task, taskState)}
        </div>
      ` : ''}
    </article>
  `;
}

function renderInlineTaskLinksHtml(task) {
  if (task.key !== 'task_2' && task.key !== 'task_1_2') return '';
  const links = (APP_CONFIG.REFERENCE_LINKS || []).filter((l) =>
    (task.key === 'task_2' && (l.key === 'script' || l.key === 'menu')) ||
    (task.key === 'task_1_2' && l.key === 'menu')
  );
  if (links.length === 0) return '';

  return `
    <div class="inline-ref-row">
      ${links.map((item) => `
        <a href="${escapeAttr(item.url)}" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">
          <i data-lucide="${escapeAttr(item.icon || 'file-text')}" class="icon-xs"></i>
          <span>เปิด${escapeHtml(item.label)}</span>
          <i data-lucide="external-link" class="icon-xs" style="color: var(--ink-muted);"></i>
        </a>
      `).join('')}
    </div>
  `;
}

function renderTemplateDownloadCardHtml(task, taskState) {
  if (task.key !== 'task_3') return '';
  const templates = taskState.templateFiles || [];
  if (templates.length === 0) return '';

  return templates.map((file) => {
    const downloadUrl = buildDriveDownloadUrl(file);
    return `
      <div class="template-card">
        <div class="template-card__left">
          <div class="template-card__icon">
            <i data-lucide="file-down" class="icon-md"></i>
          </div>
          <div class="template-card__text">
            <span class="template-card__label">ไฟล์ต้นฉบับสำหรับดาวน์โหลดไปเขียน</span>
            <span class="template-card__name" title="${escapeAttr(file.name)}">${escapeHtml(file.name)}</span>
            <span class="template-card__meta tabular">${formatBytes(file.size)} · โหลดไฟล์นี้ไปเขียนแล้วอัปโหลดส่งด้านล่าง</span>
          </div>
        </div>
        <div class="template-card__actions">
          <a
            href="${escapeAttr(file.webViewLink)}"
            target="_blank"
            rel="noopener noreferrer"
            class="btn btn--secondary btn--sm"
          >
            <i data-lucide="eye" class="icon-xs"></i>
            <span>เปิดดู</span>
          </a>
          <a
            href="${escapeAttr(downloadUrl)}"
            target="_blank"
            rel="noopener noreferrer"
            class="btn btn--primary btn--sm"
          >
            <i data-lucide="download" class="icon-xs"></i>
            <span>ดาวน์โหลดไฟล์ต้นฉบับ</span>
          </a>
        </div>
      </div>
    `;
  }).join('');
}

function renderDirectDriveFallbackHtml(member, task, taskState) {
  const targetUrl = (taskState && taskState.folderUrl) || APP_CONFIG.ROOT_DRIVE_URL;
  const label = (taskState && taskState.folderUrl)
    ? `เปิดโฟลเดอร์ข้อ ${task.code} ของ ${member.name}`
    : 'เปิดโฟลเดอร์ Google Drive รวม';

  return `
    <div class="callout callout--danger callout--action" role="note">
      <div class="callout__content">
        <i data-lucide="alert-circle" class="icon-sm callout__icon"></i>
        <div>
          หากอัปโหลดผ่านหน้าเว็บใช้เวลานาน สามารถกดอัปโหลดไฟล์เข้าโฟลเดอร์ Google Drive โดยตรงได้ที่นี่
        </div>
      </div>
      <a
        href="${escapeAttr(targetUrl)}"
        target="_blank"
        rel="noopener noreferrer"
        class="callout__link-btn"
      >
        <i data-lucide="folder-up" class="icon-xs"></i>
        <span>${escapeHtml(label)}</span>
        <i data-lucide="external-link" class="icon-xs"></i>
      </a>
    </div>
  `;
}

function renderTaskInputAreaHtml(member, task, taskState) {
  // Task 3: Upload OR Direct Text
  if (task.specialFeature === 'text') {
    const activeTab = state.taskTabs.task_3 || 'upload';
    return `
      <div class="segmented" role="tablist">
        <button type="button" class="segmented__btn ${activeTab === 'upload' ? 'is-active' : ''}" data-task-key="task_3" data-task-tab="upload">
          <i data-lucide="upload" class="icon-xs"></i>
          <span>อัปโหลดไฟล์</span>
        </button>
        <button type="button" class="segmented__btn ${activeTab === 'text' ? 'is-active' : ''}" data-task-key="task_3" data-task-tab="text">
          <i data-lucide="pen-line" class="icon-xs"></i>
          <span>พิมพ์ข้อความส่งตรง</span>
        </button>
      </div>
      ${activeTab === 'text' ? renderTask3TextPanelHtml(member, task, taskState) : renderDropzoneHtml(member, task, taskState)}
    `;
  }

  // Task 4: Upload Audio File (Default) OR Browser Voice Recorder
  if (task.specialFeature === 'audio-recorder') {
    const activeTab = state.taskTabs.task_4 || 'upload';
    return `
      <div class="segmented" role="tablist">
        <button type="button" class="segmented__btn ${activeTab === 'upload' ? 'is-active' : ''}" data-task-key="task_4" data-task-tab="upload">
          <i data-lucide="upload" class="icon-xs"></i>
          <span>อัปโหลดไฟล์เสียง</span>
        </button>
        <button type="button" class="segmented__btn ${activeTab === 'record' ? 'is-active' : ''}" data-task-key="task_4" data-task-tab="record">
          <i data-lucide="mic" class="icon-xs"></i>
          <span>อัดเสียงผ่านเว็บ</span>
        </button>
      </div>
      ${activeTab === 'record' ? renderTask4RecorderPanelHtml(member, task, taskState) : renderDropzoneHtml(member, task, taskState)}
    `;
  }

  return renderDropzoneHtml(member, task, taskState);
}

function renderDropzoneHtml(member, task, taskState) {
  const nextSeq = (taskState.files ? taskState.files.length : 0) + 1;
  const sampleExt = task.allowedExtensions[0] || 'file';
  const previewName = `${sanitizeSegment(member.name)}_${task.renameSlug}_${nextSeq}.${sampleExt}`;

  return `
    <div class="dropzone" data-dropzone="${task.key}">
      <input
        type="file"
        class="dropzone__input"
        accept="${escapeAttr(task.accept)}"
        ${task.multiple ? 'multiple' : ''}
        aria-label="เลือกไฟล์สำหรับข้อ ${escapeAttr(task.code)}"
      />
      <div class="dropzone__icon">
        <i data-lucide="upload-cloud" class="icon-lg"></i>
      </div>
      <p class="dropzone__title">แตะเพื่อเลือกไฟล์ หรือลากไฟล์มาวางที่นี่</p>
      <p class="dropzone__hint">${escapeHtml(task.fileTypeLabel)}</p>
      <div class="dropzone__rename">
        <i data-lucide="sparkles" class="icon-xs"></i>
        <span>ตั้งชื่ออัตโนมัติ: <strong>${escapeHtml(previewName)}</strong></span>
      </div>
    </div>
  `;
}

function renderTask3TextPanelHtml(member, task, taskState) {
  const nextSeq = (taskState.files ? taskState.files.length : 0) + 1;
  const fmt = state.textDrafts.format || 'pdf';
  const previewName = `${sanitizeSegment(member.name)}_${task.renameSlug}_${nextSeq}.${fmt}`;
  const charCount = state.textDrafts.text.length;

  return `
    <div class="text-panel">
      <textarea
        id="task3-textarea"
        class="textarea"
        placeholder="พิมพ์ประโยคที่ได้จากการสัมภาษณ์ที่นี่...&#10;&#10;ตัวอย่าง:&#10;1. What is your favorite Thai food?&#10;2. They said Pad Thai is very delicious..."
      >${escapeHtml(state.textDrafts.text)}</textarea>

      <div class="text-panel__bar">
        <div class="format-radios" role="radiogroup" aria-label="รูปแบบไฟล์ที่บันทึก">
          <label class="format-pill">
            <input type="radio" name="task3-format" value="pdf" ${fmt === 'pdf' ? 'checked' : ''} />
            <span>บันทึกเป็น PDF (.pdf)</span>
          </label>
          <label class="format-pill">
            <input type="radio" name="task3-format" value="txt" ${fmt === 'txt' ? 'checked' : ''} />
            <span>บันทึกเป็นข้อความ (.txt)</span>
          </label>
        </div>

        <span class="file-row__meta tabular" id="task3-meta">${charCount} ตัวอักษร · ${escapeHtml(previewName)}</span>
      </div>

      <div>
        <button
          type="button"
          id="task3-submit-btn"
          class="btn btn--primary"
          ${state.textDrafts.submitting ? 'disabled' : ''}
        >
          <i data-lucide="${state.textDrafts.submitting ? 'loader-2' : 'send'}" class="icon-sm ${state.textDrafts.submitting ? 'is-spinning' : ''}"></i>
          <span>${state.textDrafts.submitting ? 'กำลังบันทึกไฟล์เข้า Drive...' : `บันทึกเป็น .${fmt} และส่งงาน`}</span>
        </button>
      </div>
    </div>
  `;
}

function renderTask4RecorderPanelHtml(member) {
  const rec = state.recorder;
  const supported = isRecordingSupported();

  if (!supported) {
    return `
      <div class="callout callout--warning">
        <i data-lucide="alert-triangle" class="icon-sm callout__icon"></i>
        <div>เบราว์เซอร์นี้ไม่รองรับการอัดเสียงผ่านเว็บ (หรือไม่ได้เปิดผ่าน HTTPS) กรุณาสลับไปใช้แท็บ <strong>อัปโหลดไฟล์เสียง</strong> แทน</div>
      </div>
    `;
  }

  const barsHtml = Array.from({ length: 16 })
    .map((_, idx) => `<span class="recorder-bar" data-rec-bar="${idx}"></span>`)
    .join('');

  return `
    <div class="recorder-panel ${rec.status === 'recording' ? 'is-recording' : ''}" id="recorder-panel">
      <div class="recorder-script">
        <i data-lucide="quote" class="icon-xs" style="color: var(--primary);"></i>
        <span>"I am [ชื่อ นามสกุล]" (ใช้ชื่อ-นามสกุลจริง ไม่ใช่ชื่อเล่น)</span>
      </div>

      <div class="recorder-timer tabular" id="recorder-timer">${formatDuration(rec.status === 'recorded' ? rec.durationSec : rec.elapsedSec)}</div>

      ${rec.status !== 'recorded' ? `
        <div class="recorder-visualizer" aria-hidden="true">${barsHtml}</div>
      ` : ''}

      ${rec.status === 'idle' ? `
        <div class="recorder-controls">
          <button type="button" id="rec-start-btn" class="btn btn--primary">
            <i data-lucide="mic" class="icon-sm"></i>
            <span>เริ่มอัดเสียง</span>
          </button>
        </div>
      ` : ''}

      ${rec.status === 'recording' ? `
        <div class="recorder-controls">
          <button type="button" id="rec-stop-btn" class="btn btn--danger">
            <span class="rec-dot rec-dot--live" style="background: #FFFFFF;"></span>
            <span>หยุดอัดเสียง</span>
          </button>
        </div>
      ` : ''}

      ${rec.status === 'recorded' && rec.audioUrl ? `
        <audio class="recorder-audio" controls src="${rec.audioUrl}"></audio>
        <div class="recorder-controls">
          <button type="button" id="rec-retry-btn" class="btn btn--secondary" ${rec.uploading ? 'disabled' : ''}>
            <i data-lucide="rotate-ccw" class="icon-sm"></i>
            <span>อัดใหม่</span>
          </button>
          <button type="button" id="rec-upload-btn" class="btn btn--primary" ${rec.uploading ? 'disabled' : ''}>
            <i data-lucide="${rec.uploading ? 'loader-2' : 'upload'}" class="icon-sm ${rec.uploading ? 'is-spinning' : ''}"></i>
            <span>${rec.uploading ? 'กำลังส่งไฟล์เสียง...' : 'ส่งไฟล์เสียงนี้'}</span>
          </button>
        </div>
      ` : ''}
    </div>
  `;
}

function renderUploadQueueHtml(taskKey) {
  const queue = state.uploads[taskKey] || [];
  if (queue.length === 0) return '';

  return `
    <div class="upload-queue" id="queue-${taskKey}">
      ${queue.map((item) => `
        <div class="upload-item" data-upload-id="${item.id}">
          <div class="upload-item__top">
            <span class="upload-item__name">${escapeHtml(item.finalFileName || item.originalName)}</span>
            ${item.status === 'uploading' ? `
              <button
                type="button"
                class="btn btn--ghost btn--sm"
                data-task-key="${taskKey}"
                data-cancel-upload="${item.id}"
              >ยกเลิก</button>
            ` : `
              <span class="badge ${item.status === 'done' ? 'badge--complete' : 'badge--pending'}">${item.status === 'done' ? 'เสร็จแล้ว' : 'ผิดพลาด'}</span>
            `}
          </div>
          <div class="progress-track">
            <div class="progress-fill ${item.status === 'done' ? 'progress-fill--complete' : ''}" style="width: ${item.percent}%"></div>
          </div>
          <div class="upload-item__meta tabular">
            <span>${escapeHtml(item.error || item.phase)}</span>
            <span>${formatBytes(item.loaded)} / ${formatBytes(item.total)} (${item.percent}%)</span>
          </div>
        </div>
      `).join('')}
    </div>
  `;
}

function renderSubmittedFilesHtml(member, task, taskState) {
  const files = taskState.files || [];
  const allowTrash = Boolean(state.portal && state.portal.allowTrash);

  return `
    <div class="files-section">
      <div class="files-section__header">
        <h3 class="files-section__title">ไฟล์ที่ส่งแล้วในโฟลเดอร์ (${files.length})</h3>
        ${taskState.folderUrl ? `
          <a href="${escapeAttr(taskState.folderUrl)}" target="_blank" rel="noopener noreferrer" class="footer__link" style="font-size: 12.5px;">
            <span>เปิดโฟลเดอร์</span>
            <i data-lucide="external-link" class="icon-xs"></i>
          </a>
        ` : ''}
      </div>

      ${files.length === 0 ? `
        <p class="files-empty">ยังไม่มีไฟล์ในโฟลเดอร์นี้</p>
      ` : `
        <ul class="file-list">
          ${files.map((file) => `
            <li class="file-row">
              <div class="file-row__info">
                <div class="file-row__icon">
                  <i data-lucide="${fileIconName(file.mimeType, file.name)}" class="icon-sm"></i>
                </div>
                <div class="file-row__text">
                  <span class="file-row__name" title="${escapeAttr(file.name)}">${escapeHtml(file.name)}</span>
                  <span class="file-row__meta tabular">${formatBytes(file.size)}${file.createdTime ? ' · ' + formatDateTime(file.createdTime) : ''}</span>
                </div>
              </div>
              <div class="file-row__actions">
                <a
                  href="${escapeAttr(file.webViewLink)}"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="btn btn--secondary btn--sm"
                >
                  <i data-lucide="external-link" class="icon-xs"></i>
                  <span>เปิดดู</span>
                </a>
                ${allowTrash ? `
                  <button
                    type="button"
                    class="icon-btn"
                    title="ลบไฟล์ (ย้ายไปถังขยะ Drive)"
                    data-trash-file="${escapeAttr(file.id)}"
                    data-file-name="${escapeAttr(file.name)}"
                    data-task-key="${task.key}"
                  >
                    <i data-lucide="trash-2" class="icon-sm"></i>
                  </button>
                ` : ''}
              </div>
            </li>
          `).join('')}
        </ul>
      `}
    </div>
  `;
}

// =============================================================================
// UPLOAD & SUBMISSION HANDLERS
// =============================================================================
function validateFileForTask(file, task) {
  const name = String(file.name || '');
  const extMatch = name.match(/\.([a-zA-Z0-9]{1,8})$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : '';
  const mime = String(file.type || '').toLowerCase();

  const extAllowed = ext && task.allowedExtensions.includes(ext);
  const mimeAllowed = mime && task.allowedMimePrefixes.some((prefix) => mime.startsWith(prefix));

  if (!extAllowed && !mimeAllowed) {
    return `ไฟล์ "${name}" ไม่รองรับสำหรับข้อ ${task.code} (${task.fileTypeLabel})`;
  }
  if (file.size === 0) {
    return `ไฟล์ "${name}" มีขนาด 0 ไบต์ ไม่สามารถอัปโหลดได้`;
  }
  return null;
}

async function handleSelectedFiles(memberName, taskKey, files) {
  const task = APP_CONFIG.TASKS.find((t) => t.key === taskKey);
  if (!task) return;

  const validFiles = [];
  for (const file of files) {
    const validationErr = validateFileForTask(file, task);
    if (validationErr) {
      showToast(validationErr, 'error');
    } else {
      validFiles.push(file);
    }
  }

  if (validFiles.length === 0) return;

  if (!state.uploads[taskKey]) state.uploads[taskKey] = [];

  // Upload sequentially so Auto-Rename sequence numbers (_1, _2, _3) stay strictly ordered
  for (const file of validFiles) {
    await runSingleUpload({ memberName, taskKey, file, originalName: file.name });
  }

  // Re-sync live Drive state cleanly after queue completes
  loadPortalData({ silent: true });
}

async function runSingleUpload({ memberName, taskKey, file, originalName }) {
  if (!state.uploads[taskKey]) state.uploads[taskKey] = [];
  const controller = new AbortController();
  const uploadItem = {
    id: 'up_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
    originalName,
    finalFileName: originalName,
    loaded: 0,
    total: file.size,
    percent: 0,
    phase: 'กำลังเชื่อมต่อ Google Drive...',
    status: 'uploading',
    error: null,
    controller
  };

  state.uploads[taskKey].push(uploadItem);
  render();

  try {
    const uploadedFile = await uploadFileResumable({
      file,
      originalName,
      memberName,
      taskKey,
      signal: controller.signal,
      onProgress: (prog) => {
        uploadItem.loaded = prog.loaded;
        uploadItem.total = prog.total;
        uploadItem.percent = prog.percent;
        uploadItem.phase = prog.phase;
        uploadItem.finalFileName = prog.finalFileName || uploadItem.finalFileName;
        patchUploadItemDom(uploadItem);
      }
    });

    uploadItem.status = 'done';
    uploadItem.percent = 100;
    uploadItem.loaded = file.size;
    uploadItem.phase = 'อัปโหลดเสร็จสมบูรณ์';
    uploadItem.finalFileName = uploadedFile.name;

    // Optimistically append to member state so UI reflects immediately
    appendFileToLocalState(memberName, taskKey, uploadedFile);
    showToast(`อัปโหลด "${uploadedFile.name}" เรียบร้อยแล้ว`, 'success');

    // Remove completed progress bar after a brief moment
    setTimeout(() => {
      state.uploads[taskKey] = (state.uploads[taskKey] || []).filter((u) => u.id !== uploadItem.id);
      if (state.view === 'member') render();
    }, 1800);

    render();
    return uploadedFile;
  } catch (err) {
    if (err && err.name === 'AbortError') {
      state.uploads[taskKey] = (state.uploads[taskKey] || []).filter((u) => u.id !== uploadItem.id);
      showToast('ยกเลิกการอัปโหลดแล้ว', 'info');
    } else {
      uploadItem.status = 'error';
      uploadItem.error = (err && err.message) || 'อัปโหลดไม่สำเร็จ';
      showToast(uploadItem.error, 'error');
      setTimeout(() => {
        state.uploads[taskKey] = (state.uploads[taskKey] || []).filter((u) => u.id !== uploadItem.id);
        if (state.view === 'member') render();
      }, 6000);
    }
    render();
    return null;
  }
}

/**
 * Lightweight DOM patch during active chunk upload so progress bar animates at 60fps
 * without re-rendering the entire page or interrupting audio/text inputs.
 */
function patchUploadItemDom(item) {
  const row = document.querySelector(`[data-upload-id="${item.id}"]`);
  if (!row) return;
  const nameEl = row.querySelector('.upload-item__name');
  const fillEl = row.querySelector('.progress-fill');
  const metaSpans = row.querySelectorAll('.upload-item__meta span');

  if (nameEl) nameEl.textContent = item.finalFileName || item.originalName;
  if (fillEl) fillEl.style.width = `${item.percent}%`;
  if (metaSpans[0]) metaSpans[0].textContent = item.phase;
  if (metaSpans[1]) metaSpans[1].textContent = `${formatBytes(item.loaded)} / ${formatBytes(item.total)} (${item.percent}%)`;
}

function appendFileToLocalState(memberName, taskKey, fileObj) {
  if (!state.portal) return;
  const member = state.portal.members.find((m) => m.name === memberName);
  if (!member || !member.tasks[taskKey]) return;

  const taskState = member.tasks[taskKey];
  if (!taskState.files.some((f) => f.id === fileObj.id)) {
    taskState.files.push(fileObj);
  }
  recomputeMemberCounts(member);
}

function removeFileFromLocalState(memberName, taskKey, fileId) {
  if (!state.portal) return;
  const member = state.portal.members.find((m) => m.name === memberName);
  if (!member || !member.tasks[taskKey]) return;

  member.tasks[taskKey].files = member.tasks[taskKey].files.filter((f) => f.id !== fileId);
  recomputeMemberCounts(member);
}

function recomputeMemberCounts(member) {
  let completedTasks = 0;
  APP_CONFIG.TASKS.forEach((t) => {
    const ts = member.tasks[t.key];
    if (!ts) return;
    ts.count = ts.files.length;
    if (ts.count >= t.requiredCount) {
      ts.status = 'complete';
      completedTasks += 1;
    } else if (ts.count > 0) {
      ts.status = 'partial';
    } else {
      ts.status = 'pending';
    }
  });
  member.completedTasks = completedTasks;
}

// =============================================================================
// TASK 3: DIRECT TEXT SUBMISSION
// =============================================================================
function bindTask3TextHandlers(member) {
  const textarea = document.getElementById('task3-textarea');
  const submitBtn = document.getElementById('task3-submit-btn');
  const metaEl = document.getElementById('task3-meta');

  if (!textarea || !submitBtn) return;

  const task = APP_CONFIG.TASKS.find((t) => t.key === 'task_3');
  const nextSeq = ((member.tasks.task_3 && member.tasks.task_3.files.length) || 0) + 1;

  const updateMeta = () => {
    if (!metaEl) return;
    const fmt = state.textDrafts.format || 'pdf';
    const previewName = `${sanitizeSegment(member.name)}_${task.renameSlug}_${nextSeq}.${fmt}`;
    metaEl.textContent = `${state.textDrafts.text.length} ตัวอักษร · ${previewName}`;
  };

  textarea.addEventListener('input', (e) => {
    state.textDrafts.text = e.target.value;
    updateMeta();
  });

  els.viewRoot.querySelectorAll('input[name="task3-format"]').forEach((radio) => {
    radio.addEventListener('change', (e) => {
      state.textDrafts.format = e.target.value;
      render();
    });
  });

  submitBtn.addEventListener('click', async () => {
    const text = state.textDrafts.text.trim();
    if (!text) {
      showToast('กรุณาพิมพ์ข้อความบทสัมภาษณ์ก่อนส่ง', 'error');
      textarea.focus();
      return;
    }

    state.textDrafts.submitting = true;
    render();

    try {
      const res = await saveTextSubmission({
        memberName: member.name,
        taskKey: 'task_3',
        text,
        format: state.textDrafts.format
      });

      state.textDrafts.text = '';
      state.textDrafts.submitting = false;

      if (res && res.file) {
        appendFileToLocalState(member.name, 'task_3', res.file);
        showToast(`บันทึกและส่งไฟล์ "${res.file.name}" เรียบร้อยแล้ว`, 'success');
      } else {
        showToast('บันทึกข้อความเรียบร้อยแล้ว', 'success');
      }

      render();
      loadPortalData({ silent: true });
    } catch (err) {
      state.textDrafts.submitting = false;
      showToast('บันทึกข้อความไม่สำเร็จ: ' + ((err && err.message) || err), 'error');
      render();
    }
  });
}

// =============================================================================
// TASK 4: WEB AUDIO / MEDIARECORDER
// =============================================================================
function bindTask4RecorderHandlers(member) {
  const startBtn = document.getElementById('rec-start-btn');
  const stopBtn = document.getElementById('rec-stop-btn');
  const retryBtn = document.getElementById('rec-retry-btn');
  const uploadBtn = document.getElementById('rec-upload-btn');

  if (startBtn) {
    startBtn.addEventListener('click', async () => {
      cleanupRecorder();
      const recorder = new VoiceRecorder({
        onTimer: (sec) => {
          state.recorder.elapsedSec = sec;
          const timerEl = document.getElementById('recorder-timer');
          if (timerEl) timerEl.textContent = formatDuration(sec);
        },
        onLevels: (levels) => {
          levels.forEach((lvl, idx) => {
            const bar = document.querySelector(`[data-rec-bar="${idx}"]`);
            if (bar) {
              const h = Math.max(6, Math.round(6 + lvl * 28));
              bar.style.height = `${h}px`;
            }
          });
        },
        onStop: ({ blob, mimeType, ext, durationSec }) => {
          if (state.recorder.audioUrl) URL.revokeObjectURL(state.recorder.audioUrl);
          state.recorder.status = 'recorded';
          state.recorder.blob = blob;
          state.recorder.mimeType = mimeType;
          state.recorder.ext = ext;
          state.recorder.durationSec = durationSec;
          state.recorder.audioUrl = URL.createObjectURL(blob);
          render();
        },
        onError: (err) => {
          showToast(err.message || 'อัดเสียงไม่สำเร็จ', 'error');
          cleanupRecorder();
          render();
        }
      });

      state.recorder.instance = recorder;
      try {
        await recorder.start();
        state.recorder.status = 'recording';
        state.recorder.elapsedSec = 0;
        render();
      } catch (err) {
        cleanupRecorder();
        showToast(err.message || 'ไม่สามารถเปิดไมโครโฟนได้', 'error');
      }
    });
  }

  if (stopBtn) {
    stopBtn.addEventListener('click', () => {
      if (state.recorder.instance) {
        state.recorder.instance.stop();
      }
    });
  }

  if (retryBtn) {
    retryBtn.addEventListener('click', () => {
      cleanupRecorder();
      render();
    });
  }

  if (uploadBtn) {
    uploadBtn.addEventListener('click', async () => {
      const rec = state.recorder;
      if (!rec.blob) return;

      rec.uploading = true;
      render();

      const originalName = `recorded_voice.${rec.ext || 'webm'}`;
      const result = await runSingleUpload({
        memberName: member.name,
        taskKey: 'task_4',
        file: rec.blob,
        originalName
      });

      rec.uploading = false;
      if (result) {
        cleanupRecorder();
        loadPortalData({ silent: true });
      }
      render();
    });
  }
}

function cleanupRecorder() {
  if (state.recorder.instance) {
    state.recorder.instance.destroy();
    state.recorder.instance = null;
  }
  if (state.recorder.audioUrl) {
    URL.revokeObjectURL(state.recorder.audioUrl);
    state.recorder.audioUrl = null;
  }
  state.recorder.status = 'idle';
  state.recorder.elapsedSec = 0;
  state.recorder.blob = null;
  state.recorder.durationSec = 0;
  state.recorder.uploading = false;
}

// =============================================================================
// FILE TRASH CONFIRMATION
// =============================================================================
function confirmTrashFile(memberName, taskKey, fileId, fileName) {
  openModal({
    title: 'ยืนยันการนำไฟล์ออก',
    subtitle: 'ไฟล์ที่อัปผ่านเว็บจะย้ายไปถังขยะ ส่วนไฟล์ที่อัปเองใน Drive จะถูกนำออกจากโฟลเดอร์งานนี้',
    bodyHtml: `
      <p style="margin: 0; font-size: 14px; color: var(--ink-secondary);">
        ต้องการลบไฟล์ <strong style="color: var(--ink);">${escapeHtml(fileName)}</strong> ใช่หรือไม่?
      </p>
    `,
    footerHtml: `
      <button type="button" class="btn btn--secondary btn--sm" id="modal-cancel-trash">ยกเลิก</button>
      <button type="button" class="btn btn--danger btn--sm" id="modal-confirm-trash">ลบไฟล์</button>
    `
  });

  document.getElementById('modal-cancel-trash').addEventListener('click', closeModal);
  const confirmBtn = document.getElementById('modal-confirm-trash');
  confirmBtn.addEventListener('click', async () => {
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'กำลังลบ...';
    try {
      const res = await trashSubmittedFile({ memberName, taskKey, fileId });
      removeFileFromLocalState(memberName, taskKey, fileId);
      closeModal();
      const msg = (res && res.removalMode === 'removed_from_folder')
        ? `นำไฟล์ "${fileName}" ออกจากโฟลเดอร์ส่งงานแล้ว`
        : `ย้าย "${fileName}" ไปยังถังขยะแล้ว`;
      showToast(msg, 'success');
      render();
      loadPortalData({ silent: true });
    } catch (err) {
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'ลบไฟล์';
      showToast('ลบไฟล์ไม่สำเร็จ: ' + ((err && err.message) || err), 'error');
    }
  });
}

// =============================================================================
// VIEW 3: GROUP PROGRESS DASHBOARD (MATRIX)
// =============================================================================
function renderDashboard() {
  const members = state.portal.members || [];
  const totalMembers = members.length;
  const fullyComplete = members.filter((m) => m.completedTasks === m.totalTasks).length;
  const totalSlots = totalMembers * APP_CONFIG.TASKS.length;
  const completedSlots = members.reduce((acc, m) => acc + m.completedTasks, 0);
  const pendingSlots = Math.max(0, totalSlots - completedSlots);
  const overallPct = totalSlots > 0 ? Math.round((completedSlots / totalSlots) * 100) : 0;

  els.viewRoot.innerHTML = `
    <div class="view-animate">
      <section class="page-header page-header--row">
        <div>
          <span class="eyebrow"><i data-lucide="activity" class="icon-xs" aria-hidden="true"></i>Live Group Matrix</span>
          <h1 class="page-header__title">แดชบอร์ดติดตามงานกลุ่ม</h1>
          <p class="page-header__desc">ซิงก์ข้อมูลตรงจาก Google Drive · คลิกที่ช่องสถานะเพื่อเปิดดูไฟล์ที่ส่งแล้ว</p>
        </div>
        <div class="dashboard-actions">
          <button type="button" id="preview-reminder-btn" class="btn btn--secondary">
            <i data-lucide="file-text" class="icon-sm" aria-hidden="true"></i>
            <span>ดูข้อความสรุป</span>
          </button>
          <button type="button" id="copy-reminder-btn" class="btn btn--primary">
            <i data-lucide="copy" class="icon-sm" aria-hidden="true"></i>
            <span>คัดลอกสรุปคนค้างส่ง</span>
          </button>
        </div>
      </section>

      <section class="overview-bento" aria-label="สรุปตัวเลขแดชบอร์ด">
        <div class="ring-wrap">
          ${renderProgressRingSvg(overallPct, overallPct === 100)}
          <div>
            <div style="font-family: var(--font-display); font-weight: 700; font-size: 16px; color: var(--ink);">ความคืบหน้าทั้งกลุ่ม</div>
            <div style="font-size: 13.5px; color: var(--ink-secondary);" class="tabular">${completedSlots} จาก ${totalSlots} รายการ</div>
          </div>
        </div>
        <div class="overview-bento__metrics">
          <div class="metric-cell">
            <div class="metric-cell__label">ส่งครบทุกข้อ</div>
            <div class="metric-cell__value tabular">${fullyComplete}/${totalMembers}</div>
            <div class="metric-cell__sub">สมาชิก</div>
          </div>
          <div class="metric-cell">
            <div class="metric-cell__label">ส่งแล้ว</div>
            <div class="metric-cell__value tabular">${completedSlots}</div>
            <div class="metric-cell__sub">รายการ</div>
          </div>
          <div class="metric-cell">
            <div class="metric-cell__label">ยังค้างส่ง</div>
            <div class="metric-cell__value tabular">${pendingSlots}</div>
            <div class="metric-cell__sub">รายการ</div>
          </div>
        </div>
      </section>

      ${members.length === 0 ? `
        <div class="state-card">
          <p class="state-card__title">ยังไม่มีข้อมูลสมาชิก</p>
          <p class="state-card__desc">ตรวจสอบโฟลเดอร์ย่อยชื่อสมาชิกภายใน Google Drive แล้วกดซิงก์ข้อมูล</p>
        </div>
      ` : `
        <section class="matrix-card" aria-label="ตารางสถานะการส่งงานของกลุ่ม">
          <div class="matrix-scroll">
            <table class="matrix-table">
              <thead>
                <tr>
                  <th>สมาชิก</th>
                  ${APP_CONFIG.TASKS.map((t) => {
                    const doneInTask = members.filter((m) => m.tasks[t.key] && m.tasks[t.key].status === 'complete').length;
                    return `
                      <th title="${escapeAttr(t.title)}">
                        <div>ข้อ ${escapeHtml(t.code)}</div>
                        <div style="font-weight: 500; color: var(--ink-muted); font-size: 12px;">${escapeHtml(t.shortTitle)}</div>
                        <span class="matrix-col-stat tabular">${doneInTask}/${totalMembers} คน</span>
                      </th>
                    `;
                  }).join('')}
                </tr>
              </thead>
              <tbody>
                ${members.map((member) => {
                  const dotCls = member.completedTasks === member.totalTasks
                    ? 'matrix-member-dot--complete'
                    : member.completedTasks > 0
                      ? 'matrix-member-dot--partial'
                      : '';
                  return `
                    <tr>
                      <td>
                        <button type="button" class="matrix-member-btn" data-open-member="${escapeAttr(member.name)}">
                          <span class="matrix-member-dot ${dotCls}" aria-hidden="true"></span>
                          <span>
                            <span class="matrix-member-btn__name">${escapeHtml(member.name)}</span>
                            <span class="matrix-member-btn__sub tabular">ครบ ${member.completedTasks}/${member.totalTasks} รายการ</span>
                          </span>
                        </button>
                      </td>
                      ${APP_CONFIG.TASKS.map((task) => {
                        const ts = member.tasks[task.key] || { count: 0, requiredCount: task.requiredCount, status: 'pending', files: [] };
                        return `
                          <td class="matrix-cell">
                            <button
                              type="button"
                              class="matrix-cell-btn matrix-cell-btn--${ts.status} tabular"
                              data-inspect-member="${escapeAttr(member.name)}"
                              data-inspect-task="${task.key}"
                            >
                              ${renderMatrixCellContent(ts.status, ts.count, task.requiredCount)}
                            </button>
                          </td>
                        `;
                      }).join('')}
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>

          <div class="matrix-legend">
            <div class="matrix-legend__items">
              <span class="legend-item"><span class="legend-swatch legend-swatch--complete"></span>ครบแล้ว</span>
              <span class="legend-item"><span class="legend-swatch legend-swatch--partial"></span>ส่งบางส่วน</span>
              <span class="legend-item"><span class="legend-swatch legend-swatch--pending"></span>ยังไม่ส่ง</span>
            </div>
            <span>เลื่อนตารางแนวนอนได้บนมือถือ</span>
          </div>
        </section>
      `}
    </div>
  `;

  // Bind Copy Reminder button
  document.getElementById('copy-reminder-btn').addEventListener('click', async () => {
    const text = buildReminderSummaryText();
    const ok = await copyTextToClipboard(text);
    if (ok) {
      showToast('คัดลอกสรุปคนค้างส่งแล้ว นำไปวางในกลุ่มแชทได้ทันที', 'success');
    } else {
      openReminderPreviewModal(text);
    }
  });

  document.getElementById('preview-reminder-btn').addEventListener('click', () => {
    openReminderPreviewModal(buildReminderSummaryText());
  });

  // Member name links
  els.viewRoot.querySelectorAll('[data-open-member]').forEach((btn) => {
    btn.addEventListener('click', () => {
      navigate('member', btn.getAttribute('data-open-member'));
    });
  });

  // Cell inspector modal
  els.viewRoot.querySelectorAll('[data-inspect-member]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const memberName = btn.getAttribute('data-inspect-member');
      const taskKey = btn.getAttribute('data-inspect-task');
      openCellInspectorModal(memberName, taskKey);
    });
  });
}

function renderMatrixCellContent(status, count, requiredCount) {
  if (status === 'complete') {
    const label = requiredCount > 1 ? `${count}/${requiredCount}` : 'ครบแล้ว';
    return `<i data-lucide="check" class="icon-xs"></i><span>${label}</span>`;
  }
  if (status === 'partial') {
    return `<i data-lucide="clock" class="icon-xs"></i><span>${count}/${requiredCount}</span>`;
  }
  return `<i data-lucide="minus" class="icon-xs"></i><span>ยังไม่ส่ง</span>`;
}

function openCellInspectorModal(memberName, taskKey) {
  const member = state.portal.members.find((m) => m.name === memberName);
  const task = APP_CONFIG.TASKS.find((t) => t.key === taskKey);
  if (!member || !task) return;

  const ts = member.tasks[taskKey] || { files: [], templateFiles: [], count: 0, requiredCount: task.requiredCount, status: 'pending' };
  const files = ts.files || [];
  const templates = ts.templateFiles || [];

  const templateHtml = templates.length > 0
    ? `
      <div style="margin-bottom: 14px;">
        ${renderTemplateDownloadCardHtml(task, ts)}
      </div>
    `
    : '';

  const bodyHtml = templateHtml + (files.length === 0
    ? `
      <p class="files-empty" style="margin-bottom: 12px;">${escapeHtml(memberName)} ยังไม่ได้ส่งไฟล์ในข้อ ${escapeHtml(task.code)}</p>
      <p style="margin: 0; font-size: 13px; color: var(--ink-secondary);">${escapeHtml(task.description)}</p>
    `
    : `
      <ul class="file-list">
        ${files.map((file) => `
          <li class="file-row">
            <div class="file-row__info">
              <div class="file-row__icon">
                <i data-lucide="${fileIconName(file.mimeType, file.name)}" class="icon-sm"></i>
              </div>
              <div class="file-row__text">
                <span class="file-row__name" title="${escapeAttr(file.name)}">${escapeHtml(file.name)}</span>
                <span class="file-row__meta tabular">${formatBytes(file.size)}${file.createdTime ? ' · ' + formatDateTime(file.createdTime) : ''}</span>
              </div>
            </div>
            <div class="file-row__actions">
              <a href="${escapeAttr(file.webViewLink)}" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">
                <i data-lucide="external-link" class="icon-xs"></i>
                <span>เปิดดู</span>
              </a>
            </div>
          </li>
        `).join('')}
      </ul>
    `);

  openModal({
    title: `${memberName} — ข้อ ${task.code} ${task.title}`,
    subtitle: `สถานะ: ${statusLabelTh(ts.status)} (${ts.count}/${task.requiredCount} ${task.unitLabel})`,
    bodyHtml,
    footerHtml: `
      ${ts.folderUrl ? `
        <a href="${escapeAttr(ts.folderUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">
          <i data-lucide="folder-open" class="icon-xs"></i>
          <span>เปิดโฟลเดอร์ Drive</span>
        </a>
      ` : ''}
      <button type="button" class="btn btn--primary btn--sm" id="modal-go-workspace">
        <span>ไปหน้าส่งงานของ ${escapeHtml(memberName)}</span>
      </button>
    `
  });

  document.getElementById('modal-go-workspace').addEventListener('click', () => {
    closeModal();
    state.openTasks.clear();
    state.openTasks.add(taskKey);
    navigate('member', memberName);
  });
}

function buildReminderSummaryText() {
  const members = state.portal ? state.portal.members : [];
  const nowStr = new Date().toLocaleDateString('th-TH', {
    day: 'numeric',
    month: 'short',
    year: '2-digit'
  });

  const incompleteTasks = [];
  APP_CONFIG.TASKS.forEach((task) => {
    const missing = [];
    members.forEach((m) => {
      const ts = m.tasks[task.key];
      if (!ts || ts.status !== 'complete') {
        if (ts && ts.status === 'partial') {
          missing.push(`${m.name} (${ts.count}/${task.requiredCount})`);
        } else {
          missing.push(m.name);
        }
      }
    });
    if (missing.length > 0) {
      incompleteTasks.push({ task, missing });
    }
  });

  if (incompleteTasks.length === 0) {
    return `อัปเดตงานกลุ่ม (${nowStr})\nสมาชิกทั้ง ${members.length} คนส่งงานครบทั้ง 5 รายการเรียบร้อยแล้ว`;
  }

  const lines = [
    `อัปเดตงานกลุ่มที่ยังค้างส่ง (${nowStr})`,
    ''
  ];

  incompleteTasks.forEach(({ task, missing }) => {
    lines.push(`• ข้อ ${task.code} ${task.shortTitle}: ${missing.join(', ')}`);
  });

  const doneMembers = members.filter((m) => m.completedTasks === m.totalTasks).map((m) => m.name);
  if (doneMembers.length > 0) {
    lines.push('');
    lines.push(`ส่งครบแล้วทุกข้อ: ${doneMembers.join(', ')}`);
  }

  if (window.location.protocol.startsWith('http')) {
    lines.push('');
    lines.push(`ส่งไฟล์ได้ที่: ${window.location.origin}${window.location.pathname}`);
  }

  return lines.join('\n');
}

function openReminderPreviewModal(text) {
  openModal({
    title: 'สรุปรายชื่อคนค้างส่ง',
    subtitle: 'พร้อมคัดลอกไปวางแจ้งเตือนในกลุ่มแชท',
    bodyHtml: `<pre class="reminder-pre">${escapeHtml(text)}</pre>`,
    footerHtml: `
      <button type="button" class="btn btn--secondary btn--sm" id="modal-close-reminder">ปิด</button>
      <button type="button" class="btn btn--primary btn--sm" id="modal-copy-reminder">
        <i data-lucide="copy" class="icon-xs"></i>
        <span>คัดลอกข้อความ</span>
      </button>
    `
  });

  document.getElementById('modal-close-reminder').addEventListener('click', closeModal);
  document.getElementById('modal-copy-reminder').addEventListener('click', async () => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      showToast('คัดลอกข้อความเรียบร้อยแล้ว', 'success');
      closeModal();
    } else {
      showToast('เบราว์เซอร์ไม่อนุญาตให้คัดลอกอัตโนมัติ กรุณากดค้างเพื่อคัดลอกข้อความด้านบน', 'error');
    }
  });
}

// =============================================================================
// MODAL & TOAST HELPERS
// =============================================================================
function openModal({ title, subtitle = '', bodyHtml = '', footerHtml = '' }) {
  els.modalTitle.textContent = title;
  if (subtitle) {
    els.modalSubtitle.textContent = subtitle;
    els.modalSubtitle.classList.remove('hidden');
  } else {
    els.modalSubtitle.classList.add('hidden');
  }
  els.modalBody.innerHTML = bodyHtml;

  if (footerHtml) {
    els.modalFooter.innerHTML = footerHtml;
    els.modalFooter.classList.remove('hidden');
  } else {
    els.modalFooter.innerHTML = '';
    els.modalFooter.classList.add('hidden');
  }

  els.modalBackdrop.classList.remove('hidden');
  refreshIcons();
}

function closeModal() {
  els.modalBackdrop.classList.add('hidden');
}

function showToast(message, type = 'info') {
  if (type === 'success' && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try { navigator.vibrate(10); } catch (_) {}
  }
  const toast = document.createElement('div');
  toast.className = `toast ${type === 'success' ? 'toast--success' : type === 'error' ? 'toast--error' : ''}`;
  const iconName = type === 'success' ? 'check-circle-2' : type === 'error' ? 'alert-circle' : 'info';
  toast.innerHTML = `
    <i data-lucide="${iconName}" class="icon-sm"></i>
    <span>${escapeHtml(message)}</span>
  `;
  els.toastContainer.appendChild(toast);
  refreshIcons();

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 180ms ease';
    setTimeout(() => toast.remove(), 200);
  }, 3600);
}

// =============================================================================
// UTILITY FUNCTIONS
// =============================================================================
function renderProgressRingSvg(percent, isComplete = false) {
  const clamped = Math.max(0, Math.min(100, Number(percent || 0)));
  const r = 30;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped / 100);
  return `
    <div class="progress-ring" aria-label="ความคืบหน้า ${clamped}%">
      <svg viewBox="0 0 74 74" aria-hidden="true">
        <circle class="progress-ring__track" cx="37" cy="37" r="${r}"></circle>
        <circle
          class="progress-ring__fill ${isComplete ? 'progress-ring__fill--complete' : ''}"
          cx="37"
          cy="37"
          r="${r}"
          stroke-dasharray="${c.toFixed(2)}"
          stroke-dashoffset="${offset.toFixed(2)}"
        ></circle>
      </svg>
      <span class="progress-ring__label tabular">${clamped}%</span>
    </div>
  `;
}

function renderStatusBadgeHtml(status, count, requiredCount) {
  if (status === 'complete') {
    return `<span class="badge badge--complete"><i data-lucide="check" class="icon-xs"></i>ครบแล้ว</span>`;
  }
  if (status === 'partial') {
    return `<span class="badge badge--partial tabular"><i data-lucide="clock" class="icon-xs"></i>ส่งแล้ว ${count}/${requiredCount}</span>`;
  }
  return `<span class="badge badge--pending">ยังไม่ส่ง</span>`;
}

function statusLabelTh(status) {
  if (status === 'complete') return 'ครบแล้ว';
  if (status === 'partial') return 'ส่งบางส่วน';
  return 'ยังไม่ส่ง';
}

function fileIconName(mimeType, name) {
  const m = String(mimeType || '').toLowerCase();
  const n = String(name || '').toLowerCase();
  if (m.startsWith('image/') || /\.(jpg|jpeg|png|webp|heic|gif)$/.test(n)) return 'image';
  if (m.startsWith('video/') || /\.(mp4|mov|m4v|webm|mkv|avi)$/.test(n)) return 'film';
  if (m.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|aac)$/.test(n)) return 'audio-lines';
  return 'file-text';
}

function getInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function sanitizeSegment(str) {
  return String(str || '').trim().replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '_');
}

function formatBytes(bytes) {
  const num = Number(bytes || 0);
  if (!Number.isFinite(num) || num <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = num;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 100 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

function formatDuration(totalSec) {
  const s = Math.max(0, Math.floor(Number(totalSec || 0)));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatDateTime(iso) {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('th-TH', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch (_) {
    return '';
  }
}

async function copyTextToClipboard(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (_) {}

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch (_) {
    return false;
  }
}

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(str) {
  return escapeHtml(str);
}

function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons({ attrs: { 'stroke-width': 1.75 } });
  }
}

// Start app when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
