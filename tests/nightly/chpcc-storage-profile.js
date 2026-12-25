// Read-only approximate JSON sizes, not exact IndexedDB structured-clone bytes.
async function profileStorage(page, completedSeasons) {
  const profile = await page.evaluate(async () => {
    const names = await indexedDB.databases();
    const result = { stores: {}, currentSections: {} };
    const bytes = value => {
      try { return new TextEncoder().encode(JSON.stringify(value)).length; }
      catch (_) { return null; }
    };
    for (const entry of names) {
      if (!entry.name) continue;
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(entry.name);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        for (const storeName of Array.from(db.objectStoreNames)) {
          if (!['current','histories','archives','summaries','directory','meta'].includes(storeName)) continue;
          const tx = db.transaction(storeName, 'readonly');
          const store = tx.objectStore(storeName);
          const stat = { records: 0, approxJsonBytes: 0, maxRecordBytes: 0 };
          await new Promise((resolve, reject) => {
            const cursor = store.openCursor();
            cursor.onerror = () => reject(cursor.error);
            cursor.onsuccess = () => {
              const row = cursor.result;
              if (!row) return resolve();
              const size = bytes(row.value);
              stat.records++;
              if (size !== null) {
                stat.approxJsonBytes += size;
                stat.maxRecordBytes = Math.max(stat.maxRecordBytes, size);
              }
              if (storeName === 'current' && row.key === 'state' && row.value && typeof row.value === 'object') {
                for (const [key, value] of Object.entries(row.value)) {
                  const n = bytes(value);
                  if (n !== null) result.currentSections[key] = n;
                }
              }
              row.continue();
            };
          });
          result.stores[storeName] = stat;
        }
      } finally { db.close(); }
    }
    return result;
  });
  // Only counts and byte sizes; no record values, IDs, or save contents.
  console.log('CHPCC_STORAGE_PROFILE ' + JSON.stringify({ completedSeasons, ...profile }));
}
module.exports = { profileStorage };
