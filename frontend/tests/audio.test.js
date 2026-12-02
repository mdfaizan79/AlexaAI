import test from 'node:test'
import assert from 'node:assert/strict'
import { downsample, encodeWav, mergeChunks } from '../src/lib/audio.js'

const readString = (view, offset, length) =>
  Array.from({ length }, (_, i) => String.fromCharCode(view.getUint8(offset + i))).join('')

test('mergeChunks concatenates in order', () => {
  const out = mergeChunks([new Float32Array([1, 2]), new Float32Array([3]), new Float32Array([])])
  assert.deepEqual([...out], [1, 2, 3])
})

test('downsample converts 32 kHz to 16 kHz and keeps amplitude', () => {
  const input = new Float32Array(3200)
  for (let i = 0; i < input.length; i++) input[i] = Math.sin(i / 10)
  const out = downsample(input, 32000)
  assert.equal(out.length, 1600)
  // A zero-phase sine averaged over two samples stays near the original.
  assert.ok(Math.abs(out[10] - input[20]) < 0.1)
})

test('downsample is a no-op for rates already <= 16 kHz', () => {
  const input = new Float32Array([0.1, 0.2])
  assert.equal(downsample(input, 16000), input)
})

test('encodeWav writes a valid 16-bit mono 16 kHz header', () => {
  const samples = new Float32Array([0, 0.5, -0.5, 2, -2])
  const buf = encodeWav(samples)
  const view = new DataView(buf)
  assert.equal(buf.byteLength, 44 + samples.length * 2)
  assert.equal(readString(view, 0, 4), 'RIFF')
  assert.equal(readString(view, 8, 4), 'WAVE')
  assert.equal(readString(view, 36, 4), 'data')
  assert.equal(view.getUint16(20, true), 1) // PCM
  assert.equal(view.getUint16(22, true), 1) // mono
  assert.equal(view.getUint32(24, true), 16000)
  assert.equal(view.getUint16(34, true), 16)
  assert.equal(view.getUint32(40, true), samples.length * 2)
  // Out-of-range samples are clamped instead of wrapping around.
  assert.equal(view.getInt16(44 + 3 * 2, true), 0x7fff)
  assert.equal(view.getInt16(44 + 4 * 2, true), -0x8000)
})
