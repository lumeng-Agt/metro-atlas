import type {Feature,Polygon,MultiPolygon} from 'geojson';
import type {BuildingBox} from './types';
const footprints=new Map<string,Feature<Polygon|MultiPolygon>>();
export function registerFootprints(features:Feature[]){for(const f of features)if(f.geometry.type==='Polygon'||f.geometry.type==='MultiPolygon'){const id=String(f.properties?.id);footprints.delete(id);footprints.set(id,f as Feature<Polygon|MultiPolygon>);}while(footprints.size>16000)footprints.delete(footprints.keys().next().value!);}
export function litFootprints(buildings:BuildingBox[]){return buildings.map(b=>{const f=footprints.get(b[0]);return f?{type:'Feature' as const,geometry:f.geometry,properties:{id:b[0],height:Number(f.properties?.height||b[5])+.6,base:.6}}:{type:'Feature' as const,geometry:{type:'Polygon' as const,coordinates:[[[b[1],b[2]],[b[3],b[2]],[b[3],b[4]],[b[1],b[4]],[b[1],b[2]]]]},properties:{id:b[0],height:b[5]+.6,base:.6}};});}
