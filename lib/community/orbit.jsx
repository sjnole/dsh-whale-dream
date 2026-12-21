// Supplied by installCommunity so the plugin always renders with the host's React.
export function createOrbit({ React, Icon, WhaleMark, Avatar, BoardGlyph, ActionGlyph, MediaGrid, TopComments, Inbox, ui, BOARDS, boardOf, formatWhen, local }) {
  const { createElement: h, useState, useEffect, useRef } = React;
  const NativeButton=ui?.Button || "button";
  const intro = text => Array.from(String(text || "").slice(0, 500).replace(/\s+/g, " ").trim()).slice(0, 210).join("");

  function SkyHeader({ section, session, profile, onSection, onCompose, onProfile, query, onSearch, onOpen, onNotice }) {
    const [searchOpen, setSearchOpen] = useState(false);
    const input = useRef(null);
    return (
      <header className="wd-sky-header">
        <div className="wd-sky-bar">
          <button type="button" className="wd-sky-brand" onClick={() => onSection("discover")}>
            <WhaleMark />{local("鲸梦星球", "Whale Planet")}
          </button>
          <nav className="wd-sky-nav" aria-label={local("星球导航", "Planet")}>
            {[
              ["discover", local("发现", "Discover")],
              ["shares", local("会话分享", "Sessions")],
              ["saved", local("我的收藏", "Saved")],
            ].map(([key, label]) => (
              <button key={key} type="button" aria-current={!profile && section === key ? "page" : undefined}
                onClick={() => onSection(key)}>{label}</button>
            ))}
          </nav>
          <div className={"wd-sky-search" + (searchOpen || query ? " is-open" : "")} role="search">
            <Icon name="search" size={17} />
            <input ref={input} type="search" value={query}
              placeholder={section === "shares" ? local("搜索我分享的线程", "Search my sessions") : section === "saved" ? local("搜索我的收藏", "Search saved posts") : local("搜索帖子、作者或星域", "Search posts, people or boards")}
              aria-label={local("搜索当前列表", "Search current list")}
              onChange={event => onSearch(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Escape") { event.stopPropagation(); onSearch(""); setSearchOpen(false); input.current?.blur(); }
              }} />
            <button type="button" aria-label={local("清除搜索", "Clear search")} hidden={!searchOpen && !query} onClick={() => { onSearch(""); setSearchOpen(false); }}>
              <Icon name="close" />
            </button>
          </div>
          <div className="wd-sky-tools">
            <button type="button" className="wd-sky-search-toggle" aria-label={local("搜索", "Search")}
              aria-expanded={Boolean(searchOpen || query)} onClick={() => {
                if (searchOpen || query) { setSearchOpen(false); onSearch(""); }
                else { setSearchOpen(true); window.requestAnimationFrame(() => input.current?.focus()); }
              }}><Icon name="search" size={18} /></button>
            <Inbox key={session.uid} session={session} onOpen={onOpen} onNotice={onNotice}/>
            {section !== "shares" && <NativeButton variant="primary" className="wd-sky-primary" type="button" onClick={onCompose}>
              <Icon name="plus" size={17} />{local("发帖", "Post")}
            </NativeButton>}
            <button className="wd-sky-person" type="button" onClick={onProfile}
              title={session.nickname} aria-label={local("我的主页", "My profile")}>
              <Avatar person={session} size={34} />
            </button>
          </div>
        </div>
      </header>
    );
  }

  function Worlds({ active, onSelect, onAll, counts }) {
    const strip = useRef(null);
    useEffect(() => {
      const host = strip.current;
      const current = host?.querySelector('[aria-pressed="true"]');
      if (!current || host.scrollWidth <= host.clientWidth) return;
      const shift = current.offsetLeft - (host.clientWidth - current.offsetWidth) / 2;
      host.scrollLeft = Math.max(0, shift);
    }, [active]);
    return (
      <nav className="wd-sky-worlds" ref={strip} aria-label={local("浏览星域", "Browse boards")}>
        <button type="button" aria-pressed={!active} title={local("全部星域", "All boards")} onClick={onAll}>
          <img className="wd-sky-all-icon" src="/plugins/dsh-whale-dream/assets/community-mark.webp" alt="" decoding="async" />
          <span>{local("全部星域", "All boards")}</span>
        </button>
        {BOARDS.map(board => (
          <button type="button" key={board.id} aria-pressed={active === board.id}
            title={board.name + " · " + (counts[board.id] ?? 0) + local(" 篇", " posts")}
            onClick={() => onSelect(board.id)}>
            <BoardGlyph board={board} size={52} /><span>{board.name}</span>
          </button>
        ))}
      </nav>
    );
  }

  function Spotlight({ featured, onOpen, onShare, onCompose, board, suspended }) {
    const [selectedId, setSelected] = useState(null);
    const [visible, setVisible] = useState(true);
    const area=useRef(null);
    const index = Math.max(0, featured.findIndex(post => post.id === selectedId));
    const selected = featured[index];
    const dots=useRef(null);
    const [restart,setRestart]=useState(0);
    const choose=i=>{
      setSelected(featured[i].id);
      setRestart(n=>n+1);
    };
    useEffect(()=>{
      const row=dots.current;
      const dot=row?.children[index];
      if(!row||!dot||row.scrollWidth<=row.clientWidth)return;
      row.scrollLeft=dot.offsetLeft-(row.clientWidth-dot.offsetWidth)/2;
    },[index,featured.length]);
    const order=featured.map(p=>p.id).join(",");
    const title=board?board.name:local("鲸梦星球", "Whale Planet");
    const scope=board?board.name+local(" · 星域推荐"," · Board picks"):local("星球推荐","Planet picks");
    const automatic=!suspended&&visible&&featured.length>1;
    useEffect(()=>{
      let intersects=true;
      const update=()=>setVisible(!document.hidden&&intersects);
      const observer=typeof IntersectionObserver!=="undefined" ? new IntersectionObserver(([row])=>{
        intersects=row.isIntersecting;update();
      }):null;
      observer?.observe(area.current);
      document.addEventListener("visibilitychange",update);update();
      return ()=>{observer?.disconnect();document.removeEventListener("visibilitychange",update);};
    },[]);
    useEffect(()=>{
      if(!automatic)return;
      const timer=window.setTimeout(()=>{
        if(!document.hidden)setSelected(featured[(index+1)%featured.length].id);
      },6000);
      return ()=>window.clearTimeout(timer);
    },[automatic,index,order,restart]);
    return (
      <section ref={area} className="wd-sky-hero" aria-label={scope} aria-roledescription={local("轮播","Carousel")} data-pick-count={featured.length}>
        <div className="wd-sky-width">
          <div className="wd-sky-feature" aria-live="off">
            <span className="wd-sky-kicker"><Icon name={selected ? "star" : "compass"} size={17} />
              {selected ? scope : board ? local("探索星域","Explore board") : title}
            </span>
            <h1 key={selected?.id||"intro"} title={selected?.title}>{selected?.title || (board?title:local("探索大家的 DSH 工作流", "Explore DSH workflows"))}</h1>
            <p key={"body-"+selected?.id}>{selected ? intro(selected.body) : board?.desc || local("分享一次排错、一套主题或一段对话，让他人看懂过程，也能接着做。","Share a fix, a theme or a conversation.")}</p>
            <div className="wd-sky-feature-row">
              <NativeButton variant="primary" className="wd-sky-primary" type="button" onClick={selected ? () => onOpen(selected.id) : board?onCompose:onShare}>
                {selected ? local("阅读全文", "Read post") : board?local("在这里发帖","Start a post"):local("分享我的会话", "Share my session")}<Icon name="next" />
              </NativeButton>
              {selected && <span className="wd-sky-byline"><Avatar person={selected.author} size={26} />
                <span>{selected.author.nickname}</span>{!board?" · "+boardOf(selected.boardId).name:""}</span>}
            </div>
          </div>
          {featured.length>1&&<div className="wd-pick-dots" ref={dots} role="group" aria-label={local("切换推荐","Choose recommendation")}>
            {featured.map((p,i)=><button key={p.id} type="button" aria-current={i===index?"true":undefined}
              aria-label={local("第 "+(i+1)+" 条推荐，","Recommendation "+(i+1)+", ")+p.title}
              title={p.title} onClick={()=>choose(i)} onKeyDown={event=>{
                const dest=({Home:0,End:featured.length-1,ArrowRight:(i+1)%featured.length,ArrowLeft:(i-1+featured.length)%featured.length})[event.key];
                if(typeof dest!=="number")return;
                event.preventDefault();event.stopPropagation();choose(dest);dots.current?.children[dest]?.focus({preventScroll:true});
              }}/>)}
          </div>}
        </div>
      </section>
    );
  }

  function OrbitAside({ popular, saved, onOpen, onSaved, announcements, rules }) {
    return (
      <aside className="wd-sky-aside">
        {popular.length > 0 && <section>
          <h2><Icon name="trend" size={18} />{local("高赞帖子", "Most liked")}</h2>
          {popular.slice(0, 3).map((post, i) => (
            <button type="button" className="wd-sky-rank" key={post.id} onClick={() => onOpen(post.id)}>
              <em>0{i + 1}</em>
              <span><b>{post.title}</b><small>{boardOf(post.boardId).name} · {post.likeCount || 0}{local(" 赞", " likes")} · {post.commentCount || 0}{local(" 条评论", " comments")}</small></span>
            </button>
          ))}
        </section>}
        {saved.length > 0 && <section>
          <h2><Icon name="bookmark" size={17} />{local("最近收藏", "Recently saved")}
            <button type="button" className="wd-sky-more" onClick={onSaved}>{local("全部", "All")}<Icon name="chevronRight" size={12} /></button>
          </h2>
          {saved.slice(0, 3).map(post => <button key={post.id} className="wd-sky-rank" type="button" onClick={() => onOpen(post.id)}>
            <BoardGlyph board={boardOf(post.boardId)} size={25} /><span><b>{post.title}</b></span>
          </button>)}
        </section>}
        <section>
          <details><summary>{local("星球公告", "News")}</summary><ul>{announcements.map(t => <li key={t}>{t}</li>)}</ul></details>
          <details><summary>{local("星球守则", "Guidelines")}</summary><ul>{rules.map(t => <li key={t}>{t}</li>)}</ul></details>
        </section>
      </aside>
    );
  }

  function PostCard({ post, session, now, boardOnly, onComment, onCommentLike, onOpen, onOpenImage, onLike, onSave, canRecommend, onRecommend, recommendationPending }) {
    const [editing,setEditing]=useState(false);
    const board = boardOf(post.boardId);
    const pinned = boardOnly?post.boardPinned:post.pinned;
    const action = boardOnly? (pinned?local("取消星域推荐","Unpin here"):local("星域推荐","Pin here")):
      (pinned?local("取消首页推荐","Unpin on home"):local("首页推荐","Recommend on home"));
    const liked = post.liked;
    const saved = post.saved;
    const open = () => onOpen(post.id);
    const images = post.images || [];
    return (
      <article className={"wd-sky-post" + (images.length ? " with-cover" : "")} data-post-id={post.id}>
        <div className="wd-sky-post-main">
          <div className="wd-sky-author">
            <Avatar person={post.author} size={28} />
            <strong>{post.author.nickname}</strong><time dateTime={new Date(post.createdAt).toISOString()}>{formatWhen(post.createdAt, now)}</time>
            <span>{board.name}</span>
            {pinned && <span className="wd-sky-gold"><Icon name="star" size={13} />{local("推荐", "Pick")}</span>}
            {post.featured && <span className="wd-sky-gold">{local("精华", "Featured")}</span>}
          </div>
          <h3><button type="button" onClick={open}>{post.title}</button></h3>
          <p>{intro(post.body)}{post.body.length > 210 ? "…" : ""}</p>
          <div className="wd-sky-actions">
            <button type="button" className={liked ? "is-liked" : ""} aria-label={local("点赞", "Like") + " " + post.likeCount} aria-pressed={liked} onClick={() => onLike(post.id)}>
              <ActionGlyph name="heart" filled={liked} size={16} />{post.likeCount || local("点赞", "Like")}
            </button>
            <button type="button" aria-expanded={editing} onClick={()=>setEditing(v=>!v)} aria-label={local("评论", "Comments") + " " + post.commentCount}><ActionGlyph name="comment" size={16} />{post.commentCount || local("评论", "Comment")}</button>
            <button type="button" className={saved ? "is-saved" : ""} aria-pressed={saved} onClick={() => onSave(post.id)}><ActionGlyph name="bookmark" filled={saved} size={16} />{saved ? local("已收藏", "Saved") : local("收藏", "Save")}</button>
            {(post.body.length > 75 || post.body.includes("\n")) && <button type="button" className="wd-read-all" onClick={open}>{local("阅读全文", "Read more")}<Icon name="chevronRight" size={13} /></button>}
            {canRecommend && <button type="button" className={pinned ? "wd-sky-gold" : ""}
              disabled={recommendationPending} aria-pressed={pinned} data-pick-scope={boardOnly?"board":"home"} aria-label={action} title={action} onClick={() => onRecommend(post.id, !pinned)}>
              <Icon name="star" size={15} fill={pinned} />{action}
            </button>}
          </div>
        </div>
        <MediaGrid images={images} compact onOpen={onOpenImage} />
        <TopComments post={post} onComment={onComment} onLike={onCommentLike} onOpen={onOpen} editing={editing} onEdit={setEditing}/>
      </article>
    );
  }

  return { SkyHeader, Worlds, Spotlight, OrbitAside, PostCard };
}
