const fs=require('fs');const s=require('./bundle')(process.argv[2]||'web/index.html');
const m=s.match(/function staleDay[\s\S]*?\n\}\n/)[0];eval(m+`
const A=require('assert');
const RealNow=Date.now;
const at=iso=>{Date.now=()=>new Date(iso).getTime();};
at('2026-12-14T04:40:00Z'); // 11:40 VN, thứ Hai
A.equal(staleDay({price:1,time:Date.parse('2026-12-11T07:00:00Z')}),'11/12');A.equal(staleDay({price:1,rx:Date.parse('2026-12-11T07:00:00Z')/1000}),'11/12');A.equal(staleDay({price:1,rx:Date.now()/1000-30,time:'x'}),null);
A.equal(staleDay({price:1,time:Math.floor(Date.parse('2026-12-14T03:00:00Z')/1000)}),null);
A.equal(staleDay({price:1,time:'09:30:01'}),null);
A.equal(staleDay({price:null,time:1}),null);
at('2026-12-14T09:00:00Z'); // 16:00 VN, ngoài giờ
A.equal(staleDay({price:1,time:Date.parse('2026-12-11T07:00:00Z')}),null);
at('2026-12-13T04:40:00Z'); // Chủ nhật
A.equal(staleDay({price:1,time:Date.parse('2026-12-11T07:00:00Z')}),null);
console.log('T10 OK');`);
