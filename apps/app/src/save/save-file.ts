/**
 * Saves a file from YuhShi's server to the device (what someone has from YuhMarket, or a preview). A browser downloads
 * it itself, so a large file never sits in memory; the phone apps use their own share sheet (save-file.native.ts).
 */
export async function saveFile(o: { url: string; name: string; headers?: Record<string, string> }): Promise<'started' | 'failed'> {
  const a = document.createElement('a');
  a.href = o.url;
  a.download = o.name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  return 'started';
}
