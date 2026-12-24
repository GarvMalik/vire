/**
 * Test clips to listen to before the course gets more sound (R7.1.7): 20 Finnish, standard and spoken, and
 * 10 English, British and American. They go to a folder of their own under the system's temporary folder,
 * never to the app's data. Uses the same voices as the app: Azure or ElevenLabs with a key, else this Mac's.
 *
 *   pnpm exec tsx --env-file-if-exists=.env scripts/audio-audition.ts
 *
 * Spoken Finnish is read from its own spelling (`Mä oon`), never from the standard sentence.
 */
import { copyFile, mkdtemp, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { speak, type SpeakOptions } from '../src/lib/audio/speak.server'
import { localeOf, SpeakInput } from '../src/lib/shared/audio'

export type Clip = { name: string; group: 'Finnish, standard' | 'Finnish, spoken' | 'English, British' | 'English, American'; listenFor: string; say: SpeakInput }

/** From the course, one sentence in both registers. */
const FINNISH: readonly [name: string, standard: string, spoken: string, listenFor: string][] = [
  ['ticket', 'Minun täytyy ostaa lippu.', 'Mun täytyy ostaa lippu.', 'äy and yy in täytyy; the long pp in lippu'],
  ['born', 'Olen syntynyt vuonna 1995.', 'Mä oon syntyny vuonna 1995.', 'the year read in Finnish; no t at the end of syntyny'],
  ['quiet', 'Miksi olet noin hiljaa?', 'Miks sä oot noin hiljaa?', 'the question; short miks, long oo in oot'],
  ['cold', 'En ole tottunut kylmään.', 'Mä en oo tottunu kylmään.', 'tt against single t; the long ää'],
  ['dark', 'Häntä pelotti pimeässä metsässä.', 'Sitä pelotti pimeessä metsässä.', 'pimeässä against pimeessä'],
  ['door', 'En saa ovea auki.', 'Mä en saa ovee auki.', 'ovea against ovee'],
  ['fabric', 'Tämä kangas on kaunis.', 'Tää kangas on kaunis.', 'ng as one long sound, with no g'],
  ['neighbour', 'Meillä on uusi naapuri.', 'Meillä on uus naapuri.', 'the long uu and aa; uus with a clear s'],
  ['difficult', 'Usein ajatellaan, että suomi on vaikeaa.', 'Usein aatellaan, et suomi on vaikeeta.', 'a small pause at the comma; aatellaan'],
  ['angry', 'Hän on vihainen minulle.', 'Se on vihanen mulle.', 'vihainen against vihanen'],
]
/** Written for this test. The two about the schedule are the same sentence but for one word. */
const ENGLISH: readonly [name: string, region: 'british' | 'american', text: string, listenFor: string][] = [
  ['knackered', 'british', 'I’m absolutely knackered after that run.', 'no r at the end of knackered'],
  ['chuffed', 'british', 'She was dead chuffed with her exam results.', 'no r at the end of her; dead said without weight'],
  ['gutted', 'british', 'I was gutted when they cancelled the match.', 'a clear t in gutted'],
  ['faff', 'british', 'Getting a refund was such a faff.', 'a British a in faff'],
  ['schedule', 'british', 'The new schedule leaves rather a lot to be desired.', 'rather with a long a'],
  ['bail', 'american', 'Sorry, I have to bail on dinner tonight.', 'the r of dinner is heard'],
  ['ballpark', 'american', 'Can you give me a ballpark figure for the water heater?', 'water with a soft d; both r sounds'],
  ['rain-check', 'american', 'Can I take a rain check on that party?', 'party with a soft d'],
  ['no-brainer', 'american', 'Taking the better offer was a no-brainer.', 'better with a soft d; no-brainer as one phrase'],
  ['schedule', 'american', 'The new schedule leaves a lot to be desired.', 'schedule with sk'],
]

export const CLIPS: readonly Clip[] = [
  ...FINNISH.flatMap(([name, standard, spoken, listenFor]): Clip[] => [
    { name: `${name}-standard`, group: 'Finnish, standard', listenFor, say: { text: standard, lang: 'fi', rate: 'normal' } },
    { name: `${name}-spoken`, group: 'Finnish, spoken', listenFor, say: { text: spoken, lang: 'fi', rate: 'normal' } },
  ]),
  ...ENGLISH.map(([name, region, text, listenFor]): Clip => ({
    name: `${name}-${region}`, group: region === 'british' ? 'English, British' : 'English, American', listenFor, say: { text, lang: 'en', rate: 'normal', region },
  })),
]

const html = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** Makes the clips and a page to hear them on. Returns the folder and what could not be said. */
export async function audition(options: SpeakOptions = {}): Promise<{ folder: string; made: { file: string; voice: string }[]; silent: string[] }> {
  const folder = await mkdtemp(join(tmpdir(), 'vire-audition-'))
  const cache = join(folder, 'cache')
  const made: { file: string; voice: string }[] = []
  const silent: string[] = []
  let page = ''
  let group = ''
  for (const [i, clip] of CLIPS.entries()) {
    const view = await speak(SpeakInput.parse(clip.say), { ...options, dir: cache })
    if (view?.kind !== 'file') {
      silent.push(clip.name)
      continue
    }
    const hash = view.url.slice('/audio/'.length)
    const saved = (await readdir(join(cache, hash.slice(0, 2)))).find((name) => name.startsWith(hash))
    if (!saved) throw new Error(`The recording of ${clip.name} is missing.`)
    const file = `${String(i + 1).padStart(2, '0')}-${clip.name}${extname(saved)}`
    await copyFile(join(cache, hash.slice(0, 2), saved), join(folder, file))
    made.push({ file, voice: view.voice })
    if (clip.group !== group) page += `<h2>${(group = clip.group)}</h2>\n`
    page += `<p>${i + 1}. <span lang="${localeOf(clip.say.lang, clip.say.region)}">${html(clip.say.text)}</span><br><small>${html(view.voice)}. Listen for: ${html(clip.listenFor)}</small><br><audio controls preload="none" src="${file}"></audio></p>\n`
  }
  await writeFile(join(folder, 'index.html'), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Vire test clips</title><style>body{font:16px/1.5 sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem}audio{width:100%}</style><h1>Vire test clips</h1>\n${page}</html>\n`)
  return { folder, made, silent }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { folder, made, silent } = await audition()
  for (const { file, voice } of made) console.log(`${file}  ${voice}`)
  if (silent.length > 0) console.error(`No voice for: ${silent.join(', ')}`)
  console.log(`\n${made.length} of ${CLIPS.length} clips. Open ${join(folder, 'index.html')}`)
  process.exitCode = silent.length > 0 ? 1 : 0
}
