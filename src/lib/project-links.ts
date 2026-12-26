// Keep the submitted URL in the snapshot so a future sync cannot undo a verified repair.
export function projectLink(url: string) {
  if (/^https?:\/\/(drive|docs)\.google\.com\//.test(url))
    return { href: url, label: "Open in Google Drive (may require sign-in)" };
  return { href: url, label: "" };
}
