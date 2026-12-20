export const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export function fields(value, keys, label) {
  if (!isRecord(value)) throw Error(label + ' must be an object');
  const unknown = Object.keys(value).find(key => !keys.includes(key));
  if (unknown !== undefined) throw Error(label + ' has unknown field ' + unknown);
}

const validPoint = (value,dimensions,validate) =>
  Array.isArray(value) && value.length===dimensions && Array.from(value).every(validate);
export function point(value, dimensions, label, validate = Number.isFinite) {
  if (!validPoint(value,dimensions,validate)) throw Error(label + ' requires ' + dimensions + ' valid coordinates');
  return value;
}
export function vector(value, label) {
  if (!validPoint(value,3,Number.isFinite)) throw Error(label + ' needs three finite coordinates.');
  return value;
}
