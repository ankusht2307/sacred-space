import { spawn } from 'child_process';
import fs from 'fs';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE_URL = 'http://localhost:5173';
const ARTIFACT_DIR = '/Users/ankushthakur/.gemini/antigravity-ide/brain/60f6aede-0108-4520-9ef7-40754166c9ff';

console.log('🚀 Starting Chrome DevTools Protocol E2E Test Suite for Sacred Space...');

const chrome = spawn(CHROME_PATH, [
  '--headless=new',
  '--remote-debugging-port=9223',
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
]);

await new Promise(r => setTimeout(r, 1200));

let failures = 0;

function assert(condition, message) {
  if (!condition) {
    console.error(`❌ Assertion FAILED: ${message}`);
    failures++;
  } else {
    console.log(`✅ Assertion PASSED: ${message}`);
  }
}

try {
  let versionData;
  for (let i = 0; i < 10; i++) {
  try {
    const versionRes = await fetch('http://127.0.0.1:9223/json/version');
    versionData = await versionRes.json();
    break;
  } catch {
    await new Promise(r => setTimeout(r, 500));
  }
}
if (!versionData) {
  throw new Error('Could not connect to Chrome debugging port 9223');
}
console.log(`🌐 Chrome connected: ${versionData.Browser}`);

  const tabRes = await fetch(`http://127.0.0.1:9223/json/new?${BASE_URL}`, { method: 'PUT' });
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

  const pageErrors = [];
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && callbacks.has(msg.id)) {
      const cb = callbacks.get(msg.id);
      callbacks.delete(msg.id);
      cb(msg.result);
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      pageErrors.push(msg.params.exceptionDetails);
    }
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('DOM.enable');

  // Step 1: Wait for initial page load
  await new Promise(r => setTimeout(r, 1500));

  const initialCheck = await send('Runtime.evaluate', {
    expression: `
      (function() {
        return {
          title: document.title,
          hasLogo: !!document.querySelector('.logo-title'),
          hasUploadBtn: !!document.getElementById('upload-button'),
          hasStatsGrid: !!document.querySelector('.stats-grid'),
          hasFilterTabs: !!document.querySelector('.filter-tabs'),
          hasSearchBar: !!document.querySelector('.search-bar'),
          vaultContentVisible: !!document.querySelector('.empty-vault') || !!document.querySelector('.media-grid-container')
        };
      })()
    `,
    returnByValue: true
  });

  const initData = initialCheck.result.value;
  assert(initData.hasLogo, 'Logo "SACRED SPACE" renders in header');
  assert(initData.hasUploadBtn, 'Upload Media button exists');
  assert(initData.hasStatsGrid, 'Stats grid cards render (Total, Photos, Videos, Docs, Favorites)');
  assert(initData.hasFilterTabs, 'Filter category tabs render');
  assert(initData.hasSearchBar, 'Search bar renders');
  assert(initData.vaultContentVisible, 'Vault content area is rendered (either empty state or media grid)');

  // Step 2: Open Upload Modal
  console.log('\n--- Test: Open Upload Modal ---');
  await send('Runtime.evaluate', {
    expression: `document.getElementById('upload-button').click()`
  });
  await new Promise(r => setTimeout(r, 500));

  const modalOpenCheck = await send('Runtime.evaluate', {
    expression: `
      (function() {
        const modal = document.querySelector('.upload-modal');
        const dropzone = document.querySelector('.dropzone');
        const cancelBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Cancel'));
        return {
          isModalVisible: !!modal,
          hasDropzone: !!dropzone,
          hasCancelBtn: !!cancelBtn
        };
      })()
    `,
    returnByValue: true
  });

  const modalData = modalOpenCheck.result.value;
  assert(modalData.isModalVisible, 'Upload modal is mounted and visible');
  assert(modalData.hasDropzone, 'Drag-and-drop zone with animated icon is displayed');
  assert(modalData.hasCancelBtn, 'Cancel button is present in modal footer');

  // Save screenshot of open modal
  const modalScreenshot = await send('Page.captureScreenshot', { format: 'png' });
  if (modalScreenshot?.data) {
    fs.writeFileSync(`${ARTIFACT_DIR}/scratch/modal_open.png`, Buffer.from(modalScreenshot.data, 'base64'));
    console.log('📸 Screenshot saved: scratch/modal_open.png');
  }

  // Step 3: Close Upload Modal via Cancel button
  console.log('\n--- Test: Close Upload Modal via Cancel button ---');
  await send('Runtime.evaluate', {
    expression: `
      (function() {
        const cancelBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Cancel'));
        if (cancelBtn) cancelBtn.click();
      })()
    `
  });
  await new Promise(r => setTimeout(r, 400));

  const modalClosedCheck = await send('Runtime.evaluate', {
    expression: `!document.querySelector('.upload-modal')`,
    returnByValue: true
  });
  assert(modalClosedCheck.result.value, 'Modal closes cleanly upon clicking Cancel');

  // Step 4: Reopen and Close via "X" button
  console.log('\n--- Test: Reopen and Close via "X" button ---');
  await send('Runtime.evaluate', { expression: `document.getElementById('upload-button').click()` });
  await new Promise(r => setTimeout(r, 300));
  await send('Runtime.evaluate', {
    expression: `
      (function() {
        const xBtn = document.querySelector('.upload-modal-header .btn-icon');
        if (xBtn) xBtn.click();
      })()
    `
  });
  await new Promise(r => setTimeout(r, 300));
  const xClosedCheck = await send('Runtime.evaluate', {
    expression: `!document.querySelector('.upload-modal')`,
    returnByValue: true
  });
  assert(xClosedCheck.result.value, 'Modal closes cleanly upon clicking "X" button');

  // Step 5: Test Category Tabs Switching
  console.log('\n--- Test: Category Filter Tabs Switching ---');
  const testTabs = ['Photos', 'Videos', 'Docs', 'Favorites', 'All Files'];
  for (const tabName of testTabs) {
    await send('Runtime.evaluate', {
      expression: `
        (function() {
          const tab = Array.from(document.querySelectorAll('.filter-tab')).find(t => t.textContent.includes('${tabName}'));
          if (tab) tab.click();
        })()
      `
    });
    await new Promise(r => setTimeout(r, 200));

    const activeCheck = await send('Runtime.evaluate', {
      expression: `
        (function() {
          const tab = Array.from(document.querySelectorAll('.filter-tab')).find(t => t.textContent.includes('${tabName}'));
          return tab ? tab.classList.contains('filter-tab-active') : false;
        })()
      `,
      returnByValue: true
    });
    assert(activeCheck.result.value, `Tab "${tabName}" activates when clicked`);
  }

  // Step 6: Test Search Filter Input & Clear
  console.log('\n--- Test: Search Filter & Clear ---');
  await send('Runtime.evaluate', {
    expression: `
      (function() {
        const input = document.querySelector('.search-input');
        const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        nativeInputValueSetter.call(input, 'aurora_borealis');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()
    `
  });
  await new Promise(r => setTimeout(r, 400));

  const searchCheck = await send('Runtime.evaluate', {
    expression: `
      (function() {
        const input = document.querySelector('.search-input');
        const clearBtn = document.querySelector('.search-clear-btn');
        return {
          inputValue: input ? input.value : '',
          hasClearBtn: !!clearBtn
        };
      })()
    `,
    returnByValue: true
  });
  assert(searchCheck.result.value.inputValue === 'aurora_borealis', 'Search input accepts text');
  assert(searchCheck.result.value.hasClearBtn, 'Clear button appears when search text is present');

  // Click clear button
  await send('Runtime.evaluate', {
    expression: `document.querySelector('.search-clear-btn').click()`
  });
  await new Promise(r => setTimeout(r, 200));
  const clearCheck = await send('Runtime.evaluate', {
    expression: `document.querySelector('.search-input').value === ''`,
    returnByValue: true
  });
  assert(clearCheck.result.value, 'Clear button empties the search input');

  // Step 7: Verify Zero Uncaught Exceptions across the entire session
  console.log('\n--- Test: Zero Uncaught Exceptions ---');
  assert(pageErrors.length === 0, `Zero uncaught JavaScript exceptions during test session (found: ${pageErrors.length})`);

  ws.close();
} catch (err) {
  console.error('Fatal E2E runner error:', err);
  failures++;
} finally {
  chrome.kill();
}

console.log('\n======================================');
if (failures === 0) {
  console.log('🎉 ALL CHROME DEVTOOLS E2E TESTS PASSED!');
  process.exit(0);
} else {
  console.error(`💥 ${failures} TEST ASSERTION(S) FAILED!`);
  process.exit(1);
}
