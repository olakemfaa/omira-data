// Run the real restore in an isolated scratch directory on a worker, never against live storage.
import { workerData, parentPort } from 'node:worker_threads'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { config } from './config.ts'
import { restoreBackup } from './backup.ts'

if (parentPort) {
  const scratch=mkdtempSync(join(config.tmpDir,'restore-check-'))
  try {
    restoreBackup(join(config.backupsDir,workerData.name),scratch,{pass:workerData.pass||undefined})
    const db=new DatabaseSync(join(scratch,'omira.db'),{readOnly:true})
    try {
      if(db.prepare('PRAGMA quick_check').get()?.quick_check!=='ok') throw new Error('Database check failed')
      db.prepare('SELECT COUNT(*) FROM users').get()
    } finally { db.close() }
  } finally { rmSync(scratch,{recursive:true,force:true}) }
  parentPort.postMessage(true)
}
