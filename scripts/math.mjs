// Shared arithmetic uses column vectors. The file-axis swap is its own inverse.
export const axes = ['X','Y','Z'];
export const fileAxes = ([x,y,z]) => [x,z,y];
export const add = (a,b) => a.map((value,i) => value+b[i]);
export const sub = (a,b) => a.map((value,i) => value-b[i]);
export const product = (a,b) => a.map((value,i) => value*b[i]);
export const times = (a,n) => a.map(value => value*n);
export const dot = (a,b) => a.reduce((sum,value,i) => sum+value*b[i],0);
export const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
export const transpose = m => m[0].map((_,i) => m.map(row => row[i]));
export const apply = (m,v) => m.map(row => dot(row,v));
export function multiply(a,b){
  const columns=transpose(b);
  return a.map(row=>columns.map(column=>dot(row,column)));
}
