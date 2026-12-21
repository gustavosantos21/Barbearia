import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

const key = (n: number) => Buffer.alloc(32, n).toString('base64')

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      main: './worker/index.ts',
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: {
        bindings: {
          MIGRATIONS: await readD1Migrations('migrations'),
          ENCRYPTION_KEYS: `v1:${key(1)}`, HASH_KEY: key(2), SETUP_TOKEN: 'codigo-de-teste', GOOGLE_SERVICE_ACCOUNT: '',
        },
      },
    }),
  ],
  test: { include: ['test/**/*.test.ts'] },
}))
