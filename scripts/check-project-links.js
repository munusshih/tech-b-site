// Access restrictions and temporary outages are advisory. They must never erase work.
import { readFileSync } from "node:fs";
import { projectLink } from "../src/lib/project-links.ts";
const load = (filename) => JSON.parse(readFileSync(filename, "utf8"));
const targets = new Map();
const config = load("src/course-config.json");
for (const row of load(`src/data/${config.activeYear}/student-data.json`)) {
  for (const url of row.linkToWorks?.length
    ? row.linkToWorks
    : [row.linkToWork]) {
    if (!url) continue;
    // Check the published destination, keeping unresolved submissions in the report.
    const href = projectLink(url, row).href ?? url;
    targets.set(href, row.studentId + " / " + row.assignmentTitle);
  }
}

let failures = 0;
const queue = Array.from(targets);
async function check() {
  while (queue.length) {
    const [value, label] = queue.pop();
    let reason;
    try {
      const url = new URL(value);
      // Only contact public project providers. Do not follow arbitrary student-supplied redirects.
      if (
        url.protocol !== "https:" ||
        url.port ||
        !/(^|\.)(github\.io|vercel\.app|netlify\.app|chatgpt\.site|oneapp\.dev|editor\.p5js\.org|drive\.google\.com|docs\.google\.com|figma\.com|miro\.com|app\.milanote\.com|henrich\.fas\.harvard\.edu)$/.test(
          url.hostname,
        )
      )
        continue;
      const response = await fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(10000),
      });
      await response.body?.cancel();
      if (response.status === 404 || response.status === 410)
        reason = "missing project";
      else if (
        response.status === 401 ||
        response.headers
          .get("location")
          ?.startsWith("https://accounts.google.com/")
      )
        reason = "sign-in required";
      else if (url.hostname === "editor.p5js.org" && url.pathname === "/")
        reason = "editor URL without a sketch";
      else if (response.status >= 500) reason = "server unavailable";
    } catch {
      reason = "could not verify";
    }
    if (reason) {
      failures++;
      console.warn(
        "::warning::" + (label + " / " + reason).replace(/[\r\n%]/g, " "),
      );
    }
  }
}
await Promise.all(Array.from({ length: 4 }, check));
console.log(
  `${targets.size} distinct project links, ${failures} need review. Access checks are advisory.`,
);
