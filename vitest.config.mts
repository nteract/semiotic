import { defineConfig } from 'vitest/config'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { semioticSourceAliases } from './vite.shared.mjs'

const repoRoot = dirname(fileURLToPath(import.meta.url))
const isCoverageShard = process.env.SEMIOTIC_COVERAGE_SHARD === 'true'
const physicsSimulationTests = [
  'src/components/stream/physics/PhysicsConfinement.test.ts',
  'src/components/stream/physics/PhysicsReducedMotionSettle.test.ts',
  'src/components/charts/physics/EventDropLiveRuntime.test.ts',
  'src/components/charts/physics/PhysicsReducedMotion.test.tsx',
  'src/components/charts/physics/PhysicsCharts.server.test.tsx',
  'docs/src/pages/examples/emitterPlaygroundModel.test.ts'
]

export default defineConfig({
  resolve: {
    // Exercise the package's public import paths against current source rather
    // than an optional, ignored, and potentially stale local dist build.
    alias: semioticSourceAliases(repoRoot)
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/setupTests.ts'],
    // V8 coverage makes large and long-running simulations CPU intensive,
    // including SSR, reduced-motion settling, and the docs emitter model.
    // Give them a bounded timeout and an exclusive, serial worker group so
    // other files cannot consume their timeout. Ordinary unit limits stay put.
    // Both projects still contribute to the same coverage map and shards.
    // Vitest 5 creates benchmark variants of these projects. Only the unit
    // project owns benchmarks, so the physics variant excludes every file.
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          exclude: physicsSimulationTests,
          sequence: { groupOrder: 0 }
        }
      },
      {
        extends: true,
        test: {
          name: 'physics-simulations',
          benchmark: { exclude: ['**/*'] },
          include: physicsSimulationTests,
          fileParallelism: false,
          testTimeout: 60_000,
          sequence: { groupOrder: 1 }
        }
      }
    ],
    exclude: [
      'node_modules',
      'dist',
      '.parcel-cache/**',
      'integration-tests/**',
      // The `codemod/` directory is a self-contained sibling package
      // with its own jest test runner. Exclude its test files (and the
      // nested node_modules vitest auto-walks into) so Semiotic's vitest
      // doesn't try to run jscodeshift internals.
      'codemod/**',
      // Node-runner suites import node:test, which the jsdom project cannot
      // bundle. Keep other script TypeScript tests in Vitest; discovery is
      // checked by scripts/vitest-projects.test.mjs before expensive jobs.
      'scripts/**/*.test.mjs',
      'scripts/ssr-comparison/*.test.ts',
      'scripts/release-preflight.test.ts',
      'scripts/release-dist-tag.test.ts',
      'scripts/changelog-provenance.test.ts'
    ],
    coverage: {
      provider: 'v8',
      // Coverage must use a fixed production denominator. Without `include`,
      // Vitest reports only modules imported by a particular test run, which
      // lets an untested production module disappear from the percentage.
      include: ['src/components/**/*.{ts,tsx,js,jsx}'],
      // Coverage shards hand their maps to a dedicated merge job. Reporting
      // and thresholds belong to that complete merged denominator, not to an
      // individual half of the suite.
      reporter: isCoverageShard ? [] : ['text-summary', 'json'],
      exclude: [
        'node_modules/**',
        'dist/**',
        'integration-tests/**',
        'codemod/**',
        // Keep documentation outside the production coverage denominator.
        'docs/**',
      ],
      thresholds: isCoverageShard ? undefined : {
        // Global floors raised toward the measured aggregate (~78/68/81/80) so
        // the gate bites a real regression instead of leaving ~16 points of
        // slack on branches. A ~6-point buffer absorbs normal churn.
        statements: 72,
        branches: 62,
        functions: 76,
        lines: 74,
        // Per-file floors so the gate bites where risk concentrates, not just
        // on the blended average (a thin file eroding barely moves the global
        // number). Set just below current measured coverage — they ratchet
        // against regression. Raise the frame floors as frame-level behavioral
        // tests are added (the Stream Geo/Network frames are the least covered).
        'src/components/stream/StreamGeoFrame.tsx': { statements: 33, branches: 30, functions: 36, lines: 34 },
        'src/components/stream/StreamNetworkFrame.tsx': { statements: 33, branches: 30, functions: 34, lines: 37 },
        'src/components/stream/pipelineTransitions.ts': { statements: 52, branches: 38, functions: 30, lines: 55 },
        'src/components/charts/network/processSankey/algorithm.ts': { statements: 80, branches: 74, functions: 76, lines: 82 },
      }
    },
    benchmark: {
      include: ['benchmarks/**/*.bench.ts'],
      exclude: ['node_modules', 'dist']
    }
  }
})
