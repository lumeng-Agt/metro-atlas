import {Simulation} from '../simulation/kernel';
import type {Blueprint,BuildingBox,EngineeringData} from '../types';
import type {Schedule} from '../simulation/types';
import {quote} from './model';
export function trial(bp:Blueprint,buildings:BuildingBox[],year:number,schedules:Schedule[],roads:EngineeringData['roads']){return new Simulation(structuredClone(bp),buildings,year,0,schedules,roads);}
export function result(sim:Simulation,draft:Blueprint){const stats=sim.stats(),q=quote(draft);let people=0,seconds=0,saved=0;for(const p of sim.pops){const n=p.weight;people+=n;const rail=p.covered&&p.rail<p.ground;seconds+=n*(rail?p.rail:p.ground);saved+=n*(rail?Math.max(0,p.ground-p.rail):0);}let peak=0;for(const station of sim.queues){const count=station.reduce((n,id)=>n+(sim.groups.find(g=>g.id===id)?.n||0),0);peak=Math.max(peak,count);}const fare=sim.fareRevenue*8/1e8,opex=(sim.bp.lines.reduce((n,l)=>n+l.stations.length,0)*18000+sim.bp.lines.length*150000)/1e8;return {quote:q,stats,commute:people?seconds/people/60:0,saving:people?saved/people/60:0,maxQueue:sim.maxTransferQueue||peak,dailyNet:fare-opex,fare,opex,todYears:2/(.008*12+stats.railChosen*.00000008*12),time:sim.time};}
export type TrialResult=ReturnType<typeof result>;
