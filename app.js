import * as archive from "./archive.js";
const $=id=>document.getElementById(id);
const prefix="ws-chat/account:/:";
let profile, socket, current, invite, queue=Promise.resolve(), pending=false, closing=false;
const hex=buf=>Array.from(new Uint8Array(buf),v=>v.toString(16).padStart(2,"0")).join("");
const sha=async s=>hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));
const status=s=>{$("status").textContent=s;};
const explain=e=>status(e.message||"操作失败，请重试。");
function screen(id){for(const p of ["login","lobby","room"])$(p).hidden=p!==id;$("switch").hidden=id!=="lobby";}
function parseInvite(input){
  const url=new URL(input);
  if(url.origin!==location.origin || url.pathname!==location.pathname)throw Error("请打开由本程序生成的会议邀请链接。");
  const p=new URLSearchParams(url.hash.slice(1)),host=p.get("host"),room=p.get("room"),owner=p.get("owner");
  if(!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.trycloudflare\.com$/.test(host)||!/^[0-9a-f]{32}$/.test(room))throw Error("会议链接不完整，请重新复制。");
  if(owner && !/^[0-9a-f]{64}$/.test(owner))throw Error("主持人链接无效。");
  return {host,room,owner,key:host+"/"+room};
}
function accounts(){
  $("accounts").replaceChildren();
  for(const k of Object.keys(localStorage).filter(k=>k.startsWith(prefix))){
    try{const a=JSON.parse(localStorage[k]);if(/^[a-f0-9]{64}$/.test(a.token))$("accounts").add(new Option(a.name+" · "+k.slice(-6),k));}catch{}
  }
  $("accounts").add(new Option("创建新账号",""));loginForm();
}
function loginForm(){const old=!!$("accounts").value;$("nick").hidden=$("nickLabel").hidden=old;$("nick").required=!old;}
$("accounts").onchange=loginForm;
$("signin").onsubmit=async event=>{
  event.preventDefault();
  try{
    const key=$("accounts").value;
    if(key)profile={...JSON.parse(localStorage[key]),id:key.slice(prefix.length)};
    else{
      const name=$("nick").value.trim();if(!name)throw Error("请输入昵称。");
      const token=hex(crypto.getRandomValues(new Uint8Array(32))),id=await sha(token);
      profile={name,token,id};localStorage.setItem(prefix+id,JSON.stringify({name,token}));
    }
    await lobby();
    if(location.hash)connect(parseInvite(location.href));
  }catch(e){explain(e);}
};
function button(label,fn){const b=document.createElement("button");b.textContent=label;b.onclick=()=>Promise.resolve().then(fn).catch(explain);return b;}
async function lobby(){
  screen("lobby");current=null;status("");$("hello").textContent=profile.name+" 的会议";$("library").replaceChildren();
  const rows=await archive.list(profile.id);
  if(!rows.length)$("library").textContent="还没有聊天记录。";
  for(const r of rows){
    const el=document.createElement("div");el.className="record";
    el.append(button(r.title+" · "+new Date(r.started).toLocaleString(),()=>historyView(r)),
      button(r.pinned?"取消收藏":"收藏",async()=>{await archive.pin(r.account,r.key);await lobby();}));
    $("library").append(el);
  }
}
function paint(m){
  const d=document.createElement("div"),small=document.createElement("small");
  d.className="message"+(m.sender_id===current.mine?" mine":"");
  small.textContent=m.name+" · "+new Date(m.ts).toLocaleTimeString();
  d.append(small,document.createTextNode(m.text));$("feed").append(d);$("feed").scrollTop=$("feed").scrollHeight;
}
async function historyView(row){
  current=row;screen("room");$("title").textContent=row.title;
  $("presence").textContent="聊天记录";$("copy").hidden=$("compose").hidden=true;
  $("feed").replaceChildren();$("pin").textContent=row.pinned?"取消收藏":"收藏";
  for(const m of await archive.read(row.account,row.key))paint(m);
}
function connect(target){
  if(socket || pending)return;
  invite=target;pending=true;closing=false;
  const ws=new WebSocket("wss://"+target.host+"/meet/"+target.room);socket=ws;
  status("正在连接主持人…");const timer=setTimeout(()=>{if(pending)ws.close();},20000);
  ws.onopen=async()=>{try{
    const proof=await sha(profile.token+":"+target.room);
    ws.send(JSON.stringify({type:"join",name:profile.name,proof,owner:target.owner||undefined}));
  }catch(e){ws.close();explain(e);}};
  ws.onmessage=event=>{
    queue=queue.then(async()=>{
      const m=JSON.parse(event.data);
      if(m.type==="welcome"){
        if(m.room!==target.room || !Array.isArray(m.history))throw Error("会议响应无效。");
        const row=await archive.arrive({account:profile.id,key:target.key,title:m.title||"会议聊天",mine:m.sender_id,started:Date.now(),pinned:false},m.history);
        await historyView(row);$("compose").hidden=$("copy").hidden=false;
        $("presence").textContent="在线 "+m.online;status("");pending=false;clearTimeout(timer);
      }else if(m.type==="chat"&&current){
        await archive.append(current,m);paint(m);
      }else if(m.type==="online")$("presence").textContent="在线 "+m.online;
      else if(m.type==="ended"){closing=true;status("主持人已结束会议。");}
      else if(m.type==="error")throw Error(m.message||"无法加入会议。");
    }).catch(e=>{explain(e);ws.close();});
  };
  ws.onclose=()=>{clearTimeout(timer);queue=queue.then(()=>{
    pending=false;socket=null;$("compose").hidden=$("copy").hidden=true;
    $("presence").textContent="会议已断开";
    if(!closing)status(current?"连接已断开；已收到的消息可在聊天记录中查看。":"连接失败，请确认会议仍在进行，再点击加入。");
  });};
}
$("join").onsubmit=e=>{e.preventDefault();try{connect(parseInvite($("link").value));}catch(err){explain(err);}};
$("compose").onsubmit=e=>{e.preventDefault();const text=$("text").value.trim();if(text && socket?.readyState===1){socket.send(JSON.stringify({type:"chat",text}));$("text").value="";}};
$("pin").onclick=async()=>{try{current=await archive.pin(current.account,current.key);$("pin").textContent=current.pinned?"取消收藏":"收藏";}catch(e){explain(e);}};
$("back").onclick=async()=>{
  if(socket && invite.owner && !confirm("离开将结束所有人的会议。继续吗？"))return;
  if(socket){const ws=socket;closing=true;await new Promise(ok=>{ws.addEventListener("close",ok,{once:true});ws.close();});}
  await queue;history.replaceState(null,"",location.pathname);$("link").value="";await lobby();
};
$("copy").onclick=async()=>{const u=new URL(location.pathname,location.origin);u.hash=new URLSearchParams({room:invite.room,host:invite.host});try{await navigator.clipboard.writeText(u.href);status("邀请链接已复制。");}catch{prompt("复制会议链接",u.href);}};
$("switch").onclick=()=>location.assign(location.pathname);
try{accounts();if(location.hash){const p=parseInvite(location.href);const u=new URL(location.href);u.hash=new URLSearchParams({room:p.room,host:p.host});$("link").value=u.href;}}catch(e){explain(e);}

