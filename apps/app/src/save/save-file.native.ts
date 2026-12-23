import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/** Saves a file on phones: fetched into the app's own cache, then handed to the phone's share sheet to keep or open. */
export async function saveFile(o: { url: string; name: string; headers?: Record<string, string> }): Promise<'started' | 'failed'> {
  try {
    const dir = new Directory(Paths.cache, 'yuh_market');
    // The last file handed over goes before the next one comes, so the cache never holds more than one.
    if (dir.exists) dir.delete();
    dir.create();
    const to = new File(dir, o.name);
    const file = await File.downloadFileAsync(o.url, to, o.headers ? { headers: o.headers } : {});
    await Sharing.shareAsync(file.uri);
    return 'started';
  } catch {
    return 'failed';
  }
}
