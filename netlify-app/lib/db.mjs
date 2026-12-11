// Netlify Database + Blobs wiring.
// getDatabase() creates a NEW pool per call, so cache one per instance.
// Photos: site-scoped Blobs store. IMPORTANT: getStore() is shared
// across ALL deploy contexts (preview code can touch production
// blobs), so non-production contexts use a separate store name —
// preview uploads can never overwrite or pollute production photos.
import { getDatabase } from '@netlify/database';
import { getStore as getBlobStore } from '@netlify/blobs';
import { createPgStore } from './store-pg.mjs';

let store = null;
export function getStore() {
  if (!store) {
    const db = getDatabase();
    const context = process.env.CONTEXT || 'production';
    const blobName = context === 'production' ? 'hostel-photos' : 'hostel-photos-preview';
    const blobStore = getBlobStore({ name: blobName, consistency: 'strong' });
    const blobs = {
      async put(key, buffer, mime) {
        await blobStore.set(key, buffer, { metadata: { contentType: mime } });
      },
      async get(key) {
        return blobStore.get(key, { type: 'arrayBuffer' });
      },
    };
    store = createPgStore((text, params) => db.pool.query(text, params), blobs);
  }
  return store;
}
