import { describe, expect, it } from 'vitest'
import { buildManual, buildNotes, carried, editsFrom, manualFrom, ticked } from '~/components/capture/draft'
import { DECISION_KEY, decisionSteps, decisionTable, walk } from '~/components/finnish/decision'
import { cellParts } from '~/components/finnish/table'
import { byDomain } from '~/components/finnish/toc'
import { commandFor, type KeyPress } from '~/components/keys/keymap'
import { sayTarget, soundPlaces } from '~/components/review/say'
import { readSettings, readRetention, fieldsOf, isSettingsDirty } from '~/components/settings/form'
import { editedWords, pageRange, statusWords } from '~/components/words/format'
import type { Suggestion } from '~/lib/shared/capture'
import type { ChapterBody } from '~/lib/shared/content'
import type { CollectionSummary } from '~/lib/shared/library'
import { DEFAULT_SETTINGS } from '~/lib/shared/scheduling'
import chapter from '~/content/chapters/object/decision.json'

const press = (key: string, shiftKey = false): KeyPress => ({ key, shiftKey, metaKey: false, ctrlKey: false, altKey: false, isComposing: false, repeat: false })

describe('REQ-011 and REQ-022 keys for sound, register and doubt', () => {
  it('maps A, Shift+A, R and D, and only with single keys on', () => {
    expect(commandFor(press('a'), 'page', true)).toEqual({ type: 'play', slow: false })
    expect(commandFor(press('A', true), 'page', true)).toEqual({ type: 'play', slow: true })
    expect(commandFor(press('r'), 'page', true)).toEqual({ type: 'register' })
    expect(commandFor(press('d'), 'page', true)).toEqual({ type: 'doubt' })
    for (const key of ['a', 'r', 'd']) {
      expect(commandFor(press(key), 'page', false)).toBeNull()
      expect(commandFor(press(key), 'text', true)).toBeNull()
    }
  })
})

const answer = { lang: 'fi' as const, display: 'pöydällä', accept: ['pöydällä'], reject: [], lemma: null, features: null, form: null, note: null, examples: [{ standard: 'Se on pöydällä.', spoken: 'Se on pöydäl.', regional: null, gloss: null }] }
const prompt = { lang: 'fi' as const, instruction: 'Type', text: 'Kirja on ___.', cue: 'pöytä', gloss: null }

describe('REQ-011 what is said on a card', () => {
  it('REQ-011 reads a question aloud without its marks', () => {
    const question = { mode: 'flip', track: 'fi', prompt: { lang: 'en', instruction: 'Say it', text: 'Which syllable of *banaani* has the stress?', cue: null, gloss: null }, answer: { lang: 'en', display: 'The first', examples: [] } }
    expect(sayTarget(question as unknown as Parameters<typeof sayTarget>[0], false, 'standard')?.text).toBe('Which syllable of banaani has the stress?')
  })

  it('says nothing of a gap before reveal, and the whole sentence after', () => {
    const card = { mode: 'typed' as const, track: 'fi' as const, prompt, answer }
    expect(sayTarget(card, false, 'standard')).toBeNull()
    expect(sayTarget(card, true, 'standard')?.text).toBe('Kirja on pöydällä.')
    expect(sayTarget(card, true, 'spoken')?.text).toBe('Se on pöydäl.')
  })
  it('REQ-034 leaves a conversation to the buttons beside its lines', () => {
    const card = { mode: 'upgrade' as const, track: 'fi' as const, prompt: { ...prompt, lang: 'en' as const, turns: [] }, answer }
    expect(sayTarget(card, false, 'spoken')).toBeNull()
    expect(sayTarget(card, true, 'spoken')).toBeNull()
  })
  it('says the word of a recognition card, not its English meaning', () => {
    const card = { mode: 'flip' as const, track: 'fi' as const, prompt: { ...prompt, text: 'pöytä' }, answer: { ...answer, lang: 'en' as const, display: 'table', examples: [] } }
    expect(sayTarget(card, false, 'standard')).toEqual({ text: 'pöytä', lang: 'fi' })
    expect(sayTarget(card, true, 'standard')).toEqual({ text: 'pöytä', lang: 'fi' })
  })
  it('R7.4.2 never leaks prompt.audio before reveal, and replays it after reveal', () => {
    const card = {
      mode: 'listen' as const,
      track: 'fi' as const,
      prompt: { lang: 'en' as const, instruction: 'Listen', text: 'What does the speaker say?', cue: null, gloss: null, audio: 'Mä oon kotona.', options: ['Minä olen kotona.', 'Minä menen kotiin.'] },
      answer: { ...answer, lang: 'fi' as const, display: 'Minä olen kotona.', examples: [{ standard: 'Minä olen kotona.', spoken: 'Mä oon kotona.', regional: null, gloss: 'I am at home.' }] },
    }
    expect(sayTarget(card, false, 'standard')).toBeNull()
    expect(sayTarget(card, false, 'spoken')).toBeNull()
    expect(sayTarget(card, true, 'standard')).toEqual({ text: 'Mä oon kotona.', lang: 'fi' })
    expect(sayTarget(card, true, 'spoken')).toEqual({ text: 'Mä oon kotona.', lang: 'fi' })
  })
})

describe('REQ-011 each sound stands beside its text', () => {
  const flip = { mode: 'flip' as const, track: 'fi' as const, prompt: { ...prompt, text: 'olla', cue: null }, answer: { ...answer, lang: 'en' as const, display: 'to be' } }
  const word = { text: 'olla', lang: 'fi' }

  it('keeps the word of a recognition card beside the word, before and after reveal', () => {
    expect(soundPlaces(flip, false, 'standard')).toEqual({ prompt: word, answer: null, heard: null, first: 'prompt' })
    expect(soundPlaces(flip, true, 'standard')).toEqual({ prompt: word, answer: null, heard: null, first: 'prompt' })
  })
  it('starts with the spoken sentence once the card is switched to spoken', () => {
    expect(soundPlaces(flip, true, 'spoken').first).toBe('spoken')
  })
  it('gives a gap no sound before reveal, and puts the whole sentence beside the answer', () => {
    const card = { mode: 'typed' as const, track: 'fi' as const, prompt, answer }
    expect(soundPlaces(card, false, 'standard')).toEqual({ prompt: null, answer: null, heard: null, first: null })
    expect(soundPlaces(card, true, 'standard')).toEqual({ prompt: null, answer: { text: 'Kirja on pöydällä.', lang: 'fi' }, heard: null, first: 'answer' })
  })
  it('has nothing beside the text of a listening card before reveal, and then beside what was heard', () => {
    const card = { mode: 'listen' as const, track: 'fi' as const, prompt: { ...prompt, lang: 'en' as const, text: 'What is said?', audio: 'Mä oon kotona.' }, answer: { ...answer, display: 'Minä olen kotona.' } }
    expect(soundPlaces(card, false, 'standard')).toEqual({ prompt: null, answer: null, heard: null, first: null })
    expect(soundPlaces(card, true, 'spoken')).toEqual({ prompt: null, answer: null, heard: { text: 'Mä oon kotona.', lang: 'fi' }, first: 'heard' })
    const plain = { ...card, prompt: { ...card.prompt, audio: undefined } }
    expect(soundPlaces(plain, false, 'standard').first).toBeNull()
    expect(soundPlaces(plain, true, 'standard')).toMatchObject({ prompt: null, answer: { text: 'Minä olen kotona.' }, first: 'answer' })
  })
  it('follows the register to the side of a register card that is spoken', () => {
    const card = { mode: 'register' as const, track: 'fi' as const, prompt: { ...prompt, text: 'Se on pöydällä.' }, answer: { ...answer, display: 'Se on pöydäl.', register: 'spoken' as const } }
    expect(soundPlaces(card, true, 'standard')).toMatchObject({ prompt: { text: 'Se on pöydällä.' }, answer: { text: 'Se on pöydäl.' }, first: 'answer' })
    const back = { ...card, prompt: { ...card.prompt, text: 'Se on pöydäl.' }, answer: { ...card.answer, display: 'Se on pöydällä.', register: 'standard' as const } }
    expect(soundPlaces(back, true, 'spoken').first).toBe('prompt')
  })
})

describe('REQ-005 the object decision tree', () => {
  const body = chapter.body as ChapterBody
  it('belongs to fi.object.decision alone, and asks the three questions of its table and a fourth', () => {
    expect(decisionTable('fi.object.total-forms', body)).toBeNull()
    const table = decisionTable(DECISION_KEY, body)
    if (!table) throw new Error('The chapter has lost its table of steps.')
    const steps = decisionSteps(table)
    expect(steps).toHaveLength(4)
    expect(walk(steps, [true])).toEqual({ open: null, result: 'Partitive object.' })
    expect(walk(steps, [false, false])).toEqual({ open: 2, result: null })
    expect(walk(steps, [false, false, false, true]).result).toMatch(/^Total object/)
    expect(walk(steps, [false, false, false, false]).result).toMatch(/singular/)
  })
})

describe('REQ-026 the table of contents and reference cells', () => {
  it('splits stems from endings', () => {
    const endings = (cell: string) => cellParts(cell).map((p) => (p.ending ? `[${p.text}]` : p.text)).join('')
    expect(endings('pöydä|llä / tuoli|lla')).toBe('pöydä[llä] / tuoli[lla]')
    expect(endings('Auto|t vie|tiin.')).toBe('Auto[t] vie[tiin].')
    expect(endings('Vie auto!')).toBe('Vie auto!')
  })
  it('groups Finnish chapters by domain in curriculum order', () => {
    const chapter = (id: string, domain: CollectionSummary['domain']): CollectionSummary => ({ id, key: null, kind: 'chapter', track: 'fi', domain, title: id, cefr: null, started: false, settled: 0, total: 0, seenAt: null, unread: 0, inDoubt: 0 })
    expect(byDomain([chapter('b', 'object'), chapter('a', 'sounds'), { ...chapter('d', null), kind: 'deck' }]).map((g) => g.title)).toEqual(['Sounds and length', 'The object'])
  })
})

describe('REQ-022 honest words about checking', () => {
  it('R7.2.4 says a person has read an item only where one has', () => {
    expect(statusWords({ reviewStatus: 'reviewed', origin: 'supplied', track: 'fi', detail: { readBy: 'person' } })).toBe('Read by a person who speaks Finnish.')
    expect(statusWords({ reviewStatus: 'reviewed', origin: 'supplied', track: 'fi', detail: {} })).toContain('No Finnish speaker has checked it.')
  })
  it('never says a person has read a supplied item', () => {
    expect(statusWords({ reviewStatus: 'reviewed', origin: 'supplied', track: 'fi' })).toBe('Checked by a second AI reader. No Finnish speaker has checked it.')
    expect(statusWords({ reviewStatus: 'needs-review', origin: 'supplied', track: 'fi' })).toBe('No Finnish speaker has checked this yet. Treat it with some care.')
  })
  it('counts a page of a long list', () => {
    expect(pageRange(50, 50, 1600)).toBe('51 to 100 of 1,600')
    expect(pageRange(0, 1, 1)).toBe('1 item')
    expect(pageRange(50, 0, 49)).toBe('')
  })
})

const suggestion: Suggestion = {
  note: {
    track: 'fi', kind: 'word', lemma: 'talo', pos: null, cefr: null, gloss: 'house',
    detail: { nuance: null, spoken: 'talo', forms: [], examples: [], strength: null, register: null, collocations: [], near: [] },
    cards: [
      { mode: 'flip', prompt: { lang: 'fi', instruction: 'Meaning?', text: 'talo', cue: null, gloss: null }, answer: { ...answer, lang: 'en', display: 'house', accept: ['house'], examples: [] } },
      { mode: 'typed', prompt: { lang: 'en', instruction: 'Write', text: 'house', cue: null, gloss: null }, answer: { ...answer, display: 'talo', accept: ['talo'], lemma: 'talo', examples: [] } },
    ],
  },
  warnings: [],
  selected: [true, false],
}

describe('REQ-009 what capture sends', () => {
  it('starts cards as suggested, sends only ticked ones and leaves out empty notes', () => {
    const edits = editsFrom([suggestion, { ...suggestion, selected: [false, false] }])
    expect(ticked(edits)).toBe(1)
    const built = buildNotes(edits)
    expect(built.ok && built.notes).toHaveLength(1)
    expect(built.ok && built.notes[0]?.cards).toHaveLength(1)
    expect(buildNotes(editsFrom([{ ...suggestion, selected: [false, false] }])).ok).toBe(false)
  })
  it('makes an edited answer the only accepted one', () => {
    const [edit] = editsFrom([suggestion])
    if (!edit) throw new Error()
    edit.cards = [{ ticked: false, question: '', answer: '' }, { ticked: true, question: 'house', answer: 'koti' }]
    const built = buildNotes([edit])
    expect(built.ok && built.notes[0]?.cards[0]?.answer).toMatchObject({ display: 'koti', accept: ['koti'], lemma: null })
  })
  it('makes two cards from a word and its meaning by hand', () => {
    const manual = manualFrom({ kind: 'fi-word', text: 'talo' })
    expect(buildManual(manual, 'fi-word').ok).toBe(false)
    const built = buildManual({ ...manual, meaning: 'house' }, 'fi-word')
    expect(built.ok && built.notes[0]?.cards.map((c) => c.mode)).toEqual(['flip', 'typed'])
  })
  it('REQ-009 takes the language of a corrected kind, and keeps what the user typed', () => {
    const [finnish, english] = [{ kind: 'fi-word', text: 'vain' }, { kind: 'en-item', text: 'vain' }] as const
    const typed = { ...manualFrom(finnish), meaning: 'too proud' }
    expect(carried(typed, finnish, english)).toEqual({ ...manualFrom(english), meaning: 'too proud' })
    expect(carried({ ...typed, word: 'in vain' }, finnish, english)).toMatchObject({ track: 'en', word: 'in vain' })
    // A sentence goes from the word's field to its own.
    expect(carried(typed, finnish, { kind: 'fi-text', text: 'vain' })).toMatchObject({ track: 'fi', word: '', sentence: 'vain', meaning: 'too proud' })
  })
})

describe('REQ-003 settings stay within their limits', () => {
  it('reads a comma as a decimal point and refuses what is out of range', () => {
    expect(readRetention('0,85')).toBe(0.85)
    expect(readRetention('0.99')).toBeNull()
    expect(readRetention('')).toBeNull()
    expect(readSettings({ ...fieldsOf(DEFAULT_SETTINGS), newFi: '' }, DEFAULT_SETTINGS).ok).toBe(false)
    expect(readSettings({ ...fieldsOf(DEFAULT_SETTINGS), maximumIntervalDays: '10' }, DEFAULT_SETTINGS).ok).toBe(false)
    expect(readSettings({ ...fieldsOf(DEFAULT_SETTINGS), maximumIntervalDays: '40000' }, DEFAULT_SETTINGS).ok).toBe(false)
    const valid = readSettings(
      { ...fieldsOf(DEFAULT_SETTINGS), maximumIntervalDays: '1825', finnishVoice: 'fi-FI-HarriNeural', elevenLabsModel: 'eleven_v4', mixNewPacks: true },
      DEFAULT_SETTINGS,
    )
    expect(valid.ok).toBe(true)
    if (valid.ok) {
      expect(valid.data.maximumIntervalDays).toBe(1825)
      expect(valid.data.finnishVoice).toBe('fi-FI-HarriNeural')
      expect(valid.data.elevenLabsModel).toBe('eleven_v4')
      expect(valid.data.mixNewPacks).toBe(true)
    }
    expect(isSettingsDirty(fieldsOf(DEFAULT_SETTINGS), DEFAULT_SETTINGS)).toBe(false)
    expect(isSettingsDirty({ ...fieldsOf(DEFAULT_SETTINGS), maximumIntervalDays: '730' }, DEFAULT_SETTINGS)).toBe(true)
    expect(isSettingsDirty({ ...fieldsOf(DEFAULT_SETTINGS), finnishVoice: 'fi-FI-SelmaNeural' }, DEFAULT_SETTINGS)).toBe(true)
    expect(isSettingsDirty({ ...fieldsOf(DEFAULT_SETTINGS), mixNewPacks: true }, DEFAULT_SETTINGS)).toBe(true)
  })
})

describe('REQ-012 what is said after an item is saved', () => {
  type View = Parameters<typeof editedWords>[0]
  const card = (id: string, version: number, text: string, display: string): View['cards'][number] => ({
    id, version, suspended: false, withdrawn: false, state: 0, s90Days: 0, dueAt: 0, buriedUntilDay: null, mode: 'flip',
    prompt: { lang: 'fi', instruction: 'What does this mean?', text, cue: null, gloss: null },
    answer: { lang: 'en', display, accept: [display], reject: [], lemma: null, features: null, form: null, note: null, examples: [] },
  })
  const detail: View['detail'] = { nuance: null, spoken: null, forms: [], examples: [], strength: null, register: null, collocations: [], near: [] }
  const before: View = { lemma: 'talo', gloss: 'house', detail, cards: [card('a', 1, 'talo', 'house'), card('b', 1, 'Tämä on talo.', 'This is a house.'), card('c', 1, 'Talossa', 'indoors')] }

  it('REQ-012 counts the cards that changed and those to check', () => {
    const after = { ...before, gloss: 'building', cards: [card('a', 2, 'talo', 'building'), ...before.cards.slice(1)] }
    expect(editedWords(before, after)).toBe('Saved. 1 card changed with it. 1 card with wording of its own still has the old text: check it below.')
  })
  it('REQ-012 says no more than that it is saved when no card is concerned', () => {
    expect(editedWords(before, { ...before, detail: { ...detail, nuance: 'Any building.' } })).toBe('Saved.')
  })
})
