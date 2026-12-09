// Saves text as a file from the page: the calendar's ICS and the report's CSV.

const BLOB_LIFETIME_MS = 60_000;

export function downloadText(text: string, fileName: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  // iPhone Safari reads the file after the click returns: revoking at once can leave it empty.
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, BLOB_LIFETIME_MS);
}
