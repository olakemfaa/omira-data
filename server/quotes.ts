// A motivational quote for each person. New at every sign-in, and never one they have seen until they have seen them all.
import { randomInt } from 'node:crypto'
import { all, now, one, run, setting } from './db.ts'
import { today } from './time.ts'
import type { Actor } from './auth.ts'

export type Quote = { text: string; by: string }
// Only quotes with a known source. Popular lines that are pinned on the wrong person are left out on purpose.
export const QUOTES: Quote[] = ([
  ['If there is no struggle, there is no progress.', 'Frederick Douglass'],
  ['Nothing ever comes to one, that is worth having, except as a result of hard work.', 'Booker T. Washington'],
  ['Success is to be measured not so much by the position that one has reached in life as by the obstacles which he has overcome while trying to succeed.', 'Booker T. Washington'],
  ['I got my start by giving myself a start.', 'Madam C. J. Walker'],
  ['Don\'t sit down and wait for the opportunities to come. Get up and make them.', 'Madam C. J. Walker'],
  ['Well done is better than well said.', 'Benjamin Franklin'],
  ['Diligence is the mother of good luck.', 'Benjamin Franklin'],
  ['Little strokes fell great oaks.', 'Benjamin Franklin'],
  ['One today is worth two tomorrows.', 'Benjamin Franklin'],
  ['He that can have patience can have what he will.', 'Benjamin Franklin'],
  ['Dost thou love life? Then do not squander time, for that\'s the stuff life is made of.', 'Benjamin Franklin'],
  ['The journey of a thousand miles begins with a single step.', 'Lao Tzu'],
  ['If it is not right, do not do it; if it is not true, do not say it.', 'Marcus Aurelius'],
  ['We suffer more often in imagination than in reality.', 'Seneca'],
  ['It is not because things are difficult that we do not dare; it is because we do not dare that they are difficult.', 'Seneca'],
  ['No great thing is created suddenly.', 'Epictetus'],
  ['First say to yourself what you would be; and then do what you have to do.', 'Epictetus'],
  ['Fortune favors the bold.', 'Virgil'],
  ['They can because they think they can.', 'Virgil'],
  ['Dripping water hollows out a stone.', 'Ovid'],
  ['He who has begun has half done. Dare to be wise; begin!', 'Horace'],
  ['Practice is the best of all instructors.', 'Publilius Syrus'],
  ['No one knows what he can do till he tries.', 'Publilius Syrus'],
  ['Our doubts are traitors, and make us lose the good we oft might win, by fearing to attempt.', 'William Shakespeare'],
  ['Strong reasons make strong actions.', 'William Shakespeare'],
  ['Things won are done; joy\'s soul lies in the doing.', 'William Shakespeare'],
  ['Better three hours too soon than a minute too late.', 'William Shakespeare'],
  ['To climb steep hills requires slow pace at first.', 'William Shakespeare'],
  ['Let us, then, be up and doing, with a heart for any fate.', 'Henry Wadsworth Longfellow'],
  ['The heights by great men reached and kept were not attained by sudden flight.', 'Henry Wadsworth Longfellow'],
  ['Nothing great was ever achieved without enthusiasm.', 'Ralph Waldo Emerson'],
  ['The reward of a thing well done, is to have done it.', 'Ralph Waldo Emerson'],
  ['Always do what you are afraid to do.', 'Ralph Waldo Emerson'],
  ['If you have built castles in the air, your work need not be lost; that is where they should be. Now put the foundations under them.', 'Henry David Thoreau'],
  ['Great works are performed, not by strength, but by perseverance.', 'Samuel Johnson'],
  ['Few things are impossible to diligence and skill.', 'Samuel Johnson'],
  ['Genius is one percent inspiration, ninety-nine percent perspiration.', 'Thomas Edison'],
  ['Chance favors only the prepared mind.', 'Louis Pasteur'],
  ['Far and away the best prize that life offers is the chance to work hard at work worth doing.', 'Theodore Roosevelt'],
  ['It is hard to fail, but it is worse never to have tried to succeed.', 'Theodore Roosevelt'],
  ['The only limit to our realization of tomorrow will be our doubts of today.', 'Franklin D. Roosevelt'],
  ['The time is always right to do what is right.', 'Martin Luther King Jr.'],
  ['I learned that courage was not the absence of fear, but the triumph over it.', 'Nelson Mandela'],
  ['After climbing a great hill, one only finds that there are many more hills to climb.', 'Nelson Mandela'],
  ['Since men have learned to shoot without missing, he has learned to fly without perching.', 'Chinua Achebe, on Eneke the bird'],
  ['If a child washed his hands he could eat with kings.', 'Chinua Achebe, Things Fall Apart'],
  ['If you don\'t like someone\'s story, write your own.', 'Chinua Achebe'],
  ['Optimism is the faith that leads to achievement.', 'Helen Keller'],
  ['You may encounter many defeats, but you must not be defeated.', 'Maya Angelou'],
  ['When a person says yes, their chi says yes.', 'Igbo proverb'],
  ['Fall seven times, stand up eight.', 'Japanese proverb'],
  ['Little by little, the bird builds its nest.', 'French proverb'],
  ['The best time to plant a tree was twenty years ago. The second best time is now.', 'Proverb'],
  ['Smooth seas do not make skillful sailors.', 'Proverb'],
  ['However long the night, the dawn will break.', 'African proverb'],
  ['Many hands make light work.', 'Proverb'],
  ['No act of kindness, no matter how small, is ever wasted.', 'Aesop'],
  ['Slow and steady wins the race.', 'Aesop'],
  ['The harder the conflict, the more glorious the triumph.', 'Thomas Paine'],
  ['I attribute my success to this: I never gave or took any excuse.', 'Florence Nightingale'],
  ['One never notices what has been done; one can only see what remains to be done.', 'Marie Curie'],
  ['I am not afraid of storms, for I am learning how to sail my ship.', 'Louisa May Alcott'],
  ['To strive, to seek, to find, and not to yield.', 'Alfred, Lord Tennyson'],
  ['I am the master of my fate, I am the captain of my soul.', 'William Ernest Henley'],
  ['What do we live for, if it is not to make life less difficult to each other?', 'George Eliot'],
  ['Procrastination is the thief of time.', 'Edward Young'],
  ['Strength does not come from physical capacity. It comes from an indomitable will.', 'Mahatma Gandhi'],
  ['Never give up then, for that is just the place and time that the tide will turn.', 'Harriet Beecher Stowe'],
  ['Knowing is not enough; we must apply. Willing is not enough; we must do.', 'Johann Wolfgang von Goethe'],
  ['The greatest mistake you can make in life is to be continually fearing you will make one.', 'Elbert Hubbard'],
] as [string, string][]).map(([text, by]) => ({ text, by }))

/** The admin's own lines: one on each line, with the name after the last " - ". */
export const ownQuotes = (): Quote[] => String(setting('quotes', '')).split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => { const m = /^(.+?)\s+[-–—]\s+([^-–—]{2,80})$/.exec(l), clean = (s: string) => s.trim().replace(/^["“]+|["”]+$/g, ''); return m ? { text: clean(m[1]!), by: m[2]!.trim() } : { text: clean(l), by: '' } })

/** Any quote at all, for the sign-in page. A new one each time the page opens. */
export const anyQuote = (): Quote => { const pool = [...ownQuotes(), ...QUOTES]; return pool[randomInt(pool.length)]! }

/** The same quote stays for the whole sign-in. Somebody who stays signed in gets a new one each day. */
export function quoteFor(a: Actor): Quote | null {
  if (!a.sessionId) return null
  const pool = [...ownQuotes(), ...QUOTES], day = today(), turn = `${a.sessionId.slice(0, 24)} ${day}`, last = one('SELECT quote, turn FROM quotes_shown WHERE user_id=? ORDER BY n DESC LIMIT 1', a.userId), same = last?.turn === turn ? pool.find((q) => q.text === last.quote) : null; if (same) return same
  const seen = new Set(all('SELECT quote FROM quotes_shown WHERE user_id=?', a.userId).map((r) => r.quote)); let left = pool.filter((q) => !seen.has(q.text))
  if (!left.length) { run('DELETE FROM quotes_shown WHERE user_id=?', a.userId); left = pool.length > 1 ? pool.filter((q) => q.text !== last?.quote) : pool }
  const q = left[randomInt(left.length)]!; run('INSERT INTO quotes_shown (user_id, quote, turn, at) VALUES (?,?,?,?)', a.userId, q.text, turn, now()); return q
}
