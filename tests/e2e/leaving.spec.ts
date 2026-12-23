import { expect, grades, isGrade, logs, openReview, reveal, test } from './helpers'

const functions = '**/_serverFn/**'

test('REQ-002 after a failed save, leaving asks first, and never holds the user', async ({ page, app }) => {
  await openReview(page, app.url)
  await reveal(page)
  await page.route(functions, (route) => (isGrade(route.request()) ? route.abort() : route.continue()))
  await page.keyboard.press('3')
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()

  const leave = page.getByRole('link', { name: 'Leave review' })
  const question = page.getByRole('dialog', { name: 'Leave without saving?' })
  await leave.click()
  await expect(question.getByRole('button', { name: 'Stay' })).toBeFocused()
  await expect(question).toContainText('may not be saved')
  await page.keyboard.press('Escape')
  await expect(question).toBeHidden()
  await expect(grades(page)).toBeVisible()

  await leave.click()
  await question.getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  expect(logs(app.dir)).toEqual([])
})

test('REQ-002 leaving during a slow save says that it is waiting', async ({ page, app }) => {
  let release = () => {}
  const held = new Promise<void>((r) => (release = r))
  await openReview(page, app.url)
  await reveal(page)
  await page.route(functions, async (route) => {
    if (isGrade(route.request())) await held
    return route.continue()
  })
  await page.keyboard.press('3')
  await page.getByRole('link', { name: 'Leave review' }).click()
  await expect(page.getByText('Still saving. You will leave as soon as it is done.')).toBeVisible()
  release()
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  expect(logs(app.dir)).toHaveLength(1)
})

test('REQ-025 keeping an edit puts focus back in the field', async ({ page, app }) => {
  await openReview(page, app.url)
  await reveal(page)
  await page.keyboard.press('e')
  const instruction = page.getByRole('textbox', { name: 'Instruction' })
  await instruction.fill('Type the right form')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Keep editing' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(instruction).toBeFocused()
  await expect(instruction).toHaveValue('Type the right form')
})
