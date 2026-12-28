import {canRecheckShare, shareNetworkMessage, shareView, watchShareResume} from "./share-network.js";
import {createShareProxy} from "./share-proxy.jsx";
// Private owner workspace. The only source of links is DSH's owner Remote.
export function createShareHub({ React, Icon, bridge, local, Switch }) {
  const { createElement: h, useEffect, useState } = React;
  const ShareProxy=createShareProxy({React,Switch,bridge,local});

  function copyText(phase) {
    return ({
      "signed-out": [local("需要有效的星球账号", "Planet account required"), local("请登录后再试。", "Sign in to Planet and try again.")],
      disabled: [local("请启用 LiveShare", "Enable LiveShare"), local("在 DSH 的「插件」里启用 LiveShare 会话分享，鲸梦会自动检查服务。", "Enable LiveShare in DSH plugins. Planet will check the service automatically.")],
      waiting: [local("星球分享服务尚未上线", "Sharing service pending"), local("服务开放后，登录星球即可自动配置。现在无需填写地址。", "Planet will set the address after the service goes live. No address is needed now.")],
      native: [local("暂时无法读取 DSH 分享设置", "DSH sharing unavailable"), local("请确认 LiveShare 已启用，再刷新状态。", "Check that LiveShare is enabled, then refresh.")],
      unsupported: [local("需要新版 LiveShare", "LiveShare update required"), local("当前 DSH 缺少原生分享连接检查。请检查 LiveShare 版本。", "This DSH build cannot check its connection. Check the installed version of LiveShare.")],
      "identity-missing": [local("分享服务暂时无法验证账号","Relay identity unavailable"), local("当前服务未通过 DSH 身份检查，已暂停显示链接。请稍后再试。","This relay could not verify the owner account. Links are hidden until the check succeeds.")],
      "config-offline": [local("未能读取分享配置", "Could not load sharing settings"), local("请检查星球的网络连接，再点「重新检查」。现有分享地址已保留。", "Check your connection to Planet and select Check again. Your address is unchanged.")],
      "page-offline": [local("星球页面无法访问分享服务", "Planet could not reach the sharing service"), local("请检查网络或代理连接，恢复后点「重新检查」。", "Check your network or proxy connection, then select Check again.")],
      "host-offline": [local("星球页面已连通，DSH 后台连接失败", "Planet connected, but DSH could not reach the service"), shareNetworkMessage(local)],
      "links-offline": [local("分享服务已连接，现有链接离线", "Service connected, existing links offline"), local("请在 DSH「管理分享」中点「立即重连」。若仍离线，请检查代理是否支持 WebSocket。", "Select Reconnect in Manage shares. If the links stay offline, check that your proxy supports WebSocket connections.")],
      unavailable: [local("暂时无法连接分享服务", "Sharing service unavailable"), local("请稍后刷新。现有分享设置会保留。", "Try again later. Your existing settings are unchanged.")],
      manual: [local("已保留你的更改", "Your change was kept"), local("刷新后可再次自动配置空地址。", "Refresh to configure the empty address again.")],
      custom: [local("正在使用自定义服务", "Custom service selected"), local("鲸梦保留了你在 DSH 中设置的地址。自定义服务的分享请在 DSH 里管理。", "Planet kept your existing server. Manage those links in DSH.")],
      checking: [local("正在检查分享服务", "Checking the sharing service"), local("此过程不会创建任何分享。", "This does not publish a session.")],
      loading: [local("正在读取我的会话", "Loading sessions"), local("仅显示这个星球账号在本机创建的分享。", "Only shares from this account on this device are listed.")],
      authorize: [local("服务地址可用，等待授权", "Address reachable, awaiting authorization"), local("请在 DSH 的「分享」窗口点「登录」，并在授权页确认星球身份。", "Confirm your Planet identity when DSH opens the authorization page for the first time.")],
      other: [local("DSH 绑定了另一个账号", "Another account is linked"), local("为保护隐私，已隐藏链接。请在 DSH 里确认分享身份。", "Links are hidden. Check your sharing identity in DSH.")],
      ready: [local("DSH 分享账号已授权", "DSH sharing authorized"), local("在 Agent 线程右上角选择「分享」。确认链接显示在线后，再发给协作者。", "Select Share at the top of an Agent session.")],
    })[phase];
  }

  function ShareRow({ row, active }) {
    const [manual, setManual] = useState(false);
    const [copied, setCopied] = useState(false);
    useEffect(() => {
      if (!copied) return;
      const timer = setTimeout(() => setCopied(false), 2000);
      return () => clearTimeout(timer);
    }, [copied]);
    async function copy() {
      if (Date.now() >= row.expiry || !row.online) return;
      try {
        await navigator.clipboard.writeText(row.link);
        setCopied(true);
        setManual(false);
      } catch {
        setManual(true);
      }
    }
    const end = new Date(row.expiry);
    return <article className="wd-share-entry">
      <div className="wd-share-title">
        <span className="wd-share-indicator" data-online={row.online} />
        <h3 title={row.title}>{row.title}</h3>
        {active && <small>{local("当前线程", "Current")}</small>}
      </div>
      <div className="wd-share-sub">
        <span>{row.online ? local("在线", "Online") : local("离线，请在 DSH 中重连", "Offline, reconnect in DSH")}</span>
        <span>{row.write ? local("工作区内修改", "Workspace write") : local("仅可查看", "View")}</span>
        {row.fork && <span>{local("允许分叉", "Fork enabled")}</span>}
        <time dateTime={end.toISOString()}>{end.toLocaleString(local("zh-CN", "en"), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })} {local("到期", "expiry")}</time>
      </div>
      <button type="button" className="wd-share-copy" onClick={copy} disabled={!row.online} aria-live="polite">
        <Icon name={copied ? "check" : "link"} size={15} />
        {copied ? local("已复制", "Copied") : local("复制会话链接", "Copy session link")}
      </button>
      {manual && <input aria-label={local("手动复制会话链接", "Copy link manually")} readOnly value={row.link} onFocus={e => e.currentTarget.select()} />}
    </article>;
  }

  return function ShareHub({ session, sessionId, query }) {
    const [status, setStatus] = useState({phase:"checking"});
    const [now, setNow] = useState(Date.now);
    const [resumed, setResumed] = useState(false);
    useEffect(() => {
      let rev = 0;
      const stop = bridge.watch(async state => {
        const ticket = ++rev;
        if (state.uid && state.uid !== session.uid) return setStatus({phase:"other"});
        if (state.phase !== "ready") return setStatus(state);
        setStatus({phase:"loading"});
        const result = await bridge.list(session.uid);
        if (rev === ticket) setStatus(result);
      });
      void bridge.refresh(false);
      const timer = setInterval(() => setNow(Date.now()), 15000);
      const stopResume = watchShareResume(document, () => {
        setNow(Date.now());
        setResumed(true);
      });
      return () => { rev++; stop(); stopResume(); clearInterval(timer); };
    }, [session.uid]);
    const {phase, rows} = shareView(status, now);
    const retry = canRecheckShare(phase);
    const busy = phase === "checking" || phase === "loading";
    useEffect(() => {
      // A probe started on the old route may still be pending when we
      // return. Consume this one request only after the result arrives.
      if (!resumed || busy) return;
      setResumed(false);
      if (document.hidden) return;
      if (retry || phase === "authorize") void bridge.refresh();
      else if (phase === "ready") void bridge.refresh(false);
    }, [resumed, busy, retry, phase]);
    const [heading, hint] = copyText(phase);
    const available = phase === "ready" || phase === "authorize";
    const match = query.trim().toLocaleLowerCase();
    const visible = rows.filter(row => !match || row.title.toLocaleLowerCase().includes(match));
    return <div className="wd-sky-width wd-share">
      <section className="wd-share-intro">
        <span className="wd-sky-kicker"><Icon name="link" size={16} />DSH LiveShare</span>
        <h1>{local("分享 Agent 会话", "Share an Agent session")}</h1>
        <p>{local("把链接发给协作者。对方注册或登录星球后，回到这条线程查看过程，按你的授权继续工作。", "Send a link to a collaborator. After Planet sign-in they return to the original session and can continue as allowed.")}</p>
      </section>
      <div className="wd-share-status" data-ready={available} data-phase={phase}>
        <span><Icon name={available ? "check" : "globe"} size={18} /></span>
        <div role="status"><strong>{heading}</strong><p>{hint}</p></div>
        <button type="button" disabled={busy} onClick={() => bridge.refresh()}><Icon name="refresh" size={15} />{retry ? local("重新检查","Check again") : local("刷新", "Refresh")}</button>
      </div>
      <div className="wd-share-grid">
        <section className="wd-share-list">
          <h2>{local("我的会话链接", "My session links")}<small><Icon name="lock" size={14} />{local("仅自己可见", "Private")}</small></h2>
          {visible.map(row => <ShareRow key={row.shareId} row={row} active={row.sessionIds.includes(sessionId)} />)}
          {!visible.length && <div className="wd-share-empty">
            <Icon name="link" size={26} />
            <strong>{phase === "authorize" ? local("授权后可查看链接", "Authorize to view links")
              : status.phase !== "ready" ? local("连接后可查看链接", "Connect to view links")
              : match ? local("未找到匹配的线程", "No matching sessions") : local("还没有有效的分享", "No active shares")}</strong>
            <p>{local("列表只显示本机的有效分享。创建、修改权限和停止分享都在 DSH 中完成。", "Active shares on this device appear here. Create, edit permissions or stop sharing in DSH.")}</p>
          </div>}
        </section>
        <aside className="wd-share-guide">
          <ShareProxy phase={phase}/>
          <h2>{local("如何分享", "How to share")}</h2>
          <ol>
            <li>{local("打开要分享的 Agent 线程，点右上角「分享」。", "Open your Agent session and select Share.")}</li>
            <li>{local("确认权限、分叉和有效期，选择「创建分享」。", "Confirm permissions, forking and expiry, then create a share.")}</li>
            <li>{local("复制链接发给可信任的人。无需发帖，作者的 DSH 需保持在线。", "Send the link only to trusted people. Keep DSH online. No post is needed.")}</li>
          </ol>
          <p>{local("星球服务每人最多同时分享 3 条，最长 7 天。DSH 选择更短的时限时，以更早到期的时间为准。", "Up to three active links, for up to seven days. Earlier DSH expirations apply.")}</p>
          {phase === "host-offline" && <details><summary>{local("系统代理已经打开，为什么还连不上？", "Why doesn't the system proxy work?")}</summary>
            <p>{local("星球页面、分享登录和实时连接会分别联网。请在代理工具里确认分享服务走可用节点，并允许 WebSocket 连接。修改后点「重新检查」。", "Planet, sign-in and live updates connect separately. Check that your proxy routes the sharing service through a working server and allows WebSockets. Then select Check again.")}</p>
          </details>}
          <details><summary>{local("接收者能做什么？", "What can a recipient do?")}</summary>
            <p>{local("「仅可查看」也可能允许查看工作区文件和发送消息。可修改工作区或分叉会话取决于作者的选择。分享前请核对线程和附件。", "View mode can include workspace files and prompts. Writing and forking depend on your choices. Review the session and files before sharing.")}</p>
          </details>
        </aside>
      </div>
    </div>;
  };
}
