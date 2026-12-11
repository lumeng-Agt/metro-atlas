import {useState} from 'react';
import {workTerms} from '../engineeringWork';
import type {EngineeringWork} from '../types';
import type {Campaign} from './model';
import {useCampaign} from './state';

type Mode=EngineeringWork['mode'];

export function queueEngineeringWork(action:(city:Campaign)=>{work?:EngineeringWork},onNotice:(text:string)=>void){
 let work:EngineeringWork|undefined;
 const city=useCampaign.getState();
 city.dispatch(c=>{work=action(c).work;});
 if(useCampaign.getState().error)return false;
 if(work)onNotice(work.name+' · 已动工 · '+work.months+' 个月');
 return true;
}

export function EngineeringAction({label,kind,cost,batch,disabled,testId,onSelect}:{
 label:string;kind:EngineeringWork['kind'];cost?:number;batch?:boolean;disabled?:boolean;testId?:string;
 onSelect:(mode:Mode)=>boolean;
}){
 const [open,setOpen]=useState(false);
 return <div className="engineering-action">
  <button className="atlas-list-button" data-testid={testId} disabled={disabled} aria-expanded={open}
   onClick={()=>setOpen(!open)}>{label}</button>
  {open&&<div role="group" aria-label="选择施工方式" data-testid="engineering-mode-choice">
   {(['night','closure'] as const).map(mode=>{
    const {months,multiplier}=workTerms(kind,mode,batch);
    const half=months*2===workTerms(kind,'night',batch).months;
    return <button key={mode} className="atlas-list-button" disabled={disabled} data-testid={'engineering-'+mode}
     onClick={()=>{if(onSelect(mode))setOpen(false);}}>
     <b>{mode==='night'?'半幅慢行施工':'封闭抢修'}</b>
     <small>{mode==='night'?'降速 30% · 不停运':'省 15% · '+(half?'工期减半':'缩短工期')} · {months} 月
      {cost!==undefined?' · 月付 ¥'+(cost*multiplier/months).toFixed(2)+' 亿':''}</small>
    </button>;
   })}
  </div>}
 </div>;
}
