// Pieces the Naijomi pages share.
import { useEffect, useState, type ReactNode } from 'react'
import { api, ApiError, num, oops, stale, toast, useGet, when } from './lib.ts'
import { Alert, Button, Field, Pulse } from './ui.tsx'
import type { NaijomiInfo } from '../../shared/naijomi.ts'

export type Here = { info: NaijomiInfo; out: () => Promise<void> }
const DO = '/api/naijomi/do/', left = (e: unknown) => { if ((e as ApiError)?.code === 'naijomi_sign_in' || (e as ApiError)?.code === 'naijomi_admins') dispatchEvent(new Event('naijomi-out')) }
export const useNj = <T = any>(path: string | null, every = 0) => useGet<T>(path === null ? null : DO + path, every)
/** Saves something on Naijomi. Lists that are open read themselves again. */
export async function nj<T = any>(method: 'POST' | 'PUT', path: string, body: unknown = {}): Promise<T> { try { const r = await api<T>(method, DO + path, body); stale(DO); return r } catch (e) { left(e); throw e } }
export async function njFile(f: File): Promise<{ id: string; name: string; mime: string }> { if (f.size > 25 * 1048576) throw new Error('Choose a file under 25 MB.'); const b = new FormData(); b.append('file', f); try { return await api('POST', '/api/naijomi/upload', b) } catch (e) { left(e); throw e } }
export const njSrc = (id: string) => `/api/naijomi/files/${id}`
export function NjLoad<T>({ of, children }: { of: { data?: T; error: Error | null; reload: () => void }; children: (d: T) => ReactNode }) {
  useEffect(() => { if (of.error) left(of.error) }, [of.error])
  return of.data ? <>{children(of.data)}</> : of.error ? <Alert tone="bad" acts={<Button size="small" onClick={of.reload}>Try again</Button>}>{of.error.message}</Alert> : <Pulse />
}

/** Naijomi keeps money in kobo. */
export const naira = (kobo: number | null | undefined) => { const n = (kobo ?? 0) / 100; return `${n < 0 ? '-' : ''}₦${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}` }
export const hours = (h: number) => (h < 48 ? `${+h.toFixed(1)} hr` : `${+(h / 24).toFixed(1)} days`)
export const hrs = (h: number | null | undefined) => (h == null ? 'None yet' : hours(h))
/** Times on Naijomi are typed and shown in Nigeria time, which has no summer change. */
const WAT = 3_600_000
export const toBox = (ms?: number | null) => (ms ? new Date(ms + WAT).toISOString().slice(0, 16) : '')
export const fromBox = (s?: string) => (s ? Date.parse(s + ':00Z') - WAT : null)
export const watTime = (ms?: number | null) => (ms ? new Date(ms).toLocaleString('en-US', { timeZone: 'Africa/Lagos', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')
export const watDay = (ms?: number | null) => (ms ? new Date(ms).toLocaleDateString('en-US', { timeZone: 'Africa/Lagos', month: 'short', day: 'numeric', year: 'numeric' }) : '')
export const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean)
export const stamp = (ms: number) => when(new Date(ms).toISOString())

export type Tone = 'good' | 'warn' | 'bad' | 'info' | 'idle'
export const TOPIC: Record<string, string> = { income: 'Online income', marketing: 'Social media and marketing', va: 'VA and customer service', gigs: 'Freelancing', hiring: 'Remote jobs', trading: 'Forex and crypto', finance: 'Money and markets', ai: 'AI', tools: 'Tech and tools', business: 'Business', payments: 'Getting paid', nigeria: 'Nigeria today', scams: 'Scam alerts' }
export const topicName = (k: string) => TOPIC[k] ?? k
export const STAGE: Record<string, [string, Tone]> = { applied: ['Applied', 'warn'], shortlisted: ['Shortlisted', 'good'], interview: ['Interview', 'info'], offer: ['Offer', 'info'], hired: ['Hired', 'good'], declined: ['Not chosen', 'idle'], withdrawn: ['Withdrawn', 'idle'] }

/** A form whose fields can be set by name. */
export function useForm<T extends Record<string, any>>(start: T) { const [a, setA] = useState<T>(start), put = (o: Partial<T>) => setA((x) => ({ ...x, ...o })), s = (k: keyof T) => (v: any) => put({ [k]: v } as Partial<T>); return { a, put, s } }
export const Chips = ({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) => <Field label={label}>{() => <div className="chips" role="group" aria-label={label}>{options.map(([k, t]) => <button key={k} type="button" className="chip" aria-pressed={k === value} onClick={() => onChange(k)}>{t}</button>)}</div>}</Field>
export const Facts = ({ rows }: { rows: [string, ReactNode][] }) => <dl className="nj-facts">{rows.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
export const copy = (s: string, m: string) => navigator.clipboard.writeText(s).then(() => toast(m), () => oops(new Error('Your browser blocked copying.')))
export const seen = (x: { views?: number; viewers?: number; taps?: number }) => !x.views ? 'Nobody has opened it yet' : `${num(x.views ?? 0)} opened by ${num(x.viewers ?? 0)} people, ${num(x.taps ?? 0)} pressed the button`
