/**
 * =============================================================================
 * Google Drive Resumable Chunked Uploader (Supports 50MB - 500MB+ on Mobile)
 * =============================================================================
 * Architecture:
 * 1. Requests a scoped Google Drive Resumable Upload Session URL from Apps Script.
 *    (Apps Script binds CORS to `window.location.origin` — no OAuth token is ever exposed.)
 * 2. Slices the File/Blob into chunks aligned to 256 KiB multiples (default 8 MB).
 * 3. Sends each chunk directly to Google Drive via XMLHttpRequest PUT with
 *    real-time byte-level progress events (`xhr.upload.onprogress`).
 * 4. Automatically retries transient network / 5xx failures and queries Google Drive
 *    for the exact received byte offset (Content-Range query header).
 */
import { APP_CONFIG } from '../config.js?v=20261231d';
import { initResumableUpload, addDemoFile } from './api.js?v=20261231d';

const MIN_CHUNK_UNIT = 256 * 1024; // 256 KiB — Google Drive API alignment rule
const MAX_RETRIES = 4;

function getAlignedChunkSize() {
  const configured = Number(APP_CONFIG.UPLOAD_CHUNK_SIZE_BYTES || 8 * 1024 * 1024);
  const multiples = Math.max(1, Math.floor(configured / MIN_CHUNK_UNIT));
  return multiples * MIN_CHUNK_UNIT;
}

/**
 * Uploads a File or Blob directly to Google Drive via Resumable Upload API.
 *
 * @param {object} params
 * @param {File|Blob} params.file
 * @param {string} params.originalName
 * @param {string} params.memberName
 * @param {string} params.taskKey
 * @param {function} params.onProgress - ({ loaded, total, percent, phase, finalFileName })
 * @param {AbortSignal} [params.signal]
 * @returns {Promise<object>} Uploaded Drive file metadata
 */
export async function uploadFileResumable({
  file,
  originalName,
  memberName,
  taskKey,
  onProgress,
  signal
}) {
  const fileSize = file.size;
  if (!fileSize || fileSize <= 0) {
    throw new Error('ไม่สามารถอัปโหลดไฟล์ขนาด 0 ไบต์ได้');
  }

  const mimeType = file.type || inferMimeFromName(originalName) || 'application/octet-stream';

  if (onProgress) {
    onProgress({
      loaded: 0,
      total: fileSize,
      percent: 0,
      phase: 'กำลังเตรียมเซสชันอัปโหลด...',
      finalFileName: originalName
    });
  }

  // Step 1: Request Google Drive Resumable Session URL from Apps Script
  const session = await initResumableUpload({
    memberName,
    taskKey,
    originalName,
    mimeType,
    fileSize
  });

  if (signal && signal.aborted) {
    throw createAbortError();
  }

  const finalFileName = session.fileName || originalName;

  // Demo mode simulation (when SCRIPT_URL is not configured yet)
  if (session.demo) {
    return simulateDemoUpload({
      file,
      finalFileName,
      mimeType,
      memberName,
      taskKey,
      onProgress,
      signal
    });
  }

  // Warn clearly if opened directly via file:// where browsers send Origin: null
  if (window.location.protocol === 'file:') {
    throw new Error(
      'ไม่สามารถอัปโหลดตรงเข้า Google Drive ผ่าน file:// ได้ กรุณาเปิดผ่าน GitHub Pages, Cloudflare Pages หรือ Local Web Server (http://localhost)'
    );
  }

  // Step 2: Upload file in aligned chunks directly to Google Drive
  const chunkSize = getAlignedChunkSize();
  let offset = 0;
  let retryCount = 0;

  while (offset < fileSize) {
    if (signal && signal.aborted) {
      throw createAbortError();
    }

    const end = Math.min(offset + chunkSize, fileSize);
    const chunk = file.slice(offset, end);

    try {
      const result = await sendChunkXhr({
        uploadUrl: session.uploadUrl,
        chunk,
        start: offset,
        end: end - 1,
        total: fileSize,
        mimeType,
        signal,
        onChunkProgress: (chunkLoaded) => {
          const totalLoaded = Math.min(fileSize, offset + chunkLoaded);
          const percent = Math.min(99, Math.round((totalLoaded / fileSize) * 100));
          if (onProgress) {
            onProgress({
              loaded: totalLoaded,
              total: fileSize,
              percent,
              phase: fileSize > chunkSize
                ? `กำลังอัปโหลด (${Math.ceil(end / chunkSize)}/${Math.ceil(fileSize / chunkSize)})`
                : 'กำลังอัปโหลด...',
              finalFileName
            });
          }
        }
      });

      retryCount = 0;

      // Completed! Google Drive returns HTTP 200 or 201 with the created file JSON
      if (result.done) {
        if (onProgress) {
          onProgress({
            loaded: fileSize,
            total: fileSize,
            percent: 100,
            phase: 'อัปโหลดเสร็จสมบูรณ์',
            finalFileName
          });
        }
        return normalizeDriveFile(result.file, finalFileName, mimeType, fileSize);
      }

      // Intermediate chunk accepted (HTTP 308 Resume Incomplete)
      offset = typeof result.nextOffset === 'number' ? result.nextOffset : end;
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw err;
      }

      const retryable = Boolean(err && err.retryable);
      if (!retryable || retryCount >= MAX_RETRIES) {
        throw err;
      }

      retryCount += 1;
      const backoffMs = Math.min(10000, 1000 * Math.pow(2, retryCount - 1));
      if (onProgress) {
        onProgress({
          loaded: offset,
          total: fileSize,
          percent: Math.round((offset / fileSize) * 100),
          phase: `สัญญาณสะดุด กำลังลองใหม่ครั้งที่ ${retryCount}...`,
          finalFileName
        });
      }

      await delayWithAbort(backoffMs, signal);

      // Query Google Drive for exact received byte offset before retrying
      const queried = await queryUploadOffset(session.uploadUrl, fileSize, signal);
      if (queried && queried.done) {
        if (onProgress) {
          onProgress({
            loaded: fileSize,
            total: fileSize,
            percent: 100,
            phase: 'อัปโหลดเสร็จสมบูรณ์',
            finalFileName
          });
        }
        return normalizeDriveFile(queried.file, finalFileName, mimeType, fileSize);
      }
      if (queried && typeof queried.nextOffset === 'number') {
        offset = queried.nextOffset;
      }
    }
  }

  throw new Error('การอัปโหลดสิ้นสุดโดยไม่ได้รับการยืนยันจาก Google Drive');
}

function sendChunkXhr({ uploadUrl, chunk, start, end, total, mimeType, signal, onChunkProgress }) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();

    const onAbort = () => {
      xhr.abort();
      reject(createAbortError());
    };

    if (signal) {
      if (signal.aborted) {
        reject(createAbortError());
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
    };

    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Type', mimeType);
    xhr.setRequestHeader('Content-Range', `bytes ${start}-${end}/${total}`);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onChunkProgress) {
        onChunkProgress(evt.loaded);
      }
    };

    xhr.onload = () => {
      cleanup();
      const status = xhr.status;

      if (status === 200 || status === 201) {
        let parsed = null;
        try {
          parsed = JSON.parse(xhr.responseText);
        } catch (_) {
          parsed = {};
        }
        resolve({ done: true, file: parsed });
        return;
      }

      if (status === 308) {
        const rangeHeader = xhr.getResponseHeader('Range');
        const nextOffset = parseNextOffsetFromRange(rangeHeader);
        resolve({ done: false, nextOffset });
        return;
      }

      if (status === 408 || status === 429 || (status >= 500 && status < 600)) {
        const err = new Error(`เซิร์ฟเวอร์ Google Drive ไม่ตอบสนองชั่วคราว (HTTP ${status})`);
        err.retryable = true;
        reject(err);
        return;
      }

      reject(new Error(`อัปโหลดไม่สำเร็จ (HTTP ${status}): ${xhr.responseText || 'ตรวจสอบสิทธิ์โฟลเดอร์และการเชื่อมต่อ'}`));
    };

    xhr.onerror = () => {
      cleanup();
      const err = new Error(
        'การเชื่อมต่อขัดข้องระหว่างอัปโหลดเข้า Google Drive (ตรวจสอบอินเทอร์เน็ตหรือการตั้งค่า Origin/CORS)'
      );
      err.retryable = true;
      reject(err);
    };

    xhr.onabort = () => {
      cleanup();
      reject(createAbortError());
    };

    xhr.send(chunk);
  });
}

/**
 * Queries Google Drive for the current uploaded byte range after a network interruption.
 */
function queryUploadOffset(uploadUrl, totalSize, signal) {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Range', `bytes */${totalSize}`);

    const onAbort = () => xhr.abort();
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    xhr.onload = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
      if (xhr.status === 200 || xhr.status === 201) {
        let parsed = {};
        try { parsed = JSON.parse(xhr.responseText); } catch (_) {}
        resolve({ done: true, file: parsed });
      } else if (xhr.status === 308) {
        const rangeHeader = xhr.getResponseHeader('Range');
        const nextOffset = parseNextOffsetFromRange(rangeHeader);
        resolve({ done: false, nextOffset: typeof nextOffset === 'number' ? nextOffset : 0 });
      } else {
        resolve(null);
      }
    };

    xhr.onerror = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve(null);
    };

    xhr.send();
  });
}

function parseNextOffsetFromRange(rangeHeader) {
  if (!rangeHeader) return null;
  // Format: "bytes=0-8388607"
  const match = String(rangeHeader).match(/bytes=\d+-(\d+)/i);
  if (!match) return null;
  return parseInt(match[1], 10) + 1;
}

function normalizeDriveFile(file, fallbackName, fallbackMime, fallbackSize) {
  const id = (file && file.id) || '';
  return {
    id,
    name: (file && file.name) || fallbackName,
    mimeType: (file && file.mimeType) || fallbackMime,
    size: Number((file && file.size) || fallbackSize || 0),
    webViewLink: (file && file.webViewLink) || (id ? `https://drive.google.com/file/d/${id}/view` : APP_CONFIG.ROOT_DRIVE_URL),
    createdTime: (file && file.createdTime) || new Date().toISOString()
  };
}

function inferMimeFromName(fileName) {
  const match = String(fileName || '').match(/\.([a-zA-Z0-9]{1,8})$/);
  const ext = match ? match[1].toLowerCase() : '';
  const map = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    heic: 'image/heic',
    heif: 'image/heif',
    mp4: 'video/mp4',
    mov: 'video/quicktime',
    m4v: 'video/mp4',
    webm: 'video/webm',
    mkv: 'video/x-matroska',
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    aac: 'audio/aac',
    pdf: 'application/pdf',
    txt: 'text/plain',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    doc: 'application/msword'
  };
  return map[ext] || '';
}

function createAbortError() {
  const err = new Error('ยกเลิกการอัปโหลดแล้ว');
  err.name = 'AbortError';
  return err;
}

function delayWithAbort(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };

    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        reject(createAbortError());
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

async function simulateDemoUpload({ file, finalFileName, mimeType, memberName, taskKey, onProgress, signal }) {
  const total = file.size;
  const steps = 12;
  for (let i = 1; i <= steps; i++) {
    await delayWithAbort(110, signal);
    const loaded = Math.round((total * i) / steps);
    const percent = Math.round((i / steps) * 100);
    if (onProgress) {
      onProgress({
        loaded,
        total,
        percent,
        phase: i < steps ? 'กำลังจำลองการอัปโหลด (โหมดตัวอย่าง)...' : 'อัปโหลดเสร็จสมบูรณ์ (โหมดตัวอย่าง)',
        finalFileName
      });
    }
  }

  const demoFile = {
    id: 'demo_upload_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
    name: finalFileName,
    mimeType,
    size: total,
    webViewLink: APP_CONFIG.ROOT_DRIVE_URL,
    createdTime: new Date().toISOString()
  };
  addDemoFile(memberName, taskKey, demoFile);
  return demoFile;
}
