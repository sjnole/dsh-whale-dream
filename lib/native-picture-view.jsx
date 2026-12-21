import * as React from "react";
import {createPortal} from "react-dom";
import {ImageLightbox, Button, Menu, Tooltip, IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular,
  IconChevronDownOutlineRegular} from "@deepseek-ai/dsh-client-ui-primitives";
import {mountPictureScale,scaleStyles} from "./picture-scale.js";

const styles = scaleStyles + `
[data-wd-pv-native]{--wd-caption:max(40px,var(--dsh-frame-chrome-top,0px),env(titlebar-area-height,0px));-webkit-app-region:no-drag}
[data-wd-pv-native] [data-wd-pv-stage]{position:absolute;inset:calc(var(--wd-caption) + 64px) 0 64px;display:flex;box-sizing:border-box;align-items:safe center;justify-content:safe center;overflow:hidden;padding:0;overscroll-behavior:contain;touch-action:pan-y pinch-zoom}
[data-wd-pv-native] [data-wd-pv-stage]>[aria-hidden=true]{position:fixed;inset:var(--wd-caption) 0 0;background:var(--dsw-alias-bg-mask-1,#030713ce)}
[data-wd-pv-native] [data-wd-pv-stage]>button{position:fixed;top:calc(var(--wd-caption) + 14px);right:20px}
[data-wd-pv-native] [data-wd-pv-stage]>button:hover{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-specific-input-major))}
[data-wd-pv-native] [data-wd-pv-stage]>img{position:relative;object-fit:contain;user-select:none;max-width:100%;max-height:100%;padding:0;flex:none}
[data-wd-pv-native] [data-wd-pv-stage]>img[data-wd-empty]{visibility:hidden}
.wd-pv-native-tools{position:fixed;inset:var(--wd-caption) 0 0;z-index:1001;color:var(--dsw-alias-label-primary,CanvasText);pointer-events:none;-webkit-app-region:no-drag;font:13px/1.5 system-ui,sans-serif}
.wd-pv-native-tools button,.wd-pv-native-tools .wd-pv-scale-host,.wd-pv-native-tools .wd-pv-film{pointer-events:auto}
.wd-pv-native-tools .wd-pv-side,.wd-pv-native-tools .wd-pv-small{border:0.5px solid var(--dsw-alias-border-l2-darkmode-thin,#8884);border-radius:999px;width:36px;height:36px;display:inline-grid;place-items:center;background:var(--dsw-specific-input-major,Canvas);color:var(--dsw-alias-label-primary,CanvasText);padding:0;cursor:pointer;box-sizing:border-box}
.wd-pv-native-tools .wd-pv-side{position:absolute;top:50%;transform:translateY(-50%)}
.wd-pv-native-tools .wd-pv-back{left:16px}.wd-pv-native-tools .wd-pv-next{right:16px}
.wd-pv-native-tools .wd-pv-scale-host{position:absolute;right:68px;top:14px}
.wd-pv-native-tools .wd-pv-zoom{height:36px;border-radius:999px;display:flex;align-items:center;gap:7px;padding:0 14px;background:var(--dsw-specific-input-major,Canvas);color:inherit;font:inherit;font-variant-numeric:tabular-nums}
.wd-pv-native-tools .wd-pv-side:hover,.wd-pv-native-tools .wd-pv-small:hover,.wd-pv-native-tools .wd-pv-zoom:hover{background:color-mix(in srgb,var(--dsw-specific-input-major,Canvas) 92%,var(--dsw-alias-label-primary,CanvasText))}
.wd-pv-native-tools .wd-pv-meta,.wd-pv-native-tools .wd-pv-count,.wd-pv-native-tools .wd-pv-wait{border-radius:999px;background:var(--dsw-specific-input-major,Canvas);padding:6px 14px;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;max-width:calc(100% - 240px);box-sizing:border-box}
.wd-pv-native-tools .wd-pv-meta{position:absolute;left:20px;top:15px}
.wd-pv-native-tools .wd-pv-wait{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);max-width:90%}
.wd-pv-native-tools .wd-pv-bottom{position:absolute;inset:auto 14px 10px;display:flex;align-items:center;gap:9px;justify-content:center}
.wd-pv-native-tools .wd-pv-count{font-variant-numeric:tabular-nums;max-width:none;flex:none}
.wd-pv-native-tools .wd-pv-small{display:none}
.wd-pv-native-tools .wd-pv-film{display:flex;min-width:0;gap:6px;overflow-x:auto;scrollbar-width:none;padding:2px;position:relative}
.wd-pv-native-tools .wd-pv-film button{flex:0 0 40px;width:40px;height:40px;overflow:hidden;cursor:pointer;border-radius:7px;border:2px solid transparent;background:var(--dsw-specific-input-major,Canvas);padding:1px}
.wd-pv-native-tools .wd-pv-film button[aria-pressed=true]{border-color:var(--dsw-alias-state-business-primary,#889aff)}
.wd-pv-native-tools .wd-pv-film img{display:block;width:100%;height:100%;object-fit:contain;border-radius:4px}
@media(max-width:620px){.wd-pv-native-tools .wd-pv-side{display:none}.wd-pv-native-tools .wd-pv-small{display:grid;flex:none}.wd-pv-native-tools .wd-pv-meta{display:none}}
@media(max-height:450px){[data-wd-pv-native] [data-wd-pv-stage]{inset-block:calc(var(--wd-caption) + 58px) 52px}.wd-pv-native-tools .wd-pv-bottom{bottom:5px}}
`;
const plain = url => url;
const empty = "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";

// The actual DSH lightbox owns the mask, close control, dismissal and focus
// restoration. The sibling toolbar supplies the missing image-set and zoom UI.
export function NativePictureView({items,initialIndex=0,local,onClose,resolveSource,useSource=plain,Photo,opener}) {
  const {useState,useRef,useCallback,useLayoutEffect,useEffect} = React;
  const [index,setIndex]=useState(initialIndex), [attempt,retry]=useState(0);
  const [choice,select]=useState(0), [extra,setExtra]=useState(null);
  const [menu,setMenu]=useState(false), [zoom,setZoom]=useState(null);
  const img=useRef(null), tools=useRef(null), scale=useRef(null), end=useRef(onClose);
  const touch=useRef(null),film=useRef(null);
  end.current=onClose;
  const close=useCallback(()=>end.current(),[]);
  const item=items[index], total=items.length;
  const target=item.urls[choice] || (extra?.item===item ? extra.url : "");
  const src=useSource(target,img,true,attempt);
  const failed=src===null || (!target && extra?.item===item);
  const caption=[item.label,item.name].filter(Boolean).join(" · ") || local("图片","Image")+" "+(index+1);
  const go=useCallback(n=>{
    setMenu(false);retry(t=>t+1);select(0);setExtra(null);
    setIndex((n+total)%total);
  },[total]);
  useEffect(()=>{
    if(target || failed) return;
    let stale=false;
    Promise.resolve().then(()=>item.id && resolveSource?.(item.card,item.id))
      .then(url=>{if(!stale)setExtra({item,url:url&&!item.urls.includes(url)?url:null});},
            ()=>{if(!stale)setExtra({item,url:null});});
    return ()=>{stale=true;};
  },[target,failed,item,resolveSource]);
  useLayoutEffect(()=>{
    const stage=img.current?.parentElement, root=stage?.parentElement;
    if (!root || !stage) return;
    root.dataset.wdPvNative="";stage.dataset.wdPvStage="";
    stage.querySelector("button")?.classList.add("wd-pv-close");
    const attach=mountPictureScale(root,stage,null,local,total>1?112:32,setZoom);
    scale.current=attach;
    attach.setImage(src&&target?img.current:null);
    const el=film.current?.children[index];
    if(el) film.current.scrollLeft=el.offsetLeft-(film.current.clientWidth-el.offsetWidth)/2;
    return ()=>{attach.dispose();scale.current=null;delete root.dataset.wdPvNative;delete stage.dataset.wdPvStage;};
  },[src,target,index,attempt,total]);
  useLayoutEffect(()=>{
    const keys=e=>{
      if(menu || e.defaultPrevented || e.isComposing || e.ctrlKey || e.altKey || e.metaKey ||
         document.activeElement?.closest('[role="menu"]')) return;
      if(e.key==="Tab"){
        const exit=img.current?.parentElement?.querySelector("button");
        const list=[exit,...(tools.current?.querySelectorAll("button:not(:disabled)")||[])].filter(b=>b?.getClientRects().length);
        if(!list.length)return;
        e.preventDefault();
        list[(list.indexOf(document.activeElement)+(e.shiftKey?-1:1)+list.length)%list.length].focus({preventScroll:true});
        return;
      }
      if(total<2)return;
      const n=({ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:total-1})[e.key];
      if(typeof n==="number"){e.preventDefault();e.stopPropagation();go(n);}
    };
    window.addEventListener("keydown",keys,true);
    return ()=>window.removeEventListener("keydown",keys,true);
  },[index,total,go,menu]);
  useEffect(()=>()=>{if(opener?.isConnected)queueMicrotask(()=>opener.focus?.({preventScroll:true}));},[opener]);
  const label=local("图片预览","Image preview");
  function arrow(step,small=false) {
    const Icon=step<0?IconChevronLeftOutlineRegular:IconChevronRightOutlineRegular;
    const hint=step<0?local("上一张","Previous image"):local("下一张","Next image");
    return <Tooltip portal side="top" label={hint} delayMs={220}>
      <Button variant="toolbar" className={small?"wd-pv-small":("wd-pv-side "+(step<0?"wd-pv-back":"wd-pv-next"))}
        aria-label={hint} onClick={()=>go(index+step)}><Icon size={16}/></Button>
    </Tooltip>;
  }
  return <>
    <ImageLightbox src={src || empty} alt={caption} labels={{dialog:label,close:local("关闭预览","Close preview")}} onClose={close}
      contextMenuProps={{ref:img,draggable:false,"data-wd-empty":src?undefined:"",
        onError:()=>{if(src){if(choice<item.urls.length)select(choice+1);else setExtra({item,url:null});}},
        onTouchStart:e=>{touch.current=!img.current.parentElement.hasAttribute("data-wd-scaled")&&e.touches.length===1?e.touches[0]:null;},
        onTouchCancel:()=>{touch.current=null;},
        onTouchEnd:e=>{
          const a=touch.current,b=e.changedTouches[0];touch.current=null;
          if(!a||!b||total<2)return;
          const dx=b.clientX-a.clientX;
          if(Math.abs(dx)>Math.max(44,Math.abs(b.clientY-a.clientY)*1.4))go(index+(dx<0?1:-1));
        }
      }}/>
    {createPortal(<div ref={tools} className="wd-pv-native-tools wd-picture-view" style={{"--wd-caption":"max(40px,var(--dsh-frame-chrome-top,0px),env(titlebar-area-height,0px))"}}>
      <style>{styles}</style>
      <span className="wd-pv-meta">{caption}</span>
      <div className="wd-pv-scale-host">
        <Menu dense portal open={menu} align="end" autoFocus onClose={()=>setMenu(false)}
          selectedId={zoom?String(zoom.value):undefined}
          items={zoom?[...zoom.options.map(n=>({id:String(n),label:n+"%"})),{type:"separator",id:"gap"},{id:"0",label:zoom.auto}]:[]}
          onSelect={id=>{scale.current?.choose(Number(id));setMenu(false);}}
          anchor={<Tooltip portal side="bottom" label={zoom?.hint||label} disabled={menu} delayMs={220}>
            <Button className="wd-pv-zoom" variant="outline" aria-haspopup="menu" aria-expanded={menu} disabled={!zoom||zoom.disabled}
              aria-label={(zoom?.hint||label)+" "+(zoom?.label||"")} onClick={()=>setMenu(m=>!m)}>{zoom?.label || "…"}<IconChevronDownOutlineRegular size={14}/></Button>
          </Tooltip>}/>
      </div>
      {failed?<Button className="wd-pv-wait" onClick={()=>go(index)}>{local("图片加载失败，重试","Retry image")}</Button>:!src?<span className="wd-pv-wait">{local("正在加载原图…","Loading image…")}</span>:null}
      {total>1 && <>{arrow(-1)}{arrow(1)}
        <div className="wd-pv-bottom">{arrow(-1,true)}
          <span className="wd-pv-count" aria-live="polite">{index+1} / {total}</span>
          {Photo && <div className="wd-pv-film" ref={film}>{items.map((entry,i)=>
            <button key={i} type="button" aria-pressed={i===index} aria-label={label+" "+(i+1)} onClick={()=>go(i)}><Photo src={entry.urls[0]}/></button>)}</div>}
          {arrow(1,true)}
        </div>
      </>}
    </div>,document.body)}
  </>;
}
