import {useEffect,useState} from 'react';

// Camera frames update only this small widget, rather than rendering every
// station card in the city-wide App on each pitch change.
export default function PitchControl(){
 const [pitch,setPitch]=useState(38);
 useEffect(()=>{const update=(e:Event)=>setPitch(Math.round((e as CustomEvent<number>).detail));window.addEventListener('sz-pitch',update);return()=>window.removeEventListener('sz-pitch',update);},[]);
 return <div className="pitch-control glass" data-atlas-chrome><span>俯仰</span><input aria-label="地图俯仰" type="range" min="0" max="60" value={pitch} onChange={e=>{const v=Number(e.target.value);setPitch(v);window.__SZ_MAP?.setPitch(v);}}/><b>{pitch}°</b></div>;
}
