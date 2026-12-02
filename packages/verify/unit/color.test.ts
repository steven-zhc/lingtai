import { describe, expect, it } from 'vitest'

import { sameColor } from '../src/color.ts'

describe('sameColor', () => {
  it('the same colour in another space is the same colour', () => {
    expect(sameColor('color(srgb 1 0 0)', 'rgb(255, 0, 0)')).toBe(true)
    expect(sameColor('rgb(59, 130, 246)', 'color(srgb 0.231373 0.509804 0.964706)')).toBe(true)
    expect(sameColor('oklch(0.627955 0.257683 29.2339)', 'rgb(255, 0, 0)')).toBe(true)
    expect(sameColor('oklab(0.627955 0.224863 0.125846)', 'rgb(255, 0, 0)')).toBe(true)
    expect(sameColor('lab(54.2905 80.8049 69.891)', 'rgb(255, 0, 0)')).toBe(true)
    expect(sameColor('lch(54.2905 106.839 40.8526)', 'rgb(255, 0, 0)')).toBe(true)
    expect(sameColor('color(xyz-d65 0.412391 0.212639 0.0193308)', 'rgb(255, 0, 0)')).toBe(true)
    expect(sameColor('color(srgb-linear 1 0 0)', 'color(srgb 1 0 0)')).toBe(true)
  })
  it('a different colour is not, nor is one only a step away', () => {
    expect(sameColor('color(srgb 1 0 0)', 'rgb(254, 0, 0)')).toBe(false)
    expect(sameColor('rgb(0, 0, 0)', 'rgb(1, 1, 1)')).toBe(false)
    expect(sameColor('rgb(255, 0, 0)', 'rgb(0, 0, 255)')).toBe(false)
  })
  it('a colour outside sRGB is not the sRGB colour it would be clamped to', () => {
    expect(sameColor('color(display-p3 1 0 0)', 'rgb(255, 0, 0)')).toBe(false)
    expect(sameColor('color(display-p3 1 0 0)', 'color(display-p3 1 0 0)')).toBe(true)
  })
  it('alpha counts', () => {
    expect(sameColor('rgba(255, 0, 0, 0.5)', 'color(srgb 1 0 0 / 0.5)')).toBe(true)
    expect(sameColor('rgba(255, 0, 0, 0.5)', 'rgb(255, 0, 0)')).toBe(false)
  })
  it('what is not a colour it reads is not the same', () => {
    expect(sameColor('700', '700')).toBe(false)
    expect(sameColor('rgb(255, 0, 0)', 'red')).toBe(false)
    expect(sameColor('color(nonsense 1 0 0)', 'color(nonsense 1 0 0)')).toBe(false)
  })
})
