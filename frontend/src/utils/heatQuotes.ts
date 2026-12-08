/**
 * Funny banter quotes mocking the batter or bowler to turn up the heat during matches.
 * Designed to trigger randomly 3 times per innings.
 */

export interface HeatQuote {
  id: string
  target: 'BATTER' | 'BOWLER'
  text: string
}

type QuoteTemplate = (batter: string, bowler: string) => string

const OUT_BATTER_QUOTES: QuoteTemplate[] = [
  (batter) => `${batter} walked in like Virat Kohli and walked out like a bad Wi-Fi signal.`,
  (batter) => `Blink and you missed ${batter}'s entire career at the crease.`,
  (batter, bowler) => `${batter} really saw ${bowler}'s mind and still picked the exact same number. Pure charity.`,
  (batter) => `Someone check ${batter}'s pulse — that wicket was donated gift-wrapped.`,
  (batter) => `${batter} came for a masterclass and left with a participation certificate.`,
  (batter, bowler) => `${bowler} didn't even try and ${batter} still packed their bags.`,
]

const ONE_GAP_QUOTES: QuoteTemplate[] = [
  (batter, bowler) => `1 digit away from a wicket! ${bowler} is punching the air right now.`,
  (batter, bowler) => `${batter} survived ${bowler} by a single number — pure plot armor.`,
  (batter, bowler) => `${bowler} read ${batter}'s mind and STILL missed by 1. Tragic.`,
  (batter) => `That 1-run gap just aged ${batter} by five years.`,
  (batter, bowler) => `Bruh moment of the over: ${bowler} had ${batter} dead to rights and blinked by 1.`,
]

const BOUNDARY_BOWLER_QUOTES: QuoteTemplate[] = [
  (batter, bowler) => `${bowler} is bowling pure charity right now — ${batter} says thank you for the free runs.`,
  (_batter, bowler) => `Did ${bowler} forget the goal is to MATCH the batter, not fund their century?`,
  (batter, bowler) => `${bowler}'s game plan: close eyes, hope for the best, watch ${batter} smash boundaries.`,
  (batter, bowler) => `${batter} is treating ${bowler} like a warm-up bowling machine.`,
  (_batter, bowler) => `Somebody hand ${bowler} a GPS — their guesses are in a different zip code.`,
  (_batter, bowler) => `At this rate ${bowler} is going to need a second mortgage for all these runs.`,
]

const GENERAL_BATTER_QUOTES: QuoteTemplate[] = [
  (batter) => `${batter} is sweating over a finger-guessing game like it's the World Cup final.`,
  (batter, bowler) => `${batter} is playing 4D chess while ${bowler} is just rolling dice.`,
  (batter) => `Safe single? ${batter}, the crowd didn't tune in for cautious arithmetic.`,
  (batter) => `${batter} is overthinking this harder than a math exam.`,
]

const GENERAL_BOWLER_QUOTES: QuoteTemplate[] = [
  (_batter, bowler) => `${bowler} is guessing numbers like they're trying to unlock someone else's phone.`,
  (_batter, bowler) => `Zero mind games working for ${bowler} right now — turn up the heat!`,
  (batter, bowler) => `${bowler} staring at ${batter}'s soul and still guessing wrong.`,
  (_batter, bowler) => `Breaking news: ${bowler} still hasn't figured out numbers 1 through 6.`,
]

/**
 * Pick 3 distinct random delivery numbers within an innings to trigger quotes.
 * Bounds the window for low-wicket matches so all 3 quotes have a real chance
 * to appear before an early all-out.
 */
export function scheduleInningsQuoteSlots(totalOvers: number, wicketsLimit: number): Set<number> {
  const totalBalls = Math.max(3, totalOvers * 6)
  const effectiveSpan =
    wicketsLimit <= 1
      ? Math.max(3, Math.min(totalBalls, 6))
      : wicketsLimit === 2
      ? Math.max(3, Math.min(totalBalls, 10))
      : totalBalls

  const pool = Array.from({ length: effectiveSpan }, (_, idx) => idx + 1)
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return new Set(pool.slice(0, Math.min(3, pool.length)))
}

/**
 * Select a context-aware funny roast mocking either the batter or the bowler.
 */
export function pickFunnyHeatQuote(opts: {
  batterName: string
  bowlerName: string
  isOut: boolean
  isOneGap: boolean
  runsScored: number
  usedTemplates: Set<string>
}): HeatQuote {
  const batter = opts.batterName || 'Batter'
  const bowler = opts.bowlerName || 'Bowler'

  let candidates: Array<{ target: 'BATTER' | 'BOWLER'; tpl: QuoteTemplate; key: string }> = []

  if (opts.isOut) {
    candidates = OUT_BATTER_QUOTES.map((tpl, i) => ({ target: 'BATTER', tpl, key: `out-${i}` }))
  } else if (opts.isOneGap) {
    candidates = ONE_GAP_QUOTES.map((tpl, i) => ({
      target: i % 2 === 0 ? 'BOWLER' : 'BATTER',
      tpl,
      key: `gap-${i}`,
    }))
  } else if (opts.runsScored >= 4) {
    candidates = BOUNDARY_BOWLER_QUOTES.map((tpl, i) => ({ target: 'BOWLER', tpl, key: `bnd-${i}` }))
  } else {
    candidates = [
      ...GENERAL_BATTER_QUOTES.map((tpl, i) => ({ target: 'BATTER' as const, tpl, key: `gb-${i}` })),
      ...GENERAL_BOWLER_QUOTES.map((tpl, i) => ({ target: 'BOWLER' as const, tpl, key: `gw-${i}` })),
    ]
  }

  const unused = candidates.filter((c) => !opts.usedTemplates.has(c.key))
  const pool = unused.length > 0 ? unused : candidates
  const chosen = pool[Math.floor(Math.random() * pool.length)]
  opts.usedTemplates.add(chosen.key)

  return {
    id: `${chosen.key}-${Date.now()}`,
    target: chosen.target,
    text: chosen.tpl(batter, bowler),
  }
}
