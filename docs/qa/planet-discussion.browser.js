// Runs only in the offline preview with its in-memory test account and data.
(async()=>{
  if(!window.demoJournal||!window.demoFetch)throw Error("Offline fixture required");
  const one=(selector,root=document)=>root.querySelector(selector);
  const all=(selector,root=document)=>Array.from(root.querySelectorAll(selector));
  const wait=ms=>new Promise(ok=>setTimeout(ok,ms));
  const passes=[];
  const check=(valid,name)=>{if(!valid)throw Error(name);passes.push(name);};
  const until=async(fn,name)=>{for(let n=0;n<100;n++){if(fn())return;await wait(40);}throw Error("timeout "+name);};
  const click=async node=>{if(!node||node.disabled)throw Error("cannot click "+(node?.className||""));node.click();await wait(75);};
  const type=async text=>{
    const node=one(".wd-inline-response textarea");
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(node,text);
    node.dispatchEvent(new Event("input",{bubbles:true}));await wait(55);
  };
  const active=()=>one(".wd-sky-hero h1")?.textContent;
  const pickCount=()=>Number(one(".wd-sky-hero")?.dataset.pickCount);
  const board=n=>all(".wd-sky-worlds button")[n];
  const journal=window.demoJournal;
  const post=n=>one('[data-post-id="post'+n+'"]');
  const rows=n=>all(".wd-reply-preview",post(n));
  const tone=()=>one(".wd-cm-view").dataset.wdTone;
  const step=s=>{document.title="RUN "+s+" "+passes.length;};
  step("feed");
  if(location.hash.includes("archive")){
    await until(()=>pickCount()===3,"older global picks");
    const ranks=()=>all(".wd-sky-rank b").slice(0,3).map(el=>el.textContent).join();
    check(ranks()==="历史文章 207,历史文章 206,历史文章 205","all time top three");
    await click(all(".wd-pick-dots button")[2]);
    check(active()==="历史文章 201","global pick outside the first page");
    await click(board(7));
    await until(()=>pickCount()===2,"older board picks");
    check(active()==="历史文章 203"&&ranks()==="历史文章 207,历史文章 206,历史文章 205","board picks and rankings outside recent page");
    await click(all(".wd-pick-dots button")[1]);check(active()==="历史文章 204","board dot");
    const input=one(".wd-sky-search input");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,"历史文章 192");
    input.dispatchEvent(new Event("input",{bubbles:true}));await wait(80);
    for (let i=0;i<3&&!post(192);i++)await click(one(".wd-sky-load"));
    check(!!post(192)&&all(".wd-sky-post").length===1,"search past a second server page");
    await click(board(0));check(pickCount()===3,"return to old home pick");
    document.title="PASS "+passes.length+" history checks";
    return;
  }
  await until(()=>post(0),"home");
  check(!document.body.innerText.includes("加入星域")&&!one(".wd-cm-board-hero"),"no join");
  check(one(".wd-sky-stats").innerText.includes("6 位成员")&&one(".wd-sky-stats").getBoundingClientRect().height>0,"visible registration count");
  await until(()=>rows(0).every(el=>one(".wd-cm-avatar-frame",el)?.naturalWidth>0),"avatar frame loading");
  check(rows(0).every(el=>one(".wd-cm-avatar-frame",el)?.naturalWidth>0),"frames in feed");
  check(one(".wd-sky-all-icon")?.getAttribute("src")?.startsWith("data:image/webp") && !one(".wd-sky-worlds .wd-cm-mark"),"original all-board planet");
  check(rows(0).map(n=>n.dataset.commentPreview).join()==="c0-1,c0-4,c0-2","three top comments");
  check(all(".wd-sky-aside section:first-child .wd-sky-rank b").map(el=>el.textContent).join()===
    [3,0,1].map(i=>journal.posts[i].title).join(),"top three liked posts");
  check(all(".wd-cm-view,.wd-cm-main,.wd-sky-bar,.wd-sky-titlebar,.wd-sky-post,.wd-discussion,.wd-reply-preview").every(el=>el.scrollWidth<=el.clientWidth+2),"no overflow");
  const guest=location.hash.includes("member");
  check(!!one(".wd-sky-actions [data-pick-scope]")!==guest,"admin tools");
  document.body.removeAttribute("data-ds-dark-theme");await wait(60);check(tone()==="light","light mode");
  document.body.setAttribute("data-ds-dark-theme","");await wait(60);check(tone()==="dark","dark mode");
  const dots=()=>all(".wd-pick-dots button");
  check(pickCount()===2&&!one(".wd-sky-pager")&&dots().length===2,"dots replace all old controls");
  const initial=active();await click(dots()[1]);check(initial!==active()&&dots()[1].hasAttribute("aria-current"),"dot navigation");
  for(const [key,to] of [["ArrowRight",0],["End",1],["Home",0],["ArrowLeft",1]]){
    const current=dots().find(row=>row.hasAttribute("aria-current"));
    current.focus({preventScroll:true});
    current.dispatchEvent(new KeyboardEvent("keydown",{key,bubbles:true,cancelable:true}));await wait(45);
    check(dots()[to].hasAttribute("aria-current") && dots()[to]===document.activeElement,"keyboard dot "+key);
  }
  dots()[1].blur();
  if(location.hash.includes("auto")){
    step("autoplay");const first=active();
    await wait(6400);check(active()!==first&&dots()[0].hasAttribute("aria-current"),"home auto pick");
    await wait(6200);check(active()===first,"home auto wrap");
  }
  await click(board(3));
  check(one(".wd-sky-hero")&&one(".wd-sky-kicker").innerText.includes("主题创作"),"board hero");
  check(one(".wd-sky-stats").innerText.includes("人参与"),"actual participants");
  if(location.hash.includes("auto")){
    step("board autoplay");const first=active();
    await wait(6300);check(active()!==first&&dots().length===2,"board auto pick");
  }
  check(all(".wd-sky-post").length===2&&post(0)&&post(1),"right board");
  if(!guest){
    await click(one('.wd-sky-actions [aria-label="取消星域推荐"]',post(0)));
    check(!journal.posts[0].board_pinned&&journal.posts[0].pinned,"scoped pin");
    check(!dots().length&&active()===journal.posts[1].title,"only one pick");
    await click(one('.wd-sky-actions [aria-label="星域推荐"]',post(0)));
    check(journal.posts[0].board_pinned&&(dots().length===2),"restore pick");
  }
  await click(board(7));check(!!active()&&!dots().length&&!!one(".wd-sky-empty"),"empty board keeps banner");
  await click(board(0));check(!!dots().length,"home picks intact");
  if(!guest){
    await click(one('.wd-sky-actions [aria-label="取消首页推荐"]',post(0)));
    check(!journal.posts[0].pinned&&journal.posts[0].board_pinned,"global pin independent");
  }
  step("likes");
  const like=()=>one(".wd-reply-like",rows(0)[0]);
  await click(like());check(like().innerText.trim()==="16"&&like().getAttribute("aria-pressed")==="true","like");
  await click(like());check(like().innerText.trim()==="15"&&like().getAttribute("aria-pressed")==="false","unlike");
  const which=rows(0)[1].dataset.commentPreview;
  await click(one(".wd-reply-action",rows(0)[1]));
  await type("这是一条多层回复。");journal.failComment=true;
  const send=()=>one('.wd-inline-response button[type="submit"]');
  await click(send());check(one(".wd-inline-response textarea")?.value==="这是一条多层回复。"&&!send().disabled,"failed send keeps draft");
  await click(send());const newest=journal.comments.at(-1);
  check(newest.author_frame_id==="orca","selected frame included at send");
  check(newest.parent_comment_id===which&&newest.post_id==="post0"&&!send(),"reply to direct parent");
  await click(one(".wd-reply-footer button:nth-child(2)",post(0)));
  await until(()=>one('[data-reply-id="'+newest.id+'"]'),"reply detail");
  check(one('[data-reply-id="'+newest.id+'"]').innerText.includes("多层回复"),"nested reply visible");
  check(one('[data-reply-id="'+newest.id+'"] .wd-cm-avatar-frame')?.naturalWidth>0,"sent frame in detail");
  await click(one('[data-reply-id="c0-1"] .wd-reply-like'));
  check(one('[data-reply-id="c0-1"] .wd-reply-like').innerText.includes("16"),"detail like");
  await click(one(".wd-cm-back"));check(like().innerText.trim()==="16","like reflected on feed");
  step("inbox");
  check(one(".wd-notice-trigger span")?.textContent==="2","badge count");
  await click(one(".wd-notice-trigger"));
  check(one(".wd-notice-row .wd-cm-avatar-frame")?.naturalWidth>0,"frame in reply notification");
  check(all(".wd-notice-row").length===3&&all(".wd-notice-row[data-unread=true]").length===2,"inbox");
  await click(one(".wd-notice-row"));
  await until(()=>one('[data-reply-id="c0-4"][data-highlight=true]'),"reply highlight");
  check(one(".wd-notice-trigger span")?.textContent==="1","mark just one");
  await click(one(".wd-notice-trigger"));await click(one(".wd-notice-summary button"));
  check(!one(".wd-notice-trigger span")&&journal.notices.every(n=>n.read_at),"all read");
  await click(one(".wd-notice-summary button:last-child"));await click(one(".wd-cm-back"));
  check(!!post(0),"return from notice");
  await click(one(".wd-sky-person"));check(!document.body.innerText.includes("加入的星域"),"no profile join");
  window.socialResults=passes;
  document.title="PASS "+passes.length+" social width="+innerWidth;
})().catch(e=>{document.title="FAIL "+e.message;console.error(e);});
