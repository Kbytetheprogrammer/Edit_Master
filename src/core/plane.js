// A flat picture turned in space and seen with perspective. The renderer, the handles on the
// monitor, the clicks and the face covers all use this same account. Pure functions.

/** How far the eye is from the picture, in sizes of its longer side. */
export const EYE = 1.6;
const RAD = Math.PI / 180;

/**
 * From a point of the picture (-1 to 1 on both axes, y downwards) to the frame, in homogeneous
 * pixels: [x, y, w] for each column. `yaw` turns the right side away, `pitch` the top, and
 * `rotation` spins the result on the frame. With both at zero w is always 1.
 */
export function planeOf({ cx, cy, w, h, rotation = 0, pitch = 0, yaw = 0 }) {
  const [cr, sr] = [Math.cos(rotation * RAD), Math.sin(rotation * RAD)];
  if (!pitch && !yaw) return [w / 2 * cr, w / 2 * sr, 0, -h / 2 * sr, h / 2 * cr, 0, cx, cy, 1];
  const [cp, sp, ct, st] = [Math.cos(pitch * RAD), Math.sin(pitch * RAD), Math.cos(yaw * RAD), Math.sin(yaw * RAD)];
  const eye = EYE * Math.max(w, h, 1);
  // Each side of the picture as a direction in space: right, down and away from the eye.
  const [ax, ay, az] = [w / 2 * ct, w / 2 * st * sp, w / 2 * st * cp];
  const [by, bz] = [h / 2 * cp, -h / 2 * sp];
  const column = (x, y, z) => { const far = z / eye; return [x * cr - y * sr + cx * far, x * sr + y * cr + cy * far, far]; };
  return [...column(ax, ay, az), ...column(0, by, bz), cx, cy, 1];
}

export function toFrame(m, u, v) {
  const w = m[2] * u + m[5] * v + m[8];
  return [(m[0] * u + m[3] * v + m[6]) / w, (m[1] * u + m[4] * v + m[7]) / w];
}

/** The point of the picture under a point of the frame, or null when the picture is seen edge on. */
export function toPicture(m, x, y) {
  const [a, b, c, d] = [m[0] - x * m[2], m[3] - x * m[5], m[1] - y * m[2], m[4] - y * m[5]];
  const [e, f] = [x * m[8] - m[6], y * m[8] - m[7]];
  const area = a * d - b * c;
  if (Math.abs(area) < 1e-6) return null;
  return [(e * d - b * f) / area, (a * f - e * c) / area];
}
