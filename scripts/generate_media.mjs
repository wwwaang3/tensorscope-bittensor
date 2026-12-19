import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";

const CHROME_BIN = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const SCRATCH_DIR = "/Users/wang/.gemini/antigravity/brain/f352ba10-8379-47c1-87a2-ec992bde0832/scratch";
const MEDIA_DIR = path.resolve("docs/media");
const WORK_DIR = path.join(SCRATCH_DIR, "tensorscope_video_work");
fs.mkdirSync(MEDIA_DIR, { recursive: true });
fs.mkdirSync(WORK_DIR, { recursive: true });

// 1. Render crisp 512x512 logo PNG via headless Chrome from inline SVG
const logoSvg = `<!doctype html><html><body style="margin:0;background:#090c10;display:flex;align-items:center;justify-content:center;width:512px;height:512px;">
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="g1" cx="30%" cy="28%" r="75%">
      <stop offset="0%" stop-color="#00e5b0" stop-opacity="0.32"/>
      <stop offset="55%" stop-color="#0d2f2b" stop-opacity="0.95"/>
      <stop offset="100%" stop-color="#090c10"/>
    </radialGradient>
    <linearGradient id="g2" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#00e5b0"/>
      <stop offset="100%" stop-color="#38bdf8"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="96" fill="url(#g1)"/>
  <rect x="20" y="20" width="472" height="472" rx="80" fill="none" stroke="url(#g2)" stroke-width="6" stroke-opacity="0.65"/>
  <g stroke="#00e5b0" stroke-opacity="0.18" stroke-width="2">
    <circle cx="256" cy="256" r="145" fill="none"/>
    <circle cx="256" cy="256" r="185" fill="none" stroke-dasharray="10 10"/>
    <line x1="60" y1="256" x2="452" y2="256"/>
    <line x1="256" y1="60" x2="256" y2="452"/>
  </g>
  <text x="256" y="330" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-weight="800" font-size="250" fill="url(#g2)">τ</text>
  <circle cx="380" cy="140" r="18" fill="#00e5b0"/>
  <circle cx="132" cy="372" r="12" fill="#38bdf8"/>
  <circle cx="390" cy="360" r="9" fill="#00e5b0" fill-opacity="0.7"/>
</svg></body></html>`;

const logoHtml = path.join(WORK_DIR, "logo.html");
fs.writeFileSync(logoHtml, logoSvg);
const logoScratch = path.join(SCRATCH_DIR, "tensorscope_logo_512.png");
execFileSync(CHROME_BIN, [
  "--headless=new", "--disable-gpu", "--hide-scrollbars",
  "--window-size=512,512", `--screenshot=${logoScratch}`,
  `file://${logoHtml}`
]);
fs.copyFileSync(logoScratch, path.join(MEDIA_DIR, "logo.png"));
console.log("Logo saved:", logoScratch, fs.statSync(logoScratch).size, "bytes");

// 2. Render title slide PNG (1280x720)
const titleHtml = `<!doctype html><html><body style="margin:0;width:1280px;height:720px;background:radial-gradient(circle at 20% 20%,#0d2e28 0%,#090c10 55%,#06080b 100%);color:#eef2f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;display:flex;flex-direction:column;justify-content:center;padding:88px 96px;box-sizing:border-box;border:2px solid #1e2733;">
  <div style="display:inline-flex;align-items:center;gap:12px;margin-bottom:26px;">
    <span style="padding:7px 14px;border-radius:6px;background:rgba(0,229,176,0.14);border:1px solid rgba(0,229,176,0.45);color:#00e5b0;font-family:monospace;font-size:18px;font-weight:700;">2026 BITTENSOR GLOBAL HACKATHON</span>
    <span style="padding:7px 14px;border-radius:6px;background:rgba(56,189,248,0.14);border:1px solid rgba(56,189,248,0.4);color:#38bdf8;font-family:monospace;font-size:18px;font-weight:700;">TRACK 2 · DEV TOOLS &amp; INFRA</span>
  </div>
  <div style="font-size:84px;font-weight:800;letter-spacing:-0.03em;line-height:1.05;margin-bottom:20px;">
    <span style="color:#00e5b0;">τ</span> TensorScope
  </div>
  <div style="font-size:30px;color:#9aa7b8;line-height:1.35;max-width:980px;margin-bottom:44px;">
    Zero-dependency TypeScript SCALE SDK, live Finney &amp; Testnet dTAO AMM + Metagraph Debugger, and deterministic Yuma Consensus Anti-Gaming Lab.
  </div>
  <div style="display:flex;gap:28px;font-family:monospace;font-size:19px;color:#cdd9e5;">
    <div style="padding:14px 20px;border:1px solid #1e2733;border-radius:10px;background:#11161d;"><span style="color:#00e5b0;font-weight:700;">0</span> Polkadot.js Deps</div>
    <div style="padding:14px 20px;border:1px solid #1e2733;border-radius:10px;background:#11161d;"><span style="color:#38bdf8;font-weight:700;">141</span> Finney + <span style="color:#38bdf8;font-weight:700;">745</span> Testnet SN</div>
    <div style="padding:14px 20px;border:1px solid #1e2733;border-radius:10px;background:#11161d;"><span style="color:#00e5b0;font-weight:700;">100%</span> Byte-Exact SCALE</div>
  </div>
  <div style="margin-top:46px;font-family:monospace;font-size:17px;color:#6c798c;">
    https://wwwaang3.github.io/tensorscope-bittensor/  ·  MIT Open Source  ·  @wwwaang3
  </div>
</body></html>`;
const titleHtmlPath = path.join(WORK_DIR, "title.html");
fs.writeFileSync(titleHtmlPath, titleHtml);
const titlePng = path.join(WORK_DIR, "00-title.png");
execFileSync(CHROME_BIN, [
  "--headless=new", "--disable-gpu", "--hide-scrollbars",
  "--window-size=1280,720", `--screenshot=${titlePng}`,
  `file://${titleHtmlPath}`
]);

// 3. Generate narrated audio segments with macOS `say`
const segments = [
  {
    id: "01",
    img: titlePng,
    text: "Introducing TensorScope, built for the 2026 Bittensor Global Hackathon, Track 2: Developer Tools and Infrastructure. TensorScope eliminates heavy Polkadot and Python boilerplate with a zero-dependency TypeScript SCALE SDK running directly in the browser and Node."
  },
  {
    id: "02",
    img: path.join(MEDIA_DIR, "01-dtao-explorer.jpg"),
    text: "On the dynamic TAO explorer tab, TensorScope decodes live Finney Mainnet and Testnet subnet data directly from Subtensor state calls with zero trailing bytes. Developers inspect 141 mainnet subnets, spot prices, reserves, and simulate exact constant-product AMM slippage."
  },
  {
    id: "03",
    img: path.join(MEDIA_DIR, "02-metagraph-debugger.jpg"),
    text: "In the Metagraph and Axon debugger, switch to any subnet such as Subnet 1 or Subnet 64 to decode all 256 neurons, verified S S 58 keys, validator permits, public serving axons, Gini inequality, and H H I concentration, with one-click JSON export."
  },
  {
    id: "04",
    img: path.join(MEDIA_DIR, "03-yuma-lab.jpg"),
    text: "The Yuma Anti-Gaming Lab lets subnet authors stress-test incentive mechanisms before mainnet launch. Compare honest baselines against colluding cartels, lagging weight copiers, and sybil floods while tuning kappa and bond alpha in real time."
  },
  {
    id: "05",
    img: path.join(MEDIA_DIR, "04-scale-sdk.jpg"),
    text: "Finally, execute live Subtensor SCALE RPC calls straight from your browser, copy TypeScript SDK snippets, or run node cli tensorscope verify to validate both Finney and Testnet end to end. Fully open source under the MIT license."
  }
];

const clipPaths = [];
for (const seg of segments) {
  const aiff = path.join(WORK_DIR, `seg_${seg.id}.aiff`);
  const mp4 = path.join(WORK_DIR, `seg_${seg.id}.mp4`);
  execFileSync("say", ["-v", "Daniel", "-r", "180", "-o", aiff, seg.text]);
  const durStr = execFileSync("ffprobe", [
    "-v", "error", "-show_entries", "format=duration",
    "-of", "default=noprint_wrappers=1:nokey=1", aiff
  ], { encoding: "utf8" }).trim();
  const dur = (parseFloat(durStr) + 0.55).toFixed(2);
  if (parseFloat(durStr) < 8) {
    throw new Error(`Segment ${seg.id} audio too short (${durStr}s) — TTS truncated!`);
  }
  execFileSync("ffmpeg", [
    "-y", "-loop", "1", "-i", seg.img, "-i", aiff,
    "-t", dur,
    "-vf", "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,format=yuv420p",
    "-c:v", "libx264", "-preset", "medium", "-crf", "26", "-r", "24",
    "-c:a", "aac", "-b:a", "96k", "-ar", "44100", "-ac", "1",
    "-shortest", mp4
  ], { stdio: "ignore" });
  clipPaths.push(mp4);
  console.log(`Segment ${seg.id} built: ${dur}s (${fs.statSync(mp4).size} bytes)`);
}

const concatList = path.join(WORK_DIR, "concat.txt");
fs.writeFileSync(concatList, clipPaths.map((p) => `file '${p}'`).join("\n"));
const finalMp4 = path.join(MEDIA_DIR, "tensorscope_demo.mp4");
execFileSync("ffmpeg", [
  "-y", "-f", "concat", "-safe", "0", "-i", concatList,
  "-c", "copy", "-movflags", "+faststart", finalMp4
], { stdio: "ignore" });

const probe = execFileSync("ffprobe", [
  "-v", "error", "-show_entries", "format=duration,size:stream=codec_name,width,height",
  "-of", "json", finalMp4
], { encoding: "utf8" });
console.log("FINAL VIDEO:", finalMp4);
console.log(probe);
