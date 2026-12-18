/** A video's length read in the browser (the web picker's own figure is not in milliseconds); 0 when it can't be read. */
export function secondsOf(blob: Blob): Promise<number> {
  if (typeof document === 'undefined') return Promise.resolve(0);
  return new Promise((done) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(blob);
    let finished = false;
    const end = (n: number) => {
      if (finished) return;
      finished = true;
      URL.revokeObjectURL(url);
      done(Number.isFinite(n) ? n : 0);
    };
    v.preload = 'metadata';
    v.muted = true;
    // Recordings made in browsers often carry no length (Infinity) until the player seeks to the end.
    v.onloadedmetadata = () => {
      if (Number.isFinite(v.duration)) return end(v.duration);
      v.ondurationchange = () => Number.isFinite(v.duration) && end(v.duration);
      v.currentTime = 1e7;
    };
    v.onerror = () => end(0);
    setTimeout(() => end(Number.isFinite(v.duration) ? v.duration : 0), 5000);
    v.src = url;
  });
}

/**
 * A video's shape (width over height) read on the device, so the post screen can say which section it goes to
 * (NEW UPDATE, owner 2026-12-18: Glints for upright and square videos, Watch for wide ones); null when it can't be read.
 */
export function aspectOf(blob: Blob): Promise<number | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  return new Promise((done) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(blob);
    let finished = false;
    const end = (n: number | null) => {
      if (finished) return;
      finished = true;
      URL.revokeObjectURL(url);
      done(n);
    };
    v.preload = 'metadata';
    v.muted = true;
    v.onloadedmetadata = () => end(v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : null);
    v.onerror = () => end(null);
    setTimeout(() => end(null), 5000);
    v.src = url;
  });
}
