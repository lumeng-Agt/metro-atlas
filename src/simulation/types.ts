import type {PulseObservation,NetworkIncident,IncidentObservation} from '../campaign/pulses';
import type {Blueprint,BuildingBox,Point,EngineeringData,Formation,Line,EngineeringWork} from '../types';
export interface YService {branchId:string;mainStationId:string;branchStationId:string;mainEnd:'start'|'end';ratio:1|2}
export const DIAGNOSTIC_QUEUE=120;
export const validActiveLimit=(value?:number)=>value===undefined||Number.isInteger(value)&&value>=1&&value<=300;
export const availableFleet=(slots:number,cfg:Schedule)=>Math.min(slots,cfg.purchased,cfg.activeLimit??300);
export interface Schedule {lineId:string;peak:number;normal:number;low:number;cars:number;purchased:number;activeLimit?:number;fare:number;perKm:number;peakFareFactor?:number;offPeakDiscount?:number;fareMode:'flat'|'distance';shortTurn:string;shortTurnStart?:string;express:boolean;expressStops?:string[];through:string;yService?:YService}
export type FarePolicy=Pick<Schedule,'fareMode'|'fare'|'perKm'|'peakFareFactor'|'offPeakDiscount'>;
export function fareFactorsValid(cfg:Pick<Schedule,'peakFareFactor'|'offPeakDiscount'>){
 const peak=cfg.peakFareFactor??1,offPeak=cfg.offPeakDiscount??1;
 return (cfg.peakFareFactor===undefined||Number.isFinite(cfg.peakFareFactor))&&peak>=1&&peak<=2&&
  (cfg.offPeakDiscount===undefined||Number.isFinite(cfg.offPeakDiscount))&&offPeak>=.5&&offPeak<=1;
}
export const defaultSchedule=(lineId:string):Schedule=>({lineId,peak:150,normal:300,low:480,cars:6,purchased:6,fare:2,perKm:.24,fareMode:'distance',shortTurn:'',express:false,through:''});
export const TRAIN_PRICE = .35;
export const trainPrice=(cars:number,formation?:Formation)=>formation==='IC'?.55:cars===4?TRAIN_PRICE*4/6:TRAIN_PRICE;
export const trainCapacity=(formation:Formation,cars:number)=>cars*(formation==='6B'?240:310);
export const lineSchedule=(line:Line,schedules:readonly Schedule[]=[]):Schedule=>({
 ...defaultSchedule(line.id),cars:line.formation==='4A'?4:line.formation==='8A'||line.formation==='IC'?8:6,
 ...(line.formation==='IC'&&{fare:5,perKm:.32}),
 ...schedules.find(schedule=>schedule.lineId===line.id),
});
export const TOD_TIERS = {
 community:{label:'站厅便民商业',cost:2,base:.08,rate:.000004,multiplier:1.25},
 hub:{label:'深铁枢纽综合体',cost:8,base:.38,rate:.000012,multiplier:1.65},
 depot:{label:'车辆段上盖超级城',cost:16,base:.85,rate:.000010,multiplier:2},
} as const;
export type TodTier = keyof typeof TOD_TIERS;
export interface TodCatchment {position:Point;tier:TodTier}
export type Phase='walk'|'queue'|'ride'|'transfer'|'arrived'|'ground';
export interface Leg {label:string;seconds:number;kind:Phase;points:Point[];fare?:number}
export interface Citizen {id:number;people:number;origin:Point;destination:Point;district:string;phase:Phase;position:Point;elapsed:number;ground:number;fare:number;missed:number;legs:Leg[];stage:number;advice:string}
export interface Stats {generated:number;walk:number;queue:number;ride:number;transfer:number;arrived:number;ground:number;railChosen:number;share:number;buildingCoverage:number;populationCoverage:number;divertedToGround?:number}
export interface StationDiagnostic {
 destinations:{stationId:string;name:string;kind:'destination'|'transfer';share:number}[];
 missedShare:number;
}
export interface LineStats {
 id:string;name:string;trains:number;slots:number;slotLimit:number;punctuality:number;peakLoad:number;
 bottleneck:string;bottleneckId?:string;waiting:number;delay:number;headway:number;error:string;workNotice?:string;workSections?:number;turnbackNeeded?:string[];
 dailyRiders:number;fareRevenue:number;energyYuan:number;monthlyNet:number;
}
export interface Corridor {from:Point;to:Point;people:number;covered:boolean;fromName?:string;toName?:string;dailyPeople?:number}
export interface Section {points:Point[];people:number;delay:number;load?:number;segmentId?:string;limitKmh?:number;workClosed?:boolean}
export interface IsoCircle {center:Point;radius:number;minutes:number}
export interface Snapshot {pulse?:PulseObservation;incident?:NetworkIncident;incidentObs?:IncidentObservation;dailyRail?:number;dailyGenerated?:number;announcements?:Record<number,{station:string;dwelling:boolean}>;arrivals?:{station:string;people:number;fare:number;line:string;time:number}[];stationTraffic?:Record<string,number>;stationQueues?:Record<string,number>;stationDiagnostics?:Record<string,StationDiagnostic>;fareDemand?:number;fareRevenue?:number;energyYuan?:number;time:number;revision:number;speed:number;stats:Stats;lines:LineStats[];trains:Float64Array;trainLinks?:Record<number,[Point,Point]>;queues:Float64Array;sections:Section[];corridors:Corridor[];citizen:Citizen|null;computeMs:number;debt:number}
export type Input={type:'world';buildings:BuildingBox[];roads:EngineeringData['roads']}|{type:'init';openingLines?:string[];continueService?:boolean;blueprint:Blueprint;buildings?:BuildingBox[];roads?:EngineeringData['roads'];tod?:TodCatchment[];hubs?:string[];crossPlatforms?:string[];works?:EngineeringWork[];stationTenure?:Record<string,number>;incidentObs?:IncidentObservation;year:number;pulseMonth?:number;schedules:Schedule[];revision:number}|{type:'pulse';month:number}|{type:'speed';speed:number}|{type:'follow';point?:Point;station?:string}|{type:'iso';point:Point}|{type:'recycle';buffer:ArrayBuffer};
export type Output={type:'snapshot';snapshot:Snapshot}|{type:'coverage';ids:string[]}|{type:'iso';circles:IsoCircle[];bands:{minutes:number;rings:Point[][]}[];point:Point}|{type:'error';message:string};
