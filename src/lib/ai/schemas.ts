/** What the model is asked to fill in, one root object for each kind of input. Lengths are cut afterwards. */
import { z } from 'zod'
import { Cefr } from '~/lib/shared/card'

const production = z.object({
  instruction: z.string().describe('One short instruction in English, such as "Fill the gap" or "Say it in Finnish".'),
  gapSentence: z.string().nullable().describe('A sentence in the language being learned with ___ where the answer goes. Null if the question is only the English meaning. It must not contain the answer.'),
  meaning: z.string().describe('The English meaning of what is asked for. It must not contain the answer.'),
  cue: z.string().nullable().describe('A base form or other cue, never the answer itself. Null if none is needed.'),
  answer: z.string().describe('The one model answer, in the language being learned.'),
  alsoAccept: z.array(z.string()).describe('Other fully correct answers. Usually empty.'),
})
const recognition = z.object({
  instruction: z.string().describe('One short instruction in English.'),
  shown: z.string().describe('The word, phrase or sentence in the language being learned that the learner sees.'),
  meaning: z.string().describe('What it means, in English.'),
})
export type ProductionCard = z.infer<typeof production>
export type RecognitionCard = z.infer<typeof recognition>

const cards = {
  production: z.array(production).min(2).max(3).describe('Two or three cards, never fewer than two, that make the learner produce the language.'),
  recognition: z.array(recognition).max(2).describe('Cards that test understanding.'),
}

const finnishItem = z.object({
  lemma: z.string().describe('The dictionary form in standard Finnish.'),
  partOfSpeech: z.string().describe('Part of speech in English, such as noun or verb.'),
  level: Cefr.describe('Estimated CEFR level.'),
  gloss: z.string().describe('A short English gloss.'),
  nuance: z.string().nullable().describe('How it is used and what the gloss does not say. Null if nothing needs saying.'),
  spokenLemma: z.string().describe('How the dictionary form is said in everyday speech (puhekieli). The same as the lemma if speech does not differ.'),
  forms: z
    .array(z.object({ label: z.string().describe('Name of the form in English, such as partitive or 1st person present.'), form: z.string().describe('The Finnish form.') }))
    .describe('The principal inflected forms.'),
  standardSentence: z.string().describe('A natural example sentence in standard Finnish (kirjakieli).'),
  spokenSentence: z.string().describe('The same sentence as it is said in everyday speech (puhekieli).'),
  sentenceMeaning: z.string().describe('English translation of the sentence.'),
  ...cards,
})
export type FinnishItem = z.infer<typeof finnishItem>

const englishItem = z.object({
  expression: z.string().describe('The word or expression in its base form.'),
  partOfSpeech: z.string().describe('Part of speech, or "expression".'),
  level: Cefr.describe('Estimated CEFR level.'),
  meaning: z.string().describe('What it means.'),
  pronunciation: z
    .string()
    .nullable()
    .optional()
    .describe('For words or short phrases (<= 4 words), syllable-broken pronunciation guide with *stressed* syllable marked in asterisks and middle dots between syllables, never all-caps (e.g. *chuffed*, *knack*·erd). Null for full sentences.'),
  nuance: z.string().describe('What sets it apart and when to use it.'),
  strength: z.string().describe('How strong or certain it is.'),
  register: z.string().describe('Its register, such as formal, neutral or informal.'),
  collocations: z.array(z.string()).min(2).max(4).describe('Natural collocations.'),
  nearSynonyms: z
    .array(z.object({ text: z.string().describe('A near-synonym.'), difference: z.string().describe('How it differs.') }))
    .min(1)
    .max(3)
    .describe('Near-synonyms, each with the difference.'),
  example: z.string().describe('A natural example sentence.'),
  upgrade: z
    .object({
      sentence: z.string().describe('A plainer sentence that this expression would improve.'),
      improved: z.string().describe('The sentence rewritten with the expression.'),
    })
    .describe('A sentence upgrade exercise.'),
  ...cards,
})
export type EnglishItem = z.infer<typeof englishItem>

export const FinnishWord = z.object({ item: finnishItem.describe('The word.') })
export const FinnishText = z.object({
  items: z.array(finnishItem).min(1).max(4).describe('The words or phrases in the text most worth learning.'),
})
export const EnglishItems = z.object({
  items: z.array(englishItem).min(1).max(3).describe('The expression given, or those in the text most worth learning.'),
})
export const Concept = z.object({
  title: z.string().describe('Short name of the grammar concept.'),
  level: Cefr.describe('Estimated CEFR level.'),
  explanation: z.string().describe('The idea, the pattern and the exceptions worth knowing, in English, at most 150 words. Mark Finnish forms like *this*.'),
  contrasts: z
    .array(
      z.object({
        a: z.string().describe('A Finnish sentence or form.'),
        aMeaning: z.string().describe('Its English meaning.'),
        b: z.string().describe('A contrasting Finnish sentence or form.'),
        bMeaning: z.string().describe('Its English meaning.'),
      }),
    )
    .min(2)
    .max(2)
    .describe('Two contrasting pairs.'),
  confusedWith: z.string().describe('The concept most likely to be mixed up with this one.'),
  howToTell: z.string().describe('How to tell the two apart.'),
  ...cards,
})
export type ConceptItem = z.infer<typeof Concept>
