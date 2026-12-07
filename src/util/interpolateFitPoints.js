/**
 * Cubic B-spline interpolation of SPLINE fit points.
 *
 * Some exporters (e.g. ezdxf, Onshape) write SPLINEs that only have fit
 * points (codes 11/21/31) and optional end tangents (12/22/32, 13/23/33), with
 * no control points or knots. This builds a clamped cubic B-spline that passes
 * through the fit points, using chord-length parameters on [0, 1]. Each end
 * uses the given tangent direction, or a natural end (zero second derivative)
 * when there is none, as CAD programs do.
 *
 * Returns { degree, knots, controlPoints }.
 */
export default function interpolateFitPoints(
  fitPoints,
  startTangent,
  endTangent,
) {
  const Q = []
  fitPoints.forEach((p) => {
    const q = { x: p.x, y: p.y, z: p.z || 0 }
    if (Q.length === 0 || dist(q, Q[Q.length - 1]) > 1e-12) Q.push(q)
  })
  const n = Q.length
  if (n < 2) throw new Error('A spline needs at least two distinct fit points')

  let chordLength = 0
  for (let i = 1; i < n; i++) chordLength += dist(Q[i], Q[i - 1])
  const u = [0]
  for (let i = 1; i < n; i++) {
    u.push(u[i - 1] + dist(Q[i], Q[i - 1]) / chordLength)
  }
  u[n - 1] = 1

  const degree = 3
  const knots = [0, 0, 0, 0].concat(u.slice(1, n - 1), [1, 1, 1, 1])
  const t = knots
  const m = n + 2 // Number of control points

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

  const P = solve(A, B)
  return {
    degree,
    knots,
    controlPoints: P.map(([x, y, z]) => ({ x, y, z })),
  }
}

/**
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

function isUsableTangent(a) {
  return Boolean(a) && norm(a) > 0 && isFinite(norm(a))
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0))
}

function norm(a) {
  return Math.hypot(a.x, a.y, a.z || 0)
}

function scaleTo(a, length) {
  const s = length / norm(a)
  return [a.x * s, a.y * s, (a.z || 0) * s]
}
