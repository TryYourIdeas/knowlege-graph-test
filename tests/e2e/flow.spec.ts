import { expect, test } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import neo4j from 'neo4j-driver'

let dirs: string[] = []

test.beforeAll(async () => {
  const driver = neo4j.driver('bolt://localhost:7688', neo4j.auth.basic('neo4j', 'test-password'))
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
  for (const [i, file] of ['ada.md', 'grace.md'].entries()) {
    await page.getByLabel('Folder path').fill(dirs[i]!)
    await page.getByRole('button', { name: 'Add folder' }).click()
    await expect(page.getByRole('cell', { name: file, exact: true })).toBeVisible()
  }
  await expect(page.getByRole('cell', { name: 'ada.md', exact: true })).toBeVisible()

  const ask = async () => {
    await page.getByLabel('Ask about your documents').fill('What did Ada write?')
    await page.getByRole('button', { name: 'Send' }).click()
  }
  await ask()
  await expect(page.getByText('Ada wrote notes. [1]')).toBeVisible()
  await expect(page.locator('summary')).toContainText('ada.md')
  await expect(page.getByText('not grounded')).toBeHidden()

  page.on('dialog', dialog => dialog.accept())
  await page.getByRole('checkbox', { name: 'Select ada.md' }).check()
  await page.getByRole('button', { name: 'Remove selected' }).click()
  await expect(page.getByRole('cell', { name: 'ada.md', exact: true })).toBeHidden()
  await expect(page.getByRole('cell', { name: 'grace.md', exact: true })).toBeVisible()
  await expect(page.locator('article')).toHaveCount(0)

  await ask()
  await expect(page.getByText('The graph has no answer.')).toBeVisible()
  await expect(page.getByText('not grounded')).toBeVisible()
})
