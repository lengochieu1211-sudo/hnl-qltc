import assert from 'node:assert/strict';
// Evaluate the actual application theme, not merely prefers-color-scheme.
export async function assertDarkTheme(page,dark){
 const theme=await page.evaluate(()=>({theme:document.documentElement.dataset.hnlTheme,body:getComputedStyle(document.body).backgroundColor}));
 assert.equal(theme.theme==='dark',dark,'Actual HNL theme not applied');
 if(dark)assert.equal(theme.body,'rgb(2, 6, 23)','Dark canvas not applied');
}
export async function assertHeaderTone(table,label){
 const colors=await table.evaluate(el=>{
  const effective=node=>{for(let n=node;n;n=n.parentElement){const bg=getComputedStyle(n).backgroundColor;if(bg!=='transparent'&&bg!=='rgba(0, 0, 0, 0)')return bg;}return 'transparent';};
  return [...el.tHead.rows[0].cells].map(cell=>({bg:effective(cell),fg:getComputedStyle(cell).color}));
 });
 assert(colors.every(c=>c.bg===colors[0].bg&&c.fg===colors[0].fg),label+': STT header not uniform '+JSON.stringify(colors));
}
export async function assertDarkReadable(locator,label){
 const result=await locator.evaluateAll(els=>{
  const parse=v=>{const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.clearRect(0,0,1,1);ctx.fillStyle=v;ctx.fillRect(0,0,1,1);const a=ctx.getImageData(0,0,1,1).data;return [a[0],a[1],a[2],a[3]/255];};
  const mix=(a,b)=>a.slice(0,3).map((x,i)=>x*a[3]+b[i]*(1-a[3]));
  const lum=a=>a.slice(0,3).map(x=>x/255).map(x=>x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0);
  return els.filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'&&!e.matches(':disabled')).map(el=>{
   const stack=[];for(let n=el;n;n=n.parentElement)stack.push(parse(getComputedStyle(n).backgroundColor));
   let bg=[2,6,23];for(const c of stack.reverse())bg=mix(c,bg);
   const fg=mix(parse(getComputedStyle(el).color),bg),a=lum(fg),b=lum(bg);
   return {label:(el.textContent||el.getAttribute('aria-label')||'').trim().slice(0,80),ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05),background:b};
  });
 });
 assert(result.length>0,label+': no visible enabled samples');
 assert(result.every(x=>x.ratio>=4.5&&x.background<.25),label+': dark contrast/surface '+JSON.stringify(result.filter(x=>x.ratio<4.5||x.background>=.25)));
}
