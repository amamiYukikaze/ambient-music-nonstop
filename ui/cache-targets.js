// Targets guide idle filling only. Normal playback always wins.
export function targets(styles,priority,active,limit){
 const selected=styles.filter(id=>priority.includes(id));
 const order=[...new Set([active,...selected,...styles])].filter(id=>styles.includes(id));
 const plan=Object.fromEntries(order.map(id=>[id,0]));
 function allocate(list,rounds){
  for(let i=0;i<rounds&&limit>0;i++)for(const id of list){
   if(!limit)return;
   plan[id]++;limit--;
  }
 }
 allocate(order,2);
 if(order.includes(active))allocate([active],8);
 if(selected.length)allocate(selected,limit);
 return plan;
}
