// The picture behind a form: Lagos in the early morning. The sun comes up as people answer. Drawn in the form's own color, so any color works. With a second color it is night: that color lights the sky, and a black car drives by under street lamps.
import { memo, type CSSProperties } from 'react'

const rgb = (h: string) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16)), mix = (a: string, b: string, t: number) => { const x = rgb(a), y = rgb(b); return `#${x.map((v, k) => Math.round(v + (y[k]! - v) * t).toString(16).padStart(2, '0')).join('')}` }
/** Buildings as [left, width, top, roof]. Roof: 0 flat, 1 stepped, 2 mast, 3 slanted. */
const FAR: number[][] = [[0, 60, 330, 0], [64, 44, 300, 1], [112, 70, 338, 0], [776, 34, 326, 0], [812, 40, 310, 0], [856, 66, 256, 2], [926, 48, 300, 3], [980, 60, 272, 0], [1044, 44, 230, 1], [1092, 70, 290, 0], [1166, 50, 246, 3], [1220, 62, 282, 0], [1286, 46, 218, 2], [1336, 70, 270, 1], [1410, 52, 298, 0], [1466, 60, 262, 0], [1530, 70, 306, 3]]
const NEAR: number[][] = [[790, 54, 340, 0], [850, 72, 318, 1], [930, 50, 348, 0], [1000, 64, 306, 0], [1070, 84, 334, 3], [1160, 56, 288, 2], [1222, 74, 326, 0], [1302, 60, 300, 1], [1368, 86, 342, 0], [1460, 58, 312, 0], [1524, 76, 334, 1]]
const roof = ([x, w, y, r]: number[]) => `M${x} 402V${y}` + (r === 1 ? `h${w! * 0.25}v-14h${w! * 0.5}v14h${w! * 0.25}` : r === 2 ? `h${w! * 0.44}v-38h${w! * 0.12}v38h${w! * 0.44}` : r === 3 ? `l${w} -20v20` : `h${w}`) + 'V402z'
const far = FAR.map(roof).join(''), near = NEAR.map(roof).join('')
/** Lit windows, always in the same places. */
const lit = NEAR.flatMap(([x, w, y], n) => { const out: [number, number, number][] = []; for (let r = 0; y! + 14 + r * 13 < 392; r++) for (let c = 0; 9 + c * 12 < w! - 8; c++) if ((n * 7 + r * 5 + c * 11 + r * c) % 6 === 0) out.push([x! + 9 + c * 12, y! + 14 + r * 13, (n + r + c) % 4]); return out })
const cables = Array.from({ length: 13 }, (_x, k) => { const d = 24 + k * 19; return `M430 ${176 + k * 7}L${430 - d} 372M430 ${176 + k * 7}L${430 + d} 372` }).join('')
const frond = (x: number, y: number, s: number) => [[-52, -6], [-42, -28], [-16, -40], [16, -40], [42, -28], [52, -6]].map(([a, b]) => `M${x} ${y}q${a! * 0.55 * s} ${(b! - 14) * s} ${a! * s} ${(b! + 22) * s}q${-a! * 0.35 * s} ${-20 * s} ${-a! * s} ${-(b! + 22) * s}z`).join('')
const palm = (x: number, y: number, s: number, lean: number) => `M${x - 5 * s} 524Q${x + lean * 0.3} ${(524 + y) / 2} ${x + lean} ${y}h${5 * s}Q${x + lean * 0.4 + 8 * s} ${(524 + y) / 2} ${x + 7 * s} 524z` + frond(x + lean + 2 * s, y, s)

const LAMPS = Array.from({ length: 13 }, (_x, k) => 24 + k * 128)

export const Scene = memo(function Scene({ color, light, part, accent }: { color: string; light: boolean; part: number; accent?: string }) {
  const c = /^#[0-9a-f]{6}$/i.test(color) ? color : '#053d2a', a = !light && accent && /^#[0-9a-f]{6}$/i.test(accent) ? accent : undefined, glow = a && rgb(a).join(' '), deep = light ? '#6b5a3a' : a ? '#040102' : '#00110b', tone = (t: number) => mix(c, deep, t)
  return <div className="fl-scene" aria-hidden style={{ '--top': tone(light ? 0 : 0.34), '--rise': 0.1 + 0.9 * part, '--low': mix(c, light ? '#ffffff' : a ?? '#0b7350', light ? 0.25 : 0.42), '--ground': tone(light ? 0.4 : 0.72), '--glow': light ? 'rgb(255 160 80 / .6)' : a ? `rgb(${glow} / .7)` : 'rgb(236 116 44 / .62)', '--glow2': light ? 'rgb(255 190 120 / .25)' : a ? `rgb(${glow} / .24)` : 'rgb(214 96 52 / .2)', '--sun': light ? '#f59a45' : a ? mix(a, '#ff4a36', 0.45) : '#c4561a' } as CSSProperties}>
    <div className="fl-dawn" />
    <svg viewBox="0 0 1600 524" preserveAspectRatio="xMaxYMax slice">
      <defs><clipPath id="fl-sky"><rect width="1600" height="402" /></clipPath><linearGradient id="fl-water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={mix(c, light ? '#ffffff' : a ?? '#0f7a5a', 0.3)} /><stop offset="1" stopColor={tone(light ? 0.06 : 0.45)} /></linearGradient></defs>
      <g clipPath="url(#fl-sky)"><circle className="fl-sun" cx="690" cy="250" r="74" /></g>
      <path d={far} fill={mix(c, light ? deep : a ?? '#2a8f6c', light ? 0.12 : 0.24)} />
      <g className="fl-birds" fill="none" stroke={light ? tone(0.5) : 'rgb(255 255 255 / .55)'} strokeWidth="2.4" strokeLinecap="round"><path d="M0 120q9 -10 17 0q9 -10 17 0M44 98q7 -8 13 0q7 -8 13 0M58 134q6 -7 11 0q6 -7 11 0" /></g>
      <path d={near} fill={tone(light ? 0.22 : 0.3)} />
      <g fill={a ? '#ffa48f' : '#ffc46b'}>{lit.map(([x, y, k]) => <rect key={`${x}-${y}`} className={k ? undefined : `fl-lit d${(x + y) % 3}`} x={x} y={y} width="5" height="6" opacity={light ? 0.9 : 0.72} />)}</g>
      <rect y="401" width="1600" height="123" fill="url(#fl-water)" />
      <g className="fl-shine" stroke={a ? mix(a, '#ff8a78', 0.7) : '#f3a765'} strokeWidth="3" strokeLinecap="round"><path d="M640 414h100M660 428h68M630 443h92M676 459h58M650 477h44" /></g>
      <g className="fl-ripple" stroke={light ? tone(0.3) : 'rgb(255 255 255 / .16)'} strokeWidth="2" strokeLinecap="round"><path d="M90 430h70M300 452h96M520 424h48M820 446h84M1010 424h60M1180 462h110M1360 434h72M210 486h84M900 488h70M1450 480h90" /></g>
      {a ? <g><path d={LAMPS.map((x) => `M${x} 374V312q0 -8 8 -8h12v4h-11q-5 0 -5 5V374z`).join('')} fill={mix(c, '#ffffff', 0.26)} />{LAMPS.map((x) => <g key={x}><path d={`M${x + 14} 310L${x - 14} 372h56z`} fill="rgb(255 214 190 / .07)" /><rect x={x + 11} y="306" width="11" height="4" rx="2" fill="#ffe3d3" /></g>)}</g> : <g><path d={cables} stroke={mix(c, light ? deep : '#ffffff', light ? 0.4 : 0.2)} strokeWidth="1.6" fill="none" /><path d="M420 420L427 150h7L441 420z" fill={mix(c, light ? deep : '#ffffff', light ? 0.45 : 0.24)} /></g>}
      {a ? <g className="fl-bus fl-car"><path d="M55 362L142 350V373z" fill="rgb(255 232 214 / .3)" /><path d="M0 361q0 -4 5 -5l7 -1l8 -9q2 -2 5 -2h13q4 0 6 3l6 8l7 2q3 1 3 4v7q0 2 -2 2H2q-2 0 -2 -2z" fill="#060203" /><path d="M15 355l6 -7q1 -1 3 -1h4v8zM31 347h7q2 0 3 2l4 6H31z" fill="#7d3a3f" /><rect x="0" y="359" width="3" height="5" fill="#ff3b30" /><rect x="55" y="359" width="4" height="4" fill="#fff1e6" /><circle cx="13" cy="370" r="5" fill="#000" /><circle cx="13" cy="370" r="2" fill="#8d8587" /><circle cx="46" cy="370" r="5" fill="#000" /><circle cx="46" cy="370" r="2" fill="#8d8587" /></g> : <g className="fl-bus"><rect x="0" y="352" width="42" height="19" rx="4" fill="#f2b61f" /><rect x="0" y="361" width="42" height="3" fill="#1c1c1c" /><path d="M5 355h7v5h-7zM15 355h7v5h-7zM25 355h7v5h-7zM35 355h5v5h-5z" fill="#17322a" /><circle cx="10" cy="371" r="4" fill="#111" /><circle cx="32" cy="371" r="4" fill="#111" /></g>}
      <path d="M0 372H1600V380H0zM60 380h12v26h-12zM190 380h12v26h-12zM670 380h12v26h-12zM800 380h12v26h-12zM930 380h12v26h-12zM1060 380h12v26h-12zM1190 380h12v26h-12zM1320 380h12v26h-12zM1450 380h12v26h-12z" fill={mix(c, light ? deep : '#ffffff', light ? 0.42 : 0.2)} />
      <g className="fl-palms" fill={tone(light ? 0.4 : 0.72)}><path d={palm(1500, 300, 1.25, 26) + palm(1566, 350, 1, -14) + palm(60, 356, 1.05, 18)} /><path d="M0 526V504q110 -14 240 4t360 6t420 2t300 -8t280 -10V526z" /></g>
    </svg>
  </div>
})
