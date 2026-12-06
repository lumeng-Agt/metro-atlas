import {create} from 'zustand';
import type {HistoryRecord,HistoryStation,Point} from '../types';
import {closestReference} from './mandates';

interface Reference {
  records:HistoryRecord[];
  hover:{station:HistoryStation;x:number;y:number}|null;
  pinned:HistoryStation|null;
}
export const useReference=create<Reference>(()=>({records:[],hover:null,pinned:null}));
export const referenceStation=(p:Point)=>closestReference(p,useReference.getState().records);

interface ArchivedAlignments {alignments:{fromId:string;toId:string;points:Point[]}[]}
const archivedSegments=new Map<string,Point[]>();

export function setReferenceAlignments(data:ArchivedAlignments){
  archivedSegments.clear();
  for(const entry of data.alignments){
    const points=entry.points.map(([lat,lng]):Point=>[lng,lat]);
    archivedSegments.set(entry.fromId+'|'+entry.toId,points);
    archivedSegments.set(entry.toId+'|'+entry.fromId,[...points].reverse());
  }
}

export function referencePath(record:HistoryRecord){
  const path=record.stations.flatMap((st,i)=>{
    if(!i)return [st.position];
    const previous=record.stations[i-1];
    const alignment=archivedSegments.get(previous.id+'|'+st.id);
    return alignment?[...alignment.slice(1,-1),st.position]:[st.position];
  });
  if(record.id==='sz-line15-build:0'&&path.length>2)path.push(path[0]);
  return path;
}
