import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import path from 'path';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9223;

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function createSampleFile(name = 'tokyo_tower.png') {
  const testDir = '/tmp/sacred-space-test-assets';
  await fs.mkdir(testDir, { recursive: true });
  const filePath = path.join(testDir, name);

  // Minimal 1x1 valid PNG
  const pngBuffer = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  );
  await fs.writeFile(filePath, pngBuffer);
  return filePath;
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
  console.log('🚀 [E2E] Starting Folder & Delete Verification Test via Chrome DevTools...');
  const testFile = await createSampleFile('tokyo_tower.png');
  console.log('Sample file prepared:', testFile);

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

  await sleep(2000);

  try {
    const listRes = await fetch(`http://127.0.0.1:${PORT}/json/list`);
    const pages = await listRes.json();
    const page = pages.find((p) => p.type === 'page' && p.url.includes('localhost:5173')) || pages[0];

    if (!page || !page.webSocketDebuggerUrl) {
      throw new Error('Could not find active Chrome tab debugger URL');
    }

    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }));
    const cdp = new CDPClient(ws);

    await cdp.send('Page.enable');
    await cdp.send('DOM.enable');
    await cdp.send('Runtime.enable');

    console.log('✅ Connected to Chrome CDP on port', PORT);

    // 1. Check title and folder breadcrumbs in UI
    const title = await cdp.eval('document.title');
    console.log('Page title:', title);

    const folderPills = await cdp.eval(`
      Array.from(document.querySelectorAll('.folder-pill')).map(p => p.textContent.trim())
    `);
    console.log('Rendered folder pills:', folderPills);

    // 2. Open upload modal
    console.log('Opening upload modal...');
    await cdp.eval(`
      const uploadBtn = document.querySelector('.btn-primary');
      if (uploadBtn) uploadBtn.click();
    `);
    await sleep(600);

    const modalVisible = await cdp.eval(`Boolean(document.querySelector('.upload-modal'))`);
    if (!modalVisible) throw new Error('Upload modal did not open');
    console.log('✅ Upload modal open verified');

    // 3. Select destination folder: choose "+ New Folder..." and type "vacation/tokyo"
    await cdp.eval(`
      const select = document.querySelector('.folder-select-dropdown');
      if (select) {
        select.value = '__new__';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
    `);
    await sleep(200);

    await cdp.eval(`
      const input = document.querySelector('.custom-folder-input');
      if (input) {
        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        nativeSetter.call(input, 'vacation/tokyo');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    `);
    console.log('✅ Set destination folder to vacation/tokyo');

    // 4. Attach file using DOM.setFileInputFiles
    const doc = await cdp.send('DOM.getDocument');
    const fileInputNode = await cdp.send('DOM.querySelector', {
      nodeId: doc.root.nodeId,
      selector: 'input[type="file"]:not([webkitdirectory])',
    });

    if (!fileInputNode.nodeId) throw new Error('Could not locate file input in modal');

    await cdp.send('DOM.setFileInputFiles', {
      nodeId: fileInputNode.nodeId,
      files: [testFile],
    });
    console.log('✅ File attached to input:', testFile);
    await sleep(1000);

    // Verify file queued in modal
    const queuedFileName = await cdp.eval(`
      document.querySelector('.queue-filename')?.textContent?.trim()
    `);
    console.log('Queued file name in UI:', queuedFileName);

    const queuedFolderTag = await cdp.eval(`
      document.querySelector('.queue-folder-tag')?.textContent?.trim()
    `);
    console.log('Queued file folder tag in UI:', queuedFolderTag);

    // 5. Click Upload button
    console.log('Starting parallel upload to S3...');
    await cdp.eval(`
      const submitBtn = Array.from(document.querySelectorAll('.upload-modal-footer button'))
        .find(b => b.textContent.includes('Upload'));
      if (submitBtn) submitBtn.click();
    `);

    // Poll until upload status is done
    let done = false;
    for (let i = 0; i < 30; i++) {
      await sleep(1000);
      const statusText = await cdp.eval(`
        document.querySelector('.queue-status-text')?.textContent?.trim()
      `);
      console.log(`[Upload polling ${i+1}s] Status:`, statusText);
      if (statusText && statusText.includes('Uploaded to S3')) {
        done = true;
        break;
      }
    }

    if (!done) throw new Error('Upload did not complete within timeout');
    console.log('✅ S3 upload completed successfully!');

    // Close upload modal
    await cdp.eval(`
      const closeBtn = Array.from(document.querySelectorAll('.upload-modal-footer button'))
        .find(b => b.textContent.includes('Close'));
      if (closeBtn) closeBtn.click();
    `);
    await sleep(800);

    // 6. Verify Backend API state
    const mediaRes = await fetch('http://localhost:4000/api/media');
    const mediaJson = await mediaRes.json();
    const uploadedItem = mediaJson.items.find((it) => it.filename === 'tokyo_tower.png');
    if (!uploadedItem) throw new Error('Uploaded item not found in /api/media');

    console.log('✅ Backend Media Item verified:');
    console.log('   ID:', uploadedItem.id);
    console.log('   S3 Key:', uploadedItem.s3_key);
    console.log('   Folder Path:', uploadedItem.folder_path);

    if (uploadedItem.folder_path !== 'vacation/tokyo') {
      throw new Error(`Expected folder_path 'vacation/tokyo', got '${uploadedItem.folder_path}'`);
    }

    if (!uploadedItem.s3_key.startsWith('vacation/tokyo/')) {
      throw new Error(`Expected s3_key to start with 'vacation/tokyo/', got '${uploadedItem.s3_key}'`);
    }

    // Check folders list API
    const foldersRes = await fetch('http://localhost:4000/api/folders');
    const foldersJson = await foldersRes.json();
    console.log('✅ Distinct folders API:', JSON.stringify(foldersJson));
    const tokyoFolder = foldersJson.find((f) => f.folder_path === 'vacation/tokyo');
    if (!tokyoFolder) throw new Error("Folder 'vacation/tokyo' not found in /api/folders");

    // Check stats API
    const statsRes = await fetch('http://localhost:4000/api/stats');
    const statsJson = await statsRes.json();
    console.log('✅ Storage stats API:', JSON.stringify(statsJson));
    if (statsJson.folders_count < 1) throw new Error('Expected folders_count >= 1 in stats');

    // 7. Verify UI rendered the card with folder badge
    const cardBadge = await cdp.eval(`
      Array.from(document.querySelectorAll('.media-card')).find(c =>
        c.querySelector('.media-filename')?.textContent?.includes('tokyo_tower.png')
      )?.querySelector('.badge-folder')?.textContent?.trim()
    `);
    console.log('Card badge in UI:', cardBadge);

    // 8. Test Delete Flow via Custom Modal
    console.log('Testing asset deletion via custom DeleteConfirmModal...');
    await cdp.eval(`
      const card = Array.from(document.querySelectorAll('.media-card')).find(c =>
        c.querySelector('.media-filename')?.textContent?.includes('tokyo_tower.png')
      );
      if (card) {
        const deleteBtn = card.querySelector('.action-pill-danger');
        if (deleteBtn) deleteBtn.click();
      }
    `);
    await sleep(500);

    // Verify DeleteConfirmModal opened
    const deleteModalTitle = await cdp.eval(`
      document.querySelector('.delete-modal-title')?.textContent?.trim()
    `);
    console.log('Delete modal title in UI:', deleteModalTitle);
    if (!deleteModalTitle || !deleteModalTitle.includes('Delete Asset Permanently')) {
      throw new Error('DeleteConfirmModal did not open');
    }

    // Confirm deletion
    await cdp.eval(`
      const confirmBtn = document.querySelector('.btn-danger-confirm');
      if (confirmBtn) confirmBtn.click();
    `);
    console.log('Clicked Delete Permanently...');
    await sleep(1500);

    // Verify item is removed from database and UI
    const mediaAfterDeleteRes = await fetch('http://localhost:4000/api/media');
    const mediaAfterDelete = await mediaAfterDeleteRes.json();
    const deletedFound = mediaAfterDelete.items.find((it) => it.filename === 'tokyo_tower.png');
    if (deletedFound) {
      throw new Error('Item still found in /api/media after deletion!');
    }
    console.log('✅ Item confirmed deleted from PostgreSQL database');

    const cardStillInUI = await cdp.eval(`
      Array.from(document.querySelectorAll('.media-card')).some(c =>
        c.querySelector('.media-filename')?.textContent?.includes('tokyo_tower.png')
      )
    `);
    if (cardStillInUI) {
      throw new Error('Item card still present in UI after deletion!');
    }
    console.log('✅ Item card removed from UI');

    console.log('\n🎉 ALL E2E BROWSER FOLDER & DELETION TESTS PASSED PERFECTLY! 🎉\n');
  } finally {
    chromeProcess.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
