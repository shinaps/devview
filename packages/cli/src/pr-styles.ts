export const prStyles = `
:root{color-scheme:light dark;font:17px/1.7 system-ui,sans-serif;overflow-wrap:anywhere}
body{margin: auto;max-width:54rem;padding:clamp(.75rem,3vw,1.5rem)}
h1{font-size:1.45rem}h2,h3{font-size:1.15rem;margin-top:2rem}
summary{cursor:pointer;font-weight:600}details{padding:.8rem 0;border-bottom:1px solid #8886}
table{border-collapse:collapse;width:100%}td,th{text-align:left;padding:.5rem;border:1px solid #8886}
img{max-width:100%;height:auto;display:block;margin:1rem auto;border-radius:6px}pre{white-space:pre-wrap;background:#8881;padding:1rem;border-radius:6px}
a{color:light-dark(#115dc0,#80bbff)}figure{margin:1rem 0}figcaption{font-weight:600}

.panes{display:grid;position:relative;grid-template-columns:minmax(0,1fr);margin:.5rem auto}
.panes .scroll{grid-area:1/1;min-width:0;scrollbar-width:none}
.panes .scroll+ .scroll{clip-path:inset(0 0 0 var(--split,50%))}
.panes:after{content:"";position:absolute;inset:0 auto 0 var(--split,50%);border-left:2px solid #2985fa;pointer-events:none}
.compare input[type=range]{width:100%;margin:0}
.compare:has(.pair:checked) .panes{grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem}
.compare:has(.pair:checked) .scroll+.scroll{grid-column:2;clip-path:none}
.compare:has(.pair:checked) .panes:after,.compare:has(.pair:checked)>input{display:none}
.compare .mask{position:absolute;inset:0;display:none;pointer-events:none}
.compare:has(.delta:checked) .mask{display:block}
.inspect .tools{flex-wrap:wrap}
.inspect:has(.wide:checked){position:fixed;inset:0;z-index:10;margin:0;padding:1rem;overflow:auto;background:Canvas;color:CanvasText}
body:has(.wide:checked){overflow:hidden}
.source input{display:block;width:100%;box-sizing:border-box;padding:.4rem}
.canvas [data-source]:after{content:"↗";position:absolute;top:0;right:0;color:white;background:#1658bd;border-radius:4px;padding:0 .2rem}
.toc{position:sticky;top:0;z-index:2;background:Canvas;color:CanvasText;display:flex;gap:.75rem;align-items:center;flex-wrap:wrap;padding:.5rem 0}
.toc select{font:inherit;max-width:100%}
main>section{scroll-margin-top:5rem}
main:has(.only:checked)>section.unchanged{display:none}
.pins>div{container-type:inline-size;position:relative;margin-right:32px;display:grid;align-items:center}
.pins img{margin:0;width:100%}
.pins svg{position:absolute;inset:0;width:100%;height:100%;stroke:#196add;stroke-width:1.5;pointer-events:none}
.pins button{cursor:pointer;position:absolute;left:100%;transform:translateY(-50%);width:30px;height:30px;border-radius:50%;background:#1658bd;color:white;border:2px solid white}
.trace:has(>label input:checked)>figure:first-of-type,.trace:not(:has(>label input:checked))>figure:last-of-type{display:none}
.inspect .tools{display:flex;justify-content:flex-end;align-items:center;gap:.75rem;margin-bottom:.4rem;font-size:.85rem}
.inspect select{max-width:65%;font:inherit;padding:.2rem;border:1px solid #8886;border-radius:.35rem}
.inspect .scroll{width:100%;overflow:auto;max-height:78vh}
.inspect:has(.zoom:checked) .scroll{scrollbar-width:none}
.inspect .tools label{white-space:nowrap;cursor:pointer;font-variant-numeric:tabular-nums}
.inspect .canvas{position:relative;cursor:zoom-in;user-select:none}
.inspect:has(.zoom:checked) .canvas,.inspect:has(.zoom:checked) .canvas button{cursor:grab}
.inspect:has(.zoom:checked) .canvas:active,.inspect:has(.zoom:checked) .canvas button:active{cursor:grabbing}
.inspect img{margin:0;width:100%}

.canvas button{position:absolute;padding:0;background:transparent;border:none;cursor:crosshair}
.canvas button:is(:hover,:focus){outline:2px solid #3988ee;outline-offset:-2px;background:#2985fa20}
.inspect output{display:block;line-height:1.45;max-height:5.8em;overflow:auto;min-height:1.7em;font-variant-numeric:tabular-nums;font-size:.9rem}
.choices nav{display:flex;align-items:center;gap:.5rem;margin-left:auto}
.choices nav button{border-radius:6px;border:1px solid #8886;background:transparent;color:inherit;font:inherit;cursor:pointer;min-width:2rem}
.choices nav input{max-width:25vw}

.choices{display:flex;flex-wrap:wrap;gap:.5rem;margin:1.25rem 0;align-items:center}
.choices>label{min-width:0;cursor:pointer;padding:.3rem .75rem;border:1px solid #8886;border-radius:.5rem}
.choices>label:has(:checked){background:#287ae222;border-color:#287ae2}
.choices>label>input{position:absolute;opacity:0;width:1px;height:1px}
.choices>label:focus-within{outline:2px solid #287ae2}
.choices>section{order:1;width:100%;min-width:0}.choices>label:not(:has(:checked))+section{display:none}
`
