const path="api/whale-dream.share-proxy";
const isDesktop=()=>location.protocol==="dsh-app:"&&location.hostname==="app"&&
  !globalThis.__DSH_LIVESHARE_VIEWER__&&/Win/i.test(navigator.userAgentData?.platform||navigator.platform||"");

async function setting(enabled,ticket,signal){
  const headers={"x-whale-share":"desktop"};
  const write=typeof enabled==="boolean";
  if(write){
    headers["content-type"]="application/json";
    headers["x-whale-setting"]=ticket;
  }
  const res=await fetch(path,{method:write?"POST":"GET",headers,redirect:"error",
    cache:"no-store",signal,body:write?JSON.stringify({enabled}):undefined});
  if(!res.ok)throw Error("setting-unavailable");
  const result=await res.json();
  if(!["ok","conflict","disabled","unsupported","upgrade"].includes(result?.state)||
      typeof result.ticket!=="string"||(result.state==="ok"&&typeof result.enabled!=="boolean"))throw Error("setting-unavailable");
  return result;
}

export function createShareProxy({React,Switch,bridge,local}){
  const {createElement:h,useState,useEffect,useRef}=React;
  return function ShareProxy({phase}){
    const [route,setRoute]=useState(null);
    const [notice,setNotice]=useState("");
    const request=useRef(null);
    const hintId=React.useId();
    useEffect(()=>{
      if(!isDesktop())return;
      const life=new AbortController();
      request.current=life;
      setting(undefined,undefined,AbortSignal.any([life.signal,AbortSignal.timeout(5000)]))
        .then(value=>{if(!life.signal.aborted)setRoute(value);}).catch(()=>{});
      return ()=>{life.abort();request.current=null;};
    },[]);
    useEffect(()=>{
      if(notice!=="saved")return;
      const timer=setTimeout(()=>void bridge.refresh(),1300);
      return ()=>clearTimeout(timer);
    },[notice]);
    if(!route||(!route.enabled&&["disabled","custom","waiting","signed-out"].includes(phase)))return null;
    const busy=notice==="saving",upgrade=route.state==="upgrade";
    const checked=Boolean(route.enabled)&&!upgrade;
    const locked=busy||(route.state!=="ok"&&!checked&&!upgrade);
    const confirmed=(result,enabled)=>result?.enabled===enabled&&(!enabled||result?.state==="ok");
    const toggle=async enabled=>{
      const life=request.current;
      if(locked||!life)return;
      setNotice("saving");
      try{
        const next=await setting(enabled,route.ticket,AbortSignal.any([life.signal,AbortSignal.timeout(10000)]));
        if(life.signal.aborted)return;
        setRoute(next);
        setNotice(confirmed(next,enabled)?"saved":"failed");
      }catch{
        // A desktop host reload can end the POST before its answer arrives.
        // Read back the real state without ever replaying a write.
        if(life.signal.aborted)return;
        const current=await setting(undefined,undefined,AbortSignal.any([life.signal,AbortSignal.timeout(5000)])).catch(()=>null);
        if(life.signal.aborted)return;
        if(current)setRoute(current);
        setNotice(confirmed(current,enabled)?"saved":"failed");
      }
    };
    const title=local("使用系统代理","Use system proxy");
    const hint=busy?local("正在保存…","Saving…")
      :route.state==="conflict"?local("检测到其他分享配置，已保留原设置。","Existing sharing settings were left unchanged.")
      :notice==="failed"?local("无法确认设置，请重新打开会话分享。","Could not confirm the setting. Reopen Session sharing.")
      :upgrade?local("DSH 已更新，当前使用默认连接。打开开关即可为新版重新启用系统代理。","DSH was updated. Turn this back on to use the system proxy with the new version.")
      :notice==="saved"?local("已保存。分享可能短暂重连，若未生效请完整退出并重启 DSH。","Saved. Shares may reconnect briefly. Restart DSH if the change has not taken effect.")
      :route.state==="unsupported"?local(checked?"当前版本暂不支持适配，可关闭并恢复 DSH 默认连接。":"当前 LiveShare 版本暂不支持此设置。",checked?"You can turn this off to restore the DSH default.":"This LiveShare version is not supported.")
      :route.state==="disabled"?local("请先在 DSH 启用 LiveShare。","Enable LiveShare in DSH first.")
      :phase==="custom"?local("不影响自定义分享服务。","This does not affect your custom relay.")
      :checked?local("仅用于鲸梦会话分享。保持 Windows 系统代理开启即可，无需切换到 TUN。","For Planet sharing only. Keep the Windows system proxy on. TUN is not required.")
      :local("让鲸梦会话分享跟随 Windows 的本机 HTTP 代理。其他连接保持原设置。","Use the local HTTP proxy configured in Windows for Planet sharing only.");
    return <section className="wd-share-proxy">
      <div><strong>{title}</strong>
        {Switch?<Switch checked={checked} disabled={locked} onChange={toggle} label={title} describedBy={hintId}/>:
          <input type="checkbox" role="switch" aria-label={title} aria-describedby={hintId} checked={checked} disabled={locked} onChange={e=>toggle(e.target.checked)}/>}
      </div>
      <p id={hintId} role="status">{hint}</p>
    </section>;
  };
}
