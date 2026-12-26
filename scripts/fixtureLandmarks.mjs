// Test-only replacement for the face mesh. It supplies contours for the
// drawing in cameraFixture.mjs, never a pupil position or a test result.
function edges(offset) {
  const parts = [];
  for (let i = 0; i < 8; i++) parts.push({ start: offset + i, end: offset + i + 1 });
  for (let i = 16; i > 8; i--) parts.push({ start: offset + (i % 16), end: offset + i - 1 });
  return parts;
}
function outline(x) {
  return Array.from({ length: 16 }, (_, i) => {
    const a = (i * Math.PI) / 8;
    return { x: (x + 36 * Math.cos(a)) / 640, y: (218 + 15 * Math.sin(a)) / 480 };
  });
}
export const FilesetResolver = { forVisionTasks: () => ({}) };
export class FaceLandmarker {
  static FACE_LANDMARKS_LEFT_EYE = edges(0);
  static FACE_LANDMARKS_RIGHT_EYE = edges(16);
  static createFromOptions() {
    return new FaceLandmarker();
  }
  detectForVideo(canvas) {
    const ctx = canvas.getContext('2d');
    const multiple = ctx.getImageData(1, 461, 1, 1).data[0] > 245;
    const face = [...outline(378), ...outline(262), { x: 0.3, y: 0.2 }, { x: 0.7, y: 0.8 }];
    return { faceLandmarks: multiple ? [face, face] : [face] };
  }
}
