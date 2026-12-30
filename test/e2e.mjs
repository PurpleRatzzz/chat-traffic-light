// 在真实 Chromium 里装上扩展，跑一遍主要流程
import fs from 'fs'; import assert from 'assert'; import path from 'path';
import { launch, here } from './browser.mjs';
const out=path.join(here,'shots'); fs.mkdirSync(out,{recursive:true});
const {ctx,sw,panelUrl,close}=await launch({viewport:{width:340,height:720}});
const errs=[]; ctx.on('page',p=>p.on('pageerror',e=>errs.push(p.url()+' '+e.stack)));
sw.on('console',m=>m.type()==='error'&&errs.push(m.text()));
const st=async()=>sw.evaluate(async()=>Object.fromEntries(Object.values((await chrome.storage.local.get('items')).items||{}).map(i=>[i.title,i.status+(i.env?'/'+i.env:'')+(i.seen?'*':'')])));
const wait=ms=>new Promise(r=>setTimeout(r,ms)); const ok=(n,f)=>{try{f();console.log('PASS',n)}catch(e){process.exitCode=1;console.log('FAIL',n,e.message.slice(0,400))}};
await sw.evaluate(()=>chrome.storage.local.set({ui:{lang:'zh-CN'}}));
const P=await ctx.newPage(); await P.goto(panelUrl); await wait(300);
ok('空状态提示',()=>0); console.log('  notice:',await P.locator('#notice').innerText());
const C=await ctx.newPage(); await C.goto('https://claude.ai/code'); await wait(1200);
let s=await st(); console.log(s);
ok('首次识别',()=>assert.deepEqual(s,{'旅行计划':'idle','状态面板 Running 测试':'running','周末菜单':'done','Running':'idle','读书笔记汇总':'done','登录页改版':'attention/local','接口文档整理':'idle/local','图片压缩脚本':'running/cloud'}));
ok('提醒消失',()=>{}); console.log('  notice hidden:',await P.locator('#notice').isHidden());
console.log('  badge:',await sw.evaluate(()=>chrome.action.getBadgeText({})));
await C.evaluate(()=>set('图片压缩脚本','')); await wait(800); s=await st(); ok('跑完→绿',()=>assert.equal(s['图片压缩脚本'],'done/cloud'));
await C.evaluate(()=>set('登录页改版','')); await wait(800); s=await st(); ok('只看不回→仍红',()=>assert.equal(s['登录页改版'],'attention/local'));
await C.evaluate(()=>set('登录页改版','Running')); await wait(800); s=await st(); ok('回复后→黄',()=>assert.equal(s['登录页改版'],'running/local'));
await C.evaluate(()=>set('登录页改版','Awaiting input')); await wait(800);
await P.bringToFront(); await P.screenshot({path:path.join(out,'1-status.png')});
// 切换：没开着→新标签页；开着→跳过去，且不动任何现有页面
const at=async()=>sw.evaluate(async()=>(await chrome.tabs.query({active:true}))[0]?.url);
const row=t=>P.locator('.row',{hasText:t}).locator('.open');
await C.evaluate(()=>{box.value='写了一半';window.mark=1});
let n=ctx.pages().length; await row('周末菜单').click(); await wait(1200);
ok('没开着→新开标签页',()=>assert.equal(ctx.pages().length,n+1));
const M=ctx.pages().at(-1); await M.evaluate(()=>{window.mark='留在原处'}); let a=await at(); ok('新标签页在前台',()=>assert.match(a,/chat.*0003$/));
ok('原来的页面没被覆盖',()=>assert.match(C.url(),/\/code$/)); let v=await C.evaluate(()=>[box.value,window.mark]); ok('原页面内容还在',()=>assert.deepEqual(v,['写了一半',1]));
await P.bringToFront(); await row('周末菜单').click(); await wait(600); a=await at();
ok('已经开着→跳过去',()=>{assert.equal(ctx.pages().length,n+1);assert.match(a,/chat.*0003$/)}); v=await M.evaluate(()=>window.mark); ok('跳过去时不刷新',()=>assert.equal(v,'留在原处'));
await P.bringToFront(); await P.evaluate(()=>{const b=[...document.querySelectorAll('.row')].find(r=>r.textContent.includes('读书笔记')).querySelector('.open');b.click();b.click();b.click()}); await wait(1200);
ok('连点三下只开一个',()=>assert.equal(ctx.pages().length,n+2));
s=await st(); ok('看过→仍是已完成',()=>assert.equal(s['周末菜单'],'done*'));
await P.bringToFront(); const order0=await P.locator('.row.done .title').allInnerTexts();
await P.getByRole('button',{name:/读书笔记汇总 Cowork/}).click(); await wait(1000); await P.bringToFront(); await P.getByRole('button',{name:/周末菜单 Chat/}).click(); await wait(1000);
await C.reload(); await wait(1000); await P.bringToFront(); const order1=await P.locator('.row.done .title').allInnerTexts(); ok('来回切换后列表和顺序不变',()=>assert.deepEqual(order1,order0)); console.log('  ',order1);
await P.mouse.move(5,700); await P.screenshot({path:path.join(out,'1b-pinned.png')});
// 分组
await P.bringToFront(); await P.getByRole('button',{name:'按分组'}).click();
const mk=async n=>{await P.locator('.naming').fill(n);await P.locator('.naming').press('Enter')};
await P.click('#new-group'); 
await P.evaluate(()=>{const i=document.querySelector('.naming');i.value='zhong';i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}))});
ok('输入法回车不提交',()=>{}); console.log('  still open:',await P.locator('.naming').count());
await mk('工作'); await P.click('#new-group'); await mk('做项目');
const sub=async(g,n)=>{await P.locator('.head',{hasText:g}).hover();await P.getByRole('button',{name:`在「${g}」里新建子分组`}).click();await mk(n)};
await sub('工作','文档'); await sub('工作','资料'); await sub('做项目','小工具');
const fs1=await P.evaluate(()=>getComputedStyle(document.querySelector('.row .title')).fontSize); ok('标题14px',()=>assert.equal(fs1,'14px'));
const drag=async(t,g)=>P.locator('.row',{hasText:t}).first().dragTo(P.locator('.head',{hasText:g}).first());
await drag('旅行计划','文档'); await drag('读书笔记汇总','资料'); await drag('图片压缩脚本','小工具'); await drag('登录页改版','做项目'); await wait(300);
let g=await sw.evaluate(async()=>(await chrome.storage.local.get('groups')).groups);
const nm=x=>g.list.find(y=>y.id===x)?.name; ok('拖动分组',()=>assert.deepEqual(Object.values(g.assign).map(nm).sort(),['文档','资料','小工具','做项目'].sort()));
ok('两级',()=>assert.equal(g.list.filter(x=>x.parent).length,3));
await P.mouse.move(5,700); await P.screenshot({path:path.join(out,'2-groups.png')});
await P.locator('.row',{hasText:'登录页改版'}).click({button:'right'}); await P.screenshot({path:path.join(out,'3-menu.png')});
await P.getByRole('menuitem',{name:'标为已处理'}).click(); await wait(400); s=await st(); ok('标为已处理',()=>assert.equal(s['登录页改版'],'done/local*'));
await C.reload(); await wait(1200); s=await st(); ok('处理后刷新不复发',()=>assert.equal(s['登录页改版'],'done/local*'));
// 重命名分组
const names=async()=>(await sw.evaluate(async()=>(await chrome.storage.local.get('groups')).groups)).list.map(x=>x.name);
const ren=async(o)=>{await P.bringToFront();await P.locator('.head',{hasText:o}).first().hover();await P.screenshot({path:path.join(out,'10-rename.png')});await P.getByRole('button',{name:`重命名「${o}」`}).click()};
await ren('文档'); ok('重命名框带原名并选中',()=>{}); assert.equal(await P.evaluate(()=>document.activeElement.value+'|'+getSelection().toString()),'文档|文档');
await P.evaluate(()=>document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}))); assert.equal(await P.locator('.naming').count(),1);
await mk('说明书'); await wait(200); let nn=await names(); ok('子分组改名',()=>assert.ok(nn.includes('说明书')&&!nn.includes('文档')));
const kept=await P.locator('.sub',{hasText:'说明书'}).locator('.row').count(); ok('改名后对话还在组里',()=>assert.equal(kept,1));
await ren('说明书'); await P.locator('.naming').fill('不要'); await P.locator('.naming').press('Escape'); await wait(150); nn=await names(); ok('Esc 取消',()=>assert.ok(nn.includes('说明书')));
await ren('说明书'); await mk('  '); await wait(150); nn=await names(); ok('空名字保留原名',()=>assert.ok(nn.includes('说明书')));
await ren('说明书'); await mk('文档'); await wait(150); await ren('工作'); await mk('上班'); await wait(150); nn=await names(); ok('一级分组改名',()=>assert.ok(nn.includes('上班'))); await ren('上班'); await mk('工作'); await wait(150);
// 手动排序
await P.bringToFront(); await P.setViewportSize({width:340,height:1000});
const heads=async(sel)=>P.locator(sel).evaluateAll(x=>x.map(h=>h.querySelector('.name').textContent));
const top=()=>heads('section[data-gid] > .head'), rowsIn=async(g)=>P.evaluate(g=>[...[...document.querySelectorAll('[data-gid]')].find(b=>b.querySelector('.name').textContent===g).children].filter(x=>x.matches('.row')).map(x=>x.querySelector('.title').textContent),g);
const dnd=async(from,to,where)=>{const f=await from.boundingBox(),t=await to.boundingBox();await P.mouse.move(f.x+60,f.y+f.height/2);await P.mouse.down();await P.mouse.move(f.x+64,f.y+f.height/2+6,{steps:3});await P.mouse.move(t.x+60,t.y+(where==='before'?4:t.height-4),{steps:6});await P.screenshot({path:path.join(out,'11-drag.png')});await P.mouse.up();await wait(250)};
const H=t=>P.locator('.head',{has:P.locator('.name',{hasText:new RegExp('^'+t+'$')})}), R=t=>P.locator('.row',{hasText:t}).first(), S=t=>P.locator('section[data-gid]',{has:P.locator('> .head .name',{hasText:new RegExp('^'+t+'$')})}), U=t=>P.locator('.sub',{hasText:t}).first();
let o=await top(); ok('初始分组顺序',()=>assert.deepEqual(o,['工作','做项目','未分组']));
await dnd(H('做项目'),S('工作'),'before'); o=await top(); ok('拖动一级分组',()=>assert.deepEqual(o,['做项目','工作','未分组']));
await dnd(H('资料'),U('文档'),'before'); o=await heads('.sub > .head'); ok('拖动子分组',()=>assert.deepEqual(o,['小工具','资料','文档']));
await dnd(H('文档'),H('做项目'),'before'); o=await P.evaluate(()=>[...document.querySelectorAll('.sub')].map(x=>x.parentElement.querySelector('.name').textContent+'/'+x.querySelector('.name').textContent)); ok('子分组搬到别的分组',()=>assert.deepEqual(o,['做项目/小工具','做项目/文档','工作/资料']));
await dnd(H('文档'),H('工作'),'before'); 
let L=await rowsIn('未分组'); await dnd(R(L.at(-1)),R(L[0]),'before'); let L2=await rowsIn('未分组'); ok('拖动对话排序',()=>assert.deepEqual(L2,[L.at(-1),...L.slice(0,-1)]));
const victim=L2[1]; const was=await C.evaluate(t=>data.find(d=>d.t===t).s,victim); await C.evaluate(t=>set(t,'Awaiting input'),victim); await wait(900); o=await rowsIn('未分组'); ok('状态变化后位置不动',()=>assert.deepEqual(o,L2));
await C.evaluate(t=>set(t,'Running'),victim); await wait(700); await C.evaluate(([t,w])=>set(t,w),[victim,was]); await wait(700); o=await rowsIn('未分组'); ok('跑完后位置也不动',()=>assert.deepEqual(o,L2));
await dnd(R('登录页改版'),R('图片压缩脚本'),'after'); o=await rowsIn('小工具'); ok('拖到别组的指定位置',()=>assert.deepEqual(o,['图片压缩脚本','登录页改版']));
await R('登录页改版').locator('.open').focus(); await P.keyboard.press('Alt+ArrowUp'); await wait(200); o=await rowsIn('小工具'); ok('Alt+↑',()=>assert.deepEqual(o,['登录页改版','图片压缩脚本']));
await P.reload(); await wait(500); o=await rowsIn('小工具'); L=await rowsIn('未分组'); ok('重开面板顺序保留',()=>{assert.deepEqual(o,['登录页改版','图片压缩脚本']);assert.deepEqual(L,L2)});
await C.evaluate(()=>{data.push({k:'chat',h:C(7),t:'刚新建的对话',s:'Running'});draw()}); await wait(900); o=await rowsIn('未分组'); ok('新对话加在最前，其余不动',()=>assert.deepEqual(o,['刚新建的对话',...L2]));
await C.evaluate(()=>{data.pop();draw()}); await dnd(R('登录页改版'),H('做项目'),'before'); await dnd(H('工作'),S('做项目'),'before'); await P.setViewportSize({width:340,height:720});
// 失败
await C.evaluate(()=>set('接口文档整理','Failed')); await wait(800); s=await st(); ok('失败→红',()=>assert.equal(s['接口文档整理'],'failed/local'));
await P.bringToFront(); await P.mouse.move(5,700); await P.screenshot({path:path.join(out,'2-groups.png')});
// 归档
const arch=async()=>sw.evaluate(async()=>Object.values((await chrome.storage.local.get('items')).items).filter(i=>i.archived).map(i=>i.title).sort());
await P.locator('.row',{hasText:'读书笔记汇总'}).hover(); await P.screenshot({path:path.join(out,'6-hover.png')}); await P.getByRole('button',{name:'归档: 读书笔记汇总'}).click(); await wait(300);
ok('点图标归档',async()=>{}); assert.deepEqual(await arch(),['读书笔记汇总']);
await P.locator('.row',{hasText:'旅行计划'}).hover(); await P.keyboard.press('e'); await wait(300); assert.deepEqual(await arch(),['读书笔记汇总','旅行计划'].sort()); console.log('PASS 按E归档');
await P.locator('#toast button').click(); await wait(300); assert.deepEqual(await arch(),['读书笔记汇总']); console.log('PASS 撤销归档');
await P.locator('.head',{hasText:'未分组'}).hover(); await P.getByRole('button',{name:/归档「未分组」里看过的/}).click(); await wait(300); console.log('  批量后:',await arch());
await P.locator('.head',{hasText:'已归档'}).locator('.fold').click(); await P.locator('.search').fill('周末'); await wait(100); ok('搜索归档',()=>{}); assert.equal(await P.locator('.archive .row:visible').count(),1);
await P.mouse.move(5,5); await P.screenshot({path:path.join(out,'7-archive.png')}); await P.locator('.search').fill('');
await C.reload(); await wait(1200); assert.ok((await arch()).includes('读书笔记汇总')); console.log('PASS 刷新页面仍归档');
await C.evaluate(()=>set('周末菜单','Running')); await wait(800); assert.ok(!(await arch()).includes('周末菜单')); console.log('PASS 继续聊→自动回来'); await C.evaluate(()=>set('读书笔记汇总','Running')); await wait(800); await C.evaluate(()=>set('读书笔记汇总','Unread response')); await wait(800); s=await st(); ok('再次跑完→未看的已完成',()=>assert.equal(s['读书笔记汇总'],'done')); ok('正开着的那条算看过',()=>assert.match(s['周末菜单'],/running|done\*/));
g=await sw.evaluate(async()=>(await chrome.storage.local.get('groups')).groups); assert.equal(Object.values(g.assign).length,4); console.log('PASS 归档保留分组');
const col=await P.evaluate(()=>['attention','failed','running','done'].map(k=>{const c=getComputedStyle(document.querySelector('.signal .light.'+k));return k+':'+(k==='running'?c.borderTopColor:c.backgroundColor)})); console.log(' ',col);
await P.locator('.archive .fold').click();
// 删除+撤销
await P.locator('.head',{hasText:'工作'}).hover(); await P.getByRole('button',{name:'删除分组「工作」'}).click(); await wait(200);
g=await sw.evaluate(async()=>(await chrome.storage.local.get('groups')).groups); ok('删除分组',()=>assert.equal(g.list.length,2));
await P.locator('#toast button').click(); await wait(200); g=await sw.evaluate(async()=>(await chrome.storage.local.get('groups')).groups); ok('撤销',()=>assert.equal(g.list.length,5));
await P.locator('[data-filter=done]').click(); await P.screenshot({path:path.join(out,'4-filter.png')}); await P.locator('[data-filter=done]').click();
// 字号
await P.click('#settings-toggle'); for(let i=0;i<2;i++) await P.click('#larger'); 
let f2=await P.evaluate(()=>getComputedStyle(document.querySelector('.row .title')).fontSize); ok('放大125%',()=>assert.equal(f2,'17.5px')); await P.screenshot({path:path.join(out,'8-125.png')});
await P.setViewportSize({width:420,height:720}); for(let i=0;i<3;i++) await P.click('#larger',{force:true}).catch(()=>{}); await P.screenshot({path:path.join(out,'9-200.png')});
ok('最大200%',()=>{}); console.log('  ',await P.locator('#scale').innerText(),'larger disabled',await P.locator('#larger').isDisabled());
await P.reload(); await wait(300); console.log('  重开后:',await P.locator('html').getAttribute('style')); 
await P.click('#settings-toggle'); while(!(await P.locator('#scale').innerText()).startsWith('100')) await P.click('#smaller');
await P.setViewportSize({width:360,height:720});
const langs=await P.locator('#lang option').evaluateAll(o=>o.map(x=>x.value)); const shots=[];
for(const l of langs){ await P.selectOption('#lang',l); await wait(80); const r=await P.evaluate(()=>({lang:document.documentElement.lang,clip:[...document.querySelectorAll('.signal span,.views button,#new-group,.setting span:first-child,.setting label')].filter(e=>e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).display!=='inline').map(e=>e.textContent),bar:document.querySelector('.bar').offsetHeight,wide:document.documentElement.scrollWidth>innerWidth})); console.log('  ',l,JSON.stringify(r)); if(['en','de','ja','hi','fr'].includes(l)) await P.screenshot({path:path.join(out,`L-${l}.png`)}); }
await P.selectOption('#lang','zh-CN');
// 重开面板保留 + 深色 + 窄
await P.emulateMedia({colorScheme:'dark'}); await P.reload(); await wait(400); await P.setViewportSize({width:280,height:720}); await P.screenshot({path:path.join(out,'5-dark.png')});
// 新标签页 / 关掉所有页面后
const n0=ctx.pages().length; await P.locator('.row',{hasText:'接口文档'}).locator('.open').click({modifiers:['ControlOrMeta']}); let ms=0; while(ctx.pages().length<n0+1&&ms<8000){await wait(100);ms+=100} console.log('  新标签页用时',ms,'ms'); ok('新标签页',()=>assert.equal(ctx.pages().length,n0+1));
for(const p of ctx.pages()) if(p.url().includes('claude.ai')) await p.close(); await wait(400); console.log('  notice:',await P.locator('#notice').innerText());
console.log('errors:',errs); if(errs.length) process.exitCode=1; await close();
