import fs from 'fs'
import { join } from 'path'
import expect from 'expect'

import { parseString, toPolylines, toSVG } from '../../src'
const dxfContents = fs.readFileSync(
  join(__dirname, '/../resources/splines.dxf'),
  'utf-8',
)

// A spline containing control point weights
const dxfSquircle = fs.readFileSync(
  join(__dirname, '/../resources/squircle2.dxf'),
  'utf-8',
)

// SPLINEs with fit points only, as written by e.g. ezdxf and Onshape
const dxfFitPoints = fs.readFileSync(
  join(__dirname, '/../resources/spline-fit-points.dxf'),
  'utf-8',
)

describe('SPLINE', () => {
  it('can be parsed', () => {
    const entities = parseString(dxfContents).entities
    expect(entities.length).toEqual(2)

    expect(entities[0]).toEqual({
      type: 'SPLINE',
      layer: '0',
      lineTypeName: 'ByLayer',
      colorNumber: 256,
      closed: false,
      flag: 8,
      handle: '4D',
      controlPointTolerance: 1e-7,
      controlPoints: [
        { x: 10, y: 10, z: 0 },
        { x: 50, y: 10, z: 0 },
        { x: 80, y: 40, z: 0 },
        { x: 90, y: 20, z: 0 },
      ],
      degree: 3,
      knotTolerance: 1e-7,
      knots: [0, 0, 0, 0, 1, 1, 1, 1],
      numberOfControlPoints: 4,
      numberOfFitPoints: 0,
      numberOfKnots: 8,
      extrusionX: 0,
      extrusionY: 0,
      extrusionZ: 0,
    })

    expect(entities[1]).toEqual({
      type: 'SPLINE',
      layer: '0',
      lineTypeName: 'ByLayer',
      colorNumber: 256,
      closed: false,
      flag: 8,
      handle: '4E',
      controlPointTolerance: 1e-7,
      controlPoints: [
        { x: 30, y: 30, z: 0 },
        { x: 30, y: 50, z: 0 },
        { x: 85, y: 55, z: 0 },
        { x: 90, y: 80, z: 0 },
        { x: 30, y: 50, z: 0 },
        { x: 20, y: 80, z: 0 },
        { x: 55, y: 100, z: 0 },
        { x: 90, y: 90, z: 0 },
      ],
      degree: 3,
      knotTolerance: 1e-7,
      knots: [0, 0, 0, 0, 0.2, 0.4, 0.6000000000000001, 0.8, 1, 1, 1, 1],
      numberOfControlPoints: 8,
      numberOfFitPoints: 0,
      numberOfKnots: 12,
      extrusionX: 0,
      extrusionY: 0,
      extrusionZ: 0,
    })
  })

  it('parses control weights', () => {
    const entities = parseString(dxfSquircle).entities
    expect(entities.length).toEqual(1)

    expect(entities[0].weights).toEqual([
      1, 0.7071067811865476, 1, 0.7071067811865476, 1, 0.7071067811865476, 1,
      0.7071067811865476, 1,
    ])
  })

  it('parses fit points and end tangents', () => {
    const entities = parseString(dxfFitPoints).entities
    expect(entities.length).toEqual(2)

    expect(entities[0].fitPoints).toEqual([
      { x: 0, y: 0, z: 0 },
      { x: 10, y: 10, z: 0 },
      { x: 20, y: 0, z: 0 },
      { x: 35, y: 12.5, z: 0 },
      { x: 50, y: 0, z: 0 },
    ])
    expect(entities[0].startTangent).toEqual({ x: 1, y: 1, z: 0 })
    expect(entities[0].endTangent).toEqual({ x: 1, y: -1, z: 0 })
    expect(entities[0].fitTolerance).toEqual(1e-10)
    expect(entities[1].closed).toEqual(true)
    expect(entities[1].fitPoints.length).toEqual(4)
  })

  it('builds control points and knots from fit points', () => {
    const entities = parseString(dxfFitPoints).entities
    entities.forEach((entity) => {
      expect(entity.degree).toEqual(3)
      expect(entity.controlPoints.length).toBeGreaterThan(3)
      expect(entity.knots.length).toEqual(entity.controlPoints.length + 4)
    })

    // Open spline: starts and ends at its first and last fit points
    const open = entities[0].controlPoints
    expect(open[0]).toEqual({ x: 0, y: 0, z: 0 })
    expect(open[open.length - 1]).toEqual({ x: 50, y: 0, z: 0 })

    // Closed spline: returns to its first fit point
    const closed = entities[1].controlPoints
    expect(closed[0]).toEqual({ x: 100, y: 0, z: 0 })
    expect(closed[closed.length - 1]).toEqual({ x: 100, y: 0, z: 0 })
  })

  it('renders fit-point splines', () => {
    const parsed = parseString(dxfFitPoints)
    const { polylines } = toPolylines(parsed)
    expect(polylines.length).toEqual(2)
    polylines.forEach(({ vertices }) => {
      expect(vertices.length).toBeGreaterThan(10)
    })
    expect(polylines[0].vertices[0]).toEqual([0, 0])
    expect(polylines[0].vertices[polylines[0].vertices.length - 1]).toEqual([
      50, 0,
    ])

    expect(toSVG(parsed)).toContain('<path')
  })
})
