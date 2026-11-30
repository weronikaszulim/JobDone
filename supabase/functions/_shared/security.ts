export const scope='https://www.googleapis.com/auth/gmail.readonly';
export const randomState=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
export async function hash(value:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');}
export async function crypt(value:string,keyBase64:string,owner:string,decrypt=false){
 const raw=Uint8Array.from(atob(keyBase64),c=>c.charCodeAt(0));
 if(raw.length!==32)throw new Error('Invalid encryption configuration');
 const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
 const aad=new TextEncoder().encode(owner);
 if(decrypt){const bytes=Uint8Array.from(atob(value),c=>c.charCodeAt(0));return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:aad},key,bytes.slice(12)));}
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,new TextEncoder().encode(value)));
 return btoa(String.fromCharCode(...iv,...cipher));
}
