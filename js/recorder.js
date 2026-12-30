/**
 * =============================================================================
 * Browser Voice Recorder (Web Audio API + MediaRecorder API)
 * =============================================================================
 * Designed for Task 4 ("I am + Name Surname") across iOS Safari, Android Chrome,
 * and Desktop browsers with live level visualization and instant playback.
 */

const CANDIDATE_MIME_TYPES = [
  { mime: 'audio/mp4', ext: 'm4a' },               // Best compatibility for iOS Safari
  { mime: 'audio/webm;codecs=opus', ext: 'webm' }, // Best quality on Chrome / Android
  { mime: 'audio/webm', ext: 'webm' },
  { mime: 'audio/ogg;codecs=opus', ext: 'ogg' },   // Firefox
  { mime: 'audio/ogg', ext: 'ogg' }
];

export function isRecordingSupported() {
  return Boolean(
    navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === 'function' &&
    typeof window.MediaRecorder === 'function'
  );
}

export function pickSupportedAudioFormat() {
  if (typeof window.MediaRecorder !== 'function') {
    return { mime: 'audio/webm', ext: 'webm' };
  }
  for (const item of CANDIDATE_MIME_TYPES) {
    if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(item.mime)) {
      return item;
    }
  }
  return { mime: '', ext: 'webm' };
}

export class VoiceRecorder {
  constructor({ onTimer, onLevels, onStop, onError }) {
    this.onTimer = onTimer || (() => {});
    this.onLevels = onLevels || (() => {});
    this.onStop = onStop || (() => {});
    this.onError = onError || (() => {});

    this.stream = null;
    this.mediaRecorder = null;
    this.audioContext = null;
    this.analyser = null;
    this.chunks = [];
    this.rafId = null;
    this.timerId = null;
    this.startedAt = 0;
    this.selectedFormat = pickSupportedAudioFormat();
    this.isRecording = false;
  }

  async start() {
    if (!isRecordingSupported()) {
      throw new Error('เบราว์เซอร์นี้ไม่รองรับการอัดเสียงผ่านเว็บ กรุณาใช้แถบอัปโหลดไฟล์เสียงแทน');
    }

    this.disposeStream();
    this.chunks = [];

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
    } catch (err) {
      if (err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
        throw new Error('กรุณาอนุญาตการเข้าถึงไมโครโฟนในการตั้งค่าเบราว์เซอร์ก่อนอัดเสียง');
      }
      throw new Error('ไม่พบไมโครโฟนหรือไม่สามารถเปิดใช้งานไมโครโฟนได้');
    }

    this.selectedFormat = pickSupportedAudioFormat();
    const options = this.selectedFormat.mime ? { mimeType: this.selectedFormat.mime } : undefined;

    try {
      this.mediaRecorder = options
        ? new MediaRecorder(this.stream, options)
        : new MediaRecorder(this.stream);
    } catch (_) {
      this.mediaRecorder = new MediaRecorder(this.stream);
    }

    this.mediaRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        this.chunks.push(event.data);
      }
    };

    this.mediaRecorder.onerror = () => {
      this.stopVisualizer();
      this.disposeStream();
      this.isRecording = false;
      this.onError(new Error('เกิดข้อผิดพลาดระหว่างอัดเสียง กรุณาลองใหม่อีกครั้ง'));
    };

    this.mediaRecorder.onstop = () => {
      this.stopVisualizer();
      this.disposeStream();
      this.isRecording = false;

      const durationSec = Math.max(1, Math.round((Date.now() - this.startedAt) / 1000));
      const actualMime =
        (this.mediaRecorder && this.mediaRecorder.mimeType) ||
        this.selectedFormat.mime ||
        'audio/webm';
      const ext = extFromAudioMime(actualMime, this.selectedFormat.ext);
      const blob = new Blob(this.chunks, { type: actualMime });

      this.onStop({
        blob,
        mimeType: actualMime,
        ext,
        durationSec
      });
    };

    this.startedAt = Date.now();
    this.isRecording = true;
    this.mediaRecorder.start(250);

    // Timer updates
    this.onTimer(0);
    this.timerId = setInterval(() => {
      const elapsedSec = Math.floor((Date.now() - this.startedAt) / 1000);
      this.onTimer(elapsedSec);
    }, 250);

    // Minimalist live level meter via Web Audio AnalyserNode
    this.startVisualizer();
  }

  stop() {
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stop();
    } else {
      this.stopVisualizer();
      this.disposeStream();
      this.isRecording = false;
    }
  }

  destroy() {
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.onstop = null;
      try { this.mediaRecorder.stop(); } catch (_) {}
    }
    this.stopVisualizer();
    this.disposeStream();
    this.isRecording = false;
  }

  startVisualizer() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx || !this.stream) return;

    try {
      this.audioContext = new AudioCtx();
      const source = this.audioContext.createMediaStreamSource(this.stream);
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.smoothingTimeConstant = 0.75;
      source.connect(this.analyser);

      const dataArray = new Uint8Array(this.analyser.frequencyBinCount);
      const barCount = 16;

      const tick = () => {
        if (!this.isRecording || !this.analyser) return;
        this.analyser.getByteFrequencyData(dataArray);
        const levels = [];
        for (let i = 0; i < barCount; i++) {
          const val = dataArray[i] || 0;
          levels.push(Math.min(1, val / 220));
        }
        this.onLevels(levels);
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    } catch (_) {
      // Visualizer is optional; recording still works without it
    }
  }

  stopVisualizer() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.audioContext) {
      try { this.audioContext.close(); } catch (_) {}
      this.audioContext = null;
    }
    this.analyser = null;
    this.onLevels(new Array(16).fill(0));
  }

  disposeStream() {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => {
        try { track.stop(); } catch (_) {}
      });
      this.stream = null;
    }
  }
}

function extFromAudioMime(mime, fallbackExt) {
  const lower = String(mime || '').toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a') || lower.includes('aac')) return 'm4a';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  if (lower.includes('webm')) return 'webm';
  return fallbackExt || 'webm';
}
