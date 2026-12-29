// Isolated, opt-in browser lab. Never import this file into a clinic build.
import { apertureMask, luminance } from '../src/camera/landmarkFrame';
import { CentreComparison } from './pupilComparison';

const el = (id: string) => document.getElementById(id)!;
const button = (id: string) => el(id) as HTMLButtonElement;
const canvas = el('eye') as HTMLCanvasElement;
const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
const consent = el('consent') as HTMLInputElement;
const file = el('file') as HTMLInputElement;
const dual = el('dual') as HTMLInputElement;

type Point = { x: number; y: number };
let batch = new CentreComparison();
let bitmap: ImageBitmap | undefined;
let generation = 0;
let contour: Point[] = [];
let second: Point | null | undefined;
let label: Point | null | undefined;
let mode: 'mask' | 'mark' | 'review' = 'mask';
let compared = 0,
  disagreements = 0;

function discard() {
  generation++;
  file.value = '';
  bitmap?.close();
  bitmap = undefined;
  canvas.width = canvas.height = 0;
  contour = [];
  second = label = undefined;
  mode = 'mask';
  el('editor').hidden = true;
  el('picker').hidden = false;
  el('hint').textContent = '';
  el('note').textContent = '';
}
function reset() {
  discard();
  batch = new CentreComparison();
  compared = disagreements = 0;
  el('totals').hidden = true;
  el('rows').replaceChildren();
  el('count').textContent = 'Chưa có mẫu';
  el('summary').textContent = '';
  consent.checked = false;
  dual.checked = false;
  file.disabled = button('choose').disabled = true;
}
function draw() {
  if (!bitmap) return;
  ctx.drawImage(bitmap, 0, 0);
  const scale = Math.max(0.35, canvas.width / 460);
  ctx.lineWidth = scale;
  ctx.strokeStyle = '#10e8cf';
  ctx.beginPath();
  contour.forEach(({ x, y }, i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  if (contour.length > 2) ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = '#14f5dc';
  for (const { x, y } of contour) ctx.fillRect(x - scale, y - scale, scale * 2, scale * 2);
  if (label) {
    ctx.beginPath();
    ctx.strokeStyle = '#ffab2e';
    ctx.arc(label.x, label.y, scale * 4, 0, Math.PI * 2);
    ctx.moveTo(label.x - 6 * scale, label.y);
    ctx.lineTo(label.x + 6 * scale, label.y);
    ctx.moveTo(label.x, label.y - 6 * scale);
    ctx.lineTo(label.x, label.y + 6 * scale);
    ctx.stroke();
  }
  el('hint').textContent =
    mode === 'mask'
      ? 'Chạm dọc theo bờ mi, từ khóe mắt này sang khóe kia rồi vòng về. Chọn 6–24 điểm theo cùng chiều.'
      : (mode === 'review' ? 'Người thứ hai đánh dấu độc lập. ' : '') +
        'Chọn tâm đồng tử trên ảnh gốc. Chọn “Không thấy rõ” nếu không xác định được tâm.';
  el('note').textContent =
    mode === 'mask'
      ? contour.length + ' điểm trên bờ mi'
      : label === null
        ? 'Đã chọn không thấy rõ đồng tử.'
        : label
          ? 'Đã đánh dấu tâm. Có thể chạm lại để sửa.'
          : 'Chưa đánh dấu';
  button('accept').textContent =
    mode === 'mask'
      ? 'Chốt vùng mắt'
      : mode === 'mark' && dual.checked
        ? 'Đến người thứ hai'
        : 'Tính sai số';
  button('accept').disabled = mode === 'mask' ? contour.length < 6 : label === undefined;
  button('undo').disabled = mode === 'mask' && !contour.length;
  button('missing').hidden = mode === 'mask';
}
function widthOfEye() {
  const xs = contour.map((p) => p.x);
  return Math.max(...xs) - Math.min(...xs);
}
function addPoint(p: Point) {
  if (!bitmap || !consent.checked) return;
  if (mode === 'mask') {
    if (contour.length < 24) contour.push(p);
  } else {
    const mask = apertureMask(contour, 0, 0, canvas.width, canvas.height);
    if (!mask[Math.floor(p.y) * canvas.width + Math.floor(p.x)]) {
      el('note').textContent = 'Hãy đặt tâm trong vùng mắt.';
      return;
    }
    label = p;
  }
  draw();
}
canvas.onclick = (e) => {
  const box = canvas.getBoundingClientRect();
  addPoint({
    x: ((e.clientX - box.left) * canvas.width) / box.width,
    y: ((e.clientY - box.top) * canvas.height) / box.height,
  });
};
button('undo').onclick = () => {
  if (mode === 'mask') contour.pop();
  else if (label !== undefined) label = undefined;
  else {
    second = undefined;
    mode = 'mask';
  }
  draw();
};
button('missing').onclick = () => {
  label = null;
  draw();
};
button('cancel').onclick = discard;
button('reset').onclick = reset;
consent.onchange = () => {
  if (!consent.checked) reset();
  else file.disabled = button('choose').disabled = false;
};
button('choose').onclick = () => {
  if (consent.checked) file.click();
};
file.onchange = async () => {
  const input = file.files?.[0];
  file.value = '';
  if (!input || !consent.checked) return;
  discard();
  const id = generation;
  try {
    if (
      !['image/png', 'image/jpeg', 'image/webp'].includes(input.type) ||
      input.size > 4 * 1024 * 1024
    )
      throw Error();
    const image = await createImageBitmap(input);
    if (id !== generation || !consent.checked) {
      image.close();
      return;
    }
    if ([image.width, image.height].some((n) => n < 24 || n > 1024)) {
      image.close();
      throw Error();
    }
    bitmap = image;
    canvas.width = image.width;
    canvas.height = image.height;
    el('picker').hidden = true;
    el('editor').hidden = false;
    draw();
  } catch {
    if (id !== generation) return;
    discard();
    el('note').textContent =
      'Chỉ dùng ảnh đã cắt một mắt, PNG, JPEG hoặc WebP, mỗi chiều từ 24 tới 1024 px, tối đa 4 MB.';
  }
};
function show() {
  const stats = batch.stats();
  el('count').textContent = stats.original.count + stats.invisible + ' mẫu đã xử lý';
  el('totals').hidden = false;
  el('summary').textContent =
    stats.original.count +
    ' ảnh có nhãn tâm, ' +
    stats.invisible +
    ' ảnh không rõ. ' +
    compared +
    ' ảnh đối chiếu hai người, ' +
    disagreements +
    ' ảnh bất đồng đã loại.';
  const fmt = (n: number | null) => (n === null ? '—' : n.toFixed(2));
  el('rows').replaceChildren();
  for (const [key, name] of [
    ['original', 'Vùng tối gốc'],
    ['inside', 'Ngưỡng trong mí'],
    ['edge', 'Khớp elip'],
    ['consensus', 'Nhiều ngưỡng'],
  ] as const) {
    const v = stats[key],
      row = document.createElement('tr');
    const fraction = v.fractionOfEyeWidth?.median;
    for (const text of [
      name,
      fmt(v.medianPx),
      fmt(v.p95Px),
      fraction == null ? '—' : fmt(100 * fraction) + '%',
      v.misses,
      stats.falseLocks[key],
      v.paired.accepted,
      fmt(v.pairedOriginal.medianPx),
      fmt(v.paired.medianPx),
    ]) {
      const cell = document.createElement('td');
      cell.textContent = String(text);
      row.append(cell);
    }
    el('rows').append(row);
  }
}
button('accept').onclick = () => {
  if (!bitmap || !consent.checked) return;
  const { width, height } = canvas;
  const eyeWidth = widthOfEye();
  const mask = apertureMask(contour, 0, 0, width, height);
  if (mode === 'mask') {
    if (!mask.some(Boolean) || eyeWidth < 2) {
      el('note').textContent = 'Hãy vẽ lại đường bao quanh mắt.';
      return;
    }
    mode = 'mark';
    draw();
    return;
  }
  if (label === undefined) return;
  if (mode === 'mark' && dual.checked) {
    second = label;
    label = undefined;
    mode = 'review';
    draw();
    return;
  }
  if (second !== undefined) {
    compared++;
    // Pre-declared annotation QA, independent of detector outputs.
    if (
      !label !== !second ||
      (label && second && Math.hypot(label.x - second.x, label.y - second.y) > eyeWidth * 0.02)
    ) {
      disagreements++;
      discard();
      show();
      el('note').textContent =
        'Hai nhãn bất đồng. Đã loại ảnh này trước khi chạy thuật toán. Hãy đối chiếu lại ảnh gốc.';
      return;
    }
    if (label && second) label = { x: (label.x + second.x) / 2, y: (label.y + second.y) / 2 };
  }
  // Always read original unannotated pixels.
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0);
  const rgb = ctx.getImageData(0, 0, width, height).data;
  const data = Uint8Array.from(mask, (inside, i) => (inside ? luminance(rgb, i * 4) : 255));
  try {
    batch.add({
      gray: { width, height, data },
      mask,
      eyeWidth,
      label: label ? [label.x, label.y] : null,
    });
  } finally {
    rgb.fill(0);
    data.fill(0);
    discard();
  }
  show();
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden && bitmap) discard();
});
window.addEventListener('pagehide', reset);
reset();
