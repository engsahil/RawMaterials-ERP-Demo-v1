import { prepareImport } from './backup.js';
self.onmessage = async (e) => {
  try {
    const { file, local, mode } = e.data;
    const backup = JSON.parse(await file.text());
    const prepared = await prepareImport(backup, local, mode);
    self.postMessage({
      ok: true,
      ...prepared,
      exportedAt: backup.exportedAt,
      counts: backup.integrity.counts,
    });
  } catch (e) {
    self.postMessage({ ok: false, error: e.message || 'Invalid backup file.' });
  }
};
