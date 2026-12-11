/** Fare receipts can accumulate binary rounding error across a train's boardings. */
export const formatFareReceipt=(fare:number)=>String(Math.round(fare*10)/10);
