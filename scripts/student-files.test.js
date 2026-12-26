import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { processStudentFiles } from "./fetch-student-data.js";
import { validFile } from "./work-files.js";

test("reordered submissions with the same student, week and position keep separate files", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "submission-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const base = "/student-files/2026";
  const rows = (ids) =>
    ids.map((id) => ({
      studentId: "sample",
      assignmentTitle: "Week 1",
      uploadedFiles: "https://drive.google.com/open?id=" + id,
    }));
  const source = await sharp({
    create: { width: 8, height: 8, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  let calls = 0;
  const fetch = async () => {
    calls++;
    return new Response(source);
  };
  const first = await processStudentFiles(rows(["a", "b"]), fetch, dir, base);
  const second = await processStudentFiles(
    rows(["b", "a"]),
    fetch,
    dir,
    base,
    first,
  );
  assert.equal(calls, 2);
  assert.notEqual(first[0].uploadedFiles, first[1].uploadedFiles);
  assert.equal(second[0].uploadedFiles, first[1].uploadedFiles);
  const cached = path.join(dir, path.basename(second[0].uploadedFiles));
  await writeFile(cached, "<!DOCTYPE html><html>Sign in</html>");
  assert.equal(validFile(cached), false);
  await processStudentFiles(rows(["b"]), fetch, dir, base, second);
  assert.deepEqual(await readFile(cached), source);
  assert.equal(calls, 3);
  const failed = await processStudentFiles(
    rows(["c"]),
    async () => new Response("<html>Missing</html>"),
    dir,
    base,
    second,
  );
  assert.equal(failed[0].processedFiles[0].local, null);
});
