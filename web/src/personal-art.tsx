import { useId } from 'react'

const series = (count: number, draw: (i: number) => React.ReactNode) => Array.from({ length: count }, (_, i) => draw(i))
export function Artwork({ scene }: { scene: string }) {
  const pattern = useId()
  if (scene === 'None' || scene === 'Original') return null
  return <svg className="personal-art" data-scene={scene} aria-hidden viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" fill="none" stroke="currentColor">
    {scene === 'Lagos bridge' && <>
      <circle cx="278" cy="113" r="64" fill="currentColor" fillOpacity=".12"/><circle cx="278" cy="113" r="77" opacity=".25"/>
      <g opacity=".29">{series(29,i => <rect key={i} x={i*15} y={174-i*1.05-(i*47%63)} width={8+i%7} height={40+i*47%63}/>)}</g>
      <path d="M0 213L401 181M0 217L401 185" strokeWidth="2"/><path d="M265 260L294 46L302 46L330 255M294 46L304 254" strokeWidth="3"/>
      <g opacity=".76">{series(16,i => <path key={i} d={`M${65+i*13} ${207-i}L${294-i} ${48+i*7} M${302+i} ${48+i*7}L${451-i*8} ${177+i*.64}`}/>)}</g>
      <g opacity=".4">{series(50,i => <path key={i} d={`M${i*71%400} ${219+i*13%76}h${12+i%7*6}`}/>)}</g>
    </>}
    {scene === 'Woven' && <>
      <defs><pattern id={pattern} width="78" height="78" patternUnits="userSpaceOnUse">
        <path d="M0 0L39 39L78 0M0 78L39 39L78 78" strokeWidth="7"/><path d="M0 13L26 39L0 65M78 13L52 39L78 65M16 0L39 23L62 0M16 78L39 55L62 78" strokeWidth="2"/><path d="M0 28L11 39L0 50M78 28L67 39L78 50" strokeWidth="5"/>
      </pattern></defs><rect x="-60" y="-60" width="520" height="420" fill={'url(#'+pattern+')'} opacity=".55" transform="rotate(-10 200 150)"/>
    </>}
    {scene === 'Mountains' && <>
      <circle cx="271" cy="102" r="56" fill="currentColor" opacity=".75"/>
      {series(5,i => <path key={i} fill="currentColor" fillOpacity=".13" transform={`translate(${-30*i},${i*33})`} d="M0 178L119 135L154 147L211 102L298 165L365 95L414 136L486 98L580 170V325H0Z"/>)}
    </>}
    {scene === 'Waves' && series(33,i => <path key={i} opacity=".65" d={`M-10 ${98+i*6} Q125 ${-100+i*13} 240 ${155+i*3} T430 ${31+i*7}`}/>)}
    {scene === 'Architecture' && series(14,i => <path key={i} opacity=".6" d={`M${70+i*13} 320V${200-i*6}l150 -100 90 62V320M${220+i*13} ${100-i*6}V320`}/>)}
    {(scene === 'Crown' || scene === 'Arc') && <>
      {series(19,i => <ellipse key={i} cx="273" cy="150" rx={65+i*8} ry={65+i*4} opacity={.66-i*.027} transform={`rotate(${i*5} 273 150)`}/>)}
      <path strokeWidth="2" strokeLinejoin="round" d={scene === 'Crown' ? 'M236 129L254 145L273 119L292 145L310 129L300 171H246ZM247 178H299' : 'M237 150L273 113L309 150L273 187ZM250 150L273 127L296 150L273 173Z'}/>
    </>}
  </svg>
}

export function Ambience({ effect }: { effect: string }) {
  if (effect === 'Off') return null
  return <div className="ambience" aria-hidden data-effect={effect}>{series(effect === 'Reflections' ? 3 : 28, i =>
    <i key={i} style={{left: (21 + i*37%79) + '%',top:(i*43%100)+'%', animationDelay: -i*.59+'s', animationDuration: (effect === 'Rain' ? 1.6 : 5) + i%6*.47+'s'}} />)}</div>
}
