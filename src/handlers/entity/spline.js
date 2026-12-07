import common from './common'
import interpolateFitPoints from '../../util/interpolateFitPoints'

export const TYPE = 'SPLINE'

export const process = (tuples) => {
  let controlPoint
  let fitPoint
  const entity = tuples.reduce(
    (entity, tuple) => {
      const type = tuple[0]
      const value = tuple[1]
      switch (type) {
        case 10:
          controlPoint = {
            x: value,
            y: 0,
          }
          entity.controlPoints.push(controlPoint)
          break
        case 20:
          controlPoint.y = value
          break
        case 30:
          controlPoint.z = value
          break
        case 11:
          // Only create fit points if needed
          if (!entity.fitPoints) entity.fitPoints = []
          fitPoint = { x: value, y: 0, z: 0 }
          entity.fitPoints.push(fitPoint)
          break
        case 21:
          if (fitPoint) fitPoint.y = value
          break
        case 31:
          if (fitPoint) fitPoint.z = value
          break
        case 12:
          entity.startTangent = { x: value, y: 0, z: 0 }
          break
        case 22:
          if (entity.startTangent) entity.startTangent.y = value
          break
        case 32:
          if (entity.startTangent) entity.startTangent.z = value
          break
        case 13:
          entity.endTangent = { x: value, y: 0, z: 0 }
          break
        case 23:
          if (entity.endTangent) entity.endTangent.y = value
          break
        case 33:
          if (entity.endTangent) entity.endTangent.z = value
          break
        case 40:
          entity.knots.push(value)
          break
        case 41:
          // Only create weights if needed
          if (!entity.weights) entity.weights = []
          entity.weights.push(value)
          break
        case 42:
          entity.knotTolerance = value
          break
        case 43:
          entity.controlPointTolerance = value
          break
        case 44:
          entity.fitTolerance = value
          break
        case 70: // Spline flag (bit coded):
          // 1 = Closed spline
          // 2 = Periodic spline
          // 4 = Rational spline
          // 8 = Planar
          // 16 = Linear (planar bit is also set)
          entity.flag = value
          entity.closed = (value & 1) === 1
          break
        case 71:
          entity.degree = value
          break
        case 72:
          entity.numberOfKnots = value
          break
        case 73:
          entity.numberOfControlPoints = value
          break
        case 74:
          entity.numberOfFitPoints = value
          break
        default:
          Object.assign(entity, common(type, value))
          break
      }
      return entity
    },
    {
      type: TYPE,
      controlPoints: [],
      knots: [],
    },
  )
  return addControlPointsFromFitPoints(entity)
}

/**
 * Some exporters (e.g. ezdxf, Onshape) write SPLINEs with fit points only and
 * no control points or knots. Interpolate a cubic B-spline through the fit
 * points so the spline can be rendered like any other.
 */
const addControlPointsFromFitPoints = (entity) => {
  if (entity.controlPoints.length > 0) return entity
  if (!entity.fitPoints || entity.fitPoints.length < 2) return entity

  const fitPoints = entity.fitPoints.map((p) => ({ ...p }))
  let startTangent = entity.startTangent
  let endTangent = entity.endTangent

  // A closed fit-point spline returns to its first point. Without given
  // tangents, both ends share the direction from the second-to-last fit point
  // to the second, so the seam has no corner.
  if (entity.closed) {
    const first = fitPoints[0]
    const last = fitPoints[fitPoints.length - 1]
    if (
      Math.hypot(first.x - last.x, first.y - last.y, first.z - last.z) > 1e-12
    ) {
      fitPoints.push({ ...first })
    }
    if (!startTangent && !endTangent && fitPoints.length > 3) {
      const before = fitPoints[fitPoints.length - 2]
      const after = fitPoints[1]
      startTangent = {
        x: after.x - before.x,
        y: after.y - before.y,
        z: after.z - before.z,
      }
      endTangent = { ...startTangent }
    }
  }

  let spline
  try {
    spline = interpolateFitPoints(fitPoints, startTangent, endTangent)
  } catch (e) {
    return entity
  }
  entity.degree = spline.degree
  entity.knots = spline.knots
  entity.controlPoints = spline.controlPoints
  // The generated spline is clamped and unweighted
  delete entity.weights
  return entity
}

export default { TYPE, process }
