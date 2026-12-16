/**
 * Turn SPLINE fit points into control points and knots.
 *
 * WHAT IS THIS FOR?
 * A DXF SPLINE can be stored in two ways:
 *   - Control points + knots (group codes 10/20/30 and 40). The curve is
 *     "pulled toward" the control points but usually does not touch them.
 *     This is what the rest of this library knows how to draw.
 *   - Fit points (codes 11/21/31): points the curve must pass THROUGH, plus an
 *     optional direction at each end (codes 12/22/32 and 13/23/33).
 * Some programs (e.g. ezdxf, Onshape) only write fit points. This function
 * works out the control points and knots of a smooth curve that passes
 * through every fit point, so those splines can be drawn like any other.
 *
 * HOW IT WORKS, IN PLAIN TERMS
 *   1. Remove repeated points (a point listed twice in a row).
 *   2. Decide WHEN along the curve each fit point is reached, as a number from
 *      0 (start) to 1 (end), in proportion to the distance between points.
 *      This is called chord-length parameterisation.
 *   3. Build the knot list from those numbers. Knots mark where each piece of
 *      the curve starts and ends.
 *   4. Write one equation per requirement: "start here", "pass through this
 *      point" (one per fit point), "end here", and one extra rule at each
 *      end: either "leave in this direction" when the file gives a tangent,
 *      or "don't bend at the very end" when it doesn't.
 *   5. Solve those equations. The answers are the control points.
 *
 * The curve is always cubic (degree 3), which is the usual choice in CAD for
 * smooth curves through points. The method is the standard "global curve
 * interpolation" from The NURBS Book (Piegl & Tiller, 2nd ed., section 9.2).
 *
 * @param {Array<{x, y, z}>} fitPoints Points the curve must pass through
 * @param {{x, y, z}} [startTangent] Direction the curve leaves the first point
 * @param {{x, y, z}} [endTangent] Direction the curve arrives at the last point
 * @returns {{degree: number, knots: number[], controlPoints: Array<{x, y, z}>}}
 * @throws If there are fewer than two distinct fit points
 */
export default function interpolateFitPoints(
  fitPoints,
  startTangent,
  endTangent,
) {
  // Step 1: copy the points, skipping any point that repeats the one before
  // it. Two identical points in a row would make the equations unsolvable.
  const Q = []
  fitPoints.forEach((p) => {
    const q = { x: p.x, y: p.y, z: p.z || 0 }
    if (Q.length === 0 || dist(q, Q[Q.length - 1]) > 1e-12) Q.push(q)
  })
  const n = Q.length
  if (n < 2) throw new Error('A spline needs at least two distinct fit points')

  // Step 2: give each fit point a position u along the curve, from 0 to 1,
  // based on how far it is from the start (measured point to point).
  let chordLength = 0
  for (let i = 1; i < n; i++) chordLength += dist(Q[i], Q[i - 1])
  const u = [0]
  for (let i = 1; i < n; i++) {
    u.push(u[i - 1] + dist(Q[i], Q[i - 1]) / chordLength)
  }
  u[n - 1] = 1 // Exactly 1, removing any rounding error from the sum

  // Step 3: the knot list. Four 0s and four 1s at the ends make the curve
  // start exactly on the first point and end exactly on the last; the values in
  // between are the positions of the inner fit points.
  const degree = 3
  const knots = [0, 0, 0, 0].concat(u.slice(1, n - 1), [1, 1, 1, 1])
  const t = knots
  const m = n + 2 // Number of control points

  // Step 4: build the equations, one row per requirement. Each row says
  // "this mix of control points must equal this value". A row is stored as a
  // Map from control point number to how much it counts, so mostly-empty rows
  // take little memory.
  // Rows in this order keep every nonzero of row r within columns r - 1 to
  // r + 2, so the system is banded
  const A = []
  const B = []
  const addRow = (entries, rhs) => {
    A.push(new Map(entries))
    B.push(rhs)
  }
  const coords = (p) => [p.x, p.y, p.z]

  // Start: pass through the first fit point, then first derivative
  // 3 (P1 - P0) / (t4 - t1) = tangent, or second derivative zero
  addRow([[0, 1]], coords(Q[0]))
  const a0 = 1 / (t[4] - t[1])
  const b0 = 1 / (t[5] - t[2])
  if (isUsableTangent(startTangent)) {
    addRow(
      [
        [0, -3 * a0],
        [1, 3 * a0],
      ],
      scaleTo(startTangent, chordLength),
    )
  } else {
    addRow(
      [
        [0, a0],
        [1, -(a0 + b0)],
        [2, b0],
      ],
      [0, 0, 0],
    )
  }

  // Interior fit points
  for (let k = 1; k < n - 1; k++) {
    const span = k + degree
    const N = basisFunctions(span, u[k], degree, knots)
    addRow(
      N.map((value, j) => [span - degree + j, value]),
      coords(Q[k]),
    )
  }

  // End, mirrored
  const a1 = 1 / (t[m + 1] - t[m - 2])
  const b1 = 1 / (t[m + 2] - t[m - 1])
  if (isUsableTangent(endTangent)) {
    addRow(
      [
        [m - 2, -3 * b1],
        [m - 1, 3 * b1],
      ],
      scaleTo(endTangent, chordLength),
    )
  } else {
    addRow(
      [
        [m - 3, a1],
        [m - 2, -(a1 + b1)],
        [m - 1, b1],
      ],
      [0, 0, 0],
    )
  }
  addRow([[m - 1, 1]], coords(Q[n - 1]))

  // Step 5: solve the equations. Each answer row is one control point.
  const P = solve(A, B)
  return {
    degree,
    knots,
    controlPoints: P.map(([x, y, z]) => ({ x, y, z })),
  }
}

/**
 * How much each nearby control point counts at position u along the curve.
 * At any point on a cubic curve only four control points have an effect; this
 * returns those four weights, which always add up to 1.
 *
 * Nonzero basis functions at u in knot span `span` (The NURBS Book, A2.2)
 */
function basisFunctions(span, u, degree, knots) {
  const N = [1]
  const left = []
  const right = []
  for (let j = 1; j <= degree; j++) {
    left[j] = u - knots[span + 1 - j]
    right[j] = knots[span + j] - u
    let saved = 0
    for (let r = 0; r < j; r++) {
      const temp = N[r] / (right[r + 1] + left[j - r])
      N[r] = saved + right[r + 1] * temp
      saved = left[j - r] * temp
    }
    N[j] = saved
  }
  return N
}

/**
 * Solve the equations built above, the same way you would by hand: use each
 * row to cancel one unknown from the row below it, then work back up from the
 * last row to find each unknown in turn. Each row only involves a few
 * neighbouring control points, so only two rows ever need comparing, and the
 * work grows in step with the number of fit points.
 *
 * Gaussian elimination with partial pivoting for a banded system whose row r
 * has nonzeros only in columns r - 1 and up, stored sparsely so memory and
 * time grow linearly with the number of rows. B holds several right-hand
 * sides.
 */
function solve(A, B) {
  const n = A.length
  const get = (row, col) => row.get(col) || 0
  for (let c = 0; c < n; c++) {
    // Only rows c and c + 1 can have a nonzero in column c
    let pivot = c
    if (c + 1 < n && Math.abs(get(A[c + 1], c)) > Math.abs(get(A[c], c))) {
      pivot = c + 1
    }
    const p = get(A[pivot], c)
    if (Math.abs(p) < 1e-14) {
      throw new Error('Singular spline interpolation matrix')
    }
    ;[A[c], A[pivot]] = [A[pivot], A[c]]
    ;[B[c], B[pivot]] = [B[pivot], B[c]]
    if (c + 1 < n) {
      const f = get(A[c + 1], c) / p
      if (f !== 0) {
        A[c].forEach((v, k) => A[c + 1].set(k, get(A[c + 1], k) - f * v))
        A[c + 1].delete(c)
        B[c + 1] = B[c + 1].map((v, k) => v - f * B[c][k])
      }
    }
  }
  const X = []
  for (let r = n - 1; r >= 0; r--) {
    const x = B[r].slice()
    A[r].forEach((v, k) => {
      if (k > r) for (let j = 0; j < x.length; j++) x[j] -= v * X[k][j]
    })
    const d = get(A[r], r)
    // Adding 0 turns -0 into 0
    X[r] = x.map((v) => v / d + 0)
  }
  return X
}

/** True if a tangent was given and points somewhere (not zero length) */
function isUsableTangent(a) {
  return Boolean(a) && norm(a) > 0 && isFinite(norm(a))
}

/** Straight-line distance between two points */
function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0))
}

/** Length of a direction */
function norm(a) {
  return Math.hypot(a.x, a.y, a.z || 0)
}

/**
 * Stretch a direction to a given length. The file gives only the tangent's
 * direction; its length is set to the curve's total length, which roughly matches
 * how fast the curve travels when its position runs from 0 to 1.
 */
function scaleTo(a, length) {
  const s = length / norm(a)
  return [a.x * s, a.y * s, (a.z || 0) * s]
}
