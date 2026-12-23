import type { Health } from '~/lib/shared/health'

/** Loads the two modules that are easy to lose when bundling. */
export async function readHealth(): Promise<Health> {
  const analyser = await import('@yongsk0066/voikko')
    .then(async ({ Voikko }) => {
      const voikko = await Voikko.init()
      const found = voikko.analyze('pöydällä').some((a) => a.BASEFORM === 'pöytä')
      voikko.terminate()
      return found
    })
    .catch(() => false)
  const optimiser = await import('@open-spaced-repetition/binding')
    .then(({ FSRSBinding }) => typeof new FSRSBinding().evaluate === 'function')
    .catch(() => false)
  return { ok: analyser && optimiser, mode: process.env.VIRE_MODE ?? 'dev', node: process.version, analyser, optimiser }
}
