/** The browser's download of `file`, as a click on a temporary link. */
export function downloadFile(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Whether this browser can hand `file` to the system share sheet. */
export const canShareFile = (file: File) => typeof navigator.canShare === "function" && typeof navigator.share === "function" && navigator.canShare({ files: [file] });

/**
 * The iOS ShareLink: the share sheet where the browser has one for files, else a download.
 * Closing the sheet is not an error.
 */
export async function shareFile(file: File): Promise<void> {
  if (!canShareFile(file)) return downloadFile(file);
  try {
    await navigator.share({ files: [file], title: file.name });
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "AbortError")) throw error;
  }
}

/**
 * Shares a file built after the tap. A browser that no longer counts the tap as the user's
 * go-ahead refuses the share sheet, so the file downloads instead.
 */
export async function shareBuiltFile(file: File): Promise<void> {
  try {
    await shareFile(file);
  } catch {
    downloadFile(file);
  }
}
