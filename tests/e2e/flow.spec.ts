import { expect, test, type Page } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import neo4j from 'neo4j-driver'

let dirs: string[] = []

test.beforeAll(async () => {
  const driver = neo4j.driver('bolt://localhost:7476', neo4j.auth.basic('neo4j', 'test-password'))
  await driver.executeQuery('MATCH (n) DETACH DELETE n')
  await driver.close()
  for (const [file, text] of [['ada.md', 'Ada Lovelace wrote notes.'], ['grace.md', 'Grace Hopper wrote a compiler.']]) {
    const dir = await mkdtemp(join(tmpdir(), 'kg-e2e-'))
    await writeFile(join(dir, file!), text!)
    dirs.push(dir)
  }
})

test.afterAll(async () => {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true })
})

const IMPORTER = 'http://127.0.0.1:7151'
const SEARCH = 'http://127.0.0.1:7150'
const link = (page: Page, title: string) => page.getByRole('link', { name: title })

async function expectCopy(page: Page, title: string, text: string) {
  // A title with the focus keeps its details panel, which can cover the next row.
  await page.getByRole('heading', { level: 1 }).click()
  const [tab] = await Promise.all([page.waitForEvent('popup'), link(page, title).click()])
  await expect(tab.locator('body')).toContainText(text)
  await tab.close()
}

test('import two folders, ask in search, remove a file in the importer and ask again', async ({ page: importer, context }) => {
  await importer.goto(IMPORTER)
  for (const [i, title] of ['Notes about Ada', 'Notes about Grace'].entries()) {
    await importer.getByLabel('Folder path').fill(dirs[i]!)
    await importer.getByRole('button', { name: 'Add folder' }).click()
    await expect(link(importer, title)).toBeVisible()
  }

  const page = await context.newPage()
  await page.goto(SEARCH)
  const row = (title: string) => link(page, title)
  await expect(row('Notes about Ada')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove selected' })).toHaveCount(0)

  await row('Notes about Ada').hover()
  await expect(page.getByRole('tooltip')).toContainText('ada.md')
  await expect(page.getByRole('tooltip')).toContainText('Computing')
  await expectCopy(page, 'Notes about Ada', 'Ada Lovelace wrote notes.')
  // The search application reads the copy, not the file.
  await rm(join(dirs[1]!, 'grace.md'))
  await expectCopy(page, 'Notes about Grace', 'Grace Hopper wrote a compiler.')

  const ask = async () => {
    await page.getByLabel('Ask about your documents').fill('What did Ada write?')
    await page.getByRole('button', { name: 'Send' }).click()
  }
  await ask()
  await expect(page.getByText('Ada wrote notes. [1]')).toBeVisible()
  await expect(page.locator('summary')).toContainText('ada.md')
  await expect(page.getByText('not grounded')).toBeHidden()

  const filter = page.getByRole('searchbox', { name: 'Filter by title or topic' })
  await filter.fill('grace')
  await expect(row('Notes about Ada')).toBeHidden()
  await expect(row('Notes about Grace')).toBeVisible()
  await filter.fill('computing')
  await expect(row('Notes about Ada')).toBeVisible()
  await filter.fill('')

  // With only one file ticked, the chat does not find the other file.
  await page.getByRole('checkbox', { name: 'Select Notes about Grace' }).check()
  await expect(page.getByText('The chat is limited to 1 selected file.')).toBeVisible()
  await ask()
  await expect(page.getByText('The graph has no answer.')).toBeVisible()
  await page.getByRole('checkbox', { name: 'Select Notes about Grace' }).uncheck()

  importer.on('dialog', dialog => dialog.accept())
  await importer.getByRole('checkbox', { name: 'Select Notes about Ada' }).check()
  await importer.getByRole('button', { name: 'Remove selected' }).click()
  await expect(link(importer, 'Notes about Ada')).toBeHidden()

  // The search page reads the list again and then clears the conversation.
  await expect(row('Notes about Ada')).toBeHidden({ timeout: 15_000 })
  await expect(row('Notes about Grace')).toBeVisible()
  await expect(page.locator('article')).toHaveCount(0)

  await ask()
  await expect(page.getByText('The graph has no answer.')).toBeVisible()
  await expect(page.getByText('not grounded')).toBeVisible()
})
