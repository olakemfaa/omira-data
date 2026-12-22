// Makes one backup away from the main program, so the site keeps answering while it runs.
import { workerData, parentPort } from 'node:worker_threads'
import { DatabaseSync } from 'node:sqlite'
import { config } from './config.ts'
import { writeBackup } from './backup.ts'

if (parentPort) {
  const { dir, pass, files, keep } = workerData as { dir: string; pass: string; files: string[]; keep: number }
  // Its own way into the database: people can keep saving while the copy is taken, and the copy is of one single moment.
  const snapshot = (to: string) => { const d = new DatabaseSync(config.dbFile, { readOnly: true }); try { d.exec('PRAGMA busy_timeout=60000'); d.exec(`VACUUM INTO '${to.replace(/'/g, "''")}'`) } finally { d.close() } }
  parentPort.postMessage(writeBackup({ dir, pass, files, keep, snapshot }))
}
