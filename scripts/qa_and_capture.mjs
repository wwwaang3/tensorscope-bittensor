import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const CHROME_BIN = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const DOCS_DIR = path.resolve("docs");
const MEDIA_DIR = path.join(DOCS_DIR, "media");
fs.mkdirSync(MEDIA_DIR, { recursive: true });

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".mp4": "video/mp4"
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || "/").split("?")[0];
      let filePath = path.join(DOCS_DIR, urlPath === "/" ? "index.html" : urlPath);
      if (!filePath.startsWith(DOCS_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(DOCS_DIR, "index.html");
      }
      const ext = path.extname(filePath);
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 1;
    this.pending = new Map();
    this.handlers = new Map();
  }
  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", (e) => reject(new Error(e.message || "WS error")), { once: true });
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data.toString());
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (p) {
          this.pending.delete(msg.id);
          msg.error ? p.reject(new Error(`${p.m}: ${msg.error.message}`)) : p.resolve(msg.result);
        }
      } else if (msg.method) {
        for (const fn of this.handlers.get(msg.method) || []) fn(msg.params);
      }
    });
  }
  on(m, fn) {
    const l = this.handlers.get(m) || [];
    l.push(fn);
    this.handlers.set(m, l);
  }
  send(m, params = {}) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, m });
      this.ws.send(JSON.stringify({ id, method: m, params }));
    });
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { server, url } = await startServer();
const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), "tensorscope-qa-"));
const chrome = spawn(
  CHROME_BIN,
  [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${tmpProfile}`,
    "--window-size=1280,720",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-gpu",
    "--lang=en-US",
    "about:blank"
  ],
  { stdio: ["ignore", "pipe", "pipe"] }
);

const consoleErrors = [];
const pageErrors = [];
let cdp;

try {
  const wsEndpoint = await new Promise((resolve, reject) => {
    let buf = "";
    chrome.stderr.on("data", (c) => {
      buf += c.toString();
      const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) resolve(m[1]);
    });
    setTimeout(() => reject(new Error("Chrome launch timeout")), 20000);
  });
  const port = new URL(wsEndpoint).port;
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find((t) => t.type === "page");

  cdp = new CDPClient(page.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Log.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false
  });

  cdp.on("Runtime.consoleAPICalled", (ev) => {
    if (ev.type === "error") {
      consoleErrors.push(ev.args.map((a) => a.value ?? a.description ?? "").join(" "));
    }
  });
  cdp.on("Runtime.exceptionThrown", (ev) => {
    pageErrors.push(ev.exceptionDetails?.exception?.description || ev.exceptionDetails?.text || "exception");
  });

  const evalVal = async (expr) => {
    const r = await cdp.send("Runtime.evaluate", {
      expression: `(() => { ${expr} })()`,
      returnByValue: true,
      awaitPromise: true
    });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result?.value;
  };

  const snapJpg = async (filename) => {
    const res = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 92 });
    const outPath = path.join(MEDIA_DIR, filename);
    fs.writeFileSync(outPath, Buffer.from(res.data, "base64"));
    return outPath;
  };

  await cdp.send("Page.navigate", { url });
  await sleep(1500);

  // Wait up to 20s for live Finney RPC sync inside browser
  let liveMode = "snapshot";
  for (let i = 0; i < 40; i++) {
    liveMode = await evalVal(`return document.querySelector('.status-pill')?.getAttribute('data-source-mode') || 'none';`);
    if (liveMode === "live") break;
    await sleep(500);
  }
  const statusText = await evalVal(`return document.querySelector('.status-pill')?.innerText || '';`);
  console.log("LIVE SYNC:", { liveMode, statusText });

  const desktopOverflow = await evalVal(`return document.documentElement.scrollWidth - window.innerWidth;`);

  // Tab 1: dTAO Explorer (select SN4 Targon or SN1 Apex? Keep SN1 selected cleanly and scroll top)
  await evalVal(`window.scrollTo(0, 0);`);
  await sleep(300);
  await snapJpg("01-dtao-explorer.jpg");

  // Tab 2: Metagraph & Axon Debugger
  await evalVal(`[...document.querySelectorAll('.tab-btn')][1].click(); window.scrollTo(0, 0);`);
  await sleep(600);
  await snapJpg("02-metagraph-debugger.jpg");

  // Tab 3: Yuma Anti-Gaming Lab
  await evalVal(`[...document.querySelectorAll('.tab-btn')][2].click(); window.scrollTo(0, 0);`);
  await sleep(500);
  await snapJpg("03-yuma-lab.jpg");

  // Tab 4: SCALE RPC & SDK / CLI — execute live RPC right in the browser!
  await evalVal(`[...document.querySelectorAll('.tab-btn')][3].click(); window.scrollTo(0, 0);`);
  await sleep(400);
  await evalVal(`const b = [...document.querySelectorAll('button')].find(x => /Execute Live RPC/i.test(x.innerText)); if (b) b.click();`);
  for (let i = 0; i < 45; i++) {
    const done = await evalVal(`return Boolean(document.querySelector('.split-even .kv-list') && [...document.querySelectorAll('.split-even .badge')].some(el => /EXACT\\s*·/i.test(el.innerText || '')));`);
    if (done) break;
    await sleep(500);
  }
  await sleep(300);
  await snapJpg("04-scale-sdk.jpg");

  // Mobile overflow check (375x812)
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 375,
    height: 812,
    deviceScaleFactor: 2,
    mobile: true
  });
  await evalVal(`[...document.querySelectorAll('.tab-btn')][0].click(); window.scrollTo(0, 0);`);
  await sleep(400);
  const mobileOverflow = await evalVal(`return document.documentElement.scrollWidth - window.innerWidth;`);

  const report = {
    liveMode,
    statusText,
    desktopOverflow,
    mobileOverflow,
    consoleErrors,
    pageErrors,
    screenshots: [
      "01-dtao-explorer.jpg",
      "02-metagraph-debugger.jpg",
      "03-yuma-lab.jpg",
      "04-scale-sdk.jpg"
    ].map((f) => ({ file: f, bytes: fs.statSync(path.join(MEDIA_DIR, f)).size }))
  };
  console.log("QA REPORT:", JSON.stringify(report, null, 2));

  if (consoleErrors.length > 0 || pageErrors.length > 0 || desktopOverflow > 0 || mobileOverflow > 0) {
    process.exitCode = 1;
  }
} finally {
  if (cdp) cdp.close();
  chrome.kill("SIGKILL");
  server.close();
  await sleep(400);
  try { fs.rmSync(tmpProfile, { recursive: true, force: true }); } catch {}
}
