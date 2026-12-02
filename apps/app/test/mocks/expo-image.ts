/** expo-image-picker and expo-image-manipulator in tests: nothing is picked. */
export async function launchImageLibraryAsync() {
  return { canceled: true, assets: [] };
}
export async function manipulateAsync() {
  return { uri: '', width: 0, height: 0, base64: '' };
}
export const SaveFormat = { JPEG: 'jpeg', PNG: 'png', WEBP: 'webp' } as const;
