import * as React from "react";
import {Button, Input, Menu, Tooltip, IconEditOutlineRegular, IconEllipsisOutlineRegular, IconTrashOutlineRegular} from "@deepseek-ai/dsh-client-ui-primitives";

export const planStyles = `
.wd-profile-library{container:wd-schemes/inline-size;min-width:0}
.wd-profile-library .wd-profile-list{
  display:grid;grid-template-columns:repeat(auto-fit,minmax(min(288px,100%),1fr));
  gap:12px;overflow:visible;padding:4px 2px 6px;scroll-snap-type:none;align-items:start
}
.wd-profile-library .wd-plan{box-sizing:border-box;display:grid;gap:12px;padding:14px;min-width:0;
  border:1px solid var(--wd-line);border-radius:14px;background:var(--wd-surface,var(--dsw-specific-input-major))}
.wd-profile-library .wd-plan[data-active=true]{border-color:color-mix(in srgb,var(--wd-accent) 58%,var(--wd-line));
  background:color-mix(in srgb,var(--wd-accent) 5%,var(--wd-surface));box-shadow:inset 0 0 0 .5px color-mix(in srgb,var(--wd-accent) 35%,transparent)}
.wd-plan-head{display:grid;align-items:center;grid-template-columns:70px minmax(0,1fr);gap:13px}
.wd-plan-head .wd-plan-art{display:block;position:relative;isolation:isolate;padding:0;overflow:hidden;width:100%;height:54px;
  border:1px solid var(--wd-line);border-radius:9px;background-color:var(--wd-surface);background-position:center;background-size:cover;opacity:1}
.wd-plan-art:not(:disabled){cursor:pointer}
.wd-plan-art::before{content:"";position:absolute;inset:8px auto 8px 7px;width:15px;border-radius:3px;background:#1018253d;border:1px solid #ffffff35}
.wd-plan-art::after{content:"";position:absolute;bottom:8px;left:28px;right:6px;height:6px;border-radius:3px;background:#ffffff85;box-shadow:0 -25px 0 -1px #ffffff7d}
.wd-plan-head .wd-plan-caption{display:grid;gap:5px;min-width:0}
.wd-plan .wd-plan-name{display:block;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.5;font-size:14px;font-weight:600}
.wd-plan-head small{font-size:11px;line-height:1.55;color:var(--wd-muted);overflow-wrap:anywhere}
.wd-plan-bar,.wd-plan-form{display:flex;gap:8px;flex-wrap:wrap;min-width:0;align-items:center;border-top:1px solid var(--wd-line);padding-top:11px}
.wd-plan .wd-plan-meta{display:flex;align-items:center;min-width:0;flex:1;gap:5px;font-size:11px;line-height:1.5;color:var(--wd-muted);white-space:nowrap}
.wd-plan-meta>span{overflow:hidden;text-overflow:ellipsis}
.wd-plan[data-active=true] .wd-plan-meta{color:var(--wd-accent)}
.wd-plan[data-active=true] .wd-plan-meta:before{content:"";flex:none;width:6px;height:6px;border-radius:50%;background:currentColor}
.wd-plan-bar .wd-plan-more{padding:0;width:28px;min-width:28px;display:grid;place-items:center}
.wd-plan-form .wd-plan-field,.wd-plan-form p{width:100%;min-width:0;margin:0;overflow-wrap:anywhere;font-size:12px;line-height:1.6}
.wd-plan-form .wd-plan-danger{color:var(--dsw-alias-state-error-primary,#e15e5c)}
.wd-profile-library .wd-profile-search{flex:1 1 150px;min-width:0}
@container wd-schemes (max-width:390px){.wd-plan .wd-plan-meta{flex:1 0 100%}.wd-profile-orbit-toolbar .wd-profile-search{flex-basis:100%}.wd-plan-head{grid-template-columns:52px minmax(0,1fr)}.wd-plan-head .wd-plan-art{height:46px}}
`;

export function ThemePlanCard({profile, active, modified, recent, busy, tr, item, onEdit, onApply, saveCurrent, rename, remove}) {
  const [menu,setMenu]=React.useState(false);
  const [mode,setMode]=React.useState("");
  const [value,setValue]=React.useState(profile.name);
  const anchor=React.useRef(null);
  const locked=active && !modified;
  const more=tr("更多操作","More actions");
  const actions=[
    ...(modified?[{id:"save",label:tr("保存修改","Save changes")}]:[]),
    {id:"rename",label:tr("重命名","Rename"),icon:<IconEditOutlineRegular size={16}/>},
    {id:"remove",label:tr("删除方案","Delete theme"),danger:true,icon:<IconTrashOutlineRegular size={16}/>}
  ];
  const preview = profile.preview && /^(?:linear|radial|conic)-gradient\(/.test(profile.preview) && !/url\(/i.test(profile.preview)
    ? profile.preview : null;
  const art = window.__WD_PROFILE__?.assetUrl?.(item.id, "thumbnail.jpg");
  const bg = preview || (art ? "url("+JSON.stringify(art)+")" : "linear-gradient(120deg,#162739,var(--wd-accent))");
  const restore=()=>{ setMode(""); requestAnimationFrame(()=>anchor.current?.focus({preventScroll:true})); };
  const applyText=modified ? tr("恢复已存版本","Restore saved") : locked ? tr("使用中","Active") : tr("使用","Use");
  return <article className="wd-plan" role="listitem" data-profile={profile.id} data-active={active}>
    <div className="wd-plan-head">
      <button type="button" className="wd-plan-art" style={{backgroundImage:bg}} disabled={busy||locked}
        onClick={()=>onApply?.(profile.id)} aria-label={applyText+" "+profile.name}/>
      <div className="wd-plan-caption">
        <Tooltip label={profile.name} onlyWhenClipped portal side="top" delayMs={230}><strong className="wd-plan-name">{profile.name}</strong></Tooltip>
        <small>{tr(item.zh,item.en)} · {profile.state.ocean?.dailyRandom
          ? tr("每 "+(profile.state.ocean.rotationMinutes??1440)+" 分钟轮换","Rotate every "+(profile.state.ocean.rotationMinutes??1440)+" min")
          : tr("外观固定","Fixed appearance")}</small>
      </div>
    </div>
    <div className="wd-plan-bar">
      <div className="wd-plan-meta"><span>{modified?tr("有未保存的修改","Unsaved changes"):recent?tr("最近使用","Recent"):tr("已保存","Saved")}</span></div>
      <Button size="sm" variant="outline" disabled={busy} onClick={()=>onEdit?.(profile.id)}>{tr("修改","Edit")}</Button>
      <Button size="sm" variant={locked?"ghost":"primary"} disabled={busy||locked} aria-pressed={locked}
        aria-label={applyText+" "+profile.name} onClick={()=>onApply?.(profile.id)}>{applyText}</Button>
      <Menu open={menu} portal dense align="end" autoFocus items={actions} onClose={()=>setMenu(false)}
        anchor={<Tooltip portal side="top" label={more} disabled={menu} delayMs={230}>
          <Button ref={anchor} className="wd-plan-more" size="sm" variant="toolbar" aria-label={more} disabled={busy}
            aria-haspopup="menu" aria-expanded={menu} onClick={()=>setMenu(v=>!v)}><IconEllipsisOutlineRegular size={16}/></Button>
        </Tooltip>}
        onSelect={id=>{setMenu(false);setValue(profile.name);if(id==="save"){setMode("");void saveCurrent(profile.id);}else setMode(id);}}/>
    </div>
    {mode && <form className="wd-plan-form" onKeyDown={e=>{if(e.key==="Escape"&&!e.nativeEvent.isComposing){e.stopPropagation();e.preventDefault();restore();}}}
      onSubmit={async e=>{e.preventDefault();if(busy)return;if(mode==="rename"&&!value.trim())return;
        if(await (mode==="rename"?rename(value.trim()):remove()))restore();}}>
      {mode==="rename"?<Input autoFocus className="wd-plan-field" aria-label={tr("方案名称","Theme name")} value={value} maxLength={40} onChange={e=>setValue(e.target.value)}/>:
        <p>{tr("删除“"+profile.name+"”？当前画面会保留。","Delete “"+profile.name+"”? The current look stays in place.")}</p>}
      <Button type="submit" size="sm" variant="outline" className={mode==="remove"?"wd-plan-danger":undefined}
        disabled={busy || (mode==="rename"&&!value.trim())}>{mode==="rename"?tr("保存名称","Save name"):tr("确认删除","Delete theme")}</Button>
      <Button size="sm" type="button" disabled={busy} onClick={restore}>{tr("取消","Cancel")}</Button>
    </form>}
  </article>;
}
