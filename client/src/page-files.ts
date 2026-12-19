// Konstanta berkas halaman chapter yang dipakai App dan chunk lazy-tools.
export const PAGE_MIME_BY_EXT:Record<string,string>={jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",webp:"image/webp",gif:"image/gif"};
export const PAGE_MAX_FILE=25*1024*1024;
export const extOf=(name:string)=>(name.split(".").pop()||"").toLowerCase();
export const naturalCmp=(a:string,b:string)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:"base"});
