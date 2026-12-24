/** R7.2.1: the basic words that had no item before Phase 7.2, set by set. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Chapter, Pack } from '~/lib/shared/content'

const SETS: Record<string, string> = {
  numbers: 'nolla yksi kaksi kolme neljä viisi kuusi seitsemän kahdeksan yhdeksän kymmenen yksitoista kaksitoista kaksikymmentä sata tuhat miljoona',
  ordinals: 'ensimmäinen toinen kolmas neljäs viides kuudes seitsemäs kahdeksas yhdeksäs kymmenes yhdestoista kahdestoista kahdeskymmenes sadas monesko',
  'days, months and seasons':
    'maanantai tiistai keskiviikko torstai perjantai lauantai sunnuntai tammikuu helmikuu maaliskuu huhtikuu toukokuu kesäkuu heinäkuu elokuu syyskuu lokakuu marraskuu joulukuu vuodenaika',
  colours: 'punainen sininen keltainen vihreä musta valkoinen violetti oranssi ruskea harmaa vaaleanpunainen minkävärinen',
  family:
    'äiti isä veli sisko vaimo mies lapsi täti setä eno serkku sisarus isoäiti isoisä kumppani avopuoliso tyttöystävä poikaystävä sinkku seurustella naimisissa kämppis vauva lemmikki',
  clothes: 'takki housut paita pukeutua pukea riisua sovittaa hame shortsit sadetakki saapas lapanen huivi alusvaate uimapuku hanska t-paita mekko villapaita',
  hobbies: 'harrastaa tanssia harrastus vapaa-aika rentoutua kuntosali hiihtää kokata kitara piano shakki jääkiekko sulkapallo jalkapallo koripallo uinti lenkki',
  character: 'ahkera laiska viisas tyhmä kohtelias epäkohtelias rehellinen epärehellinen puhelias hiljainen vakava hauska ilkeä mukava sosiaalinen ujo täsmällinen',
  looks: 'pitkä lyhyt nuori vanha komea hoikka lihava laiha urheilullinen vaalea tumma hyvännäköinen',
}

const notes = ['chapters', 'packs'].flatMap((folder) =>
  readdirSync(join('src/content', folder), { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => (JSON.parse(readFileSync(join('src/content', folder, f), 'utf8')) as Chapter | Pack).notes),
)
const pack = notes.filter((n) => n.key.startsWith('fi.foundations.'))
const items = new Map<string, string[]>()
for (const n of notes) if (n.key.startsWith('fi.') && n.kind !== 'concept') items.set(n.lemma.toLowerCase(), [...(items.get(n.lemma.toLowerCase()) ?? []), n.key])

describe('R7.2.1 the foundations', () => {
  it.each(Object.entries(SETS))('R7.2.1 every word of the set “%s” has an item', (_set, words) => {
    expect(words.split(' ').filter((w) => !items.has(w))).toEqual([])
  })

  it('R7.2.1 a word of the new pack has no other item in the course', () => {
    const twice = pack.filter((n) => n.kind !== 'concept').flatMap((n) => (items.get(n.lemma.toLowerCase())?.length === 1 ? [] : [n.lemma]))
    // *Kuusi* is also a tree and *musta* also ‘in my opinion’; those are other words.
    expect(twice).toEqual([])
  })

  it('R7.2.1 every item has a sentence and a card, and none counts as read', () => {
    expect(pack).toHaveLength(132)
    expect(pack.filter((n) => n.detail.examples.length === 0 || n.cards.length === 0).map((n) => n.key)).toEqual([])
    expect(new Set(pack.map((n) => n.reviewStatus))).toEqual(new Set(['needs-review']))
  })

  it('REQ-029 21 cards ask with a picture, in place of the card that asks for the meaning', () => {
    const asking = pack.filter((n) => n.cards.some((c) => c.prompt.picture))
    expect(asking).toHaveLength(21)
    expect(asking.filter((n) => n.cards.some((c) => c.mode === 'flip')).map((n) => n.key)).toEqual([])
    for (const n of asking) expect(n.cards.find((c) => c.prompt.picture)?.prompt.picture?.name).toBe(n.detail.picture)
  })
})
