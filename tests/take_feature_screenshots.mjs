import { spawn } from 'child_process';
import { promises as fs } from 'fs';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9225;

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

class CDPClient {
  constructor(ws) {
    this.ws = ws;
    this.id = 1;
    this.callbacks = new Map();
    this.ws.addEventListener('message', (event) => {
      const data = JSON.parse(event.data);
      if (data.id && this.callbacks.has(data.id)) {
        const { resolve, reject } = this.callbacks.get(data.id);
        this.callbacks.delete(data.id);
        if (data.error) reject(new Error(data.error.message || JSON.stringify(data.error)));
        else resolve(data.result);
      }
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const msgId = this.id++;
      this.callbacks.set(msgId, { resolve, reject });
      this.ws.send(JSON.stringify({ id: msgId, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    return res.result?.value;
  }
}

async function main() {
  const chromeProcess = spawn(
    CHROME_PATH,
    [
      `--remote-debugging-port=${PORT}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--headless=new',
      '--disable-gpu',
      '--window-size=1440,900',
      'http://localhost:5173',
    ],
    { stdio: 'ignore' }
  );

  await sleep(2500);

  try {
    const listRes = await fetch(`http://127.0.0.1:${PORT}/json/list`);
    const pages = await listRes.json();
    const page = pages.find((p) => p.type === 'page' && p.url.includes('localhost:5173')) || pages[0];

    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }));
    const cdp = new CDPClient(ws);

    await cdp.send('Page.enable');
    await sleep(1500);

    // 1. Click on summer_trip folder pill
    await cdp.eval(`
      const summerPill = Array.from(document.querySelectorAll('.folder-pill')).find(p => p.textContent.includes('summer_trip'));
      if (summerPill) summerPill.click();
    `);
    await sleep(800);

    let shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(
      '/Users/ankushthakur/.gemini/antigravity-ide/brain/60f6aede-0108-4520-9ef7-40754166c9ff/scratch/folder_filter_view.png',
      Buffer.from(shot.data, 'base64')
    );
    console.log('✅ Screenshot 1 saved: folder_filter_view.png');

    // 2. Open Upload Modal
    await cdp.eval(`
      const uploadBtn = document.querySelector('.header-btn-upload, .btn-primary');
      if (uploadBtn) uploadBtn.click();
    `);
    await sleep(600);

    shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(
      '/Users/ankushthakur/.gemini/antigravity-ide/brain/60f6aede-0108-4520-9ef7-40754166c9ff/scratch/upload_modal_folders.png',
      Buffer.from(shot.data, 'base64')
    );
    console.log('✅ Screenshot 2 saved: upload_modal_folders.png');

    // Close upload modal
    await cdp.eval(`
      const closeBtn = document.querySelector('.upload-modal .btn-icon');
      if (closeBtn) closeBtn.click();
    `);
    await sleep(500);

    // 3. Open Delete Confirmation Modal on first card
    await cdp.eval(`
      const firstCard = document.querySelector('.media-card');
      if (firstCard) {
        const delBtn = firstCard.querySelector('.action-pill-danger');
        if (delBtn) delBtn.click();
      }
    `);
    await sleep(500);

    shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(
      '/Users/ankushthakur/.gemini/antigravity-ide/brain/60f6aede-0108-4520-9ef7-40754166c9ff/scratch/delete_confirm_modal.png',
      Buffer.from(shot.data, 'base64')
    );
    console.log('✅ Screenshot 3 saved: delete_confirm_modal.png');
  } finally {
    chromeProcess.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
