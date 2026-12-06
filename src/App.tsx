import {useEffect,useState} from 'react';
import type {HistoryData,EngineeringData} from './types';
import {setEngineering,setStationNames} from './engine';
import {useStore} from './store';
import {useCampaign} from './campaign/state';
import MapView from './MapView';
import LegacyApp from './LegacyApp';
import HistoryJourney from './historyJourney/HistoryJourney';
import {configureJourney,useJourney} from './historyJourney/state';
import {SpatialContext} from './historyJourney/model';

export default function App(){
 const theme=useStore(s=>s.theme),mode=useJourney(s=>s.mode),[data,setData]=useState<{history:HistoryData;engineering:EngineeringData;spatial:SpatialContext}|null>(null),[error,setError]=useState('');
 useEffect(()=>{let disposed=false;Promise.all([fetch('./data/history.json').then(r=>r.json()),fetch('./data/engineering.json').then(r=>r.json()),document.fonts.load('12px "Metro Sans"')]).then(([history,engineering])=>{
  if(disposed)return;setEngineering(engineering);const spatial=new SpatialContext(engineering);configureJourney(history,spatial);setStationNames(history.records.flatMap((r:HistoryData['records'][number])=>r.stations));
  useStore.getState().set({theme:localStorage.getItem('sz-atlas-theme')==='dark'?'dark':'light'});
  setData({history,engineering,spatial});
  if(location.search.includes('resume')){if(localStorage.getItem('sz-last-mode')==='history')useJourney.getState().begin(true);else if(localStorage.getItem('sz-last-mode')==='future')useJourney.getState().enterFuture();else if(localStorage.getItem('sz-last-mode')==='sandbox')useJourney.getState().set({mode:'sandbox'});}
 }).catch(e=>setError(String(e)));return()=>{disposed=true;};},[]);
 useEffect(()=>{const fn=()=>{useCampaign.getState().set({menu:true});useJourney.getState().set({mode:'menu',drawer:'none'});};window.addEventListener('sz-root-menu',fn);return()=>window.removeEventListener('sz-root-menu',fn);},[]);
 if(error)return <div className="fatal"><h1>城市图集未能打开</h1><p>{error}</p></div>;
 if(!data)return <div className="atlas-loading"><span>SHENZHEN / 1992—2026</span><h1>正在铺开一座城市</h1><p>读取本地城市图集</p></div>;
 if(mode==='sandbox')return <LegacyApp/>;
 return <div className={'app journey-app '+theme}><MapView history={data.history} journeySpatial={data.spatial}/><HistoryJourney history={data.history} spatial={data.spatial}/></div>;
}
