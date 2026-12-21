// Shared by the message and community viewers. Scaling only affects the active photo.
export const scaleStyles = String.raw`
.wd-scale{position:relative;z-index:4;display:inline-flex;align-items:center;min-width:0;flex:none;-webkit-app-region:no-drag}
.wd-scale select{box-sizing:border-box;appearance:none;padding:5px 27px 5px 12px;max-width:100%;height:34px;min-width:86px;border:1px solid #cbddff36;border-radius:10px;background:#161f30;color:#f1f6ff;font:500 13px/1.45 system-ui;cursor:pointer;font-variant-numeric:tabular-nums;color-scheme:dark}
.wd-scale select:hover{background:#273551}
.wd-scale select:focus-visible{outline:2px solid #bcddff;outline-offset:2px}
.wd-scale:after{content:"";pointer-events:none;position:absolute;top:12px;right:12px;width:6px;height:6px;border-right:1.5px solid #c6dcff;border-bottom:1.5px solid #c6dcff;transform:rotate(45deg)}
.wd-scale option{padding:6px}
[data-wd-scaled]{overflow:auto!important;overscroll-behavior:contain;touch-action:pan-x pan-y pinch-zoom!important;scrollbar-width:thin;scrollbar-color:#8ca9cf70 transparent}
[data-wd-scaled] img{cursor:grab!important;user-select:none}
[data-wd-scaled][data-wd-pan] img{cursor:grabbing!important}
`;

export function mountPictureScale(root,stage,host,copy,edge=0,onState){
  const doc=root.ownerDocument,win=doc.defaultView;
  let img,value=0,ratio=1,pointer,disposed=false;
  const control=doc.createElement("span");
  control.className="wd-scale";
  const select=doc.createElement("select");
  const hint=copy("图片缩放 · Ctrl + 鼠标滚轮","Zoom image · Ctrl + scroll");
  select.setAttribute("aria-label",hint);
  select.title=hint;
  const auto=copy("缩放至适合窗口","Fit to window");
  const options=[25,50,100,150,200];
  const option=(number,label)=>{
    const el=doc.createElement("option");el.value=String(number);el.textContent=label;
    select.append(el);return el;
  };
  const custom=option(-1,"");custom.hidden=true;
  for(const number of options)option(number,number+"%");
  option(0,auto);
  control.append(select);host?.append(control);
  const style=doc.createElement("style");style.textContent=scaleStyles;control.append(style);
  const stamp=()=>{
    const label=Math.round(ratio*100);
    const exact=value!==0&&options.includes(value);
    custom.textContent=(value===0?copy("适应 ","Fit "):"")+label+"%";
    select.value=exact?String(value):"-1";
    select.disabled=!img?.naturalWidth;
    select.setAttribute("aria-label",hint+" · "+custom.textContent);
    if (!disposed) onState?.({value,label:custom.textContent,disabled:select.disabled,options,auto,hint});
  };
  function apply(next,point){
    if(disposed||!img?.naturalWidth||!img.naturalHeight||!stage.clientWidth||!stage.clientHeight)return stamp();
    const bounds=stage.getBoundingClientRect();
    const old=img.getBoundingClientRect();
    const x=point?.clientX??bounds.left+bounds.width/2;
    const y=point?.clientY??bounds.top+bounds.height/2;
    const px=old.width?Math.min(1,Math.max(0,(x-old.left)/old.width)):.5;
    const py=old.height?Math.min(1,Math.max(0,(y-old.top)/old.height)):.5;
    const inset=stage.clientWidth>620?edge:0;
    const fit=Math.min(1,Math.max(1,stage.clientWidth-inset)/img.naturalWidth,stage.clientHeight/img.naturalHeight);
    value=next;
    ratio=value?value/100:fit;
    const scaled=ratio>fit+.00001;
    stage.toggleAttribute("data-wd-scaled",scaled);
    img.style.maxWidth="none";img.style.maxHeight="none";
    img.style.flex="none";img.style.margin="auto";
    img.style.width=(img.naturalWidth*ratio)+"px";
    img.style.height=(img.naturalHeight*ratio)+"px";
    img.style.cursor="default";
    if (scaled){
      const after=img.getBoundingClientRect();
      stage.scrollLeft+=after.left+px*after.width-x;
      stage.scrollTop+=after.top+py*after.height-y;
    } else {stage.scrollLeft=0;stage.scrollTop=0;}
    stamp();
  }
  const wheel=e=>{
    if ((!e.ctrlKey&&!e.metaKey)||!e.deltaY||!img?.naturalWidth)return;
    e.preventDefault();e.stopPropagation();
    const direction=e.deltaY<0?1:-1;
    const pct=ratio*100;
    const next=direction>0?Math.max(Math.round(pct*1.18),Math.floor(pct)+1):Math.min(Math.round(pct/1.18),Math.ceil(pct)-1);
    apply(Math.max(1,Math.min(800,next)),e);
  };
  function panStart(e){
    if(e.button!==0||e.pointerType!=="mouse"||e.target!==img||!stage.hasAttribute("data-wd-scaled"))return;
    e.preventDefault();
    pointer={x:e.clientX,y:e.clientY,left:stage.scrollLeft,top:stage.scrollTop,id:e.pointerId};
    stage.dataset.wdPan="";img.setPointerCapture?.(e.pointerId);
  }
  function panMove(e){
    if(!pointer||e.pointerId!==pointer.id)return;
    stage.scrollLeft=pointer.left+pointer.x-e.clientX;
    stage.scrollTop=pointer.top+pointer.y-e.clientY;
  }
  function panEnd(){pointer=undefined;stage.removeAttribute("data-wd-pan");}
  const resize=()=>{if(!value)apply(0);};
  const observer=win.ResizeObserver?new win.ResizeObserver(resize):null;
  observer?.observe(stage);win.addEventListener("resize",resize);
  select.addEventListener("change",()=>{const n=Number(select.value);if(n>=0)apply(n);});
  root.addEventListener("wheel",wheel,{capture:true,passive:false});
  stage.addEventListener("pointerdown",panStart);
  stage.addEventListener("pointermove",panMove);
  stage.addEventListener("pointerup",panEnd);
  stage.addEventListener("pointercancel",panEnd);
  const loaded=()=>apply(0);
  function setImage(image){
    panEnd();
    img?.removeEventListener("load",loaded);
    img=image;value=0;ratio=1;
    stage.removeAttribute("data-wd-scaled");
    stage.scrollTop=stage.scrollLeft=0;
    img?.addEventListener("load",loaded);
    if(img?.naturalWidth)apply(0);else stamp();
  }
  stamp();
  return {setImage,choose:n => apply(Number(n)),dispose(){
    disposed=true;setImage(null);observer?.disconnect();win.removeEventListener("resize",resize);
    root.removeEventListener("wheel",wheel,true);
    stage.removeEventListener("pointerdown",panStart);stage.removeEventListener("pointermove",panMove);
    stage.removeEventListener("pointerup",panEnd);stage.removeEventListener("pointercancel",panEnd);
    control.remove();
  }};
}
