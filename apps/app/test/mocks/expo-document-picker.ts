/** expo-document-picker in tests: nothing is chosen (the web path uses a file input instead). */
export async function getDocumentAsync() {
  return { canceled: true, assets: null };
}
