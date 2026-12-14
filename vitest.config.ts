import { defineConfig } from 'vitest/config'

// Enhetstester för ren logik i src/utils. Testerna under tests/signage körs
// med node --test (se test:signage) och ska inte plockas upp här.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
})
