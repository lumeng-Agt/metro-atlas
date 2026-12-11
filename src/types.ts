export type Point=[number,number];
export type Formation='4A'|'6B'|'6A'|'8A'|'IC';
export type Method='auto'|'elevated'|'surface'|'cut'|'tunnel';
export type WorkMode='immediate'|'night'|'closure';
export interface EngineeringWork {
 id:string;lineId:string;kind:'expand6'|'expand8'|'infill'|'realign';mode:Exclude<WorkMode,'immediate'>;
 name:string;segmentIds:string[];targetCars?:6|8;point?:Point;realignIds?:string[];
 months:number;elapsed:number;cost:number;paid:number;
}
export type Trackwork='none'|'single'|'double'|'turnback'|'passing'|'link';
export interface Station {id:string;name:string;position:Point;angle:number;trackwork:Trackwork;platform:number;civilCost?:number;exits:Point[]}
export interface Segment {id:string;from:string;to:string;control:Point;method:Method;civilCost?:number;easement?:boolean}
export interface Line {extension?:{lineId:string;stationId:string;prepend:boolean};id:string;name:string;color:string;formation:Formation;stations:Station[];segments:Segment[]}
export interface Passage {id:string;from:string;to?:string;kind:'entrance'|'transfer';points:Point[];atrium?:true}
export interface Depot {id:string;name:string;polygon:Point[];connection?:{stationId:string;point:Point}}
export interface Blueprint {anchors?:Station[];version:1;lines:Line[];passages:Passage[];depots:Depot[]}
export interface HistoryStation {id:string;name:string;position:Point;explanation?:string;contextSource?:string;reasonStatus?:string;originalSelectionReasonVerified?:boolean}
export interface HistoryRecord {id:string;eventId:string;name:string;date:string;status:string;color:string;title:string;opening:string;outcome:string;source:string;sourceTitle:string;precision:string;stations:HistoryStation[]}
export interface Evidence {source?:string;note?:string;boundary?:string;confirmed?:string;open?:boolean;date:string;lines:string[]}
export interface HistoryData {cutoff:string;records:HistoryRecord[];events:{id:string;date:string;title:string;opening:string;source:string;status:string;sourceTitle:string;outcome:string}[];clips:{name:string;path:string}[];voiceNotice:string;openGaps:string[];transfers:{transferAccessions:{station:string;officialPairOpenings:Evidence[]}[];crossReferenceIdTransferSupplement: {station:string;pairEvidence:Evidence[]}[]};baseline:{officialRouteCount:number;officialStationCount:number;stationCountBasis:string;projectsAtCutoff:{name:string;status:string;source:string;note:string}[]}}
export type BuildingBox=[string,number,number,number,number,number];
export interface EngineeringData {buildings:BuildingBox[];land:Point[][][];hills:{name:string;x:number;y:number;rx:number;ry:number}[];roads:{name:string;points:Point[]}[]}
export type Selection={kind:'station'|'depot';id:string}|{kind:'segment';id:string;point?:Point}|{kind:'history';id:string;stationId?:string}|null;
export type Tool='select'|'build'|'entrance'|'transfer'|'depot'|'depot-connect';
