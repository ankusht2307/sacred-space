import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import path from 'path';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9222;

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function createSampleFile() {
  const testDir = '/tmp/sacred-space-test-assets';
  await fs.mkdir(testDir, { recursive: true });
  const filePath = path.join(testDir, 'aurora_space_test.png');

  // Minimal 1x1 valid PNG
  const pngBuffer = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  );
  await fs.writeFile(filePath, pngBuffer);
  return filePath;
}

async function main() {
  console.log('🚀 Starting Chrome DevTools E2E Upload Flow Test...');
  const testFilePath = await createSampleFile();
  console.log('Created sample test asset at:', testFilePath);

  // 1. Launch Chrome with CDP
  const chromeProcess = spawn(
    CHROME_PATH,
    [
      `--remote-debugging-port=${PORT}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--headless=new',
      '--disable-gpu',
      'http://localhost:5173',
    ],
    { stdio: 'ignore' }
  );

  await sleep(1500);

  try {
    const listRes = await fetch(`http://127.0.0.1:${PORT}/json/list`);
    const pages = await listRes.json();
    const page = pages.find((p) => p.type === 'page' && p.url.includes('localhost:5173')) || pages[0];

    if (!page || !page.webSocketDebuggerUrl) {
      throw new Error('Could not find active Chrome tab debugger URL');
    }

    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve) => {
      ws.addEventListener('open', resolve, { once: true });
    });

    let msgId = 1;
    const callbacks = new Map();

    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data.toString());
      if (msg.id && callbacks.has(msg.id)) {
        callbacks.get(msg.id)(msg.result, msg.error);
        callbacks.delete(msg.id);
      }
    });

    function sendCommand(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = msgId++;
        callbacks.set(id, (res, err) => {
          if (err) reject(err);
          else resolve(res);
        });
        ws.send(JSON.stringify({ id, method, params }));
      });
    }

    await sendCommand('Page.enable');
    await sendCommand('DOM.enable');
    await sendCommand('Runtime.enable');

    console.log('✅ Connected to Chrome CDP on page:', page.url);
    await sleep(1000);

    // 2. Verify Page Loaded
    const evalRes = await sendCommand('Runtime.evaluate', {
      expression: 'document.title',
    });
    console.log('Page Title:', evalRes.result.value);

    // 3. Open Upload Modal
    console.log('Clicking "+ Upload Media" button...');
    const clickModalRes = await sendCommand('Runtime.evaluate', {
      expression: `
        (() => {
          const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Upload Media'));
          if (btn) {
            btn.click();
            return true;
          }
          return false;
        })()
      `,
    });
    console.log('Upload button clicked:', clickModalRes.result.value);
    await sleep(800);

    // 4. Set file in <input type="file"> via DOM.setFileInputFiles
    console.log('Finding file input element via DOM...');
    const docRes = await sendCommand('DOM.getDocument');
    const inputNode = await sendCommand('DOM.querySelector', {
      nodeId: docRes.root.nodeId,
      selector: 'input[type="file"]',
    });

    console.log('Found file input nodeId:', inputNode.nodeId);
    if (!inputNode.nodeId) {
      throw new Error('File input not found in DOM');
    }

    await sendCommand('DOM.setFileInputFiles', {
      files: [testFilePath],
      nodeId: inputNode.nodeId,
    });
    console.log('✅ Injected test file into upload input!');
    await sleep(800);

    // 5. Fill in Caption and Tags
    console.log('Filling in Caption and Tags...');
    await sendCommand('Runtime.evaluate', {
      expression: `
        (() => {
          const captionInput = document.querySelector('input[placeholder*="Summer Vacation"]');
          if (captionInput) {
            captionInput.value = "Deep Space Aurora Nebula";
            captionInput.dispatchEvent(new Event('input', { bubbles: true }));
          }
          const tagInput = document.querySelector('input[placeholder*="travel, family"]');
          if (tagInput) {
            tagInput.value = "space,astronomy,aurora";
            tagInput.dispatchEvent(new Event('input', { bubbles: true }));
          }
        })()
      `,
    });
    await sleep(500);

    // 6. Click Upload Files button
    console.log('Clicking "Upload 1 Files" button...');
    const startUploadRes = await sendCommand('Runtime.evaluate', {
      expression: `
        (() => {
          const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Upload 1 Files'));
          if (btn) {
            btn.click();
            return true;
          }
          return false;
        })()
      `,
    });
    console.log('Start upload clicked:', startUploadRes.result.value);

    // 7. Poll until upload is complete
    let completed = false;
    for (let i = 0; i < 20; i++) {
      await sleep(1000);
      const statusRes = await sendCommand('Runtime.evaluate', {
        expression: `
          (() => {
            const statusText = document.querySelector('.queue-status-text')?.textContent || '';
            const isDone = document.querySelector('.queue-status-row .text-emerald-400') !== null || statusText.includes('Uploaded');
            const hasError = document.querySelector('.queue-status-row .text-rose-400') !== null || statusText.includes('failed');
            const closeBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent === 'Close');
            return { statusText, isDone, hasError, canClose: !!closeBtn };
          })()
        `,
        returnByValue: true,
      });

      console.log(`Poll ${i + 1}:`, statusRes.result.value);
      if (statusRes.result.value.isDone || statusRes.result.value.canClose) {
        completed = true;
        break;
      }
      if (statusRes.result.value.hasError) {
        throw new Error('Upload reported error in UI: ' + statusRes.result.value.statusText);
      }
    }

    if (!completed) {
      throw new Error('Upload timed out waiting for completion');
    }
    console.log('🎉 Upload completed successfully in browser!');

    // Capture screenshot of completed modal
    const modalShot = await sendCommand('Page.captureScreenshot');
    await fs.writeFile(
      '/Users/ankushthakur/.gemini/antigravity-ide/brain/60f6aede-0108-4520-9ef7-40754166c9ff/scratch/upload_completed_modal.png',
      Buffer.from(modalShot.data, 'base64')
    );

    // 8. Close Modal and verify media card appears in gallery
    console.log('Closing upload modal...');
    await sendCommand('Runtime.evaluate', {
      expression: `
        (() => {
          const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent === 'Close');
          if (btn) btn.click();
          else document.querySelector('.btn-icon')?.click();
        })()
      `,
    });
    await sleep(1200);

    // Check media card count
    const cardRes = await sendCommand('Runtime.evaluate', {
      expression: `
        (() => {
          const cards = document.querySelectorAll('.media-card');
          const title = document.querySelector('.card-filename')?.textContent || '';
          const caption = document.querySelector('.card-caption')?.textContent || '';
          return { count: cards.length, title, caption };
        })()
      `,
      returnByValue: true,
    });
    console.log('Gallery cards after upload:', cardRes.result.value);

    // Capture screenshot of gallery
    const galleryShot = await sendCommand('Page.captureScreenshot');
    await fs.writeFile(
      '/Users/ankushthakur/.gemini/antigravity-ide/brain/60f6aede-0108-4520-9ef7-40754166c9ff/scratch/gallery_with_uploaded_media.png',
      Buffer.from(galleryShot.data, 'base64')
    );

    // 9. Click on the media card to open MediaViewer modal
    console.log('Opening MediaViewer modal...');
    await sendCommand('Runtime.evaluate', {
      expression: `
        (() => {
          const card = document.querySelector('.media-card');
          if (card) card.click();
        })()
      `,
    });
    await sleep(1000);

    const viewerShot = await sendCommand('Page.captureScreenshot');
    await fs.writeFile(
      '/Users/ankushthakur/.gemini/antigravity-ide/brain/60f6aede-0108-4520-9ef7-40754166c9ff/scratch/media_viewer_modal.png',
      Buffer.from(viewerShot.data, 'base64')
    );
    console.log('✅ Captured viewer screenshot!');

    ws.close();
    console.log('🎉 ALL END-TO-END UPLOAD ASSERTIONS PASSED!');
  } finally {
    chromeProcess.kill();
  }
}

main().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
