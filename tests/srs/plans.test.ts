import { afterAll, it } from 'vitest'
import { cleanUp, seeded } from './helpers'
import { expectGoodPlans } from './plans'

afterAll(cleanUp)

it('REQ-023 the card queries keep their query plans', async () => {
  await expectGoodPlans(await seeded())
})
