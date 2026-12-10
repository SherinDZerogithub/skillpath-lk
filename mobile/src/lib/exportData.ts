import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

import * as Api from '@/api/endpoints';

/** Local date as YYYY-MM-DD (not UTC, so a late-evening export carries today's date). */
function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * GET /profile/export, write it to the cache as pretty JSON and open the share sheet so the student
 * can save it to Files or Drive, or send it.
 */
export async function downloadMyData(): Promise<void> {
  if (!FileSystem.cacheDirectory) throw new Error("This device has no storage for the file.");
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing isn't available on this device.");
  const data = await Api.exportProfile();
  const uri = `${FileSystem.cacheDirectory}skillpath-data-${localDate()}.json`;
  await FileSystem.writeAsStringAsync(uri, JSON.stringify(data, null, 2), { encoding: FileSystem.EncodingType.UTF8 });
  await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: 'Save or send your SkillPath data', UTI: 'public.json' });
}
