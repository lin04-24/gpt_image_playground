import { afterEach, describe, expect, it, vi } from 'vitest'
import pg from 'pg'
import { createDatabase } from './client.mjs'

afterEach(() => vi.unstubAllEnvs())

describe('database connection config', () => {
  it('passes a password with URL reserved characters as a separate field', async () => {
    vi.stubEnv('DATABASE_URL', '')
    vi.stubEnv('PGHOST', 'gip-postgres')
    vi.stubEnv('PGPORT', '5432')
    vi.stubEnv('PGUSER', 'gip')
    vi.stubEnv('PGPASSWORD', 'p@ss:/?#% word')
    vi.stubEnv('PGDATABASE', 'gip')

    const database = createDatabase()
    expect(database.pool.options).toMatchObject({
      host: 'gip-postgres',
      port: 5432,
      user: 'gip',
      password: 'p@ss:/?#% word',
      database: 'gip',
    })
    const client = new pg.Client(database.pool.options)
    expect(client.connectionParameters.password).toBe('p@ss:/?#% word')
    await database.close()
  })

  it('keeps explicit DATABASE_URL support', async () => {
    const database = createDatabase({ connectionString: 'postgresql://gip:secret@localhost:5432/gip' })
    expect(database.pool.options.connectionString).toBe('postgresql://gip:secret@localhost:5432/gip')
    await database.close()
  })
})
