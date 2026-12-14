import * as T from "./three.js";

// a build may ship its models draco encoded (dhaka's district and cars). the
// decoder loads with the first compressed mesh, decodes in workers, and closes
// once the city has loaded.
let draco;
export function modelLoader() {
  draco ??= new T.DRACOLoader().setDecoderPath(new URL("draco/", import.meta.url).href);
  return new T.GLTFLoader().setDRACOLoader(draco);
}
export function releaseDecoder() {
  draco?.dispose();
  draco = undefined;
}
