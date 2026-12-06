import {useEffect,useState} from 'react';
import type {HistoryData,EngineeringData} from './types';
import {isInsideShenzhenMainland} from './shenzhenBorder';
import {setEngineering} from './engine';
import {useStore} from './store';
import {configureAtlasCampaign,loadSlot} from './campaign/state';
import {startSimulation} from './simulation/client';
import MapView from './MapView';
import Atlas from './campaign/Atlas';
import {setReferenceAlignments} from './campaign/reference';
import {SpatialContext} from './historyJourney/model';
import './campaign/atlas.css';

export default function App(){
 const theme=useStore(s=>s.theme);
 const [data,setData]=useState<{history:HistoryData;spatial:SpatialContext}|null>(null);
 const [error,setError]=useState('');
 useEffect(()=>{
  let disposed=false;
  Promise.all([
   fetch('./data/history.json').then(r=>r.json() as Promise<HistoryData>),
   fetch('./data/engineering.json').then(r=>r.json() as Promise<EngineeringData>),
   fetch('./data/archive/reference_alignments.json').then(r=>r.json()),
   document.fonts.load('12px "Metro Sans"'),
  ]).then(([history,engineering,alignments])=>{
   if(disposed)return;
   setEngineering(engineering);
   setReferenceAlignments(alignments);
   configureAtlasCampaign(history);
   useStore.getState().set({theme:localStorage.getItem('sz-atlas-theme')==='dark'?'dark':'light',cityColors:false,ghost:false});
   const spatial=new SpatialContext(engineering);
   startSimulation(engineering.buildings.filter(b=>isInsideShenzhenMainland([(b[1]+b[3])/2,(b[2]+b[4])/2])),engineering.roads);
   setData({history,spatial});
   if(new URLSearchParams(location.search).has('resume')){try{loadSlot('自动保存');}catch{}}
  }).catch(e=>setError(String(e)));
  return()=>{disposed=true;};
 },[]);
 if(error)return <div className="fatal"><h1>城市图集未能打开</h1><p>{error}</p></div>;
 if(!data)return <div className="atlas-loading"><h1>在深圳，铺开一座城市</h1><p>读取本地城市图集</p></div>;
 return <div className={'app atlas-app '+theme}><MapView history={data.history} spatial={data.spatial}/><Atlas history={data.history} spatial={data.spatial}/></div>;
}
