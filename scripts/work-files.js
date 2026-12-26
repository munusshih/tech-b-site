import {
  readFileSync,
  readdirSync,
  openSync,
  readSync,
  closeSync,
} from "node:fs";
import { detectFileTypeFromBuffer } from "./media-types.js";

export function workFiles() {
  const paths = new Set();
  for (const year of readdirSync("src/data").filter((y) => /^\d{4}$/.test(y))) {
    const rows = JSON.parse(
      readFileSync(`src/data/${year}/student-data.json`, "utf8"),
    );
    const owners = new Map();
    for (const row of rows) {
      for (const file of row.processedFiles ?? []) {
        if (!file.local) {
          console.warn(
            `External upload only: ${row.studentId} / ${row.assignmentTitle}`,
          );
          continue;
        }
        if (
          !file.local.startsWith("/student-files/") ||
          file.local.includes("..")
        )
          throw new Error("Unsafe upload path");
        const owner = file.fileId || file.original;
        if (owners.has(file.local) && owners.get(file.local) !== owner)
          throw new Error("Multiple uploads use " + file.local);
        owners.set(file.local, owner);
        paths.add(file.local);
      }
    }
  }
  return paths;
}

export function validFile(filename) {
  let fd;
  try {
    fd = openSync(filename, "r");
    const bytes = Buffer.alloc(512);
    const length = readSync(fd, bytes, 0, bytes.length, 0);
    const ext = detectFileTypeFromBuffer(bytes.subarray(0, length));
    return (
      !!ext &&
      filename
        .toLowerCase()
        .replace(/\.jpe?g$/, ".jpg")
        .endsWith(ext)
    );
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
