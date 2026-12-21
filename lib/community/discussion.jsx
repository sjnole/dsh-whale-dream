// All previews reuse the same comment ids, reaction state and reply targets as
// the detail page. No separate notification or discussion store.
export function createDiscussion({React, Icon, Avatar, ActionGlyph, local, formatWhen, api, apiCount, makePerson, friendlyError, readAuth, ui}) {
  const {createElement:h,useEffect,useRef,useState}=React;
  const Action=ui?.Button || "button";
  function LikeComment({comment,onLike}) {
    const [busy,setBusy]=useState(false);
    const label=comment.liked?local("取消点赞","Unlike"):local("点赞","Like");
    return <button className={"wd-reply-like"+(comment.liked?" is-liked":"")} type="button" aria-pressed={comment.liked}
      title={label} aria-label={label+" · "+comment.author.nickname+" · "+comment.likeCount} disabled={busy}
      onClick={async()=>{setBusy(true);try{await onLike(comment);}finally{setBusy(false);}}}>
      <ActionGlyph name="heart" filled={comment.liked} size={14}/>{comment.likeCount||""}
    </button>;
  }

  function TopComments({post,onComment,onLike,onOpen,editing,onEdit}) {
    const [target,setTarget]=useState(null);
    const [draft,setDraft]=useState("");
    const [sending,setSending]=useState(false);
    const [sent,setSent]=useState(null);
    const edit=useRef(null);
    function start(comment) {
      if(sending)return;
      setTarget(comment||null);onEdit(true);setSent(null);
      window.requestAnimationFrame(()=>edit.current?.focus({preventScroll:true}));
    }
    async function submit(e) {
      e.preventDefault();
      const body=draft.trim();
      if(sending||!body)return;
      setSending(true);
      try {
        const id=await onComment(post.id,body,target?.id||null);
        if(id){setSent(id);setDraft("");setTarget(null);onEdit(false);}
      } finally {setSending(false);}
    }
    const preview=post.topComments || [];
    if(!post.commentCount&&!editing&&!sent)return null;
    return <section className="wd-discussion" aria-label={local("热门评论","Top comments")}>
      {preview.map(comment=><div className="wd-reply-preview" key={comment.id} data-comment-preview={comment.id}>
        <Avatar person={comment.author} size={28}/>
        <button className="wd-reply-snippet" type="button" onClick={()=>onOpen(post.id,comment.id)}>
          <strong>{comment.author.nickname}</strong>
          {comment.parentName && <span> {local("回复","to")} @{comment.parentName}</span>}
          {local("：", " · ")}{comment.body}
        </button>
        <LikeComment comment={comment} onLike={c=>onLike(post.id,c)}/>
        <button type="button" className="wd-reply-action" onClick={()=>start(comment)} disabled={sending}>{local("回复","Reply")}</button>
      </div>)}
      {editing?<form className="wd-inline-response" onSubmit={submit} aria-busy={sending}>
        <textarea ref={edit} rows={2} maxLength={1000} value={draft} autoFocus disabled={sending}
          onChange={e=>setDraft(e.target.value)}
          aria-label={target?local("回复 ","Reply to ")+target.author.nickname:local("写评论","Add comment")}
          placeholder={target?local("回复 ","Reply to ")+"@"+target.author.nickname:local("写下你的想法…","Write a comment…")}
          onKeyDown={e=>{
            if(e.nativeEvent.isComposing)return;
            if(e.key==="Enter"&&(e.ctrlKey||e.metaKey))submit(e);
            if(e.key==="Escape"&&!sending){e.stopPropagation();setTarget(null);onEdit(false);}
          }}/>
        <div>
          <span>{target?local("回复 ","Reply to ")+"@"+target.author.nickname:local("评论","Comment")}</span>
          <Action type="button" size="sm" disabled={sending} onClick={()=>{setTarget(null);onEdit(false);}}>{local("取消","Cancel")}</Action>
          <Action type="submit" size="sm" variant="primary" disabled={sending||!draft.trim()}>{sending?local("发送中…","Sending…"):target?local("发送回复","Send reply"):local("发布评论","Post comment")}</Action>
        </div>
      </form>:<div className="wd-reply-footer">
        <button type="button" onClick={()=>start(null)}>{draft?local("继续写评论","Resume draft"):local("写评论","Write a comment")}</button>
        {sent&&!preview.some(c=>c.id===sent)&&<button type="button" onClick={()=>onOpen(post.id,sent)}>{local("查看刚刚发布的评论","View your comment")}</button>}
        {(!preview.length||post.commentCount>preview.length)&&<button type="button" onClick={()=>onOpen(post.id,"comments")}>
          {local("全部 "+post.commentCount+" 条评论","All "+post.commentCount+" comments")}<Icon name="chevronRight" size={12}/>
        </button>}
      </div>}
    </section>;
  }

  function Inbox({session,onOpen,onNotice}) {
    const [open,setOpen]=useState(false),[rows,setRows]=useState([]),[more,setMore]=useState(false);
    const [unread,setUnread]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState("");
    const root=useRef(null),trigger=useRef(null),serial=useRef(0),reads=useRef(0),alive=useRef(true);
    const writing=useRef(false);
    const scope="recipient_id=eq."+encodeURIComponent(session.uid)+"&type=in.(comment,reply,like)&read_at=is.null";
    const valid=()=>alive.current && readAuth()?.user?.id===session.authUid;
    const label=local("互动消息","Notifications");
    function dismiss(focus=false) {
      setOpen(false);serial.current++;
      if(focus)trigger.current?.focus({preventScroll:true});
    }
    async function count(){
      const version=++reads.current;
      try {
        const n=await apiCount("/rest/v1/community_notifications?select=id&"+scope);
        if(valid()&&version===reads.current)setUnread(n);
      } catch { /* Retain the last acknowledged count while offline. */ }
    }
    async function load(offset=0){
      const version=++serial.current;setBusy(true);setError("");
      try{
        const items=await api("/rest/v1/rpc/community_planet_inbox",{method:"POST",body:{p_offset:offset}});
        if(!valid()||version!==serial.current)return;
        setRows(prev=>offset?[...new Map([...prev,...items].map(r=>[r.id,r])).values()]:items);
        setMore(items.length===30);
      }catch(e){if(valid()&&version===serial.current)setError(friendlyError(e));}
      finally{if(valid()&&version===serial.current)setBusy(false);}
    }
    async function acknowledge(row) {
      if(writing.current || row?.read_at || (!row&&!rows.length))return;
      writing.current=true;reads.current++;
      const read_at=new Date().toISOString();
      const filter=row?"&id=eq."+encodeURIComponent(row.id):"&created_at=lte."+encodeURIComponent(rows[0].created_at);
      try{
        await api("/rest/v1/community_notifications?"+scope+filter,{method:"PATCH",prefer:"return=minimal",body:{read_at}});
        if(!valid())return;
        setRows(list=>list.map(r=>!row||row.id===r.id?{...r,read_at}:r));
        setUnread(n=>row?Math.max(0,n-1):0);
        void count();
      }catch(e){if(valid())onNotice(friendlyError(e));}
      finally{writing.current=false;}
    }
    useEffect(()=>{
      alive.current=true;
      let last=0;
      const check=()=>{
        if(document.hidden||!root.current?.getClientRects().length||Date.now()-last<30000)return;
        last=Date.now();void count();
      };
      check();const timer=setInterval(check,90000);
      document.addEventListener("visibilitychange",check);
      window.addEventListener("focus",check);
      return ()=>{alive.current=false;reads.current++;serial.current++;clearInterval(timer);
        window.removeEventListener("focus",check);document.removeEventListener("visibilitychange",check);};
    },[session.uid]);
    useEffect(()=>{
      if(!open)return;
      void load();void count();
      function outside(e){if(!root.current?.contains(e.target))dismiss();}
      function escape(e){if(e.key==="Escape"){e.preventDefault();e.stopPropagation();dismiss(true);}}
      document.addEventListener("pointerdown",outside,true);window.addEventListener("keydown",escape,true);
      return ()=>{document.removeEventListener("pointerdown",outside,true);window.removeEventListener("keydown",escape,true);};
    },[open]);
    return <div className="wd-notices" ref={root}>
      <button type="button" ref={trigger} className="wd-notice-trigger" title={label} aria-label={label+" · "+unread}
        aria-expanded={open} onClick={()=>open?dismiss():setOpen(true)}>
        <Icon name="bell" size={19}/>{unread>0&&<span>{unread>99?"99+":unread}</span>}
      </button>
      {open&&<section className="wd-notice-pane" aria-label={label}>
        <div className="wd-notice-summary"><strong>{label}</strong>
          <button type="button" disabled={!unread||busy} onClick={()=>void acknowledge()}>{local("全部已读","Mark all read")}</button>
          <button type="button" title={local("关闭","Close")} aria-label={local("关闭","Close")} onClick={()=>dismiss(true)}><Icon name="close"/></button>
        </div>
        <div className="wd-notice-body">
          {rows.map(row=>{
            const action=row.type==="like"?row.comment_id?local("赞了你的评论","liked your comment"):local("赞了你的帖子","liked your post"):
              row.type==="reply"?local("回复了你","replied to you"):local("评论了你的帖子","commented on your post");
            return <button key={row.id} className="wd-notice-row" type="button" data-unread={!row.read_at} onClick={()=>{
              void acknowledge(row);dismiss();
              if(row.post_id)onOpen(row.post_id,row.comment_id || (row.type==="like"?null:"comments"),true);
              else onNotice(local("原内容已不可用","Content no longer available"));
            }}>
              <Avatar person={makePerson(row.actor_id,row.nickname||"鲸梦用户",row.avatar_path,row.actor_frame_id)} size={30}/>
              <span><b>{row.nickname || local("鲸梦用户","Member")}</b> {action}
                <small>{row.snippet || row.post_title || local("内容已删除","Removed")}</small>
                <time>{formatWhen(Date.parse(row.created_at),Date.now())}</time>
              </span>
            </button>;
          })}
          {error?<button type="button" className="wd-notice-state" onClick={()=>void load()}>{local("加载失败，点此重试","Load failed. Retry")}</button>:
            busy?<div className="wd-notice-state" role="status">{local("加载中…","Loading…")}</div>:
            !rows.length?<div className="wd-notice-state">{local("暂无新互动","No notifications yet")}</div>:
            more?<button className="wd-notice-state" type="button" onClick={()=>void load(rows.length)}>{local("更早消息","Earlier messages")}</button>:null}
        </div>
      </section>}
    </div>;
  }
  return {TopComments,LikeComment,Inbox};
}
