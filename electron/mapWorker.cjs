'use strict';

const { parentPort } = require('node:worker_threads');
const { renderRegionTile } = require('./mapRenderer.cjs');

if (parentPort) {
  parentPort.on('message', (msg) => {
    const { id, payload } = msg || {};
    try {
      const result = renderRegionTile(payload);
      parentPort.postMessage({ id, ok: true, result });
    } catch (err) {
      parentPort.postMessage({ id, ok: false, error: err?.message || 'Map tile render failed' });
    }
  });
}
