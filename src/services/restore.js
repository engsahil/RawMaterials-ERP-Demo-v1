import { STORES, need } from '../core/model.js';
import { snapshot, commit, allWrites } from '../db/index.js';
import { exportBackup, canonical } from './backup.js';
/** Consumes only a fully validated worker plan. A stale preview cannot replace new records. */
export async function restorePrepared(
  db,
  expectedRevision,
  data,
  mode,
  onSafety = () => {},
  estimatedBytes = 0,
) {
  const old = await snapshot(db);
  need(old.revision === expectedRevision, 'Workspace changed. Validate the backup again.');
  need(['replace', 'merge'].includes(mode), 'Invalid import operation.');
  const capacity = await globalThis.navigator?.storage?.estimate?.().catch(() => null);
  if (capacity && Number.isFinite(capacity.quota) && Number.isFinite(capacity.usage)) {
    const free = capacity.quota - capacity.usage;
    need(
      free > 0 && (mode !== 'replace' || free >= estimatedBytes),
      'Insufficient device storage for a safe import. No changes were saved. Export a backup and free space before retrying.',
    );
  }
  if (mode === 'replace') {
    const safety = await exportBackup(old.data);
    await onSafety(safety);
    return commit(db, expectedRevision, allWrites(data), { replace: true, safety });
  }
  const writes = [];
  for (const k of STORES) {
    const existing = new Map(old.data[k].map((r) => [r.id, r]));
    for (const row of data[k])
      if (!existing.has(row.id) || canonical(row) !== canonical(existing.get(row.id)))
        writes.push({ store: k, row });
  }
  return commit(db, expectedRevision, writes);
}
