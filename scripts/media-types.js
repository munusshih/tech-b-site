// Detect file type from buffer content (magic numbers/signatures)
export function detectFileTypeFromBuffer(buffer) {
  // Check first few bytes for file signatures
  const firstBytes = buffer.slice(0, 20);
  if (
    /^\s*<(?:!doctype\s+html|html)\b/i.test(buffer.subarray(0, 200).toString())
  )
    return null;

  // Image formats
  if (firstBytes[0] === 0xff && firstBytes[1] === 0xd8) return ".jpg"; // JPEG
  if (
    firstBytes[0] === 0x89 &&
    firstBytes[1] === 0x50 &&
    firstBytes[2] === 0x4e &&
    firstBytes[3] === 0x47
  )
    return ".png"; // PNG
  if (
    firstBytes[0] === 0x47 &&
    firstBytes[1] === 0x49 &&
    firstBytes[2] === 0x46
  )
    return ".gif"; // GIF
  if (
    firstBytes.slice(0, 4).toString() === "RIFF" &&
    firstBytes.slice(8, 12).toString() === "WEBP"
  )
    return ".webp"; // WebP

  if (firstBytes.subarray(0, 4).toString("hex") === "1a45dfa3") return ".webm";
  if (firstBytes.slice(4, 8).toString() === "ftyp") {
    const brand = firstBytes.slice(8, 12).toString().toLowerCase();
    if (brand === "avif" || brand === "avis") return ".avif";
    if (
      ["heic", "heix", "hevc", "heim", "heis", "mif1", "msf1"].includes(brand)
    )
      return ".heic";
  }

  // SVG (text-based, check for SVG tag)
  const textStart = buffer.slice(0, 100).toString("utf8").toLowerCase();
  if (
    textStart.includes("<svg") ||
    (textStart.includes("<?xml") && textStart.includes("svg"))
  )
    return ".svg";

  // Video formats
  if (firstBytes.slice(4, 8).toString() === "ftyp") {
    const brand = firstBytes.slice(8, 12).toString();
    if (
      brand.includes("mp4") ||
      brand.includes("isom") ||
      ["iso2", "avc1", "M4V ", "MSNV"].includes(brand)
    )
      return ".mp4";
    if (brand.includes("qt")) return ".mov";
  }

  // PDF
  if (firstBytes.slice(0, 4).toString() === "%PDF") return ".pdf";

  // ZIP/compressed files
  if (firstBytes[0] === 0x50 && firstBytes[1] === 0x4b) return ".zip";

  // Default to null if we can't detect
  return null;
}
