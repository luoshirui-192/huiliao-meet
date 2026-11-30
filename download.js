const button=document.querySelector("#download"), status=document.querySelector("#status");
button.onclick=async()=>{
  button.disabled=true;
  try {
    const response=await fetch("./installer.json",{cache:"no-store"});
    if(!response.ok)throw Error();
    const manifest=await response.json(), parts=[];
    for(const name of manifest.parts){
      const res=await fetch("./"+encodeURIComponent(name));
      if(!res.ok)throw Error();
      parts.push(await res.arrayBuffer());
      status.textContent="正在下载 "+parts.length+" / "+manifest.parts.length;
    }
    const file=new Blob(parts,{type:"application/octet-stream"});
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await file.arrayBuffer())),n=>n.toString(16).padStart(2,"0")).join("");
    if(hash!==manifest.sha256)throw Error();
    const url=URL.createObjectURL(file), a=document.createElement("a");a.href=url;a.download="Huiliao-Meet-GitHub-Pages-x64.msi";a.click();
    setTimeout(()=>URL.revokeObjectURL(url),60000);status.textContent="校验完成，请打开下载的 MSI 安装包。";
  } catch {status.textContent="下载未完成，请重试。";}
  finally{button.disabled=false;}
};
