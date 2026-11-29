import { promises as fs } from 'fs';
import path from 'path';

async function createSampleFiles() {
  const baseDir = '/tmp/sacred-space-sync-test/summer_trip';
  await fs.mkdir(baseDir, { recursive: true });

  const files = ['sunset.png', 'beach.png', 'cocktail.png'];
  const createdPaths = [];

  const pngBuffer = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  );

  for (const name of files) {
    const p = path.join(baseDir, name);
    await fs.writeFile(p, pngBuffer);
    createdPaths.push({ name, path: p });
  }

  return { baseDir, createdPaths };
}

async function main() {
  console.log('🚀 [E2E] Testing Parallel Folder Sync & Directory Upload...');
  const { createdPaths } = await createSampleFiles();

  // Test parallel upload of all 3 files directly into folder "summer_trip"
  const uploadPromises = createdPaths.map(async (fileInfo) => {
    // 1. Presign
    const presignRes = await fetch('http://localhost:4000/api/uploads/presign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: fileInfo.name,
        mime_type: 'image/png',
        size_bytes: 70,
        folder_path: 'summer_trip',
      }),
    });
    const presignJson = await presignRes.json();

    // 2. PUT to S3
    const fileBytes = await fs.readFile(fileInfo.path);
    const putRes = await fetch(presignJson.presigned_url, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/png' },
      body: fileBytes,
    });
    if (!putRes.ok) throw new Error(`S3 PUT failed with status ${putRes.status}`);

    // 3. Complete
    const completeRes = await fetch('http://localhost:4000/api/uploads/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        upload_id: presignJson.upload_id,
        tags: ['parallel', 'folder_sync'],
      }),
    });
    return completeRes.json();
  });

  const results = await Promise.all(uploadPromises);
  console.log(`✅ ${results.length} files uploaded concurrently in parallel into folder 'summer_trip'`);

  for (const item of results) {
    console.log(`   - File: ${item.filename} | Folder: ${item.folder_path} | Key: ${item.s3_key}`);
    if (item.folder_path !== 'summer_trip') throw new Error(`Expected folder_path 'summer_trip', got ${item.folder_path}`);
    if (!item.s3_key.startsWith('summer_trip/')) throw new Error(`Expected s3_key to start with 'summer_trip/', got ${item.s3_key}`);
  }

  // Check folders API
  const foldersRes = await fetch('http://localhost:4000/api/folders');
  const folders = await foldersRes.json();
  console.log('Distinct folders:', folders);
  const summerFolder = folders.find((f) => f.folder_path === 'summer_trip');
  if (!summerFolder || summerFolder.items_count !== 3) {
    throw new Error(`Expected summer_trip to have 3 items, got ${summerFolder?.items_count}`);
  }
  console.log('✅ Folder summary correctly reflects 3 items in summer_trip');

  // Filter query test: fetch only items in folder 'summer_trip'
  const filterRes = await fetch('http://localhost:4000/api/media?folder=summer_trip');
  const filterJson = await filterRes.json();
  console.log(`✅ Filter /api/media?folder=summer_trip returned ${filterJson.items.length} items`);
  if (filterJson.items.length !== 3) {
    throw new Error(`Expected 3 items in filtered media, got ${filterJson.items.length}`);
  }

  console.log('\n🎉 DIRECTORY UPLOAD & PARALLEL FOLDER SYNC VERIFIED! 🎉\n');
}

main().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
