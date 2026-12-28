// Opens Word, PowerPoint and Excel files, which are zip files with text inside.
import { unzipSync } from 'fflate'
import { AppError } from './config.ts'

const XML: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
export const unxml = (t: string) => t.replace(/&#(x?)([0-9a-f]+);/gi, (_m, h, n) => String.fromCodePoint(Math.min(0x10ffff, parseInt(n, h ? 16 : 10)))).replace(/&(amp|lt|gt|quot|apos);/g, (_m, k) => XML[k]!)
export function office(data: Buffer, want: RegExp) { let size = 0; try { return unzipSync(new Uint8Array(data), { filter: (f) => want.test(f.name) && (size += f.originalSize) < 80e6 }) } catch { throw new AppError(422, 'damaged', 'That file could not be opened. It may be damaged or locked with a password.') } }
