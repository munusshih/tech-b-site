#!/usr/bin/env node

import { promises as fs } from "fs";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "fs";
import path from "path";
import { generateStudentMapping } from "./student-mapping.js";
import { loadCourseConfig, projectRoot } from "./course-config.js";
import { fetchOpenSheetRows } from "./opensheet.js";
import { Buffer } from "buffer";
import sharp from "sharp";

import { detectFileTypeFromBuffer } from "./media-types.js";
import { validFile } from "./work-files.js";

// -----------------------------------------------------------------------------
// Utilities: Extract and normalize http/https links from messy text
// -----------------------------------------------------------------------------
function extractHttpLinks(raw) {
  const text = String(raw || "").trim();
  if (!text) return { links: [], rawText: "" };

  // Quick fix for accidental double protocol
  const normalized = text.replace(/\b(https?:\/\/)(?=https?:\/\/)/gi, "");

  // Match URLs, avoiding spaces, quotes, brackets, etc.
  const urlRegex = /https?:\/\/[^\s<>"')]+/gi;
  const matches = normalized.match(urlRegex) || [];

  // Clean trailing punctuation or mismatched parens
  const cleaned = matches
    .map((u) => u.replace(/[).,]*$/, ""))
    .map((u) => u.replace(/^https?:\/\/(https?:\/\/)/i, "http://")) // collapse protocol duplication
    .map((u) => u.replace(/^http:\/\/(https?:\/\/)/i, "$1"));

  // Deduplicate while preserving order
  const seen = new Set();
  const links = [];
  for (const u of cleaned) {
    if (!seen.has(u)) {
      seen.add(u);
      links.push(u);
    }
  }

  return { links, rawText: text };
}

function firstValue(row, headers) {
  for (const header of headers) {
    const value = row?.[header];
    if (value !== undefined && value !== null && String(value).trim()) {
      return String(value).trim();
    }
  }
  return "";
}

function getSubmissionYear(timestamp) {
  const match = String(timestamp || "").match(/\b(?:19|20)\d{2}\b/);
  return match ? Number(match[0]) : null;
}

function emailIdentifier(email) {
  return String(email || "student")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

// Helper functions for Google Drive file processing
function extractGoogleDriveFileId(url) {
  if (!/^https?:\/\/drive\.google\.com\//i.test(url)) return null;
  const patterns = [
    /\/file\/d\/([a-zA-Z0-9-_]+)/,
    /[?&]id=([a-zA-Z0-9-_]+)/,
    /\/open\?id=([a-zA-Z0-9-_]+)/,
  ];

  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match) return match[1];
  }
  return null;
}

function getGoogleDriveThumbnailUrl(fileId) {
  // Use Google Drive's thumbnail API which is more reliable for images
  return `https://drive.google.com/thumbnail?id=${fileId}&sz=w800`;
}

function getGoogleDriveEmbedUrl(fileId) {
  // Use Google Drive's embed URL for displaying files
  return `https://drive.google.com/file/d/${fileId}/preview`;
}

// Only cache the actual file. A Drive preview can be a still image of a video or PDF.
async function downloadFile(fileId, directory, fetchFn) {
  const response = await fetchFn(
    `https://drive.google.com/uc?export=download&id=${fileId}`,
    { signal: AbortSignal.timeout(60000) },
  );
  if (!response.ok || response.headers.get("content-type")?.includes("text/html"))
    throw new Error("Drive returned an error page");
  const bytes = Buffer.from(await response.arrayBuffer());
  const ext = detectFileTypeFromBuffer(bytes);
  if (!ext) throw new Error("Unsupported upload");
  const filename = "drive-" + fileId + (ext === ".heic" ? ".jpg" : ext);
  const target = path.join(directory, filename);
  const staging = target + ".partial";
  try {
    if (ext === ".heic") await sharp(bytes).rotate().jpeg({ quality: 90 }).toFile(staging);
    else await fs.writeFile(staging, bytes);
    await fs.rename(staging, target);
  } finally {
    await fs.rm(staging, { force: true });
  }
  return filename;
}

// A response can be resubmitted or reordered. Only an exact Drive ID owns a cache entry.
function previousUploads(rows, publicBase) {
  const names = new Map();
  const claimed = new Map();
  for (const row of rows) {
    for (const file of row.processedFiles ?? []) {
      if (!file.fileId || !file.local || path.posix.dirname(file.local) !== publicBase) continue;
      if (claimed.has(file.local) && claimed.get(file.local) !== file.fileId) {
        throw new Error("Ambiguous saved upload: " + file.local);
      }
      claimed.set(file.local, file.fileId);
      names.set(file.fileId, path.basename(file.local));
    }
  }
  return names;
}

async function processStudentFiles(
  studentData,
  fetchFn,
  downloadsDir,
  publicBase,
  previous = [],
) {
  const saved = previousUploads(previous, publicBase);
  // Ensure downloads directory exists
  if (!existsSync(downloadsDir)) {
    mkdirSync(downloadsDir, { recursive: true });
  }

  let totalFiles = 0;
  let downloadedFiles = 0;
  let skippedFiles = 0;

  process.stdout.write(
    `\n🔍 Processing files for ${studentData.length} entries...\n`,
  );

  for (let entryIndex = 0; entryIndex < studentData.length; entryIndex++) {
    const entry = studentData[entryIndex];

    if (!entry.uploadedFiles || !entry.uploadedFiles.trim()) continue;

    process.stdout.write(
      `\n📝 [${entryIndex + 1}/${studentData.length}] ${entry.studentId} - ${entry.assignmentTitle}\n`,
    );

    // Split multiple URLs (comma-separated)
    const urls = entry.uploadedFiles
      .split(",")
      .map((url) => url.trim())
      .filter((url) => url);
    const localFilePaths = [];
    const processedUrls = [];

    for (let i = 0; i < urls.length; i++) {
      const url = urls[i];
      const fileId = extractGoogleDriveFileId(url);

      if (!fileId) {
        // Keep original URL if we can't extract file ID
        localFilePaths.push(url);
        processedUrls.push({ original: url, local: null });
        continue;
      }

      totalFiles++;

      let filename = saved.get(fileId);
      if (filename && validFile(path.join(downloadsDir, filename))) {
        skippedFiles++;
      } else {
        try {
          filename = await downloadFile(fileId, downloadsDir, fetchFn);
          downloadedFiles++;
        } catch (error) {
          filename = null;
          console.warn(`Unable to save file ${i + 1}: ${error.message}`);
        }
      }
      if (filename) saved.set(fileId, filename);
      const local = filename ? `${publicBase}/${filename}` : null;
      localFilePaths.push(local || getGoogleDriveThumbnailUrl(fileId));

      // Also store processed URLs for flexibility
      const embedUrl = getGoogleDriveEmbedUrl(fileId);
      const thumbnailUrl = getGoogleDriveThumbnailUrl(fileId);
      processedUrls.push({
        original: url,
        fileId,
        thumbnail: thumbnailUrl,
        embed: embedUrl,
        local,
      });
    }

    // Replace uploadedFiles with local file paths
    if (localFilePaths.length > 0) {
      entry.uploadedFiles = localFilePaths.join(", ");
    }

    // Also keep processed URLs for advanced display options
    if (processedUrls.length > 0) {
      entry.processedFiles = processedUrls;
    }
  }

  process.stdout.write(`\n📊 File Processing Summary:\n`);
  process.stdout.write(`   Total files found: ${totalFiles}\n`);
  process.stdout.write(`   Downloaded: ${downloadedFiles}\n`);
  process.stdout.write(`   Cached (skipped): ${skippedFiles}\n`);
  process.stdout.write(
    `   Failed/Fallback: ${totalFiles - downloadedFiles - skippedFiles}\n\n`,
  );

  return studentData;
}

async function fetchStudentData() {
  let outputFile;

  try {
    const { activeYear, yearConfig } = loadCourseConfig();
    const sheet = yearConfig.sheets.assignments;
    if (!sheet.id.trim() || !sheet.name.trim()) {
      console.log(
        `Skipped assignment sync: ${activeYear} has no assignment sheet ID/name configured.`,
      );
      return { skipped: true, year: activeYear };
    }
    const apiUrl = `https://opensheet.elk.sh/${sheet.id}/${encodeURIComponent(sheet.name)}`;
    const outputDir = path.join(projectRoot, "src/data", String(activeYear));
    outputFile = path.join(outputDir, "student-data.json");
    const downloadsDir = path.join(
      projectRoot,
      "public/student-files",
      String(activeYear),
    );
    const publicBase = `/student-files/${activeYear}`;

    console.log(`Fetching ${activeYear} student data from Google Sheet...`);
    console.log(`API URL: ${apiUrl}`);

    // Generate student mapping from the source of truth (config.ts)
    const studentEmailToId = generateStudentMapping();
    console.log(
      `Generated mapping for ${Object.keys(studentEmailToId).length} students`,
    );
    const responseOnlyCohort = Object.keys(studentEmailToId).length === 0;

    // Use dynamic import for node-fetch in Node.js environment
    let fetchFn;
    if (typeof fetch === "undefined") {
      const nodeFetch = await import("node-fetch");
      fetchFn = nodeFetch.default;
    } else {
      fetchFn = fetch;
    }

    const data = await fetchOpenSheetRows(fetchFn, apiUrl);
    console.log(`Fetched ${data.length} rows from the sheet`);

    const validRows = data
      .filter((row) => {
        return (
          row.Timestamp &&
          row["Email Address"] &&
          row["Which assignment is this for?"]
        );
      })
      .filter((row) => getSubmissionYear(row.Timestamp) === activeYear);

    console.log(
      `Using ${validRows.length} rows submitted in ${activeYear}; excluded ${data.length - validRows.length} other or invalid rows`,
    );

    // Tech B uses a generic online-work label rather than Tech A's sketch label.
    if (!validRows.length && existsSync(outputFile) && JSON.parse(readFileSync(outputFile, "utf8")).length)
      throw new Error("Refusing to replace saved student work with an empty response");

    const studentData = validRows.map((row) => {
      const email = String(row["Email Address"]).trim().toLowerCase();
      const studentId = studentEmailToId[email] || emailIdentifier(email);

      // Parse links from the freeform field
      const rawLink = firstValue(row, [
        "Link to Online Work (URL)",
        "Link to Online Work (Sketch URL)",
        "Link to Online Work (p5 sketch link)",
      ]);
      const { links: parsedLinks, rawText: linkRaw } =
        extractHttpLinks(rawLink);

      return {
        timestamp: row.Timestamp,
        studentEmail: email,
        studentId: studentId, // Add studentId for portfolio pages
        assignmentTitle: row["Which assignment is this for?"],
        // Assignment submission data
        projectDescription: row["Project Description (max 500 words)"] || "",
        credit:
          row[
            "Credit (List out collaborators, tutorials, libraries, references, AI agents used)"
          ] || "",
        uploadedFiles: row["Upload Your Work"] || "",
        // Keep backward compatible single link while adding an array and raw field
        linkToWork: parsedLinks[0] || linkRaw || "",
        linkToWorks: parsedLinks.length ? parsedLinks : undefined,
        linkToWorkRaw: linkRaw,
        certification: firstValue(row, [
          "I certify that this submission is my own work and adheres to the course's academic integrity and open source policy.",
          "I certify that this submission is my own work and adheres to the course's academic integrity and open",
        ]),
        // Weekly response data
        weeklyResponse:
          row[
            "What did you learn this week or what questions do you have? (this part will go on the site)"
          ] || "",
        teacherFeedback: row["Teacher Feedback"] || "",
      };
    });

    console.log(`Processed ${studentData.length} valid entries`);

    const publishableStudentData = responseOnlyCohort
      ? studentData.map(
          ({
            timestamp,
            studentEmail,
            studentId,
            assignmentTitle,
            weeklyResponse,
            teacherFeedback,
          }) => ({
            timestamp,
            studentEmail,
            studentId,
            assignmentTitle,
            weeklyResponse,
            teacherFeedback,
          }),
        )
      : studentData;

    // Response-only cohorts publish weekly reflections without copying private
    // assignment materials into the public site.
    const studentDataWithFiles = responseOnlyCohort
      ? publishableStudentData
      : await processStudentFiles(
          publishableStudentData,
          fetchFn,
          downloadsDir,
          publicBase,
          existsSync(outputFile) ? JSON.parse(readFileSync(outputFile, "utf8")) : [],
        );

    // Ensure output directory exists
    if (!existsSync(outputDir)) {
      mkdirSync(outputDir, { recursive: true });
    }

    // Save the data with updated file paths
    writeFileSync(
      outputFile,
      `${JSON.stringify(studentDataWithFiles, null, 2)}\n`,
    );
    console.log(`Saved student data to ${outputFile}`);

    // Group by student for summary
    const groupedByStudent = studentDataWithFiles.reduce((acc, entry) => {
      const email = entry.studentEmail;
      if (!acc[email]) acc[email] = [];
      acc[email].push(entry);
      return acc;
    }, {});

    // Print summary
    console.log("\n=== Summary ===");
    console.log(`Total entries: ${studentDataWithFiles.length}`);
    console.log("Entries by student:");
    Object.entries(groupedByStudent).forEach(([studentEmail, entries]) => {
      console.log(`  ${studentEmail}: ${entries.length} entries`);
    });

    console.log("✅ Student data fetched successfully!");
    return {
      skipped: false,
      year: activeYear,
      count: studentDataWithFiles.length,
    };
  } catch (error) {
    if (process.env.VERCEL && outputFile && existsSync(outputFile)) {
      console.warn(
        `⚠️ Assignment sync unavailable after retries (${error.message}). Building with the committed student-data snapshot.`,
      );
      return { skipped: true, stale: true, error };
    }

    console.error("❌ Error fetching student data:", error);
    process.exitCode = 1;
    return { error };
  }
}

// Main execution (ES module style)
if (import.meta.url === `file://${process.argv[1]}`) {
  await fetchStudentData();
}

// Export the function for potential use as a module
export { fetchStudentData, processStudentFiles };
