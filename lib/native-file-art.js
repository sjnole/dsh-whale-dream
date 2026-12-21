import {createElement as h, forwardRef, useImperativeHandle, useLayoutEffect, useReducer, useRef} from "react";
import {createPortal} from "react-dom";
import {NativePictureView} from './native-picture-view.jsx';
import {FileTypeIcon,ImageLightbox,Tooltip} from "@deepseek-ai/dsh-client-ui-primitives";

// For non-React controls built inside DSH's composer, anchor the host Tooltip
// directly to our existing node. Extra wrappers break the attachment order.
const HintAnchor=forwardRef(function HintAnchor({node,...handlers},ref){
  useImperativeHandle(ref,()=>node,[node]);
  const current=useRef(handlers);
  current.current=handlers;
  useLayoutEffect(()=>{
    const life=new AbortController();
    for(const name of ["PointerEnter","PointerLeave","PointerDown","Click","Focus","Blur"]){
      node.addEventListener(name.toLowerCase(),event=>current.current["on"+name]?.(event),{signal:life.signal});
    }
    return ()=>life.abort();
  },[node]);
  return null;
});

// DSH owns these DOM cards. Only render into our empty placeholders, never
// mount a second React root or rewrite a native file action.
export function createNativeFileArt() {
  const nodes = new Map(), hosts = new Map(), hints = new Map();
  let scheduled = false, disposed = false, seq = 0, photo;
  function refresh() {
    if (scheduled || disposed) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (disposed) return;
      for (const set of [nodes,hints]) for (const node of set.keys()) if (!node.isConnected) set.delete(node);
      hosts.values().next().value?.();
    });
  }
  function Host() {
    const key = useRef({}).current;
    const [, update] = useReducer(x => x + 1, 0);
    useLayoutEffect(() => {
      hosts.set(key, update);
      refresh();
      return () => { hosts.delete(key); refresh(); };
    }, [key]);
    if (disposed || hosts.keys().next().value !== key) return null;
    const children = Array.from(nodes, ([node, {path, id}]) =>
      createPortal(h(FileTypeIcon, {path, size: 27}), node, id));
    for (const [node,{label,id}] of hints) children.push(h(Tooltip,{key:id,label,portal:true,side:"top",delayMs:260},h(HintAnchor,{node})));
    if (photo) children.push(h(NativePictureView,{...photo,key:"wd-lightbox"}));
    return children;
  }
  return {
    open(props) {
      if(disposed || !ImageLightbox || !hosts.size || photo) return false;
      photo=props;refresh();return true;
    },
    close() {photo=undefined;refresh();},
    Host, prune: refresh,
    hint(node,label) {
      if(!node || disposed || !label || hints.get(node)?.label===label)return;
      if(!Tooltip){node.title=label;return;}
      hints.set(node,{label,id:hints.get(node)?.id || "wd-hint-"+ ++seq});
      refresh();
    },
    assign(node, path) {
      if (disposed || !node || !path || nodes.get(node)?.path === path) return;
      nodes.set(node, {path, id: "wd-native-" + ++seq});
      refresh();
    },
    dispose() { disposed = true; photo=undefined; hosts.clear(); nodes.clear(); hints.clear(); },
  };
}
