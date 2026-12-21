import * as React from "react";
import {Tooltip} from "@deepseek-ai/dsh-client-ui-primitives";

// Only anchors rendered by Whale Dream use this factory. Leave DSH's own
// elements, menu items and data models (which also use "title") alone.
const allowed = new Set(["button","a","span","div","strong","label","summary","h1","h2","h3","time","output","p","small","li"]);
function hint(type, props) {
  return !!(Tooltip && allowed.has(type) && typeof props?.title === "string" && props.title.trim());
}
function wrap(label, child, key) {
  return React.createElement(Tooltip, {
    key, label, side:"top", portal:true, delayMs:260, maxWidth:320,
  }, child);
}
export function hintedElement(type, props, ...children) {
  if (!hint(type,props)) return React.createElement(type,props,...children);
  const {title,key,...anchor}=props;
  return wrap(title,React.createElement(type,anchor,...children),key);
}
export function hintedRuntime(runtime) {
  const adapter = factory => (type, props, key) => {
    if (!hint(type,props)) return factory(type,props,key);
    const {title,...anchor}=props;
    return wrap(title,factory(type,anchor),key);
  };
  return {...runtime, jsx:adapter(runtime.jsx), jsxs:adapter(runtime.jsxs)};
}
