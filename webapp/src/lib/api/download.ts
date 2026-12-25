import { api } from "./client";

/** Hands a blob to the browser as a file with this name. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/**
 * Downloads a file that needs the signed-in session (a link cannot carry it): the call goes through the api
 * client, so it has the token and the store's host, and the answer is saved under `filename`.
 */
export async function downloadFile(path: string, filename: string): Promise<void> {
  saveBlob(await api.get(path).blob(), filename);
}
