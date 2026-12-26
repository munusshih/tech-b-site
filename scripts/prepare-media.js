import { execFileSync } from "node:child_process";
import { existsSync, renameSync, rmSync, statSync } from "node:fs";
import sharp from "sharp";
import { validFile, workFiles } from "./work-files.js";

const check = process.argv.includes("--check");
const failures = [];
let generated = 0;

function ffmpeg(input, output, options) {
  const temporary = output.replace(/(\.[^.]+)$/, ".partial$1");
  try {
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-y",
      "-i",
      input,
      ...options,
      temporary,
    ]);
    renameSync(temporary, output);
  } finally {
    rmSync(temporary, { force: true });
  }
}

async function prepare(output, create) {
  if (existsSync(output) && statSync(output).size) return;
  if (check) throw new Error("Missing " + output);
  await create();
  generated++;
}

const paths = workFiles();
for (const url of paths) {
  const input = "public" + url;
  try {
    if (!validFile(input)) throw new Error("Invalid file " + url);
    if (/\.(mp4|mov|webm)$/i.test(input)) {
      const playable = /\.mov$/i.test(input) ? input + ".play.mp4" : input;
      if (playable !== input) {
        await prepare(playable, () =>
          ffmpeg(input, playable, [
            "-vf",
            "scale=1280:1280:force_original_aspect_ratio=decrease:force_divisible_by=2",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "22",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-movflags",
            "+faststart",
          ]),
        );
      }
      await prepare(input + ".poster.jpg", () =>
        ffmpeg(playable, input + ".poster.jpg", [
          "-frames:v",
          "1",
          "-vf",
          "scale=900:900:force_original_aspect_ratio=decrease",
          "-c:v",
          "mjpeg",
          "-q:v",
          "4",
        ]),
      );
    }
    if (/\.(jpg|jpeg|png|webp|avif)$/i.test(input)) {
      await prepare(input + ".preview.webp", () =>
        sharp(input)
          .rotate()
          .resize({
            width: 1080,
            height: 1080,
            fit: "inside",
            withoutEnlargement: true,
          })
          .webp({ quality: 80, effort: 3 })
          .toFile(input + ".preview.webp"),
      );
    }
  } catch (error) {
    failures.push(error.message);
  }
}
console.log(
  `Checked ${paths.size} originals. Generated ${generated} previews or video variants.`,
);
if (failures.length) {
  console.error(failures.join("\n"));
  process.exitCode = 1;
}
