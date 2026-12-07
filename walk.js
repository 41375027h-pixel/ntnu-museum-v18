"use strict";
const el = id => document.getElementById(id);
const data = JSON.parse(el("walk-data").textContent);
const canvas = el("world");
const map = el("map");
const renderer = MuseumRenderer.create(canvas,data);
const nav = MuseumNavigation.create(data);
const input = new Set();
const touch = new Map();
const fullTurn = Math.PI*2;
const eyeHeight = 1.64;
let player, yaw, pitch, eye, dirty=true, lastTime=0;
let drag=null;

const spots=data.spots.map(([title,level,x,y,heading])=>{
  const z=nav.heights(x,y).find(h=>level===2?h>=4:h<4);
  return {title,level,x,y,z,heading};
});
const pins=MuseumExhibits.entries.map(entry=>{
  const y=-4.9, z=nav.heights(entry.x,y).find(h=>h>=4.2);
  const pitch=Math.atan2((5.42+entry.top)/2-(z+eyeHeight),y-entry.y);
  const destination=spots.push({...entry,level:2,y,z,heading:Math.PI,pitch,pin:true})-1;
  const button=document.createElement("button");
  button.type="button";button.className="map-pin";button.hidden=true;
  button.textContent=entry.id;button.title=entry.title;
  button.setAttribute("aria-label",entry.title);
  button.onclick=()=>jump(destination);
  el("map-frame").append(button);
  return {...entry,button};
});
let loadingExhibits=false;
function loadExhibits(){
  if(loadingExhibits)return;
  loadingExhibits=true;
  MuseumExhibits.load().then(meshes=>{
    renderer.setExhibits(meshes);dirty=true;
  }).catch(error=>{
    console.error(error);
    const status=el("exhibit-status");
    status.textContent="展品載入失敗，請重新整理頁面。";status.hidden=false;
  });
}
for (const [index,s] of spots.entries()) {
  const opt=document.createElement("option");
  opt.value=String(index);opt.textContent=s.level+"F · "+s.title;
  el("destination").append(opt);
}
function jump(index, focus=true) {
  const target=spots[index];
  if(nav.blocked(target.x,target.y,target.z,el("exhibits").checked))el("exhibits").checked=false;
  player={x:target.x,y:target.y,z:target.z};yaw=target.heading;pitch=target.pitch??-.025;
  if(target.level===2)loadExhibits();
  eye=player.z+eyeHeight;dirty=true;
  if(focus)canvas.focus({preventScroll:true});
}
el("destination").onchange=e=>{
  if(e.target.value==="")return;
  jump(Number(e.target.value));e.target.value="";
};
el("reset").onclick=()=>jump(0);
el("exhibits").onchange=e=>{
  if(e.target.checked&&nav.blocked(player.x,player.y,player.z,true)){
    e.target.checked=false;
    el("tag").textContent="請移到空曠位置後再顯示展具";
    el("tag").hidden=false;
    el("tag").style.left="50%";el("tag").style.top="70%";
    return;
  }
  dirty=true;
};
function turn(dx,dy){
  yaw=(yaw+dx*.0041)%fullTurn;
  pitch=Math.max(-1.47,Math.min(1.47,pitch-dy*.0041));
  dirty=true;
}
function requestLock(){
  canvas.focus({preventScroll:true});
  if(document.pointerLockElement===canvas){document.exitPointerLock();return;}
  try {
    const result=canvas.requestPointerLock?.();
    if(result?.catch)result.catch(()=>{el("lock").textContent="拖曳環顧";});
  } catch {
    el("lock").textContent="拖曳環顧";
  }
}
el("lock").addEventListener("click",requestLock);
document.addEventListener("pointerlockchange",()=>{
  el("lock").textContent=document.pointerLockElement===canvas?"解除滑鼠鎖定":"鎖定滑鼠";
});
document.addEventListener("pointerlockerror",()=>{el("lock").textContent="拖曳環顧";});
canvas.addEventListener("pointerdown",e=>{
  if(e.button!==0)return;
  canvas.focus({preventScroll:true});
  if(document.pointerLockElement===canvas)return;
  canvas.setPointerCapture(e.pointerId);drag={id:e.pointerId,x:e.clientX,y:e.clientY};
});
document.addEventListener("pointermove",e=>{
  if(document.pointerLockElement===canvas){turn(e.movementX,e.movementY);return;}
  if(drag?.id!==e.pointerId)return;
  turn(e.clientX-drag.x,e.clientY-drag.y);
  drag.x=e.clientX;drag.y=e.clientY;
});
for(const event of ["pointerup","pointercancel","lostpointercapture"]) canvas.addEventListener(event,e=>{
  if(drag?.id===e.pointerId)drag=null;
});
const moves=new Set(["KeyW","KeyA","KeyS","KeyD","ArrowUp","ArrowDown","ArrowLeft","ArrowRight","ShiftLeft","ShiftRight"]);
window.addEventListener("keydown",e=>{
  if(!moves.has(e.code)||e.altKey||e.metaKey||e.ctrlKey||e.target.closest?.("select,input,button,a"))return;
  e.preventDefault();input.add(e.code);
});
window.addEventListener("keyup",e=>input.delete(e.code));
function clearInput(){input.clear();touch.clear();drag=null;}
window.addEventListener("blur",clearInput);
document.addEventListener("visibilitychange",()=>{if(document.hidden)clearInput();});
el("pad").hidden=!matchMedia("(any-pointer:coarse)").matches;
for(const button of el("pad").querySelectorAll("button")){
  button.addEventListener("pointerdown",e=>{
    e.preventDefault();button.setPointerCapture(e.pointerId);touch.set(e.pointerId,button.dataset.move);
  });
  for(const event of ["pointerup","pointercancel","lostpointercapture"])button.addEventListener(event,e=>touch.delete(e.pointerId));
}
function currentFloor(){return player.z>=4.2?2:1;}
const mapShapes=data.surfaces;
const mapContext=map.getContext("2d");
function drawMap(){
  const w=map.width=2*map.clientWidth,h=map.height=2*map.clientHeight;
  const scale=Math.min(w/62,h/31), px=x=>w*.5+x*scale,py=y=>h*.47-y*scale;
  const floor=currentFloor();
  mapContext.fillStyle="#eeeee4";mapContext.fillRect(0,0,w,h);
  mapContext.fillStyle="#c9ccbb";
  for(const [z,polygon] of mapShapes){
    if((z>=4.2?2:1)!==floor)continue;
    mapContext.beginPath();
    polygon.forEach(([x,y],i)=>i?mapContext.lineTo(px(x),py(y)):mapContext.moveTo(px(x),py(y)));
    mapContext.fill();
  }
  mapContext.fillStyle="#7b8880";
  for(const [level,polygon] of data.mapWalls){
    if(level!==floor)continue;
    mapContext.beginPath();
    polygon.forEach(([x,y],i)=>i?mapContext.lineTo(px(x),py(y)):mapContext.moveTo(px(x),py(y)));
    mapContext.fill();
  }
  mapContext.fillStyle="#46836f";
  for(const [x,y] of [data.lobbyStair]){
    mapContext.beginPath();mapContext.arc(px(x),py(y),5,0,fullTurn);mapContext.fill();
  }
  mapContext.save();mapContext.translate(px(player.x),py(player.y));mapContext.rotate(yaw);
  mapContext.fillStyle="#993f25";mapContext.beginPath();
  mapContext.moveTo(0,-11);mapContext.lineTo(6,6);mapContext.lineTo(0,3);mapContext.lineTo(-6,6);
  mapContext.closePath();mapContext.fill();mapContext.restore();
  pins.forEach(({id,x,y,button})=>{
    button.hidden=floor!==2;
    if(button.hidden)return;
    const anchorX=px(x),anchorY=py(y);
    const labelX=w*.5+(id===10?25:-25),labelY=anchorY+28;
    button.style.left=(1+labelX/2)+"px";
    button.style.top=(1+labelY/2)+"px";
    mapContext.strokeStyle="#705127";mapContext.lineWidth=2;
    mapContext.beginPath();mapContext.moveTo(anchorX,anchorY);mapContext.lineTo(labelX,labelY);mapContext.stroke();
    mapContext.fillStyle="#705127";mapContext.beginPath();mapContext.arc(anchorX,anchorY,3.5,0,fullTurn);mapContext.fill();
  });
}
function lineVisible(spot,dist){
  const dx=spot.x-player.x,dy=spot.y-player.y;
  for (let s=.55;s<dist-.45;s+=.31)
    if(nav.blocked(player.x+dx*s/dist,player.y+dy*s/dist,player.z,el("exhibits").checked))return false;
  return true;
}
function updateHUD(){
  const floor=currentFloor();
  const ranked=spots.filter(s=>s.level===floor&&!s.pin).map(s=>({...s,dist:Math.hypot(s.x-player.x,s.y-player.y)}))
    .sort((a,b)=>a.dist-b.dist);
  const betweenFloors=player.z>.23&&player.z<4.2;
  const [lx0,lx1,ly0,ly1]=data.lobbyStairBounds;
  const onLobbyStair=betweenFloors&&player.x>lx0-.07&&player.x<lx1+.07&&player.y>ly0-.07&&player.y<ly1+.07;
  const onStair=onLobbyStair;
  const nearby=ranked[0];
  el("level").textContent=onStair?"1F ↕ 2F":floor+"F";
  const nearDisplayTable=floor===2&&Math.abs(player.x)<3.4&&player.y>-9.2&&player.y<-4.0;
  el("location").textContent=onStair?"大廳樓梯":nearDisplayTable?"展廳 2":nearby.dist<6?nearby.title:"館內通道";
  const tag=el("tag");
  tag.hidden=true;
  for(const s of ranked) {
    if(s.dist<2.25 || s.dist>12 || Math.abs(s.z-player.z)>.36)continue;
    const p=renderer.project([s.x,s.y,s.z+2.15],[player.x,player.y,eye],yaw,pitch);
    if(!p||p[0]<76||p[0]>canvas.clientWidth-76||p[1]<75||p[1]>canvas.clientHeight-60)continue;
    if(!lineVisible(s,s.dist))continue;
    tag.style.left=p[0]+"px";tag.style.top=p[1]+"px";tag.textContent=s.title;tag.hidden=false;break;
  }
  drawMap();
}
const active=key=>input.has(key)||Array.from(touch.values()).includes(key);
function frame(time){
  const dt=Math.min(.1,(time-(lastTime||time))/1000);
  lastTime=time;
  const a=Number(active("KeyW")||active("ArrowUp"))-Number(active("KeyS")||active("ArrowDown"));
  const b=Number(active("KeyD"))-Number(active("KeyA"));
  const rotation=Number(active("ArrowRight"))-Number(active("ArrowLeft"));
  if(rotation)turn(rotation*dt*335,0);
  if(a||b){
    const speed=active("ShiftLeft")||active("ShiftRight")?2.85:1.85;
    const k=speed*dt/Math.hypot(a,b);
    const dx=k*(a*Math.sin(yaw)+b*Math.cos(yaw)),dy=k*(a*Math.cos(yaw)-b*Math.sin(yaw));
    const substeps=Math.max(1,Math.ceil(Math.hypot(dx,dy)/.047));
    for(let i=0;i<substeps;i++){
      const next=nav.move(player,dx/substeps,dy/substeps,el("exhibits").checked);
      if(next!==player){player=next;dirty=true;}
    }
  }
  const eyeTarget=player.z+eyeHeight;
  if(Math.abs(eye-eyeTarget)>.004){eye+=(eyeTarget-eye)*Math.min(1,dt*14);dirty=true;}
  else eye=eyeTarget;
  if(dirty){
    if(currentFloor()===2)loadExhibits();
    renderer.draw([player.x,player.y,eye],yaw,pitch,el("exhibits").checked);
    updateHUD();dirty=false;
  }
  requestAnimationFrame(frame);
}
new ResizeObserver(()=>{renderer.resize();dirty=true;}).observe(canvas);
jump(0,false);
renderer.resize();
requestAnimationFrame(frame);
