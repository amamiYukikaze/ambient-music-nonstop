// Targets apply to the currently offered cohorts only. A legacy saved
// numeric preference must never evict held songs or rotate a batch.
export function budgets(styles,priority,active,_legacyLimit,frequent=[]){
 const valid=list=>[...new Set(list)].filter(x=>styles.includes(x));
 const chosen=valid([...priority,...frequent]).slice(0,2);
 const mains=valid([active,...chosen]);
 const order=valid([active,...mains,...styles]);
 const reserve=Object.fromEntries(order.map(s=>[s,8]));
 const main=Object.fromEntries(order.map(s=>[s,mains.includes(s)?40:0]));
 return {reserve,main,order};
}
export function targets(...args){
 const {reserve,main,order}=budgets(...args);
 return Object.fromEntries(order.map(k=>[k,reserve[k]+main[k]]));
}
