import type { StudentDataEntry } from "./year-data";

// Keep the submitted URL in the snapshot so a future sync cannot undo a verified repair.
// Match the original submission and URL so resubmissions and corrected links pass through.
export function projectLink(url: string, entry: StudentDataEntry) {
  if (
    entry.studentId === "zoe-liu" &&
    entry.timestamp === "8/30/2026 23:13:28" &&
    url ===
      "https://www.researchgate.net/publication/353451705_Magic_and_empiricism_in_early_Chinese_rainmaking_--_A_cultural_evolutionary_analysis"
  )
    return {
      href: "https://henrich.fas.harvard.edu/publications/magic-and-empiricism-early-chinese-rainmaking",
      label: "Magic and Empiricism in Early Chinese Rainmaking (Harvard)",
    };

  if (/^https?:\/\/(drive|docs)\.google\.com\//.test(url))
    return { href: url, label: "Open in Google Drive (may require sign-in)" };
  return { href: url, label: "" };
}
