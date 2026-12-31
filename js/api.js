/**
 * =============================================================================
 * API Client for Google Apps Script Backend (+ Clean Demo Mode Fallback)
 * =============================================================================
 */
import { APP_CONFIG } from '../config.js?v=20261231d';

export function isDemoMode() {
  const url = String(APP_CONFIG.SCRIPT_URL || '').trim();
  return !url || url.includes('REPLACE_WITH') || !url.startsWith('https://');
}

// In-memory state used only when SCRIPT_URL is not configured yet
let demoState = null;

function createInitialDemoState() {
  const now = new Date().toISOString();
  const makeFile = (id, name, mimeType, size) => ({
    id,
    name,
    mimeType,
    size,
    webViewLink: APP_CONFIG.ROOT_DRIVE_URL,
    createdTime: now
  });

  const sampleMembers = [
    {
      name: 'Toon',
      files: {
        task_1_1: [
          makeFile('d1', 'Toon_ภาพคู่สัมภาษณ์_1.jpg', 'image/jpeg', 1842100),
          makeFile('d2', 'Toon_ภาพคู่สัมภาษณ์_2.jpg', 'image/jpeg', 2104500),
          makeFile('d3', 'Toon_ภาพคู่สัมภาษณ์_3.jpg', 'image/jpeg', 1930200)
        ],
        task_1_2: [
          makeFile('d4', 'Toon_คลิปขณะสัมภาษณ์_1.mp4', 'video/mp4', 84500000)
        ],
        task_2: [
          makeFile('d5', 'Toon_คลิปนำเสนอตามบท_1.mp4', 'video/mp4', 62300000)
        ],
        task_3: [
          makeFile('d6', 'Toon_ประโยคสัมภาษณ์_1.pdf', 'application/pdf', 142000)
        ],
        task_4: [
          makeFile('d7', 'Toon_เสียงแนะนำตัว_1.m4a', 'audio/mp4', 284000)
        ]
      }
    },
    {
      name: 'Mint',
      files: {
        task_1_1: [
          makeFile('d8', 'Mint_ภาพคู่สัมภาษณ์_1.jpg', 'image/jpeg', 1750000),
          makeFile('d9', 'Mint_ภาพคู่สัมภาษณ์_2.jpg', 'image/jpeg', 1890000)
        ],
        task_1_2: [
          makeFile('d10', 'Mint_คลิปขณะสัมภาษณ์_1.mov', 'video/quicktime', 112000000)
        ],
        task_2: [],
        task_3: [
          makeFile('d11', 'Mint_ประโยคสัมภาษณ์_1.pdf', 'application/pdf', 128000)
        ],
        task_4: []
      }
    },
    {
      name: 'Beam',
      files: {
        task_1_1: [
          makeFile('d12', 'Beam_ภาพคู่สัมภาษณ์_1.jpg', 'image/jpeg', 2010000),
          makeFile('d13', 'Beam_ภาพคู่สัมภาษณ์_2.jpg', 'image/jpeg', 1980000),
          makeFile('d14', 'Beam_ภาพคู่สัมภาษณ์_3.jpg', 'image/jpeg', 2140000)
        ],
        task_1_2: [],
        task_2: [
          makeFile('d15', 'Beam_คลิปนำเสนอตามบท_1.mp4', 'video/mp4', 54100000)
        ],
        task_3: [],
        task_4: [
          makeFile('d16', 'Beam_เสียงแนะนำตัว_1.webm', 'audio/webm', 196000)
        ]
      }
    },
    {
      name: 'Ploy',
      files: {
        task_1_1: [
          makeFile('d17', 'Ploy_ภาพคู่สัมภาษณ์_1.png', 'image/png', 2450000)
        ],
        task_1_2: [],
        task_2: [],
        task_3: [],
        task_4: []
      }
    }
  ];

  return {
    rootFolder: {
      id: '1EuGAPduDzCVqTq6EzSQCZGbaLl6nvm_3',
      name: 'Group Assignment Root (Demo)',
      url: APP_CONFIG.ROOT_DRIVE_URL
    },
    tasks: APP_CONFIG.TASKS.map((t) => ({
      key: t.key,
      code: t.code,
      folderName: t.folderName,
      renameSlug: t.renameSlug,
      requiredCount: t.requiredCount,
      folderId: 'demo_' + t.key,
      folderUrl: APP_CONFIG.ROOT_DRIVE_URL,
      missing: false
    })),
    rawMembers: sampleMembers,
    allowTrash: true
  };
}

function buildDemoPortalPayload() {
  if (!demoState) demoState = createInitialDemoState();
  const members = demoState.rawMembers.map((m) => {
    let completedTasks = 0;
    const tasks = {};
    APP_CONFIG.TASKS.forEach((task) => {
      const files = m.files[task.key] || [];
      const count = files.length;
      let status = 'pending';
      if (count >= task.requiredCount) {
        status = 'complete';
        completedTasks += 1;
      } else if (count > 0) {
        status = 'partial';
      }
      tasks[task.key] = {
        folderId: `demo_${m.name}_${task.key}`,
        folderUrl: APP_CONFIG.ROOT_DRIVE_URL,
        files: [...files],
        count,
        requiredCount: task.requiredCount,
        status
      };
    });
    return {
      name: m.name,
      completedTasks,
      totalTasks: APP_CONFIG.TASKS.length,
      tasks
    };
  });

  return {
    rootFolder: demoState.rootFolder,
    tasks: demoState.tasks,
    members,
    allowTrash: demoState.allowTrash,
    syncedAt: new Date().toISOString()
  };
}

export function addDemoFile(memberName, taskKey, fileObj) {
  if (!demoState) demoState = createInitialDemoState();
  const member = demoState.rawMembers.find((m) => m.name === memberName);
  if (member) {
    if (!member.files[taskKey]) member.files[taskKey] = [];
    member.files[taskKey].push(fileObj);
  }
}

/**
 * Detects whether a file inside Task 3 (เขียน-ประโยคจากการสัมภาษณ์) is the member's
 * blank template/original file (filename without extension matches member name or
 * nickname after stripping leading number prefix like "1.", "2.").
 */
export function isTask3TemplateFile(memberName, fileName) {
  const fullNorm = String(memberName || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const nickNorm = fullNorm.replace(/^\d+\.\s*/, '').trim();
  const baseName = String(fileName || '')
    .trim()
    .replace(/\.[^.]+$/, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

  if (!baseName) return false;
  return baseName === fullNorm || (Boolean(nickNorm) && baseName === nickNorm);
}

export function buildDriveDownloadUrl(file) {
  if (!file) return '#';
  if (file.downloadUrl) return file.downloadUrl;
  if (file.id && !String(file.id).startsWith('demo_')) {
    return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(file.id)}`;
  }
  return file.webViewLink || '#';
}

function normalizePortalPayload(data) {
  if (!data || !Array.isArray(data.members)) return data;

  const members = data.members.map((member) => {
    const tasks = {};
    let completedTasks = 0;

    APP_CONFIG.TASKS.forEach((taskDef) => {
      const rawTask = (member.tasks && member.tasks[taskDef.key]) || {
        folderId: null,
        folderUrl: null,
        files: [],
        templateFiles: [],
        count: 0,
        requiredCount: taskDef.requiredCount,
        status: 'pending'
      };

      const rawFiles = Array.isArray(rawTask.files) ? rawTask.files : [];
      const existingTemplates = Array.isArray(rawTask.templateFiles) ? rawTask.templateFiles : [];
      let templateFiles = existingTemplates.map((f) => ({ ...f, downloadUrl: buildDriveDownloadUrl(f) }));
      let submittedFiles = [];

      if (taskDef.key === 'task_3') {
        rawFiles.forEach((file) => {
          const enriched = { ...file, downloadUrl: buildDriveDownloadUrl(file) };
          if (isTask3TemplateFile(member.name, file.name)) {
            if (!templateFiles.some((t) => t.id === file.id)) {
              templateFiles.push(enriched);
            }
          } else {
            submittedFiles.push(enriched);
          }
        });
      } else {
        submittedFiles = rawFiles.map((f) => ({ ...f, downloadUrl: buildDriveDownloadUrl(f) }));
      }

      const count = submittedFiles.length;
      const requiredCount = taskDef.requiredCount;
      let status = 'pending';
      if (count >= requiredCount) {
        status = 'complete';
        completedTasks += 1;
      } else if (count > 0) {
        status = 'partial';
      }

      tasks[taskDef.key] = {
        ...rawTask,
        files: submittedFiles,
        templateFiles,
        count,
        requiredCount,
        status
      };
    });

    return {
      ...member,
      completedTasks,
      totalTasks: APP_CONFIG.TASKS.length,
      tasks
    };
  });

  return {
    ...data,
    members
  };
}

/**
 * Fetches live portal data (all members, folders, and submitted files).
 */
export async function fetchPortalState() {
  if (isDemoMode()) {
    await new Promise((r) => setTimeout(r, 260));
    return normalizePortalPayload(buildDemoPortalPayload());
  }

  const sep = APP_CONFIG.SCRIPT_URL.includes('?') ? '&' : '?';
  const url = `${APP_CONFIG.SCRIPT_URL}${sep}action=portal&_ts=${Date.now()}`;

  const res = await fetch(url, {
    method: 'GET',
    redirect: 'follow',
    cache: 'no-store'
  });

  if (!res.ok) {
    throw new Error(`เซิร์ฟเวอร์ตอบกลับด้วยสถานะ HTTP ${res.status}`);
  }

  const json = await res.json();
  if (!json || !json.ok) {
    throw new Error((json && json.error) || 'ไม่สามารถอ่านข้อมูลจาก Google Apps Script ได้');
  }
  return normalizePortalPayload(json.data);
}

/**
 * Helper to call Apps Script doPost using text/plain to prevent CORS preflight OPTIONS.
 */
async function postToAppsScript(payload) {
  const res = await fetch(APP_CONFIG.SCRIPT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8'
    },
    body: JSON.stringify(payload),
    redirect: 'follow'
  });

  if (!res.ok) {
    throw new Error(`เชื่อมต่อ Apps Script ไม่สำเร็จ (HTTP ${res.status})`);
  }

  const json = await res.json();
  if (!json || !json.ok) {
    throw new Error((json && json.error) || 'คำสั่งทำงานไม่สำเร็จ');
  }
  return json.data;
}

/**
 * Requests a Google Drive Resumable Upload session URL from Apps Script.
 */
export async function initResumableUpload({ memberName, taskKey, originalName, mimeType, fileSize }) {
  if (isDemoMode()) {
    const task = APP_CONFIG.TASKS.find((t) => t.key === taskKey);
    const member = demoState.rawMembers.find((m) => m.name === memberName);
    const existingCount = member && member.files[taskKey] ? member.files[taskKey].length : 0;
    const extMatch = String(originalName || '').match(/\.([a-zA-Z0-9]{1,8})$/);
    const ext = extMatch ? extMatch[1].toLowerCase() : 'bin';
    return {
      demo: true,
      uploadUrl: 'demo://upload',
      fileName: `${memberName}_${task.renameSlug}_${existingCount + 1}.${ext}`,
      folderId: `demo_${memberName}_${taskKey}`,
      mimeType: mimeType || 'application/octet-stream'
    };
  }

  return postToAppsScript({
    action: 'initUpload',
    memberName,
    taskKey,
    originalName,
    mimeType: mimeType || 'application/octet-stream',
    fileSize,
    origin: window.location.origin
  });
}

/**
 * Saves direct text submission for Task 3 as .pdf or .txt.
 */
export async function saveTextSubmission({ memberName, taskKey = 'task_3', text, format = 'pdf' }) {
  if (isDemoMode()) {
    await new Promise((r) => setTimeout(r, 550));
    const task = APP_CONFIG.TASKS.find((t) => t.key === taskKey);
    const member = demoState.rawMembers.find((m) => m.name === memberName);
    const existingCount = member && member.files[taskKey] ? member.files[taskKey].length : 0;
    const file = {
      id: 'demo_txt_' + Date.now(),
      name: `${memberName}_${task.renameSlug}_${existingCount + 1}.${format}`,
      mimeType: format === 'pdf' ? 'application/pdf' : 'text/plain',
      size: new Blob([text]).size + (format === 'pdf' ? 14000 : 120),
      webViewLink: APP_CONFIG.ROOT_DRIVE_URL,
      createdTime: new Date().toISOString()
    };
    addDemoFile(memberName, taskKey, file);
    return { file };
  }

  return postToAppsScript({
    action: 'saveText',
    memberName,
    taskKey,
    text,
    format
  });
}

/**
 * Moves a submitted file inside a member folder to Google Drive Trash.
 */
export async function trashSubmittedFile({ memberName, taskKey, fileId }) {
  if (isDemoMode()) {
    await new Promise((r) => setTimeout(r, 250));
    const member = demoState.rawMembers.find((m) => m.name === memberName);
    if (member && member.files[taskKey]) {
      member.files[taskKey] = member.files[taskKey].filter((f) => f.id !== fileId);
    }
    return { deletedFileId: fileId };
  }

  return postToAppsScript({
    action: 'trashFile',
    memberName,
    taskKey,
    fileId
  });
}
