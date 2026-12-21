// Mounted by the isolated Planet fixture only. It never loads a remote page.
(async function checkOfflineMedia() {
  if (!window.demoJournal || location.hostname !== "127.0.0.1" || location.pathname !== "/verify" ||
      !document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content.includes("connect-src 'none'")) return;
  const journal=window.demoJournal, list=q=>Array.from(document.querySelectorAll(q)), el=q=>document.querySelector(q);
  const delay=n=>new Promise(resolve=>setTimeout(resolve,n));
  const step=()=>delay(36);
  async function waitFor(fn, label, times=300) {
    for(let i=0;i<times;i++){if(fn())return;await delay(24);}
    throw Error("timeout "+label+" "+(el('.wd-cm-error')?.textContent||""));
  }
  const mark=el("#mark");
  const checks=[];
  const log=text=>{mark.textContent=text;document.title=text;};
  const check=(value,message)=>{if(!value)throw Error(message); checks.push(message)};
  const click=async q=>{const node=typeof q==="string"?el(q):q;if(!node||node.disabled)throw Error("missing/disabled "+q);node.click();await step()};
  const key=async value=>{window.dispatchEvent(new KeyboardEvent("keydown",{key:value,bubbles:true,cancelable:true}));await step()};
  function fill(q,value) {
    const input=el(q);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input),"value").set.call(input,value);
    input.dispatchEvent(new Event("input",{bubbles:true}));
  }
  function batch(files,mode) {
    const transfer=new DataTransfer();
    for (const file of files) transfer.items.add(file);
    const field=el('.wd-cm-modal input[type="file"]');
    if(mode==="drop")field.dispatchEvent(new DragEvent("drop",{bubbles:true,cancelable:true,dataTransfer:transfer}));
    else if (mode==="paste")field.dispatchEvent(new ClipboardEvent("paste",{bubbles:true,cancelable:true,clipboardData:transfer}));
    else {field.files=transfer.files;field.dispatchEvent(new Event("change",{bubbles:true}));}
  }
  function fits(query) {
    const nodes=list(query);
    check(nodes.length>0,"exists "+query);
    for(const node of nodes)check(node.scrollWidth<=node.clientWidth+2,node.className+" overflow "+node.scrollWidth+"/"+node.clientWidth);
  }
  const alert=()=>el('.wd-cm-modal-foot [role="alert"]')?.textContent||"";
  const send='.wd-cm-modal-card button[type="submit"]';
  const pos=()=>el(".wd-viewer-head span")?.textContent;
  const ready=()=>el('.wd-cm-modal-card')?.getAttribute('aria-busy')==="false";
  async function photoFile(data, i) {
    const bytes=Uint8Array.from(atob(data.split(",")[1]),x=>x.charCodeAt(0));
    return new File([bytes],"image.jpg",{type:"image/jpeg",lastModified:i});
  }
  try {
    log("RUN start");
    await waitFor(()=>list(".wd-article-photos img").length===9,"article");
    const files=await Promise.all(list(".wd-article-photos img").map((img,i)=>photoFile(img.src,i)));
    const longTitle="作品·"+"W".repeat(76)+"🐋";
    const start="分享这次调色记录 🪐\n\n第一节\n跨端排版\n\nhttps://example.invalid/"+"ab1D".repeat(400)+"\n\n"+"连续无空格内容和数字12345，🌊。".repeat(250);
    const body=Array.from(start).slice(0,4999).join("")+"终";
    await click(".wd-sky-tools .wd-sky-primary");
    await waitFor(ready,"composer");
    fill(".wd-cm-title-input",longTitle+"外");
    fill(".wd-cm-body-input",body+"外");
    await step();
    check(el(send).disabled&&alert().includes("标题")&&el(".wd-cm-title-input").value===longTitle+"外","81 title preserved");
    fill(".wd-cm-title-input",longTitle);
    await step();
    check(el(send).disabled&&alert().includes("正文")&&el(".wd-cm-body-input").value.endsWith("终外"),"5001 body preserved");
    fill(".wd-cm-body-input",body);
    await step();
    check(!el(send).disabled&&el(".wd-cm-body-input").value===body,"5000 unicode");
    log("RUN files");
    batch([new File(["bad"],"bad.png",{type:"image/png"}),new File([new Uint8Array(5242881)],"large.jpg",{type:"image/jpeg"}),new File(["abc"],"text.txt",{type:"text/plain"}),...files.slice(0,4)]);
    batch(files.slice(4,7),"drop");
    batch([files[7],files[0],files[8]],"paste");
    await step();
    await waitFor(ready,"processing");
    check(list(".wd-cm-thumb").length===9&&alert().includes("5 MB")&&alert().includes("跳过 1")&&alert().includes("2 个文件"),"type/size/overflow "+alert());
    check(list(".wd-cm-thumb img").every(img=>img.src.startsWith("blob:")),"previews");
    fits(".wd-cm-modal,.wd-cm-modal-card,.wd-cm-modal-body,.wd-cm-thumbs,.wd-cm-modal-foot");
    check(el(".wd-cm-modal-foot").getBoundingClientRect().bottom<=innerHeight+2,"footer accessible");
    await click(".wd-cm-board-option:nth-child(3)");
    const originalThumbs=list(".wd-cm-thumb img").map(img=>img.src);
    for(const close of ["x","escape","backdrop","save"]){
      if(close==="escape")await key("Escape");
      else if(close==="backdrop"){ el(".wd-cm-modal").dispatchEvent(new MouseEvent("mousedown",{bubbles:true}));await step(); }
      else await click(close==="x"?".wd-cm-modal .wd-cm-close":".wd-cm-modal-buttons button[type=button]");
      check(!el(".wd-cm-modal"),"draft closed "+close);
      await click(".wd-sky-tools .wd-sky-primary");
      await waitFor(ready,"saved draft "+close);
      check(el(".wd-cm-title-input").value===longTitle&&el(".wd-cm-body-input").value===body,"exact draft text "+close);
      check(el(".wd-cm-board-option:nth-child(3)").classList.contains("is-active"),"board kept "+close);
      check(list(".wd-cm-thumb img").length===9&&list(".wd-cm-thumb img").every(img=>!originalThumbs.includes(img.src)),"restore 9 blobs "+close);
      check(!journal.uploads.length,"draft stays offline "+close);
      check(el(".wd-draft-status").textContent.includes("已恢复"),"on disk "+close);
    }
    await click(".wd-cm-thumb:nth-child(9) .wd-thumb-view");
    check(pos()==="9 / 9","draft at position 9");
    await click(".wd-viewer-next");check(pos()==="1 / 9","draft wraps");
    await key("Escape");
    check(!el(".wd-viewer")&&el(".wd-cm-body-input")?.value===body,"Escape keeps draft");
    const old=list(".wd-cm-thumb img").map(img=>img.src);
    await click(".wd-cm-thumb:nth-child(3) .wd-cm-thumb-remove");
    check(list(".wd-cm-thumb").length===8&&list(".wd-cm-thumb img")[2].src===old[3],"delete and renumber");
    batch([files[8]]);await step();await waitFor(ready,"reselect");
    const draft=list(".wd-cm-thumb img").map(img=>[img.naturalWidth,img.naturalHeight]);
    if(location.hash.includes("hold")) {
      el(".wd-cm-modal-body").scrollTop=el(".wd-cm-modal-body").scrollHeight;
      log("HOLD compose "+checks.length);return;
    }
    log("RUN upload");
    journal.failAt=3;
    const count=journal.posts.length;
    await click(send);await waitFor(ready,"failure recovery");
    check(journal.removed.length===2&&window.sampleMedia.size===0&&journal.posts.length===count,"mid-upload cleanup");
    check(el(".wd-cm-body-input").value===body&&list(".wd-cm-thumb").length===9&&alert().length,"retained selection");
    journal.failAt=0;
    if(location.hash.includes("rollback")){
      journal.failMedia=1;
      await click(send);await waitFor(ready,"write rollback");
      check(journal.posts.filter(r=>r.status!=="deleted").length===count&&window.sampleMedia.size===0,"metadata rollback");
    }
    await click(send);await waitFor(()=>el(".wd-cm-detail-body")?.textContent===body&&!el(".wd-cm-modal"),"publish");
    const id=journal.posts[0].id;
    check(window.sampleMedia.size===9&&journal.uploads.every(row=>row.mime==="image/webp"&&row.size<=5242880),"9 webp");
    check(el(".wd-cm-detail-title").textContent===longTitle&&el(".wd-cm-detail-body").textContent.endsWith("终"),"full article");
    check(getComputedStyle(el(".wd-cm-detail-body")).whiteSpace==="pre-wrap","newlines");
    fits(".wd-cm-main,.wd-article,.wd-cm-detail-body,.wd-cm-detail-title,.wd-article-photos,.wd-cm-media");
    await click(".wd-article-index button");
    check(el(".wd-article-photos").getBoundingClientRect().top<innerHeight/2,"jump to gallery");
    const actual=list(".wd-cm-media-item img");
    const posted=journal.media.filter(m=>m.post_id===id);
    check(actual.length===9&&posted.length===9,"9 gallery entries");
    await Promise.all(actual.map(async img=>{img.loading="eager"; await img.decode()}));
    check(actual.every((img,i)=>img.currentSrc===window.sampleMedia.get(posted[i].storage_path)&&posted[i].sort_order===i&&img.naturalWidth===draft[i][0]&&img.naturalHeight===draft[i][1]),"image order after reverse server response");
    await click(".wd-cm-media-item:nth-child(8)");
    check(pos()==="8 / 9","detail at 8");
    await key("ArrowRight");check(pos()==="9 / 9","keyboard 9");
    await key("ArrowRight");check(pos()==="1 / 9","keyboard wrap");
    await click(".wd-viewer-prev");check(pos()==="9 / 9","backward wrap");
    await click(".wd-viewer-rail button:nth-child(4)");
    check(pos()==="4 / 9"&&el(".wd-viewer-stage img").src===actual[3].src,"thumbnail direct");
    fits(".wd-viewer,.wd-viewer-foot,.wd-viewer-stage");
    await key("Escape");check(!el(".wd-viewer"),"close");
    await click(".wd-article-photos .wd-article-index button");
    check(el(".wd-cm-detail-title").getBoundingClientRect().top<innerHeight/2,"back to title");
    await click(".wd-cm-back");await click(".wd-sky-titlebar [role=group] button:nth-child(2)");
    const row='[data-post-id="'+id+'"]';
    await waitFor(()=>el(row),"latest");
    fits(".wd-cm-main,.wd-sky-post,.wd-sky-post-main,.wd-sky-list,.wd-sky-grid,.wd-mosaic");
    check(el(row+" .wd-mosaic-count")?.textContent==="+6"&&list(row+" .wd-mosaic-cell").length===3,"3 previews +6");
    const summary=el(row+" p");
    check(summary.offsetHeight<=2*parseFloat(getComputedStyle(summary).lineHeight)+1&&summary.textContent.length<500,"feed clamp");
    await click(row+" .wd-mosaic-cell:nth-child(3)");
    check(pos()==="3 / 9","feed opens set");
    await key("End");check(pos()==="9 / 9","end");
    await key("Home");check(pos()==="1 / 9","home");
    await key("Escape");
    if(location.hash.includes("feed")){el(row).scrollIntoView({block:"center"});log("HOLD feed "+checks.length);return;}
    await click(row+" .wd-read-all");
    check(el(".wd-cm-detail-body").textContent===body,"read more");
    check(!el('.wd-cm-detail-head-actions [title="编辑"]')&&!el('.wd-cm-detail-head-actions [aria-label="编辑"]'),"no edit after publish");
    check(!!el('.wd-cm-detail-head-actions [aria-label="删除帖子"]'),"owner can still delete");
    check(window.sampleMedia.size===9&&list(".wd-cm-media-item img").length===9,"original pictures stay in order");
    await click(".wd-sky-tools .wd-sky-primary");
    await waitFor(ready,"new draft");
    check(!el(".wd-cm-title-input").value&&!el(".wd-cm-body-input").value&&!list(".wd-cm-thumb").length,"publish clears draft");
    fill(".wd-cm-title-input","确认清空测试");
    await step();await click(".wd-draft-clear");check(el(".wd-cm-title-input").value.length>0,"discard confirmation");
    await click(".wd-draft-clear");check(!el(".wd-cm-title-input").value,"discarded");
    await key("Escape");
    if (location.hash.includes("matrix")) {
      const canvas=document.createElement("canvas");
      canvas.width=360;canvas.height=1800;
      const g=canvas.getContext("2d");g.fillStyle="#4867ad";g.fillRect(0,0,360,1800);g.fillStyle="white";g.fillText("long",40,40);
      const tall=new File([await new Promise(r=>canvas.toBlob(r,"image/png"))],"long.png",{type:"image/png"});
      const jpgs=[tall,files[1],files[1],files[4],files[7],files[8],files[2],files[3],files[6]];
      for(const length of [0,1,2,3,4,5,6,7,8,9]){
        await click(".wd-sky-tools .wd-sky-primary");
        await waitFor(ready,"matrix composer");
        fill(".wd-cm-title-input","配图 "+length);fill(".wd-cm-body-input","短文与长图一起发布\n第二行。");
        if(length)batch(jpgs.slice(0,length));
        await step();
        await waitFor(ready,"matrix prepared");
        await click(send);
        await waitFor(()=>!el(".wd-cm-modal")&&el(".wd-cm-detail-title")?.textContent==="配图 "+length,"matrix publish "+length);
        check(list(".wd-cm-media-item").length===length,"matrix count "+length);
        fits(".wd-cm-main,.wd-article");
        if(length){
          const first=el(".wd-cm-media-item img");first.loading="eager";await first.decode();
          check(first.naturalHeight===1280&&first.naturalWidth===256,"portrait scaling "+length);
          const cols=getComputedStyle(el(".wd-cm-media")).gridTemplateColumns.split(" ").length;
          check(cols===(length===4?2:Math.min(3,length)),"column count "+length);
          await click(".wd-cm-media-item");
          check(pos()==="1 / "+length&&!!el(".wd-viewer-next")===(length>1),"viewer controls "+length);
          if(length>1){
            const stage=el(".wd-viewer-stage");
            const gesture=(type,x)=>{const finger=new Touch({identifier:1,target:stage,clientX:x,clientY:40});
              stage.dispatchEvent(new TouchEvent(type,{bubbles:true,cancelable:true,changedTouches:[finger],touches:type==="touchstart"?[finger]:[]}))};
            gesture("touchstart",170);gesture("touchend",40);await step();
            check(pos()==="2 / "+length,"swipe "+length);
          }
          await key("Escape");
        }
      }
    }
    log("PASS "+checks.length+" width="+innerWidth+" uploaded="+journal.uploads.length+" stored="+window.sampleMedia.size);
  } catch (error) {log("FAIL "+checks.length+" "+error.message);console.error(error);}
})();
