import { lazyContainer, openCore } from '#core/server/utils/core'
import { createFileSource } from '../../../importer/infrastructure/files'

export const useContainer = lazyContainer(async () => ({ ...await openCore(), files: createFileSource() }))
