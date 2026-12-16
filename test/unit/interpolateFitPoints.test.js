import expect from 'expect'

import interpolateFitPoints from '../../src/util/interpolateFitPoints'
import bSpline from '../../src/util/bSpline'

const evaluate = (spline, t) =>
  bSpline(
    t,
    spline.degree,
    spline.controlPoints.map((p) => [p.x, p.y, p.z]),
    spline.knots,
  )

// Chord-length parameters, as used by the interpolation
const parameters = (points) => {
  const lengths = [0]
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    lengths.push(
      lengths[i - 1] +
        Math.hypot(b.x - a.x, b.y - a.y, (b.z || 0) - (a.z || 0)),
    )
  }
  const total = lengths[lengths.length - 1]
  return lengths.map((l) => l / total)
}

const expectClose = (actual, expected, tolerance = 1e-9) => {
  expected.forEach((value, i) => {
    expect(Math.abs(actual[i] - value)).toBeLessThan(tolerance)
  })
}

describe('interpolateFitPoints', () => {
  const fitPoints = [
    { x: 0, y: 0, z: 0 },
    { x: 10, y: 10, z: 0 },
    { x: 20, y: 0, z: 0 },
    { x: 35, y: 12.5, z: 2 },
    { x: 50, y: 0, z: 0 },
  ]

  it('builds a clamped cubic B-spline', () => {
    const spline = interpolateFitPoints(fitPoints)
    expect(spline.degree).toEqual(3)
    expect(spline.controlPoints.length).toEqual(fitPoints.length + 2)
    expect(spline.knots.length).toEqual(spline.controlPoints.length + 4)
    expect(spline.knots.slice(0, 4)).toEqual([0, 0, 0, 0])
    expect(spline.knots.slice(-4)).toEqual([1, 1, 1, 1])
  })

  it('passes through every fit point', () => {
    const spline = interpolateFitPoints(fitPoints)
    parameters(fitPoints).forEach((t, i) => {
      const p = fitPoints[i]
      expectClose(evaluate(spline, t), [p.x, p.y, p.z])
    })
  })

  it('follows the given end tangents', () => {
    const spline = interpolateFitPoints(
      fitPoints,
      { x: 1, y: 1, z: 0 },
      { x: 1, y: -1, z: 0 },
    )
    parameters(fitPoints).forEach((t, i) => {
      const p = fitPoints[i]
      expectClose(evaluate(spline, t), [p.x, p.y, p.z])
    })
    const P = spline.controlPoints
    const m = P.length
    const start = [P[1].x - P[0].x, P[1].y - P[0].y]
    const end = [P[m - 1].x - P[m - 2].x, P[m - 1].y - P[m - 2].y]
    expect(Math.abs(start[0] - start[1])).toBeLessThan(1e-9)
    expect(start[0]).toBeGreaterThan(0)
    expect(Math.abs(end[0] + end[1])).toBeLessThan(1e-9)
    expect(end[0]).toBeGreaterThan(0)
  })

  it('handles two and three fit points', () => {
    const two = [
      { x: 0, y: 0, z: 0 },
      { x: 10, y: 5, z: 0 },
    ]
    const spline2 = interpolateFitPoints(two)
    expect(spline2.controlPoints.length).toEqual(4)
    expectClose(evaluate(spline2, 0), [0, 0, 0])
    expectClose(evaluate(spline2, 1), [10, 5, 0])
    expectClose(evaluate(spline2, 0.5), [5, 2.5, 0])

    const three = [
      { x: 0, y: 0, z: 0 },
      { x: 5, y: 5, z: 0 },
      { x: 10, y: 0, z: 0 },
    ]
    const spline3 = interpolateFitPoints(three)
    expect(spline3.controlPoints.length).toEqual(5)
    expectClose(evaluate(spline3, 0.5), [5, 5, 0])
  })

  it('drops consecutive duplicate fit points', () => {
    const spline = interpolateFitPoints([
      fitPoints[0],
      fitPoints[1],
      { ...fitPoints[1] },
      fitPoints[2],
    ])
    expect(spline.controlPoints.length).toEqual(5)
  })

  it('throws with fewer than two distinct fit points', () => {
    expect(() =>
      interpolateFitPoints([fitPoints[0], { ...fitPoints[0] }]),
    ).toThrow()
  })
})
