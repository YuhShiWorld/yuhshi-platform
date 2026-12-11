/**
 * Choosing a file in a browser (registers/media.v1.json): a hidden file input with the register's filter. With
 * `capture`, phones open their own camera or sound recorder app instead of the files list. Resolves null when the
 * person closes the chooser; only on the web (phones use their own pickers).
 */
export function pickFileWeb(accept: string, capture?: 'user' | 'environment'): Promise<File | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    if (capture) input.setAttribute('capture', capture);
    input.style.display = 'none';
    let done = false;
    const finish = (f: File | null) => {
      if (done) return;
      done = true;
      input.remove();
      resolve(f);
    };
    input.addEventListener('change', () => finish(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => finish(null));
    document.body.appendChild(input);
    input.click();
  });
}

/**
 * Some browsers inside other apps never open a camera, recorder or file list and say nothing. If the page still has
 * the person's attention a moment after asking, `onNothing` runs so the bar can say so instead of staying silent.
 * Returns a function that stops watching (call it once something was chosen or closed).
 */
export function watchChooser(onNothing: () => void, ms = 2000): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return () => {};
  let left = false;
  const away = () => {
    left = true;
  };
  window.addEventListener('blur', away);
  document.addEventListener('visibilitychange', away);
  const timer = setTimeout(() => {
    stop();
    if (!left && document.visibilityState === 'visible' && document.hasFocus()) onNothing();
  }, ms);
  function stop() {
    clearTimeout(timer);
    window.removeEventListener('blur', away);
    document.removeEventListener('visibilitychange', away);
  }
  return stop;
}
