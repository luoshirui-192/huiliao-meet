const request = indexedDB.open("huiliao-records", 1);
request.onupgradeneeded = () => {
  const db = request.result;
  db.createObjectStore("meetings",{keyPath:["account","key"]}).createIndex("account","account");
  db.createObjectStore("messages",{keyPath:["account","key","id"]});
};
const result = req => new Promise((resolve,reject) => {
  req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error);
});
const ready=result(request);
function range(account,key){ return IDBKeyRange.bound([account,key,0],[account,key,Number.MAX_SAFE_INTEGER]); }
async function run(mode, work){
  const db=await ready;
  const tx=db.transaction(["meetings","messages"],mode);
  const done=new Promise((ok,fail)=>{tx.oncomplete=ok;tx.onabort=()=>fail(tx.error||Error("记录写入中断"));});
  try{
    const value=await work(tx.objectStore("meetings"),tx.objectStore("messages"));
    await done;return value;
  }catch(e){try{tx.abort();}catch{} await done.catch(()=>{});throw e;}
}
export const list=account=>run("readonly",async rooms=>(await result(rooms.index("account").getAll(account))).sort((a,b)=>b.started-a.started || b.key.localeCompare(a.key)));
export const read=(account,key)=>run("readonly",(_,messages)=>result(messages.getAll(range(account,key))));
async function trim(rooms,messages,account){
  const rows=await result(rooms.index("account").getAll(account));
  const recent=rows.filter(r=>!r.pinned).sort((a,b)=>b.started-a.started || b.key.localeCompare(a.key));
  for(const r of recent.slice(5)){rooms.delete([account,r.key]);messages.delete(range(account,r.key));}
}
export function arrive(meeting,history){
  return run("readwrite",async(rooms,messages)=>{
    const old=await result(rooms.get([meeting.account,meeting.key]));
    const row=old||meeting;
    rooms.put(row);
    for(const item of history)messages.put({...item,account:row.account,key:row.key});
    await trim(rooms,messages,row.account);
    return row;
  });
}
export function append(row,message){
  return run("readwrite",async(rooms,messages)=>{
    if(await result(rooms.get([row.account,row.key])))messages.put({...message,account:row.account,key:row.key});
  });
}
export function pin(account,key){
  return run("readwrite",async(rooms,messages)=>{
    const r=await result(rooms.get([account,key]));
    if(!r)throw Error("本场记录已从最近会议中移除。");
    r.pinned=!r.pinned;rooms.put(r);await trim(rooms,messages,account);return r;
  });
}
