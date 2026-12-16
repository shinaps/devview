// 操作を本文で一度だけ受ける。比較では両側を同じ座標で拡大し、境界線は表示枠に固定する。
const zoom = `
const box=event.target.closest('.scroll');
if(!box)return;
const figure=box.closest('figure');
const toggle=figure.querySelector('.zoom');
const wheel=event.type==='wheel';
const scale=Number(box.dataset.scale||1);
if(wheel&&!event.ctrlKey&&!event.metaKey&&scale===1)return;
if(wheel)event.preventDefault();
const rect=box.getBoundingClientRect();
const center=event.type==='change';
const x=center?box.clientWidth/2:event.clientX-rect.left;
const y=center?box.clientHeight/2:event.clientY-rect.top;
const unit=event.deltaMode===1?16:event.deltaMode===2?box.clientHeight:1;
const delta=wheel?-event.deltaY*unit*(event.ctrlKey ? .01 : .002):0;
const factor=wheel?Math.exp(delta):event.factor;
const next=factor?Math.max(1,Math.min(4,scale*factor)):scale>1?1:2;
const canvas=box.firstElementChild;
const {width,height}=canvas.getBoundingClientRect();
if(!width||!height)return;
const left=(box.scrollLeft+x)/width;
const top=(box.scrollTop+y)/height;
toggle.checked=next>1;
toggle.nextElementSibling.textContent=next>1?Math.round(next*100)+'%':'拡大';
for(const pane of figure.querySelectorAll('.scroll')){
 const image=pane.firstElementChild;
 pane.style.aspectRatio=next===1?'':pane.style.aspectRatio||width+' / '+height;
 pane.dataset.scale=next;
 image.style.width=next*100+'%';
 pane.scrollLeft=left*image.offsetWidth-x;
 pane.scrollTop=top*image.offsetHeight-y;
}
`.trim()

const start = `
const box=event.target.closest('.scroll');
if(!box||event.pointerType==='touch'||event.button!==0||!event.isPrimary||!(box.dataset.scale>1))return;
event.target.setPointerCapture(event.pointerId);
this.drag={box,id:event.pointerId,x:event.clientX,y:event.clientY,left:box.scrollLeft,top:box.scrollTop};
`.trim()
const move = `
const d=this.drag;
if(!d||d.id!==event.pointerId)return;
d.box.scrollLeft=d.left+d.x-event.clientX;
d.box.scrollTop=d.top+d.y-event.clientY;
`.trim()

// 一本指の移動はブラウザに任せ、同じ図の二本指だけを拡縮として扱う。
const pinch = `
if(event.touches.length!==2)return;
const [a,b]=event.touches;
const box=a.target.closest('.scroll');
const other=b.target.closest('.scroll');
if(!box||!other)return;
if(box!==other&&(!box.closest('.panes')||box.parentElement!==other.parentElement||box.closest('figure').querySelector('.pair').checked))return;
event.preventDefault();
const distance=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
if(event.type==='touchmove'&&this.distance)this.onwheel({target:box,factor:distance/this.distance,clientX:(a.clientX+b.clientX)/2,clientY:(a.clientY+b.clientY)/2});
this.distance=distance;
`.trim()

export const zoomToggle = `<label title="ダブルクリックまたは ⌘ / Ctrl ＋ ホイールで拡縮。拡大中はドラッグで移動"><input class="zoom" type="checkbox" aria-label="拡大" onchange="this.closest('main').onwheel({target:this.closest('figure').querySelector('.scroll'),type:'change'})"> <span>拡大</span></label>
<label><input type="checkbox" class="wide"> 全面表示</label>`
export const zoomEvents = `onwheel="${zoom}" ondblclick="this.onwheel(event)" onpointerdown="${start}" onpointermove="${move}" onlostpointercapture="if(this.drag?.id===event.pointerId)this.drag=null"
ontouchstart="${pinch}" ontouchmove="this.ontouchstart(event)" ontouchend="this.distance=0" ontouchcancel="this.distance=0"
onkeydown="if(event.key==='Escape'){const wide=this.querySelector('.wide:checked');if(wide){wide.checked=false;wide.focus()}}"`
