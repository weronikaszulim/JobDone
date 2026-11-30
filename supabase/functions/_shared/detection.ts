export interface Candidate { id:string; company:string; job_title:string; status:string; updated_at:string; created_at:string }
const normalize=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function detect(text:string, receivedAt:string, apps:Candidate[]) {
  // Exact normalized company AND job title, unique across the user's applications.
  const clean=` ${normalize(text)} `;
  const matches=apps.filter(a=>a.company.trim().length>=3&&a.job_title.trim().length>=4&&clean.includes(` ${normalize(a.company)} `)&&clean.includes(` ${normalize(a.job_title)} `));
  if(matches.length!==1) return null;
  const app=matches[0];
  if(!Number.isFinite(Date.parse(receivedAt))||Date.parse(receivedAt)<Date.parse(app.created_at))return null;
  const flags=[
    /(?:received your application|thank you for applying|thank you for your application)/i.test(text),
    /(?:invite you to (?:an? |the )?interview|schedule (?:an? |your )?interview|move forward with your application)/i.test(text),
    /(?:will not be moving forward|not be proceeding with your application|unfortunately.{0,80}(?:unsuccessful|other candidates|not selected))/is.test(text),
  ];
  if(flags.filter(Boolean).length!==1)return null;
  const status=['Applied','Next Steps','Rejected'][flags.indexOf(true)];
  if(app.status===status||app.status==='Rejected'||(status==='Applied'&&app.status!=='To Apply'))return null;
  return {application:app,status,reason:'Unique exact company and position match; explicit recruitment wording. Review the original email before confirming.'};
}
