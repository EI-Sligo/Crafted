export type SortKey='newest'|'nearest'|'price_asc'|'price_desc'|'ending_soon'|'most_liked'|'most_experienced';
export const SORT_LABELS:Record<SortKey,string>={newest:'Newest first',nearest:'Nearest first',price_asc:'Price: low to high',price_desc:'Price: high to low',ending_soon:'Ending soon',most_liked:'Most liked',most_experienced:'Most experienced'};
export function sortItems<T>(items:T[],key:SortKey,get:{date?:(x:T)=>number;distanceKm?:(x:T)=>number;price?:(x:T)=>number;endsAt?:(x:T)=>number;likes?:(x:T)=>number;experience?:(x:T)=>number}):T[]{
 const n=(v:number|undefined)=>v===undefined||Number.isNaN(v)?Number.POSITIVE_INFINITY:v;
 return [...items].sort((a,b)=>{
  switch(key){
   case 'nearest':return n(get.distanceKm?.(a))-n(get.distanceKm?.(b));
   case 'price_asc':return n(get.price?.(a))-n(get.price?.(b));
   case 'price_desc':return n(get.price?.(b))-n(get.price?.(a));
   case 'ending_soon':return n(get.endsAt?.(a))-n(get.endsAt?.(b));
   case 'most_liked':return n(get.likes?.(b))-n(get.likes?.(a));
   case 'most_experienced':return n(get.experience?.(b))-n(get.experience?.(a));
   default:return n(get.date?.(b))-n(get.date?.(a));
  }});
}
export const ts=(v:any)=>{const t=Date.parse(v||'');return Number.isNaN(t)?0:t;};
