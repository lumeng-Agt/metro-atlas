import geometry from './shenzhenMainland.json';
import type {Point} from './types';

type Polygon = Point[][];
const bannedRoad = /邊界|边界|馬草壟|马草垄|料壆|快景|稔灣|稔湾|落馬洲|落马洲|打鼓嶺|打鼓岭|沙嶺|沙岭|新屋嶺|新屋岭|沿江高速|深岑高速|沈海高速|外环高速|外環高速|盐坝高速|鹽壩高速|深圳湾大桥|深圳灣大橋|后海大桥|後海大橋|立交/;
export const SHENZHEN_BOUNDARY_HINT = '📍 已超出深圳市域范围（深圳河以南为香港特区）';

function index(polygons: Polygon[]) {
  const buckets = new Map<number, Polygon[]>();
  for (const polygon of polygons) {
    const lng = polygon[0].map(p => p[0]);
    for (let i = Math.floor(Math.min(...lng) * 500); i <= Math.floor(Math.max(...lng) * 500); i++) {
      const left = i / 500, right = (i + 1) / 500;
      const rings = polygon.map(ring => {
        const edges: Point[] = [];
        for (let j = 1; j < ring.length; j++) {
          const a = ring[j - 1], b = ring[j];
          if (Math.max(a[0], b[0]) >= left && Math.min(a[0], b[0]) <= right) edges.push(a, b);
        }
        return edges;
      });
      const list = buckets.get(i) || [];
      list.push(rings);
      buckets.set(i, list);
    }
  }
  return (p: Point) => {
    // Cast the ray north. Only edges spanning this longitude can intersect it.
    const hit = (edges: Point[]) => {
      let inside = false;
      for (let i = 0; i < edges.length; i += 2) {
        const a = edges[i], b = edges[i + 1];
        if ((a[0] > p[0]) !== (b[0] > p[0]) && p[1] < a[1] + (b[1] - a[1]) * (p[0] - a[0]) / (b[0] - a[0])) inside = !inside;
      }
      return inside;
    };
    return buckets.get(Math.floor(p[0] * 500))?.some(([outer, ...holes]) => hit(outer) && !holes.some(hit)) ?? false;
  };
}

// OpenStreetMap relation 3464353 intersected with the bundled coastline.
export const isInsideShenzhenMainland = index(geometry.mainland as Polygon[]);
export const isInsideShenzhenAdministration = index(geometry.administrative as Polygon[]);
export const isBuildableRoadName = (name: string) => !bannedRoad.test(name);

function indexEdges(polygons:Polygon[]){
 const buckets=new Map<number,[Point,Point][]>();
 for(const polygon of polygons)for(const ring of polygon)for(let i=1;i<ring.length;i++){
  const a=ring[i-1],b=ring[i];
  for(let x=Math.floor(Math.min(a[0],b[0])*500);x<=Math.floor(Math.max(a[0],b[0])*500);x++){
   const edges=buckets.get(x)||[];
   edges.push([a,b]);
   buckets.set(x,edges);
  }
 }
 return buckets;
}
const coastByLongitude=indexEdges(geometry.mainland as Polygon[]);
const administrationByLongitude=indexEdges(geometry.administrative as Polygon[]);
function cross(a:Point,b:Point,c:Point){return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);}

export function tracksCross(a:Point,b:Point,c:Point,d:Point) {
  return cross(a,b,c)*cross(a,b,d)<0 && cross(c,d,a)*cross(c,d,b)<0;
}

function trackInside(points:Point[],contains:(p:Point)=>boolean,boundaries:Map<number,[Point,Point][]>) {
  return points.every((point, i) => {
    if (!contains(point)) return false;
    if (!i) return true;
    const previous=points[i-1],south=Math.min(previous[1],point[1]),north=Math.max(previous[1],point[1]);
    const left=Math.min(previous[0],point[0]),right=Math.max(previous[0],point[0]);
    for(let x=Math.floor(left*500);x<=Math.floor(right*500);x++){
      for(const [a,b] of boundaries.get(x)||[]){
        if(Math.max(a[1],b[1])<south||Math.min(a[1],b[1])>north)continue;
        if(tracksCross(previous,point,a,b))return false;
      }
    }
    return true;
  });
}

export const trackInsideShenzhen=(points:Point[])=>trackInside(points,isInsideShenzhenMainland,coastByLongitude);
export const trackInsideShenzhenAdministration=(points:Point[])=>trackInside(points,isInsideShenzhenAdministration,administrationByLongitude);
