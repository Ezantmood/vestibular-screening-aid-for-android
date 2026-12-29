// Standalone research fixture. Its output is not included in either product.
import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const { outputFiles } = await build({
  entryPoints: ['scripts/centreLab.ts'],
  platform: 'browser',
  format: 'iife',
  bundle: true,
  write: false,
  minify: true,
});
const js = outputFiles[0].text.replaceAll('</script', '<\\/script');
const root = 'artifacts/eye-lab';
const path = resolve(root, 'doi-chieu-tam.html');
await mkdir(root, { recursive: true });
await writeFile(
  path,
  `<!doctype html><html lang="vi">
<head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; connect-src 'none'">
<title>Đối chiếu tâm đồng tử</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#eff6f5;color:#163043;font:16px/1.5 system-ui,sans-serif}
main{width:min(1100px,94%);margin:5vh auto 3em}
header,.bar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
h1,h2{letter-spacing:-.03em;line-height:1.16;margin:6px 0 18px}
h1{font-size:clamp(27px,4vw,40px)}h2{font-size:22px}
section{background:white;border:1px solid #cfdedc;border-radius:16px;padding:clamp(14px,3.5vw,32px);margin:18px auto}
small,details{color:#465e69;font-size:14px}
strong,summary{color:#00685d}
summary{cursor:pointer}
p{max-width:82ch;margin:0 0 14px}
label{display:flex;gap:10px;align-items:baseline;margin:12px 0}
input[type=checkbox]{accent-color:#007668;transform:scale(1.26)}
#choose{margin-top:22px}
button{cursor:pointer;padding:12px 17px;font:inherit;font-weight:600;color:#145950;border:1px solid #adc8c2;border-radius:10px;background:#f6fbfa}
#accept,#choose{color:white;background:#006b5c;border-color:#006b5c}
button:disabled,input:disabled{opacity:.48;cursor:default}
:focus-visible{outline:3px solid #b56b16;outline-offset:3px}
canvas{display:block;cursor:crosshair;touch-action:manipulation;width:100%;max-width:860px;object-fit:contain;margin:20px auto;background:#0c232d}
#note{color:#73511e;margin:10px 0 0}
#note:empty{display:none}
table{border-collapse:collapse;font:15px/1.45 system-ui,sans-serif;font-variant-numeric:tabular-nums;width:100%}
th,td{text-align:right;padding:10px;border-bottom:1px solid #dfe9e6}
th{font-size:14px;background:#eff6f5}
th:first-child,td:first-child{text-align:left;white-space:nowrap;font-weight:600}
.scroll{overflow-x:auto;margin:18px 0}
</style></head><body><main>
<header><strong>Kiểm thử kỹ thuật ngoại tuyến</strong><span id="count"></span></header>
<h1>Đối chiếu tâm đồng tử</h1>
<section>
<div id="picker">
<h2>Chọn ảnh đã cắt riêng một mắt</h2>
<p>Mục đích là so sánh bốn cách tìm tâm trên cùng ảnh, không dùng để chẩn đoán. Không dùng ảnh toàn mặt hoặc hồ sơ bệnh nhân. Tách riêng nhóm thiết bị, người thử và điều kiện ánh sáng khi đối chiếu.</p>
<p>Ảnh và nhãn chỉ dùng trong bộ nhớ của thẻ này. Công cụ bỏ ảnh khi tính xong, hủy hoặc ẩn thẻ. Số liệu tổng hợp mất khi đóng thẻ hoặc xóa phiên. Tệp gốc trên máy do bạn quản lý.</p>
<label><input type="checkbox" id="consent">Tôi có sự đồng ý của người thử cho phép dùng các ảnh này để kiểm thử cục bộ.</label>
<label><input type="checkbox" id="dual">Đối chiếu nhãn của hai người độc lập</label>
<input type="file" aria-label="Ảnh một mắt" id="file" hidden disabled accept="image/png,image/jpeg,image/webp">
<button type="button" id="choose" disabled>Chọn ảnh một mắt</button>
</div>
<div id="editor" hidden>
<h2>Đánh dấu trước khi tính</h2><p id="hint"></p>
<canvas id="eye" aria-label="Ảnh để vẽ đường mí và chọn tâm"></canvas>
<div class="bar">
<button id="cancel">Hủy ảnh</button><button id="undo">Hoàn tác</button>
<button id="missing">Không thấy rõ</button><button id="accept">Chốt vùng mắt</button>
</div></div>
<p role="status" id="note"></p>
</section>
<section id="totals" hidden>
<h2>Sai số trên ảnh gốc</h2><p id="summary"></p>
<div class="scroll"><table><thead><tr><th>Cách tìm tâm</th><th>Trung vị (px)</th><th>P95 (px)</th><th>Trung vị theo bề rộng mắt</th><th>Bỏ sót</th><th>Bắt nhầm</th><th>Cặp</th><th>Gốc (px)</th><th>Đối chiếu (px)</th></tr></thead>
<tbody id="rows"></tbody></table></div>
<small>Cặp là các ảnh mà cả thuật toán gốc và thuật toán đang xét cùng tìm được tâm. Hai cột cuối là trung vị trên đúng các cặp đó. Bắt nhầm được tính trên ảnh được đánh dấu không rõ. Dấu “—” nghĩa là thiếu dữ liệu.</small>
</section>
<div class="bar"><details><summary>Cách đối chiếu hai người</summary>
<p>Chọn tâm lần lượt trên cùng ảnh, không xem vị trí của nhau. Khi hai người cùng thấy rõ tâm, dùng trung điểm của hai nhãn. Công cụ loại và đếm riêng các ảnh mà hai nhãn lệch quá 2% bề rộng mắt hoặc chỉ một người thấy rõ tâm. Đây là quy ước rà soát nhãn của công cụ.</p>
</details><button id="reset">Xóa phiên</button></div>
</main><script>${js}</script></body></html>`,
);
console.log('Local centre evaluation ready', path);
