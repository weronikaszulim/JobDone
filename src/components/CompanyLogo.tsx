import { useState } from 'react';
export function CompanyLogo({name,url}:{name:string;url:string|null}){const [failed,setFailed]=useState<string|null>(null);return <span className="company-logo" aria-hidden="true">{url&&url!==failed?<img src={url} loading="lazy" referrerPolicy="no-referrer" alt="" onError={()=>setFailed(url)}/>:name.trim().charAt(0).toUpperCase()||'•'}</span>;}
