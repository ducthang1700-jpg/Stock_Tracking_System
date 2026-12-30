const fs=require('fs');const s=require('./bundle')(process.argv[2]||'web/index.html');
const g=re=>{const m=s.match(re);if(!m)throw new Error('no '+re);return m[0]};
eval([g(/const PM_MAXW[^\n]*\n/),g(/function pmBuild[\s\S]*?\n\}\n/),g(/function pmBias[\s\S]*?\n\}\n/),g(/function pmScen[\s\S]*?\n\}\n/)].join('\n')+`
const A=require('assert');
let c=[{sym:'A',sector:'X',dn:2,tilt:1},{sym:'B',sector:'X',dn:4,tilt:1},{sym:'C',sector:'Y',dn:8,tilt:1},{sym:'D',sector:'Y',dn:3,tilt:1},{sym:'E',sector:'Z',dn:5,tilt:1},{sym:'F',sector:'Z',dn:2,tilt:1}];
let r=pmBuild(c,1e8,5);
A.ok(!r.breach);A.ok(r.f<=0.9+1e-9);
A.ok(r.rows.every(x=>x.wRaw<=0.25+1e-6),'maxw '+JSON.stringify(r.rows.map(x=>x.wRaw)));
const sec={};r.rows.forEach(x=>sec[x.sector]=(sec[x.sector]||0)+x.wRaw);A.ok(Object.values(sec).every(v=>v<=0.4+1e-6),'sector '+JSON.stringify(sec));
const risk=r.rows.reduce((a,x)=>a+x.w*x.dn/100,0);A.ok(risk<=0.05+1e-9,'risk '+risk);
A.ok(r.rows.find(x=>x.sym==='A').wRaw>=r.rows.find(x=>x.sym==='C').wRaw);
const bad=pmBuild([{sym:'A',sector:'X',dn:2,tilt:1},{sym:'B',sector:'X',dn:4,tilt:1},{sym:'C',sector:'Y',dn:8,tilt:1},{sym:'D',sector:'Z',dn:4,tilt:1}],1e8,5);A.ok(bad.breach);
A.ok(Math.abs(r.rows.reduce((a,x)=>a+x.wRaw,0)-1)<1e-9);
// ít mã: không vượt, chia đều
r=pmBuild([{sym:'A',sector:'X',dn:2,tilt:1}],1e8,5);A.equal(r.rows.length,1);A.ok(r.rows[0].wRaw>0.99);
A.deepEqual(pmBias({trend:'tăng',rsi:50,acc:{cmf:0.2}}),['Nghiêng tăng','up']);
A.equal(pmBias({trend:'giảm',rsi:50,acc:{cmf:-0.2}})[0],'Nghiêng giảm');
A.equal(pmBias({trend:'đi ngang',rsi:50,acc:{cmf:0}})[0],'Trung lập');
const sc=pmScen({px:20,sup:19,res:22,stop:18.5});A.equal(sc.upTgt,25);A.ok(Math.abs(sc.dnPct+0.075)<1e-9);
console.log('T11 OK');`);
