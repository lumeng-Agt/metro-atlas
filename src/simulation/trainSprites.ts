
interface ScreenPath {points:{x:number;y:number}[];lengths:number[];length:number;loop:boolean}
const sprites=new Map<string,HTMLCanvasElement>();
function carriage(color:string,head:boolean,express:boolean){
 const key=color+head+express;
 if(express&&head)color='#cb962b';let c=sprites.get(key);if(c)return c;
 c=document.createElement('canvas');c.width=104;c.height=40;const g=c.getContext('2d')!;g.scale(2,2);
 g.fillStyle='#243e412e';g.beginPath();g.roundRect(5,5,39,12,head?[4,8,8,4]:3);g.fill();
 g.fillStyle='#fff8e9';g.strokeStyle=color;g.lineWidth=1.8;g.beginPath();g.roundRect(4,3,39,12,head?[3,8,8,3]:3);g.fill();g.stroke();
 g.fillStyle=color;g.fillRect(6,11,head?29:34,3);g.fillStyle='#344e59';for(let i=0;i<(head?4:5);i++)g.fillRect(8+i*6,5,4,4);
 if(head){g.fillStyle=color;g.beginPath();g.roundRect(35,4,7,10,[1,5,5,1]);g.fill();g.fillStyle='#fff5b9';g.fillRect(41,5,2,2);g.fillRect(41,11,2,2);const glow=g.createRadialGradient(44,9,0,44,9,8);glow.addColorStop(0,express?'#ffd46be0':'#fff3ac88');glow.addColorStop(1,'#fff3ac00');g.fillStyle=glow;g.fillRect(41,1,11,17);}
 if(express&&head){
  g.fillStyle='#fbd878';g.beginPath();g.roundRect(24,4,16,10,2);g.fill();
  g.fillStyle='#513c19';g.font='bold 8px sans-serif';g.textAlign='center';g.fillText('快',32,12);
 }
 sprites.set(key,c);return c;
}
export function screenPath(points:{x:number;y:number}[],loop=false):ScreenPath{let length=0;const lengths=[0];for(let i=1;i<points.length;i++){length+=Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y);lengths.push(length);}return {points,lengths,length,loop};}
export function samplePath(path:ScreenPath,d:number){
 const {points,lengths,length}=path;d=Math.max(0,Math.min(length,d));let low=0,high=lengths.length-1;while(low<high){const mid=(low+high)>>1;if(lengths[mid]<d)low=mid+1;else high=mid;}
 const i=Math.max(1,low),a=points[i-1],b=points[i]||a,t=(d-lengths[i-1])/Math.max(.001,(lengths[i]||0)-lengths[i-1]);return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,angle:Math.atan2(b.y-a.y,b.x-a.x)};
}
export function paintTrain(ctx:CanvasRenderingContext2D,path:ScreenPath,d:number,direction:number,color:string,zoom:number,forceCars=false,express=false,lane=0){
 const scale=Math.min(1.05,Math.max(.18,Math.pow(2,zoom-15.2))),step=29*scale;

 const sample=(along:number)=>{
  const point=samplePath(path,path.loop&&path.length>0?((along%path.length)+path.length)%path.length:along);
  return lane?{...point,x:point.x-Math.sin(point.angle)*lane,y:point.y+Math.cos(point.angle)*lane}:point;
 };
 if(zoom<12.8&&!forceCars){const a=sample(d),b=sample(d-direction*Math.max(7,step*3));ctx.strokeStyle=express?'#e9ad33':color;ctx.lineWidth=3.5;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();return 0;}
 ctx.strokeStyle='#52655a';ctx.lineWidth=2*scale;ctx.beginPath();for(let car=0;car<4;car++){const p=sample(d-direction*step*car);if(car)ctx.lineTo(p.x,p.y);else ctx.moveTo(p.x,p.y);}ctx.stroke();
 for(let car=3;car>=0;car--){const p=sample(d-direction*step*car);ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.angle+(direction<0?Math.PI:0));ctx.drawImage(carriage(color,car===0,express),-18*scale,-6.925*scale,36*scale,13.85*scale);ctx.restore();}
 if(express&&zoom>=13.4){
  const nose=sample(d+9*scale*direction);
  ctx.fillStyle='#ffdb79';ctx.strokeStyle='#8a601d';ctx.lineWidth=.8;
  ctx.beginPath();ctx.roundRect(nose.x-7,nose.y-17,14,12,4);ctx.fill();ctx.stroke();
  ctx.font='700 9px "Metro Sans",sans-serif';ctx.textAlign='center';ctx.fillStyle='#644512';ctx.fillText('快',nose.x,nose.y-8);
 }
 return 4;
}
export function nearestPathDistance(path:ScreenPath,p:{x:number;y:number}){let best=Infinity,d=0;for(let i=0;i<path.points.length;i++){const q=path.points[i],n=Math.hypot(q.x-p.x,q.y-p.y);if(n<best){best=n;d=path.lengths[i];}}return d;}
export type {ScreenPath};
