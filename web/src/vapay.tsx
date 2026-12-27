// The assistant's side of a quote: their hourly wage in naira, and every amount in dollars and naira at the app's naira rate.
import { useEffect, useState } from 'react'
import { api, ago, can, canPart, ngn, num, stale, useAct, useGet, usd } from './lib.ts'
import { Alert, Button, Load, Text } from './ui.tsx'
import { Rate, SetRate } from './money.tsx'
import { price, split } from '../../shared/desk.ts'

export const useRate = () => useGet<any>('/api/rate', 300)
const cents = (n: number) => usd(Math.round(n * 100) / 100)
/** An amount in dollars with its naira right under it. Without a rate only the dollars show. */
const Both = ({ d, r, n }: { d: number; r?: number | null; n?: number }) => (
  <>
    <b>{cents(d)}</b>
    {r ? <small>{ngn(n ?? d * r)}</small> : null}
  </>
)

/** "₦1,480 for $1", where it comes from, and the button to use another one. */
export function RateLine({ fx }: { fx: any }) {
  const [open, setOpen] = useState(false),
    [chart, setChart] = useState(false),
    x = fx.data
  if (!x) return null
  return (
    <div className="stack tight">
      <div className="row wrap">
        <span className="grow">
          {x.rate ? <b>{ngn(x.rate)} for $1</b> : 'No naira rate yet'}
          <small className="soft" style={{ display: 'block' }}>
            {x.manual
              ? 'Your own rate' + (x.live ? '. The live rate is ' + ngn(x.live) : '')
              : x.at
                ? 'Live rate, updated ' + ago(x.at)
                : 'It is being fetched.'}
          </small>
        </span>
        {x.days?.length > 1 && (
          <Button size="small" onClick={() => setChart(!chart)}>
            {chart ? 'Hide the chart' : 'Show the chart'}
          </Button>
        )}
        {can('staff_payments', 3) && (
          <Button size="small" onClick={() => setOpen(true)}>
            Change rate
          </Button>
        )}
      </div>
      {chart && <Rate days={x.days} />}
      {open && <SetRate now={x.rate} manual={x.manual} onClose={() => setOpen(false)} />}
    </div>
  )
}

export function VaPay({ hours, fx }: { hours: number; fx: any }) {
  const see = canPart('staff.pay'),
    d = useGet<any>(see ? '/api/desk/wage' : null),
    [typed, type] = useState<string | null>(null),
    [busy, act] = useAct(),
    full = hours >= 160,
    kind = full ? 'full' : 'part'
  // Full time and part time each have their own usual wage, so a typed one ends when the quote goes from one to the other.
  useEffect(() => type(null), [kind])
  if (!see) return null
  return (
    <div className="card stack">
      <h2>What the assistant earns</h2>
      <Load of={d}>
        {(w) => {
          const usual = w[kind],
            text = typed ?? String(usual),
            wage = Number(text),
            ok = text !== '' && Number.isFinite(wage) && wage > 0,
            rate = fx.data?.rate,
            p = price(hours),
            s = ok && p.valid && rate ? split(hours, wage, rate) : null
          return (
            <div className="stack" data-sensitive>
              <div className="row wrap" style={{ alignItems: 'flex-end' }}>
                <Text
                  type="number"
                  label="Hourly wage in naira"
                  min={1}
                  step="any"
                  inputMode="decimal"
                  value={text}
                  onChange={type}
                  help={ok && rate ? 'That is ' + cents(wage / rate) + ' an hour' : 'Type what they earn for one hour'}
                />
                {w.edit && ok && wage !== usual && (
                  <Button
                    busy={busy}
                    onClick={() =>
                      void act(
                        async () => {
                          await api('PUT', '/api/desk/wage', { [kind]: wage })
                          type(null)
                          await d.reload()
                          stale('/api/desk/wage')
                        },
                        'Saved as the usual ' + (full ? 'full-time' : 'part-time') + ' wage'
                      )
                    }
                  >
                    Save as usual {full ? 'full-time' : 'part-time'} wage
                  </Button>
                )}
              </div>
              {ok && wage !== usual && (
                <button type="button" className="link" style={{ justifySelf: 'start' }} onClick={() => type(null)}>
                  Back to the usual {ngn(usual)}
                </button>
              )}
              {!p.valid && <p className="soft">Choose at least 80 hours per month to see the amounts.</p>}
              {p.valid && ok && !rate && <p className="soft">The dollar amounts show once there is a naira rate.</p>}
              {s && (
                <>
                  {s.month.left <= 0 && <Alert tone="bad">At this wage the assistant costs as much as the client pays, or more.</Alert>}
                  <table className="va-split">
                    <thead>
                      <tr>
                        <th></th>
                        <th>Client pays</th>
                        <th>VA earns</th>
                        <th>Omira keeps</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(
                        [
                          ['Hour', s.hour],
                          ['Week', s.week],
                          ['Month', s.month],
                          ['Year', s.year]
                        ] as const
                      ).map(([k, x]) => (
                        <tr key={k}>
                          <th scope="row">{k}</th>
                          <td>
                            <Both d={x.client} r={rate} />
                          </td>
                          <td>
                            <Both d={x.pay} r={rate} n={x.payNgn} />
                          </td>
                          <td>
                            <Both d={x.left} r={rate} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="va-bar" role="img" aria-label={`The assistant earns ${s.payPct}%, Omira keeps ${100 - s.payPct}%`}>
                    <i style={{ width: Math.min(100, Math.max(0, s.payPct)) + '%' }} />
                  </div>
                  <div className="row wrap">
                    <span className="va-key pay grow">Assistant {num(s.payPct)}%</span>
                    <span className="va-key">Omira {num(100 - s.payPct)}%</span>
                  </div>
                  <small className="soft">What Omira keeps is before commissions, transfer fees, software and other costs.</small>
                </>
              )}
            </div>
          )
        }}
      </Load>
    </div>
  )
}
