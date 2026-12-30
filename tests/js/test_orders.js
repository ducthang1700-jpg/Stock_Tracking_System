const fs=require('fs');const s=require('./bundle')(process.argv[2]||'web/index.html');
const g=re=>{const m=s.match(re);if(!m)throw new Error('no '+re);return m[0]};
var S={scores:{},rows:{},cfg:{priceDiv:1000}};eval([g(/const r2 = [^\n]*\n/),g(/let BUY_FEE[^\n]*\n/),g(/function buyPlan[\s\S]*?\n\}\n/),g(/let BAND_CTX[^\n]*\n/),g(/function bandOf[\s\S]*?\n\}\n/),g(/function limOf[\s\S]*?\n\}\n/),g(/function tickOf[^\n]*\n/),g(/const FIXED_HOL[^\n]*\n/),g(/function isHol[^\n]*\n/),g(/function addBD[^\n]*\n/),g(/function todayStr[^\n]*\n/),g(/function t2Info[\s\S]*?\n\}\n/),g(/function clampLim[^\n]*\n/),g(/function roundTick[^\n]*\n/),g(/const ACT = [^\n]*\n/),g(/function orderPlan0[\s\S]*?\n\}\n/),g(/function orderPlan\(v[\s\S]*?\n\}\n/)].join('\n')+`
const A=require('assert');
const v={px:20,stop:19,res:22,sup:19.5,dSup:2.5,rsi:45,trend:'tăng',tag:'Hấp dẫn',entry:true,rr:2.5,sc:75};
let o=orderPlan(v,null,null,1e8,1);A.equal(o.act,'buy');A.equal(o.price,20);A.equal(o.qty,900);
o=orderPlan({...v,entry:false,dSup:8,tag:'Theo dõi',px:21},null,null,1e8,1);A.equal(o.act,'wait');A.equal(o.price,19.7);
o=orderPlan({...v,trend:'giảm'},null,null,1e8,1);A.equal(o.act,'avoid');
o=orderPlan(v,{cost:20.5,qty:1000},18.9,1e8,1);A.equal(o.act,'sell');A.equal(o.qty,1000);
o=orderPlan(v,{cost:18,qty:1000},21.8,1e8,1);A.equal(o.act,'take');A.equal(o.qty,500);A.equal(o.trail,19);
o=orderPlan({...v,rsi:55},{cost:19,qty:1000},20,1e8,1);A.equal(o.act,'hold');
o=orderPlan({...v,trend:'giảm'},{cost:22,qty:300},20,1e8,1);A.equal(o.act,'reduce');A.equal(o.qty,100);
A.equal(roundTick(12.34,'down'),12.3);A.equal(roundTick(75.07),75.1);A.equal(roundTick(8.126,'up'),8.13);

{const d=new Date();const iso=x=>x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');const td=iso(d);
const o2=orderPlan(v,{cost:20.5,qty:1000,lots:[{d:td,q:1000,p:20.5}]},18.9,1e8,1,'QQ');A.equal(o2.act,'sell');A.ok(o2.locked);A.ok(o2.why.indexOf('(T')>=0);
const o3=orderPlan(v,{cost:20.5,qty:1000,lots:[{d:'2020-01-02',q:600,p:20},{d:td,q:400,p:21}]},18.9,1e8,1,'QQ');A.equal(o3.qty,600);}
console.log('ALL OK');`);
