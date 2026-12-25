import { defineConfig } from 'vitest/config';
// Needs a real MySQL and Redis: TEST_DATABASE_URL and TEST_REDIS_URL. The database is only ever added to.
const url = process.env.TEST_DATABASE_URL ?? 'mysql://twu:local-test-only@127.0.0.1:3307/twu_test';
if (!/test/.test(new URL(url).pathname)) throw new Error('The test database name must contain "test".');
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'], fileParallelism: false, testTimeout: 30_000, hookTimeout: 30_000,
    env: {
      NODE_ENV: 'test', DATABASE_URL: url, // TEST_REDIS_URL='' runs everything without Redis, as on hosts that have none.
      REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6390', QUEUE_PREFIX: `twu-test-${Date.now()}`,
      JWT_ACCESS_SECRET: 'test-only-secret-test-only-secret-000', TOKEN_ENCRYPTION_KEY: 'ab'.repeat(32), LOCAL_STORAGE_DIR: './storage-data/test', PUBLIC_URL: 'http://localhost:5175',
      RAZORPAY_KEY_ID: 'rzp_test_fake', RAZORPAY_KEY_SECRET: 'fake-secret', RAZORPAY_WEBHOOK_SECRET: 'fake-hook', RAZORPAY_API_URL: 'http://127.0.0.1:45872',
      META_APP_ID: '1234567890', META_APP_SECRET: 'fake-meta-secret', META_LOGIN_CONFIG_ID: '555', META_GRAPH_URL: 'http://127.0.0.1:45873',
      SSRF_TEST_ALLOW: '127.0.0.1:45871', MEDIA_WORKER_URL: 'http://127.0.0.1:45876', MEDIA_WORKER_SECRET: 'fake-media-worker-secret-0123456789',
    },
  },
});
