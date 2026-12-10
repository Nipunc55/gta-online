/**
 * ReelRecorder.js
 * Captures the Three.js WebGL canvas at 60 FPS via MediaRecorder for automated
 * cutscene reel generation (e.g., ?reel=malibu_date).
 */

export class ReelRecorder {
  constructor(canvas) {
    this.canvas = canvas;
    this.mediaRecorder = null;
    this.chunks = [];
    this.isRecording = false;
    this.mimeType = 'video/webm';
  }

  start(fps = 60) {
    if (this.isRecording || !this.canvas || typeof this.canvas.captureStream !== 'function') {
      return false;
    }

    const stream = this.canvas.captureStream(fps);
    const candidates = [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm'
    ];
    this.mimeType = candidates.find((t) => MediaRecorder.isTypeSupported(t)) || 'video/webm';

    this.chunks = [];
    this.mediaRecorder = new MediaRecorder(stream, {
      mimeType: this.mimeType,
      videoBitsPerSecond: 12_000_000
    });

    this.mediaRecorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    this.mediaRecorder.start(250);
    this.isRecording = true;
    return true;
  }

  stop(filename = 'reel_raw.webm', autoDownload = true) {
    return new Promise((resolve) => {
      if (!this.isRecording || !this.mediaRecorder) {
        resolve(null);
        return;
      }

      this.mediaRecorder.onstop = () => {
        this.isRecording = false;
        const blob = new Blob(this.chunks, { type: this.mimeType });
        const url = URL.createObjectURL(blob);

        if (autoDownload) {
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
        }

        window.__REEL_RESULT__ = {
          filename,
          url,
          size: blob.size,
          mimeType: this.mimeType
        };
        resolve({ blob, url, filename });
      };

      this.mediaRecorder.stop();
    });
  }
}
