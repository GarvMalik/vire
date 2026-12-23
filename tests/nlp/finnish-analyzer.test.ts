import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { loadAnalyzer } from '~/lib/nlp/finnish-analyzer'

describe('REQ-010 the analyser', () => {
  it('REQ-010 gives lemma and features, and tells ovea from ovia', async () => {
    const analyzer = await loadAnalyzer()
    expect(analyzer.analyse('ovea')).toEqual([
      { lemma: 'ovi', features: { CLASS: 'nimisana', NUMBER: 'singular', SIJAMUOTO: 'osanto' }, compound: [] },
    ])
    expect(analyzer.analyse('ovia')[0]?.features.NUMBER).toBe('plural')
  })

  it('REQ-010 reads tapaan two ways and tavaan one', async () => {
    const analyzer = await loadAnalyzer()
    expect(analyzer.analyse('tapaan').map((a) => a.lemma).sort()).toEqual(['tapa', 'tavata'])
    expect(analyzer.analyse('tavaan').map((a) => a.lemma)).toEqual(['tavata'])
  })

  it('REQ-010 splits compounds but not derivations', async () => {
    const analyzer = await loadAnalyzer()
    expect(analyzer.analyse('autotalli')[0]?.compound).toEqual(['auto', 'talli'])
    expect(analyzer.analyse('punainen')[0]?.compound).toEqual([])
  })

  it('REQ-010 knows nothing about non-words, phrases and very long input', async () => {
    const analyzer = await loadAnalyzer()
    for (const word of ['', 'blorf', 'kaksi sanaa', 'a'.repeat(5000)]) expect(analyzer.analyse(word)).toEqual([])
  })

  it('REQ-010 reports particles and the case of an E infinitive', async () => {
    const analyzer = await loadAnalyzer()
    const read = (word: string) => [analyzer.analyse(word)[0]?.features.CLITIC, analyzer.analyse(word)[0]?.features.SIJAMUOTO]
    for (const [word, clitic] of [['onhan', 'han'], ['onkohan', 'han'], ['enhän', 'han'], ['tulepa', 'pa'], ['oletpas', 'pa'], ['onkos', 's'], ['onko', undefined], ['ihan', undefined], ['vihan', undefined]] as const) {
      expect([word, read(word)[0]]).toEqual([word, clitic])
    }
    for (const [word, form] of [['juosten', 'keinonto'], ['syöden', 'keinonto'], ['juostessa', 'sisaolento'], ['tehdessään', 'sisaolento'], ['luettaessa', 'sisaolento']] as const) {
      expect([word, read(word)[1]]).toEqual([word, form])
    }
  })

  it('REQ-010 is loaded once', async () => {
    expect(await loadAnalyzer()).toBe(await loadAnalyzer())
  })

  it('REQ-010 loads under tsx', () => {
    const code = "import('./src/lib/nlp/finnish-analyzer.ts').then(async (m) => console.log((await m.loadAnalyzer()).analyse('pöydällä')[0].lemma))"
    expect(execFileSync('node_modules/.bin/tsx', ['-e', code], { encoding: 'utf8' })).toContain('pöytä')
  })
})
