/**
 * =============================================================================
 * Group Assignment Submission Portal — Google Apps Script Backend
 * =============================================================================
 * Features:
 * - Dynamic discovery of member subfolders inside 5 task folders (Drive API v3)
 * - Live Drive synchronization (always reflects actual files in Drive)
 * - Google Drive Resumable Upload API session initialization (for 50MB-500MB+ files)
 *   without exposing the owner's OAuth token to client browsers
 * - Direct text submission saved as .pdf (via Google Docs export for Thai font fidelity)
 *   or .txt into the member's Task 3 folder
 * - Auto-rename enforcement: [Member]_[TaskSlug]_[Seq].[ext]
 * - Strict folder boundary validation (only allows access inside ROOT_FOLDER_ID)
 * =============================================================================
 */

// =============================================================================
// 1. CENTRAL CONFIGURATION (แก้ไขชื่อโฟลเดอร์หรือเงื่อนไขได้ง่ายที่นี่)
// =============================================================================
const CONFIG = {
  ROOT_FOLDER_ID: '1EuGAPduDzCVqTq6EzSQCZGbaLl6nvm_3',

  // หากพบว่าสมาชิกมีโฟลเดอร์ในงานอื่นแล้ว แต่ยังไม่มีในงานบางข้อ ให้สร้างโฟลเดอร์ชื่อเดียวกันอัตโนมัติตอนส่งงาน
  AUTO_CREATE_MISSING_MEMBER_FOLDER: true,

  // อนุญาตให้ลบไฟล์ที่ส่งแล้ว (ย้ายไปที่ถังขยะของ Google Drive เพื่อความปลอดภัย)
  ALLOW_TRASH_FILE: true,

  // แมปโฟลเดอร์งานหลักทั้ง 5 โฟลเดอร์ (ปรับแก้ folderName ได้ทันทีหากมีการเปลี่ยนตัวสะกด)
  TASKS: [
    {
      key: 'task_1_1',
      code: '1.1',
      folderName: 'ภาพ-ที่ถ่ายคู่ตอนสัมภาษณ์',
      renameSlug: 'ภาพคู่สัมภาษณ์',
      requiredCount: 3,
      allowedCategories: ['image']
    },
    {
      key: 'task_1_2',
      code: '1.2',
      folderName: 'คลิป-ขณะสัมภาษณ์ 3 คน',
      renameSlug: 'คลิปขณะสัมภาษณ์',
      requiredCount: 3,
      allowedCategories: ['video']
    },
    {
      key: 'task_2',
      code: '2',
      folderName: 'คลิป-สำหรับตัดต่อตามบทพูด',
      renameSlug: 'คลิปนำเสนอตามบท',
      requiredCount: 1,
      allowedCategories: ['video']
    },
    {
      key: 'task_3',
      code: '3',
      folderName: 'เขียน-ประโยคจากการสัมพาษณ์',
      folderAliases: ['เขียน-ประโยคจากการสัมภาษณ์'],
      renameSlug: 'ประโยคสัมภาษณ์',
      requiredCount: 1,
      allowedCategories: ['document', 'image']
    },
    {
      key: 'task_4',
      code: '4',
      folderName: 'คลิปเสียง-แนะนำตัว',
      renameSlug: 'เสียงแนะนำตัว',
      requiredCount: 1,
      allowedCategories: ['audio']
    }
  ]
};

const FOLDER_MIME = 'application/vnd.google-apps.folder';

// =============================================================================
// 2. HTTP ENTRYPOINTS (doGet / doPost)
// =============================================================================

/**
 * GET requests:
 * - ?action=portal   (default) -> returns full live portal state (tasks, members, files)
 * - ?action=health             -> returns API health & folder verification
 */
function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action) : 'portal';

    if (action === 'health') {
      return jsonResponse({ ok: true, data: getHealthCheck() });
    }

    if (action === 'portal') {
      return jsonResponse({ ok: true, data: getPortalState() });
    }

    return jsonResponse({ ok: false, error: 'Unknown GET action: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: formatError(err) });
  }
}

/**
 * POST requests (sent from Frontend with Content-Type: text/plain;charset=utf-8
 * to avoid CORS preflight OPTIONS, with JSON string in request body):
 * - action: "initUpload" -> creates Google Drive Resumable Upload session URL
 * - action: "saveText"   -> saves direct text submission as .pdf or .txt (Task 3)
 * - action: "trashFile"  -> moves a submitted file inside a member folder to Drive Trash
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({ ok: false, error: 'Empty request body' });
    }

    const payload = JSON.parse(e.postData.contents);
    const action = String(payload.action || '');

    if (action === 'initUpload') {
      return jsonResponse({ ok: true, data: handleInitResumableUpload(payload) });
    }

    if (action === 'saveText') {
      return jsonResponse({ ok: true, data: handleSaveTextSubmission(payload) });
    }

    if (action === 'trashFile') {
      return jsonResponse({ ok: true, data: handleTrashFile(payload) });
    }

    return jsonResponse({ ok: false, error: 'Unknown POST action: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: formatError(err) });
  }
}

// =============================================================================
// 3. CORE READ / SYNC LOGIC (Drive API v3)
// =============================================================================

/**
 * Verifies Drive API v3 access and checks whether all 5 configured task folders exist.
 */
function getHealthCheck() {
  const rootMeta = Drive.Files.get(CONFIG.ROOT_FOLDER_ID, {
    fields: 'id, name',
    supportsAllDrives: true
  });

  const taskFolderMap = resolveTaskFolders();
  const folderStatus = CONFIG.TASKS.map(function (task) {
    const found = taskFolderMap[task.key];
    return {
      key: task.key,
      expectedName: task.folderName,
      found: Boolean(found),
      folderId: found ? found.id : null,
      actualName: found ? found.name : null
    };
  });

  return {
    rootFolder: rootMeta,
    folders: folderStatus,
    serverTime: new Date().toISOString()
  };
}

/**
 * Fetches live structure of all 5 task folders, all member subfolders, and all submitted files.
 * Uses batched Drive API v3 queries for fast response (~1-2s) with zero stale cache.
 */
function getPortalState() {
  const rootMeta = Drive.Files.get(CONFIG.ROOT_FOLDER_ID, {
    fields: 'id, name, webViewLink',
    supportsAllDrives: true
  });

  const taskFolderMap = resolveTaskFolders();
  const foundTaskFolderIds = [];
  const taskIdToKey = {};

  CONFIG.TASKS.forEach(function (task) {
    const folder = taskFolderMap[task.key];
    if (folder) {
      foundTaskFolderIds.push(folder.id);
      taskIdToKey[folder.id] = task.key;
    }
  });

  // 1. Fetch all member subfolders across all 5 task folders in one batched call
  const memberSubfolders = listChildItemsBatch(
    foundTaskFolderIds,
    "mimeType = '" + FOLDER_MIME + "'",
    'files(id, name, parents, webViewLink)'
  );

  // Map: normalizedName -> { name, taskFolders: { [taskKey]: { id, webViewLink } } }
  const membersMap = {};
  const allMemberFolderIds = [];
  const memberFolderLookup = {}; // memberFolderId -> { memberKey, taskKey }

  memberSubfolders.forEach(function (folder) {
    const parentId = (folder.parents && folder.parents.length) ? folder.parents[0] : null;
    const taskKey = taskIdToKey[parentId];
    if (!taskKey) return;

    const cleanName = String(folder.name || '').trim();
    if (!cleanName) return;

    const memberKey = normalizeNameKey(cleanName);
    if (!membersMap[memberKey]) {
      membersMap[memberKey] = {
        name: cleanName,
        tasks: {}
      };
    }

    // Keep first found folder per member+task
    if (!membersMap[memberKey].tasks[taskKey]) {
      membersMap[memberKey].tasks[taskKey] = {
        folderId: folder.id,
        folderUrl: folder.webViewLink || ('https://drive.google.com/drive/folders/' + folder.id),
        files: []
      };
      allMemberFolderIds.push(folder.id);
      memberFolderLookup[folder.id] = { memberKey: memberKey, taskKey: taskKey };
    }
  });

  // 2. Fetch all submitted files inside all member subfolders in batched calls
  if (allMemberFolderIds.length > 0) {
    const allFiles = listChildItemsBatch(
      allMemberFolderIds,
      "mimeType != '" + FOLDER_MIME + "'",
      'files(id, name, mimeType, size, parents, webViewLink, createdTime, modifiedTime, capabilities(canTrash, canRemoveParents))'
    );

    allFiles.forEach(function (file) {
      const parentId = (file.parents && file.parents.length) ? file.parents[0] : null;
      const target = memberFolderLookup[parentId];
      if (!target) return;

      const caps = file.capabilities || {};
      membersMap[target.memberKey].tasks[target.taskKey].files.push({
        id: file.id,
        name: file.name,
        mimeType: file.mimeType || 'application/octet-stream',
        size: Number(file.size || 0),
        webViewLink: file.webViewLink || ('https://drive.google.com/file/d/' + file.id + '/view'),
        downloadUrl: 'https://drive.google.com/uc?export=download&id=' + encodeURIComponent(file.id),
        canTrash: Boolean(caps.canTrash),
        createdTime: file.createdTime || file.modifiedTime || ''
      });
    });
  }

  // 3. Sort members and compute task status per member
  const members = Object.keys(membersMap)
    .map(function (key) { return membersMap[key]; })
    .sort(function (a, b) { return a.name.localeCompare(b.name, 'th'); })
    .map(function (member) {
      let completedTasks = 0;
      const taskStates = {};

      CONFIG.TASKS.forEach(function (task) {
        const entry = member.tasks[task.key] || {
          folderId: null,
          folderUrl: null,
          files: []
        };

        // Sort files chronologically (newest last so sequence reads naturally 1, 2, 3)
        entry.files.sort(function (a, b) {
          return String(a.createdTime).localeCompare(String(b.createdTime));
        });

        let templateFiles = [];
        let submittedFiles = entry.files;

        // Separate Task 3 template file (named after the member) from actual submissions
        if (task.key === 'task_3') {
          templateFiles = [];
          submittedFiles = [];
          entry.files.forEach(function (f) {
            if (isTask3TemplateFile(member.name, f.name)) {
              templateFiles.push(f);
            } else {
              submittedFiles.push(f);
            }
          });
        }

        const count = submittedFiles.length;
        let status = 'pending';
        if (count >= task.requiredCount) {
          status = 'complete';
          completedTasks += 1;
        } else if (count > 0) {
          status = 'partial';
        }

        taskStates[task.key] = {
          folderId: entry.folderId,
          folderUrl: entry.folderUrl,
          files: submittedFiles,
          templateFiles: templateFiles,
          count: count,
          requiredCount: task.requiredCount,
          status: status
        };
      });

      return {
        name: member.name,
        completedTasks: completedTasks,
        totalTasks: CONFIG.TASKS.length,
        tasks: taskStates
      };
    });

  // 4. Build task folder metadata for frontend
  const tasksMeta = CONFIG.TASKS.map(function (task) {
    const folder = taskFolderMap[task.key];
    return {
      key: task.key,
      code: task.code,
      folderName: task.folderName,
      renameSlug: task.renameSlug,
      requiredCount: task.requiredCount,
      folderId: folder ? folder.id : null,
      folderUrl: folder ? (folder.webViewLink || ('https://drive.google.com/drive/folders/' + folder.id)) : null,
      missing: !folder
    };
  });

  return {
    rootFolder: {
      id: rootMeta.id,
      name: rootMeta.name,
      url: rootMeta.webViewLink || ('https://drive.google.com/drive/folders/' + rootMeta.id)
    },
    tasks: tasksMeta,
    members: members,
    allowTrash: CONFIG.ALLOW_TRASH_FILE,
    syncedAt: new Date().toISOString()
  };
}

// =============================================================================
// 4. RESUMABLE UPLOAD SESSION INITIALIZATION (50MB - 500MB+ DIRECT TO DRIVE)
// =============================================================================

/**
 * Initiates a Google Drive API v3 Resumable Upload session on behalf of the client.
 * Security & CORS design:
 * - Validates memberName and taskKey against ROOT_FOLDER_ID (prevents arbitrary folder writes).
 * - Computes guaranteed unique auto-renamed filename: [Member]_[TaskSlug]_[Seq].[ext]
 * - Passes client's `Origin` header to Google Drive initiation endpoint so Google binds
 *   CORS headers (Access-Control-Allow-Origin) to the returned session URL.
 * - Client uploads chunks directly to `uploadUrl` WITHOUT needing any OAuth Bearer token.
 */
function handleInitResumableUpload(payload) {
  const memberName = String(payload.memberName || '').trim();
  const taskKey = String(payload.taskKey || '').trim();
  const originalName = String(payload.originalName || 'file').trim();
  const mimeType = String(payload.mimeType || 'application/octet-stream').trim() || 'application/octet-stream';
  const fileSize = Number(payload.fileSize || 0);
  const clientOrigin = sanitizeOrigin(payload.origin);

  if (!memberName || !taskKey) {
    throw new Error('ข้อมูลไม่ครบถ้วน (memberName หรือ taskKey หายไป)');
  }
  if (!Number.isFinite(fileSize) || fileSize <= 0) {
    throw new Error('ไม่สามารถอัปโหลดไฟล์ว่าง (0 bytes) ได้');
  }

  const taskConfig = getTaskConfigByKey(taskKey);
  if (!taskConfig) {
    throw new Error('ไม่พบประเภทงานที่ระบุ: ' + taskKey);
  }

  // Resolve and verify the exact target folder inside ROOT_FOLDER_ID
  const targetFolderId = resolveOrCreateMemberFolder(memberName, taskConfig);

  // Build auto-renamed unique filename
  const ext = extractExtension(originalName, mimeType);
  const finalFileName = buildUniqueAutoFileName(targetFolderId, memberName, taskConfig.renameSlug, ext, taskKey);

  // Initiate Google Drive API v3 Resumable Upload Session
  const initUrl =
    'https://www.googleapis.com/upload/drive/v3/files' +
    '?uploadType=resumable' +
    '&supportsAllDrives=true' +
    '&fields=id,name,mimeType,size,webViewLink,createdTime';

  const headers = {
    Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
    'X-Upload-Content-Type': mimeType,
    'X-Upload-Content-Length': String(fileSize)
  };

  // Bind CORS to the requesting web origin (GitHub Pages / Cloudflare Pages / localhost)
  if (clientOrigin) {
    headers['Origin'] = clientOrigin;
  }

  const metadata = {
    name: finalFileName,
    parents: [targetFolderId],
    mimeType: mimeType
  };

  const response = UrlFetchApp.fetch(initUrl, {
    method: 'post',
    contentType: 'application/json; charset=UTF-8',
    headers: headers,
    payload: JSON.stringify(metadata),
    muteHttpExceptions: true
  });

  const statusCode = response.getResponseCode();
  if (statusCode !== 200) {
    throw new Error(
      'สร้าง Resumable Upload Session ไม่สำเร็จ (HTTP ' + statusCode + '): ' +
      response.getContentText()
    );
  }

  const resHeaders = response.getAllHeaders();
  const uploadUrl = getHeaderCaseInsensitive(resHeaders, 'Location');
  if (!uploadUrl) {
    throw new Error('ไม่ได้รับ Location URL จาก Google Drive API');
  }

  return {
    uploadUrl: uploadUrl,
    fileName: finalFileName,
    folderId: targetFolderId,
    mimeType: mimeType
  };
}

// =============================================================================
// 5. DIRECT TEXT SUBMISSION (TASK 3 -> .PDF OR .TXT)
// =============================================================================

/**
 * Saves typed interview sentences directly into the member's Task 3 folder as .pdf or .txt.
 * For .pdf: Creates a temporary Google Doc from UTF-8 HTML, exports to PDF (clean Thai rendering),
 * saves the PDF in the member folder, and deletes the temporary Doc.
 */
function handleSaveTextSubmission(payload) {
  const memberName = String(payload.memberName || '').trim();
  const taskKey = String(payload.taskKey || 'task_3').trim();
  const textContent = String(payload.text || '').trim();
  const format = String(payload.format || 'pdf').toLowerCase() === 'txt' ? 'txt' : 'pdf';

  if (!memberName) {
    throw new Error('กรุณาระบุชื่อสมาชิก');
  }
  if (!textContent) {
    throw new Error('กรุณาพิมพ์ข้อความก่อนส่ง');
  }
  if (textContent.length > 100000) {
    throw new Error('ข้อความยาวเกินกำหนด (สูงสุด 100,000 ตัวอักษร)');
  }

  const taskConfig = getTaskConfigByKey(taskKey);
  if (!taskConfig) {
    throw new Error('ไม่พบประเภทงานที่ระบุ: ' + taskKey);
  }

  const targetFolderId = resolveOrCreateMemberFolder(memberName, taskConfig);
  const finalFileName = buildUniqueAutoFileName(targetFolderId, memberName, taskConfig.renameSlug, format, taskKey);

  let createdFile;

  if (format === 'txt') {
    const headerLines = [
      'สมาชิก: ' + memberName,
      'งาน: ' + taskConfig.folderName,
      'วันที่ส่ง: ' + Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss'),
      '----------------------------------------',
      '',
      textContent
    ].join('\n');

    const blob = Utilities.newBlob(headerLines, 'text/plain; charset=UTF-8', finalFileName);
    createdFile = Drive.Files.create(
      { name: finalFileName, parents: [targetFolderId], mimeType: 'text/plain' },
      blob,
      { fields: 'id,name,mimeType,size,webViewLink,createdTime', supportsAllDrives: true }
    );
  } else {
    const pdfBlob = renderThaiTextToPdfBlob(memberName, taskConfig.folderName, textContent, finalFileName);
    createdFile = Drive.Files.create(
      { name: finalFileName, parents: [targetFolderId], mimeType: 'application/pdf' },
      pdfBlob,
      { fields: 'id,name,mimeType,size,webViewLink,createdTime', supportsAllDrives: true }
    );
  }

  return {
    file: {
      id: createdFile.id,
      name: createdFile.name,
      mimeType: createdFile.mimeType,
      size: Number(createdFile.size || 0),
      webViewLink: createdFile.webViewLink || ('https://drive.google.com/file/d/' + createdFile.id + '/view'),
      downloadUrl: 'https://drive.google.com/uc?export=download&id=' + encodeURIComponent(createdFile.id),
      canTrash: true,
      createdTime: createdFile.createdTime || new Date().toISOString()
    }
  };
}

/**
 * Converts text into a clean UTF-8 PDF with proper Thai glyph rendering via Drive HTML -> Docs -> PDF.
 */
function renderThaiTextToPdfBlob(memberName, taskTitle, textContent, pdfFileName) {
  const timestamp = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'dd/MM/yyyy HH:mm');
  const escapedBody = escapeHtml(textContent).replace(/\r?\n/g, '<br>');

  const html =
    '<!DOCTYPE html>' +
    '<html lang="th"><head><meta charset="UTF-8">' +
    '<style>' +
    'body { font-family: "Sarabun", "Noto Sans Thai", Arial, sans-serif; color: #0F172A; font-size: 13pt; line-height: 1.7; margin: 36pt; }' +
    '.header { border-bottom: 1.5pt solid #E2E8F0; padding-bottom: 10pt; margin-bottom: 18pt; }' +
    '.title { font-size: 16pt; font-weight: bold; color: #1E3A8A; margin: 0 0 4pt 0; }' +
    '.meta { font-size: 10pt; color: #475569; margin: 0; }' +
    '.content { white-space: normal; word-wrap: break-word; }' +
    '</style></head><body>' +
    '<div class="header">' +
    '<p class="title">' + escapeHtml(taskTitle) + '</p>' +
    '<p class="meta">สมาชิก: ' + escapeHtml(memberName) + ' &nbsp;|&nbsp; ส่งเมื่อ: ' + timestamp + ' น.</p>' +
    '</div>' +
    '<div class="content">' + escapedBody + '</div>' +
    '</body></html>';

  // Convert HTML -> temporary Google Doc -> export as PDF (guarantees crisp Thai font support)
  let tempDocId = null;
  try {
    const htmlBlob = Utilities.newBlob(html, 'text/html', 'temp_submission.html');
    const tempDoc = Drive.Files.create(
      {
        name: '_temp_' + Date.now(),
        mimeType: 'application/vnd.google-apps.document'
      },
      htmlBlob,
      { fields: 'id' }
    );
    tempDocId = tempDoc.id;

    const exportUrl = 'https://www.googleapis.com/drive/v3/files/' + tempDocId + '/export?mimeType=application/pdf';
    const exportRes = UrlFetchApp.fetch(exportUrl, {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true
    });

    if (exportRes.getResponseCode() === 200) {
      return exportRes.getBlob().setName(pdfFileName);
    }
  } catch (e) {
    // Fall back to direct HTML->PDF conversion if export fails
  } finally {
    if (tempDocId) {
      try {
        Drive.Files.remove(tempDocId);
      } catch (cleanupErr) {
        try { Drive.Files.update({ trashed: true }, tempDocId); } catch (_) {}
      }
    }
  }

  return Utilities.newBlob(html, 'text/html', 'temp.html')
    .getAs('application/pdf')
    .setName(pdfFileName);
}

// =============================================================================
// 6. SAFE FILE TRASHING (Optional delete for mis-uploads)
// =============================================================================

function handleTrashFile(payload) {
  if (!CONFIG.ALLOW_TRASH_FILE) {
    throw new Error('ระบบปิดการลบไฟล์ไว้');
  }

  const fileId = String(payload.fileId || '').trim();
  const memberName = String(payload.memberName || '').trim();
  const taskKey = String(payload.taskKey || '').trim();

  if (!fileId || !memberName || !taskKey) {
    throw new Error('ข้อมูลไม่ครบถ้วนสำหรับการลบไฟล์');
  }

  const taskConfig = getTaskConfigByKey(taskKey);
  if (!taskConfig) {
    throw new Error('ไม่พบประเภทงานที่ระบุ');
  }

  const expectedFolderId = findMemberFolderId(memberName, taskConfig);
  if (!expectedFolderId) {
    throw new Error('ไม่พบโฟลเดอร์ของสมาชิก');
  }

  // Strictly verify the file actually belongs to this member's task folder
  const fileMeta = Drive.Files.get(fileId, {
    fields: 'id, name, parents, trashed, capabilities(canTrash, canRemoveParents)',
    supportsAllDrives: true
  });

  const parents = fileMeta.parents || [];
  if (parents.indexOf(expectedFolderId) === -1) {
    throw new Error('ไม่มีสิทธิ์ลบไฟล์นี้นอกโฟลเดอร์ที่กำหนด');
  }

  if (taskKey === 'task_3' && isTask3TemplateFile(memberName, fileMeta.name)) {
    throw new Error('ไม่สามารถลบไฟล์ต้นฉบับสำหรับดาวน์โหลดได้');
  }

  const caps = fileMeta.capabilities || {};

  // Strategy 1: Move to Drive Trash when script account owns/canTrash the file
  if (caps.canTrash) {
    try {
      Drive.Files.update({ trashed: true }, fileId, null, { supportsAllDrives: true });
      return { deletedFileId: fileId, removalMode: 'trashed' };
    } catch (trashErr) {
      // Fall through to removeParents below if trashing is rejected
    }
  }

  // Strategy 2: File was uploaded directly by another Google account into the shared folder.
  // An editor of the folder cannot trash another user's file, but CAN remove it from this folder.
  try {
    Drive.Files.update({}, fileId, null, {
      removeParents: expectedFolderId,
      supportsAllDrives: true
    });
    return { deletedFileId: fileId, removalMode: 'removed_from_folder' };
  } catch (detachErr) {
    // Strategy 3: Try DriveApp folder.removeFile fallback (handles legacy shared My Drive folders)
    try {
      const folder = DriveApp.getFolderById(expectedFolderId);
      const file = DriveApp.getFileById(fileId);
      folder.removeFile(file);
      return { deletedFileId: fileId, removalMode: 'removed_from_folder' };
    } catch (legacyErr) {
      throw new Error(
        'ไม่สามารถลบไฟล์นี้ผ่านหน้าเว็บได้ เนื่องจากไฟล์ถูกอัปโหลดโดยตรงจากบัญชี Google ของสมาชิก — กรุณากด "เปิดโฟลเดอร์" เพื่อลบใน Google Drive ด้วยบัญชีที่อัปโหลด'
      );
    }
  }
}

// =============================================================================
// 7. DRIVE & NAMING HELPERS
// =============================================================================

/**
 * Resolves the 5 configured task folders directly under CONFIG.ROOT_FOLDER_ID.
 */
function resolveTaskFolders() {
  const query =
    "'" + CONFIG.ROOT_FOLDER_ID + "' in parents and " +
    "mimeType = '" + FOLDER_MIME + "' and trashed = false";

  const folders = listFilesAllPages(query, 'files(id, name, webViewLink)');
  const byNormalizedName = {};
  folders.forEach(function (f) {
    byNormalizedName[normalizeNameKey(f.name)] = f;
  });

  const result = {};
  CONFIG.TASKS.forEach(function (task) {
    const candidates = [task.folderName].concat(task.folderAliases || []);
    for (let i = 0; i < candidates.length; i++) {
      const match = byNormalizedName[normalizeNameKey(candidates[i])];
      if (match) {
        result[task.key] = match;
        break;
      }
    }
  });

  return result;
}

/**
 * Finds the member subfolder inside a task folder (returns null if missing).
 */
function findMemberFolderId(memberName, taskConfig) {
  const taskFolderMap = resolveTaskFolders();
  const taskFolder = taskFolderMap[taskConfig.key];
  if (!taskFolder) {
    throw new Error('ไม่พบโฟลเดอร์งานหลัก: ' + taskConfig.folderName);
  }

  const query =
    "'" + taskFolder.id + "' in parents and " +
    "mimeType = '" + FOLDER_MIME + "' and trashed = false";
  const subfolders = listFilesAllPages(query, 'files(id, name)');
  const targetKey = normalizeNameKey(memberName);

  for (let i = 0; i < subfolders.length; i++) {
    if (normalizeNameKey(subfolders[i].name) === targetKey) {
      return subfolders[i].id;
    }
  }
  return null;
}

/**
 * Resolves member subfolder inside a task folder; optionally creates it if the member
 * exists in at least one other task folder and AUTO_CREATE_MISSING_MEMBER_FOLDER is true.
 */
function resolveOrCreateMemberFolder(memberName, taskConfig) {
  const existingId = findMemberFolderId(memberName, taskConfig);
  if (existingId) {
    return existingId;
  }

  if (!CONFIG.AUTO_CREATE_MISSING_MEMBER_FOLDER) {
    throw new Error('ไม่พบโฟลเดอร์ของสมาชิก "' + memberName + '" ใน "' + taskConfig.folderName + '"');
  }

  // Verify this member exists in at least one of the 5 task folders before auto-creating
  const taskFolderMap = resolveTaskFolders();
  const taskFolderIds = Object.keys(taskFolderMap).map(function (k) { return taskFolderMap[k].id; });
  const allMemberFolders = listChildItemsBatch(
    taskFolderIds,
    "mimeType = '" + FOLDER_MIME + "'",
    'files(id, name)'
  );

  const targetKey = normalizeNameKey(memberName);
  const memberExistsSomewhere = allMemberFolders.some(function (f) {
    return normalizeNameKey(f.name) === targetKey;
  });

  if (!memberExistsSomewhere) {
    throw new Error('ไม่พบชื่อสมาชิก "' + memberName + '" ในระบบโฟลเดอร์กลุ่ม');
  }

  const parentTaskFolder = taskFolderMap[taskConfig.key];
  if (!parentTaskFolder) {
    throw new Error('ไม่พบโฟลเดอร์งานหลัก: ' + taskConfig.folderName);
  }

  const created = Drive.Files.create(
    {
      name: memberName,
      mimeType: FOLDER_MIME,
      parents: [parentTaskFolder.id]
    },
    null,
    { fields: 'id', supportsAllDrives: true }
  );

  return created.id;
}

/**
 * Generates unique filename: [Member]_[TaskSlug]_[Seq].[ext]
 * Checks existing files in folder so sequence increments cleanly without overwriting.
 */
function buildUniqueAutoFileName(folderId, memberName, renameSlug, ext, taskKey) {
  const query =
    "'" + folderId + "' in parents and " +
    "mimeType != '" + FOLDER_MIME + "' and trashed = false";
  const existingFiles = listFilesAllPages(query, 'files(name)');

  const safeMember = sanitizeFileSegment(memberName);
  const safeSlug = sanitizeFileSegment(renameSlug);
  const prefix = safeMember + '_' + safeSlug + '_';

  const existingNames = {};
  let maxSeq = 0;
  let countedSubmissions = 0;

  existingFiles.forEach(function (f) {
    const name = String(f.name || '');
    existingNames[name.toLowerCase()] = true;

    // Do not count Task 3 blank template file when computing first submission sequence number
    if (taskKey === 'task_3' && isTask3TemplateFile(memberName, name)) {
      return;
    }

    countedSubmissions += 1;

    if (name.indexOf(prefix) === 0) {
      const rest = name.slice(prefix.length);
      const match = rest.match(/^(\d+)(?:\.|$)/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxSeq) maxSeq = num;
      }
    }
  });

  // Start sequence at max(highest existing sequence, submitted file count) + 1
  let seq = Math.max(maxSeq, countedSubmissions) + 1;
  const dotExt = ext ? '.' + ext : '';

  while (existingNames[(prefix + seq + dotExt).toLowerCase()]) {
    seq += 1;
  }

  return prefix + seq + dotExt;
}

/**
 * Batches `('id1' in parents or 'id2' in parents ...)` queries in chunks of 15 parents.
 */
function listChildItemsBatch(parentIds, extraCondition, fields) {
  if (!parentIds || parentIds.length === 0) return [];
  const results = [];
  const batchSize = 15;

  for (let i = 0; i < parentIds.length; i += batchSize) {
    const slice = parentIds.slice(i, i + batchSize);
    const parentExpr = slice.map(function (id) {
      return "'" + id + "' in parents";
    }).join(' or ');

    const query = '(' + parentExpr + ') and ' + extraCondition + ' and trashed = false';
    const items = listFilesAllPages(query, fields);
    Array.prototype.push.apply(results, items);
  }

  return results;
}

function listFilesAllPages(query, fields) {
  const all = [];
  let pageToken = null;

  do {
    const params = {
      q: query,
      fields: 'nextPageToken, ' + fields,
      pageSize: 1000,
      includeItemsFromAllDrives: true,
      supportsAllDrives: true
    };
    if (pageToken) params.pageToken = pageToken;

    const res = Drive.Files.list(params);
    if (res && res.files && res.files.length) {
      Array.prototype.push.apply(all, res.files);
    }
    pageToken = res ? res.nextPageToken : null;
  } while (pageToken);

  return all;
}

function getTaskConfigByKey(key) {
  for (let i = 0; i < CONFIG.TASKS.length; i++) {
    if (CONFIG.TASKS[i].key === key) return CONFIG.TASKS[i];
  }
  return null;
}

function normalizeNameKey(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function isTask3TemplateFile(memberName, fileName) {
  const fullNorm = normalizeNameKey(memberName);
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

function sanitizeFileSegment(str) {
  return String(str || '')
    .trim()
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, '_');
}

function extractExtension(fileName, mimeType) {
  const match = String(fileName || '').match(/\.([a-zA-Z0-9]{1,8})$/);
  if (match) {
    return match[1].toLowerCase();
  }

  const mimeMap = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/heic': 'heic',
    'image/heif': 'heif',
    'video/mp4': 'mp4',
    'video/quicktime': 'mov',
    'video/webm': 'webm',
    'video/x-matroska': 'mkv',
    'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a',
    'audio/x-m4a': 'm4a',
    'audio/wav': 'wav',
    'audio/webm': 'webm',
    'audio/ogg': 'ogg',
    'application/pdf': 'pdf',
    'text/plain': 'txt'
  };

  const baseMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  return mimeMap[baseMime] || 'bin';
}

function sanitizeOrigin(origin) {
  const str = String(origin || '').trim();
  if (/^https?:\/\/[a-zA-Z0-9.-]+(?::\d+)?$/.test(str)) {
    return str;
  }
  return '';
}

function getHeaderCaseInsensitive(headers, targetName) {
  if (!headers) return null;
  const lower = targetName.toLowerCase();
  const keys = Object.keys(headers);
  for (let i = 0; i < keys.length; i++) {
    if (keys[i].toLowerCase() === lower) {
      return headers[keys[i]];
    }
  }
  return null;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatError(err) {
  if (!err) return 'เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ';
  return err.message ? String(err.message) : String(err);
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
