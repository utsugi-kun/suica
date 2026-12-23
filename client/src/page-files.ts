// Konstanta berkas halaman chapter yang dipakai App dan chunk lazy-tools,
// plus fmt angka ringkas (1.2K/3.4M) yang dipakai App dan composer.
export const PAGE_MIME_BY_EXT:Record<string,string>={jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp",gif:"image/gif"};
export const PAGE_MAX_FILE=25*1024*1024;
export const extOf=(name:string)=>(name.split(".").pop()||"").toLowerCase();
export const naturalCmp=(a:string,b:string)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:"base"});
export const fmt=(n:number)=>n>=1e6?(n/1e6).toFixed(1)+"M":n>=1e3?(n/1e3).toFixed(1)+"K":String(n??0);
