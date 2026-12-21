// UI regression suite for the local fixture, never a connected DSH account.
(async () => {
  if (!window.demoJournal || !window.demoFetch || !location.hash.includes("visual-test")) return;
  const one = selector => document.querySelector(selector);
  const rect = element => element.getBoundingClientRect();
  const wait = ms => new Promise(done => setTimeout(done,ms));
  const tests = [];
  function check(condition, name) { if (!condition) throw Error(name); tests.push(name); }
  async function find(selector) {
    for(let i=0; i<125; i++) {
      const el = one(selector);
      if(el) return el;
      await wait(32);
    }
    throw Error("missing "+selector);
  }
  const separated = (a,b) => a.left>=b.right-1 || a.right<=b.left+1 || a.top>=b.bottom-1 || a.bottom<=b.top+1;
  const fit = (el,name) => check(el.clientWidth+1>=el.scrollWidth && rect(el).right<=innerWidth+1 && rect(el).left>=-1,name);
  const mark = await find(location.hash.includes("profile") ? ".wd-sky-brand .wd-cm-mark-img" : location.hash.includes("gate") ? ".wd-cm-gate-brand .wd-cm-mark-img" : ".wd-cm-boot .wd-cm-mark-img");
  const root = await find(".wd-cm-view");
  const initial = location.hash.includes("light") ? "light" : "dark";
  async function verifyMark(tone) {
    for(let i=0;i<40 && (mark.dataset.tone!==tone||!mark.complete);i++) await wait(25);
    await mark.decode();
    check(root.dataset.wdTone===tone && mark.dataset.tone===tone,tone+" selected");
    check(mark.src.startsWith("data:image/gif;base64,") && mark.naturalWidth===512 && mark.naturalHeight===512,tone+" original dimensions");
    check(rect(mark).width>24 && rect(mark).height>22 && getComputedStyle(mark).visibility==="visible",tone+" paint");
    const style=getComputedStyle(mark.parentNode);
    check(style.backgroundColor==="rgba(0, 0, 0, 0)"&&style.backgroundImage==="none"&&style.boxShadow==="none",tone+" transparent box");
    if (typeof ImageDecoder!=="undefined" && location.hash.includes("frames")) {
      const bytes=Uint8Array.from(atob(mark.src.split(",")[1]),s=>s.charCodeAt(0));
      const decoder=new ImageDecoder({data:bytes,type:"image/gif"});
      await decoder.tracks.ready;
      const count=decoder.tracks.selectedTrack.frameCount;
      check(count===(mark.dataset.playback==="still"?1:102),tone+" playback frames");
      const canvas=new OffscreenCanvas(64,64),ctx=canvas.getContext("2d",{willReadFrequently:true});
      let smallest=Infinity;
      for(let i=0;i<count;i++){
        const {image}=await decoder.decode({frameIndex:i});
        ctx.clearRect(0,0,64,64);ctx.drawImage(image,0,0,64,64);image.close();
        const color=ctx.getImageData(0,0,64,64).data;
        let alpha=0,brightness=0;
        for(let p=0;p<color.length;p+=4){alpha+=color[p+3];brightness+=color[p+3]*color[p];}
        smallest=Math.min(smallest,alpha);
        if(!alpha || (tone==="dark"?brightness/alpha<155:brightness/alpha>105))throw Error(tone+" blank/wrong frame "+i);
      }
      check(smallest>500,tone+" has no empty frames");
      decoder.close();
    }
  }
  await verifyMark(initial);
  if(!location.hash.includes("loading")&&!location.hash.includes("gate")) {
    const page=await find(".wd-cm-profile");
    const banner=await find(".wd-cm-profile-hero"),landscape=await find(".wd-profile-landscape"),whale=await find(".wd-cm-profile-subject");
    await Promise.all([landscape.decode(),whale.decode()]);
    check(landscape.naturalWidth>200 && getComputedStyle(landscape).objectFit==="cover" && rect(landscape).width>=rect(banner).width-3 && rect(landscape).height>=rect(banner).height-3,"scene covers banner");
    check(separated(rect(whale),rect(one(".wd-cm-profile-info"))),"subject has a dedicated slot");
    const buttons=Array.from(document.querySelectorAll(".wd-cm-profile-actions button"));
    check(buttons.length===2 && buttons.every(b=>separated(rect(b),rect(banner))),"account actions outside art");
    fit(page,"profile width");fit(one(".wd-profile-toolbar"),"toolbar width");
    const trigger=await find(".wd-notice-trigger");
    trigger.click();
    const pane=await find(".wd-notice-pane");await find(".wd-notice-row");await wait(100);
    const bounds=rect(pane);
    fit(pane,"inbox within pane");
    check(bounds.bottom<=innerHeight+1,"inbox height");
    let count=0;
    for(let x=bounds.left+17;x<bounds.right-16;x+=17)for(let y=bounds.top+17;y<bounds.bottom-16;y+=17) {
      count++;
      if(!pane.contains(document.elementFromPoint(x,y))) throw Error("inbox hit "+x+","+y+" intercepted by "+document.elementFromPoint(x,y)?.className);
    }
    check(count>70,"inbox covers profile");
    check(getComputedStyle(one(".wd-cm-main")).isolation==="isolate","local stacking");
    window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));
    await wait(100);check(!one(".wd-notice-pane") && document.activeElement===trigger,"escape closes and restores focus");
    buttons[0].click();const form=await find(".wd-cm-password-card");check(!one(".wd-notice-pane"),"account control interactive");
    const modal = form.closest(".wd-cm-modal");
    check(modal.contains(document.elementFromPoint(10,15)),"modal covers header");
    check(document.activeElement===form.querySelector("input[autocomplete=current-password]"),"focus in dialog");
    check(initial!=="dark" || getComputedStyle(form).backgroundColor!=="rgb(255, 255, 255)","dark account form");
    if(location.hash.includes("formonly")) {document.title="PASS form";return;}
    document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));
    await wait(100);check(!one(".wd-cm-password-card")&&document.activeElement===buttons[0],"escape returns focus");
  }
  document.body.toggleAttribute("data-ds-dark-theme",initial==="light");
  await wait(90);
  await verifyMark(initial==="light"?"dark":"light");
  check(document.documentElement.scrollWidth<=innerWidth+1,"viewport");
  document.title="PASS "+tests.length+" width="+innerWidth+" "+initial+" "+mark.dataset.playback;
})().catch(e=>{document.title="FAIL "+e.message;console.error(e.stack)});
