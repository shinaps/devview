// GitHub のプレビューでは起動用 script に頼らず、図のイベントだけで操作を完結させる。
// 画像とボタンを同じ幅で拡大し、拡大前の縦横比で表示枠を固定する。本文の位置を動かさない。
const zoom = `
const canvas = this.firstElementChild;
const toggle = this.previousElementSibling.querySelector('input');
const wheel = event.type === 'wheel';
const scale = Number(this.dataset.scale || 1);
if (wheel && !event.ctrlKey && !event.metaKey && scale === 1) return;
if (wheel) event.preventDefault();
const rect = this.getBoundingClientRect();
const center = event.type === 'change';
const x = center ? this.clientWidth / 2 : event.clientX - rect.left;
const y = center ? this.clientHeight / 2 : event.clientY - rect.top;
const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.clientHeight : 1;
const delta = wheel ? -event.deltaY * unit * (event.ctrlKey ? 0.01 : 0.002) : 0;
const next = wheel ? Math.max(1, Math.min(4, scale * Math.exp(delta))) : scale > 1 ? 1 : 2;
const width = canvas.getBoundingClientRect().width;
const height = canvas.getBoundingClientRect().height;
if (!width || !height) return;
const left = (this.scrollLeft + x) / width;
const top = (this.scrollTop + y) / height;
this.style.aspectRatio = next === 1 ? '' : this.style.aspectRatio || width + ' / ' + height;
this.dataset.scale = next;
toggle.checked = next > 1;
toggle.nextElementSibling.textContent = next > 1 ? Math.round(next*100) + '%' : '拡大';
canvas.style.width = next * 100 + '%';
this.scrollLeft = left * canvas.offsetWidth - x;
this.scrollTop = top * canvas.offsetHeight - y;
`.trim()

// タッチはブラウザの慣性スクロールを使う。ポインターが枠を出てもドラッグを継続する。
const start = `
if (event.pointerType === 'touch' || event.button !== 0 || !event.isPrimary || !(this.dataset.scale > 1)) return;
event.target.setPointerCapture(event.pointerId);
this.drag = { id:event.pointerId, x:event.clientX, y:event.clientY, left:this.scrollLeft, top:this.scrollTop };
`.trim()
const move = `
const drag = this.drag;
if (!drag || drag.id !== event.pointerId) return;
this.scrollLeft = drag.left + drag.x - event.clientX;
this.scrollTop = drag.top + drag.y - event.clientY;
`.trim()

export const zoomToggle = `<label title="ダブルクリックまたは ⌘ / Ctrl ＋ ホイールで拡縮。拡大中はドラッグで移動"><input type="checkbox" aria-label="拡大" onchange="this.closest('.tools').nextElementSibling.onwheel(event)"> <span>拡大</span></label>`
export const zoomEvents = `onwheel="${zoom}" ondblclick="this.onwheel(event)" onpointerdown="${start}" onpointermove="${move}" onlostpointercapture="if(this.drag?.id===event.pointerId)this.drag=null"`
