import { expect, test } from '@playwright/test'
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

test('add two folders, ask, remove a file and ask again', async ({ page }) => {
  await page.goto('/')
  const row = (title: string) => page.getByRole('link', { name: title })
  for (const [i, title] of ['Notes about Ada', 'Notes about Grace'].entries()) {
    await page.getByLabel('Folder path').fill(dirs[i]!)
    await page.getByRole('button', { name: 'Add folder' }).click()
    await expect(row(title)).toBeVisible()
  }
  await expect(row('Notes about Ada')).toBeVisible()

  await row('Notes about Ada').hover()
  await expect(page.getByRole('tooltip')).toContainText('ada.md')
  await expect(page.getByRole('tooltip')).toContainText('Computing')
  const [tab] = await Promise.all([page.waitForEvent('popup'), row('Notes about Ada').click()])
  await expect(tab.locator('body')).toContainText('Ada Lovelace wrote notes.')
  await tab.close()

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

  page.on('dialog', dialog => dialog.accept())
  await page.getByRole('checkbox', { name: 'Select Notes about Ada' }).check()
  await page.getByRole('button', { name: 'Remove selected' }).click()
  await expect(row('Notes about Ada')).toBeHidden()
  await expect(row('Notes about Grace')).toBeVisible()
  await expect(page.locator('article')).toHaveCount(0)

  await ask()
  await expect(page.getByText('The graph has no answer.')).toBeVisible()
  await expect(page.getByText('not grounded')).toBeVisible()
})
