// Chrome stops a swipe that starts inside an element with `overscroll-behavior: contain`, even when that element does not scroll.
// `main` is also used on pages where the whole document scrolls, so only `#main`, inside the app, may have it.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

test('pages outside the app frame can be swiped on a phone', () => {
  for (const [, who, rules] of readFileSync('web/src/app.css', 'utf8').matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (/overscroll-behavior:\s*contain/.test(rules!)) assert.ok(!who!.split(',').some((x) => /(^|\s)main$/.test(x.trim())), `"${who!.trim()}" would stop swipes`)
})
