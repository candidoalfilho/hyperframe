import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts', 'test/**/*.test.tsx'],
    // os casos que analisam edifícios inteiros passam de 5 s com a máquina ocupada
    testTimeout: 30_000,
  },
})
