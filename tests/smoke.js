const {handle}=require('../lib/handler');
(async()=>{
 const call=async(action,payload,cookie)=>{const r=await handle({method:'POST',headers:{'x-sh':'1','content-type':'application/json',host:'x',cookie:cookie||''},body:JSON.stringify({action,payload}),ip:'1.1.1.1'});return {status:r.status,body:JSON.parse(r.body),cookie:(r.headers['Set-Cookie']||'').split(';')[0]};};
 let t0=Date.now();
 const r=await call('demoInfo',{});
 console.log('seed ok',Date.now()-t0,'ms',r.body.sids&&r.body.sids.length);
 const tl=await call('demoLogin',{role:'t'});
 const list=await call('assessList',{}, tl.cookie);
 console.log(JSON.stringify(list.body.assessments.map(a=>[a.title,a.type,a.started,a.submitted])));
 const b=await call('scoreboard',{},tl.cookie); console.log(b.status, JSON.stringify(b.body).slice(0,300));
})().catch(e=>{console.error('FAIL',e);process.exit(1)});
