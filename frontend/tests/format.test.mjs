import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatBytes } from '../src/format.ts'

test('formatBytes uses binary units without trailing zeros', () => {
  assert.equal(formatBytes(0), '0 B')
  assert.equal(formatBytes(1024), '1 KB')
  assert.equal(formatBytes(1048576), '1 MB')
  assert.equal(formatBytes(5242880), '5 MB')
  assert.equal(formatBytes(104857600), '100 MB')
  assert.equal(formatBytes(1073741824), '1 GB')
  assert.equal(formatBytes(2147483648), '2 GB')
  assert.equal(formatBytes(12.5 * 1024 ** 3), '12.5 GB')
  assert.equal(formatBytes(null), '—')
  assert.equal(formatBytes(undefined), '—')
  assert.equal(formatBytes('1048576'), '1 MB')
  assert.equal(formatBytes(-1), '—')
  assert.equal(formatBytes(Number.NaN), '—')
  assert.equal(formatBytes(Number.POSITIVE_INFINITY), '—')
  assert.equal(formatBytes(1024 ** 5), '1024 TB')
})
