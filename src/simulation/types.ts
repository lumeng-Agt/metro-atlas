import type {Blueprint,BuildingBox,Point,EngineeringData} from '../types';
export interface Schedule {lineId:string;peak:number;normal:number;low:number;cars:number;purchased:number;fare:number;perKm:number;fareMode:'flat'|'distance';shortTurn:string;express:boolean;through:string}
export const defaultSchedule=(lineId:string):Schedule=>({lineId,peak:150,normal:300,low:480,cars:6,purchased:6,fare:2,perKm:.24,fareMode:'distance',shortTurn:'',express:false,through:''});
export type Phase='walk'|'queue'|'ride'|'transfer'|'arrived'|'ground';
export interface Leg {label:string;seconds:number;kind:Phase;points:Point[];fare?:number}
export interface Citizen {id:number;people:number;origin:Point;destination:Point;district:string;phase:Phase;position:Point;elapsed:number;ground:number;fare:number;missed:number;legs:Leg[];stage:number;advice:string}
export interface Stats {generated:number;walk:number;queue:number;ride:number;transfer:number;arrived:number;ground:number;railChosen:number;share:number;buildingCoverage:number;populationCoverage:number}
export interface LineStats {id:string;name:string;trains:number;slots:number;punctuality:number;peakLoad:number;bottleneck:string;waiting:number;delay:number;headway:number;error:string}
export interface Corridor {from:Point;to:Point;people:number;covered:boolean}
export interface Section {points:Point[];people:number;delay:number}
export interface IsoCircle {center:Point;radius:number;minutes:number}
export interface Snapshot {dailyRail?:number;dailyGenerated?:number;announcements?:Record<number,{station:string;dwelling:boolean}>;arrivals?:{station:string;people:number;fare:number;line:string;time:number}[];stationTraffic?:Record<string,number>;fareRevenue?:number;energyYuan?:number;time:number;revision:number;speed:number;stats:Stats;lines:LineStats[];trains:Float64Array;queues:Float64Array;sections:Section[];corridors:Corridor[];citizen:Citizen|null;computeMs:number;debt:number}
export type Input={type:'world';buildings:BuildingBox[];roads:EngineeringData['roads']}|{type:'init';openingLines?:string[];continueService?:boolean;blueprint:Blueprint;buildings?:BuildingBox[];roads?:EngineeringData['roads'];tod?:Point[];year:number;schedules:Schedule[];revision:number}|{type:'speed';speed:number}|{type:'follow';point?:Point;station?:string}|{type:'iso';point:Point}|{type:'recycle';buffer:ArrayBuffer};
export type Output={type:'snapshot';snapshot:Snapshot}|{type:'coverage';ids:string[]}|{type:'iso';circles:IsoCircle[];bands:{minutes:number;rings:Point[][]}[];point:Point}|{type:'error';message:string};
