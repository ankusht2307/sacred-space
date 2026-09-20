import { spawn } from 'child_process';
import fs from 'fs';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE_URL = 'http://localhost:5173';

console.log('Testing upload flow via Chrome DevTools Protocol...');

const chrome = spawn(CHROME_PATH, [
  '--headless=new',
  '--remote-debugging-port=9224',
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  '--user-data-dir=/tmp/chrome_test_profile_upload',
]);

await new Promise(r => setTimeout(r, 2000));

try {
  const versionRes = await fetch('http://127.0.0.1:9224/json/version');
  const versionData = await versionRes.json();
  console.log('Connected to Chrome:', versionData.Browser);

  const tabRes = await fetch(`http://127.0.0.1:9224/json/new?${BASE_URL}`, { method: 'PUT' });
  const tab = await tabRes.json();

  const ws = new WebSocket(tab.webSocketDebuggerUrl);

  let idCounter = 1;
  const callbacks = new Map();

  function send(method, params = {}) {
    return new Promise((resolve) => {
      const id = idCounter++;
      callbacks.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  await new Promise((resolve) => {
    ws.onopen = resolve;
  });

  const consoleLogs = [];
  const networkEvents = [];

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && callbacks.has(msg.id)) {
      const cb = callbacks.get(msg.id);
      callbacks.delete(msg.id);
      cb(msg.result);
    }
    if (msg.method === 'Runtime.consoleAPICalled') {
      consoleLogs.push(msg.params.args.map(a => a.value || a.description).join(' '));
    }
    if (msg.method === 'Network.responseReceived') {
      networkEvents.push({
        url: msg.params.response.url,
        status: msg.params.response.status,
        statusText: msg.params.response.statusText
      });
    }
    if (msg.method === 'Network.loadingFailed') {
      networkEvents.push({
        url: msg.params.request?.url || msg.params.requestId,
        error: msg.params.errorText
      });
    }
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');

  await new Promise(r => setTimeout(r, 1500));

  // Open modal
  await send('Runtime.evaluate', {
    expression: `document.getElementById('upload-button').click()`
  });
  await new Promise(r => setTimeout(r, 500));

  // Create a synthetic test file and trigger upload
  console.log('Triggering synthetic file drop...');
  const dropResult = await send('Runtime.evaluate', {
    expression: `
      (async function() {
        const dropzone = document.querySelector('.dropzone');
        if (!dropzone) return 'NO_DROPZONE';

        // Create a mock image file
        const content = 'mock-image-binary-data';
        const file = new File([content], 'sunset_test.jpg', { type: 'image/jpeg' });

        // Simulate file selection via file input
        const input = document.querySelector('input[type="file"]');
        if (!input) return 'NO_INPUT';

        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(file);
        input.files = dataTransfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));

        return 'FILE_SELECTED';
      })()
    `,
    returnByValue: true
  });
  console.log('Drop result:', dropResult);

  await new Promise(r => setTimeout(r, 500));

  // Check if file is queued
  const queueCheck = await send('Runtime.evaluate', {
    expression: `
      (function() {
        const queueItem = document.querySelector('.queue-item');
        const uploadBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Upload 1 Files'));
        return {
          queueFound: !!queueItem,
          queueFilename: queueItem ? queueItem.querySelector('.queue-filename')?.textContent : null,
          hasUploadBtn: !!uploadBtn
        };
      })()
    `,
    returnByValue: true
  });
  console.log('Queue state:', queueCheck);

  // Click "Upload 1 Files"
  console.log('Clicking "Upload 1 Files"...');
  await send('Runtime.evaluate', {
    expression: `
      (function() {
        const uploadBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Upload 1 Files'));
        if (uploadBtn) uploadBtn.click();
      })()
    `
  });

  // Wait 3 seconds for upload network requests
  await new Promise(r => setTimeout(r, 3000));

  console.log('Console logs during upload:', consoleLogs);
  console.log('Network events during upload:', networkEvents);

  const statusCheck = await send('Runtime.evaluate', {
    expression: `
      (function() {
        const statusText = document.querySelector('.queue-status-text')?.textContent;
        const progressBar = document.querySelector('.progress-bar-fill')?.style.width;
        return { statusText, progressBar };
      })()
    `,
    returnByValue: true
  });
  console.log('Final item status in UI:', statusCheck);

  ws.close();
} catch (err) {
  console.error('Error during upload test:', err);
} finally {
  chrome.kill();
}
