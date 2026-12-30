const fs=require('fs');const s=require('./bundle')(process.argv[2]||'web/index.html');
const g=re=>{const m=s.match(re);if(!m)throw new Error('no '+re);return m[0]};
eval([g(/let BUY_FEE[^\n]*\n/),g(/function allocPlan[\s\S]*?\n\}\n/)].join('\n')+`
const A=require('assert');
const mk=(sym,price,stop,maxQty)=>({sym,price,stop,maxQty});
const P={A:0.70,B:0.55,C:null};
let r=allocPlan([mk('A',20,19,100000),mk('B',20,19,100000),mk('C',20,19,100000)],1e9,50,0,1000,s=>P[s]);
const q=Object.fromEntries(r.rows.map(x=>[x.sym,x]));
A.ok(q.A.qty>=q.B.qty&&q.B.qty>q.C.qty,'weights order');
A.ok(r.spend<=r.cash+1);A.ok(Math.max(...r.rows.map(x=>x.wt))<=0.4+1e-9);
// total loss cap
r=allocPlan([mk('A',20,19,100000),mk('B',20,19,100000)],1e9,1,0,1000,s=>P[s]);
A.ok(r.loss<=r.lossCap+1,'loss cap '+r.loss+' '+r.lossCap);
// cash after holdings
r=allocPlan([mk('A',20,19,100000)],1e8,5,9.99e7,1000,s=>null);A.ok(r.spend<=1e6);
r=allocPlan([mk('A',20,19,100000)],1e8,5,2e8,1000,s=>null);A.equal(r.rows.length,0);
// maxQty respected
r=allocPlan([mk('A',20,19,300)],1e9,50,0,1000,s=>0.7);A.equal(r.rows[0].qty,300);
console.log('T9 OK');`);
