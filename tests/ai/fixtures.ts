/** Recorded-style model answers for the capture tests. No test asks a real model. */
import { MockLanguageModelV4 } from 'ai/test'
import type { Models } from '~/lib/ai/provider.server'

export const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
}

export function mockModels(answer: unknown, reason: 'stop' | 'content-filter' | 'length' = 'stop') {
  const model = new MockLanguageModelV4({
    doGenerate: () =>
      Promise.resolve({
        content: [{ type: 'text' as const, text: typeof answer === 'string' ? answer : JSON.stringify(answer) }],
        finishReason: { unified: reason, raw: undefined },
        usage,
        warnings: [],
      }),
  })
  const used: string[] = []
  const models: Models = { provider: 'mock', model: (use) => (used.push(use), model) }
  return { model, models, used }
}

const say = (meaning: string, answer: string, gapSentence: string | null = null) => ({
  instruction: 'Say it in Finnish', gapSentence, meaning, cue: null, answer, alsoAccept: [],
})

export const doorItem = {
  lemma: 'ovi',
  partOfSpeech: 'noun',
  level: 'A1.2',
  gloss: 'door',
  nuance: 'The partitive is *ovea*.',
  spokenLemma: 'ovi',
  forms: [{ label: 'partitive', form: 'ovea' }, { label: 'genitive', form: 'oven' }],
  standardSentence: 'Minä avaan oven.',
  spokenSentence: 'Mä avaan oven.',
  sentenceMeaning: 'I open the door.',
  production: [say('I open the door.', 'oven', 'Minä avaan ___.'), say('a door', 'ovi')],
  recognition: [{ instruction: 'What does it mean?', shown: 'ovi', meaning: 'door' }],
}

export const hedgeItem = {
  expression: 'to hedge one’s bets',
  partOfSpeech: 'expression',
  level: 'C1',
  meaning: 'to avoid committing to one outcome',
  nuance: 'Suggests deliberate caution.',
  strength: 'moderate',
  register: 'neutral',
  collocations: ['hedge your bets on', 'a way of hedging its bets'],
  nearSynonyms: [{ text: 'to sit on the fence', difference: 'Avoids an opinion, not a risk.' }],
  example: 'The firm hedged its bets by funding both.',
  upgrade: { sentence: 'They avoided choosing, to be safe.', improved: 'They hedged their bets.' },
  production: [say('avoid committing', 'hedge our bets', 'We should ___ and apply to both.'), say('She protects herself both ways.', 'She hedges her bets.')],
  recognition: [],
}

export const conceptAnswer = {
  title: 'Total and partial object',
  level: 'B1.1',
  explanation: 'A finished, bounded action takes the total object: *omenan*. Otherwise the partitive: *omenaa*.',
  contrasts: [
    { a: 'Syön omenan.', aMeaning: 'I will eat the apple.', b: 'Syön omenaa.', bMeaning: 'I am eating an apple.' },
    { a: 'Luin kirjan.', aMeaning: 'I read the book.', b: 'Luin kirjaa.', bMeaning: 'I was reading a book.' },
  ],
  confusedWith: 'The partitive after numbers',
  howToTell: 'A number above one always takes the partitive singular.',
  production: [say('I will eat the apple.', 'omenan', 'Syön ___.'), say('I am eating an apple.', 'omenaa', 'Syön ___.')],
  recognition: [],
}
